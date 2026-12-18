/* Detalle de una atleta (rediseño del 18 dic 2026, acordado con el head coach).

   Arriba, un resumen con lo esencial (estado, fechas, equipo, pago, ficha y contacto) y una sola fila
   de acciones: registrar pago, enviar la ficha por WhatsApp o correo, editar datos, PDF y dar de baja.
   Debajo, las secciones de pagos (cobros y abonos), ficha y datos de la preinscripción.

   · Registrar el primer pago deja a la atleta «Inscrita» en su equipo y ofrece enviar la ficha.
   · Los pagos se anotan ya confirmados: monto, fecha y medio. Sin asignación son abonos y se
     aplican a los cobros en orden (src/lib/admin/cobros.ts). */

import { arrancar, mostrarContenido, mostrarErrorGeneral, type Contexto } from '../../lib/admin/arranque.ts';
import { cobrosDesdeDesglose, cobrosEfectivos, ETIQUETA_MEDIO, fechaPrimerPago, leerDesglose, montoSugerido, repartir, textoPago, type Reparto } from '../../lib/admin/cobros.ts';
import { ErrorAdmin } from '../../lib/admin/errores.ts';
import { filtrosAParametros, filtrosDesdeParametros } from '../../lib/admin/filtros.ts';
import { esc, ETIQUETA_PARENTESCO, ETIQUETA_POSICION, fechaDiaMes, fechaHora, hoyChile, nombreAtleta, peso, telefonoLegible } from '../../lib/admin/formato.ts';
import { diasDesde, estadoFicha, ETIQUETA_FICHA, mensajeFicha, telefonoWhatsapp, textoAntiguedad, textoExperienciaAdmin } from '../../lib/admin/seguimiento.ts';
import type { Cobro, Concepto, Ficha, Pago, Postulacion } from '../../lib/admin/tipos.ts';
import type { Datos } from '../../lib/ficha/esquema.ts';
import { respuestasPorSeccion } from '../../lib/ficha/vista.ts';
import { edadTemporada } from '../../lib/postulacion/formulario.ts';
import { nombreCortoEquipo } from '../../lib/postulacion/horarios.ts';
import { EDAD_MIN_INGRESO } from '../../lib/postulacion/reglas.ts';
import { abrirFichaPdf } from './ficha-pdf-accion.ts';
import { activarPistas, avisar, CLAVE_FILTROS, consulta, insignia, ocupar } from './ui.ts';

const ABONO = '';
const dato = (titulo: string, valor: string) => `<div><dt>${esc(titulo)}</dt><dd>${valor}</dd></div>`;

/** Filtros de la grilla que la persona tenía al abrir el detalle (normalizados). */
function leerFiltrosGuardados(): string {
  try {
    const guardado = sessionStorage.getItem(CLAVE_FILTROS);
    if (!guardado) return '';
    const texto = filtrosAParametros(filtrosDesdeParametros(new URLSearchParams(guardado))).toString();
    return texto ? `?${texto}` : '';
  } catch {
    return '';
  }
}

async function iniciar(): Promise<void> {
  const codigo = new URLSearchParams(location.search).get('codigo')?.trim() ?? '';
  try {
    const ctx = await arrancar();
    mostrarContenido();
    const volver = document.querySelector<HTMLAnchorElement>('[data-volver]');
    if (volver) volver.href = `/admin/postulaciones${leerFiltrosGuardados()}`;
    if (!codigo) return noEncontrada('Falta el código de la postulación en la dirección.');
    const p = await ctx.repo.obtenerPostulacion(codigo);
    if (!p) return noEncontrada(`No existe una postulación con el código «${codigo}». Revisa el código o vuelve a la lista.`);
    const [pagos, cobros, ficha, conceptos] = await Promise.all([
      ctx.repo.listarPagos(p.id),
      ctx.repo.listarCobros(p.id),
      ctx.repo.leerFicha(p.id).catch(() => null),
      ctx.repo.listarConceptos().catch(() => [] as Concepto[]),
    ]);
    new Detalle(ctx, p, pagos, cobros, ficha, conceptos).pintar();
    document.title = `${nombreAtleta(p)} · Postulación · Administración`;
  } catch (e) {
    mostrarErrorGeneral(e, () => location.reload());
  }
}

function noEncontrada(mensaje: string): void {
  const caja = consulta<HTMLElement>('[data-no-encontrada]');
  caja.hidden = false;
  caja.textContent = mensaje;
}

class Detalle {
  private raiz = consulta<HTMLElement>('[data-detalle]');

  constructor(
    private ctx: Contexto,
    private p: Postulacion,
    private pagos: Pago[],
    private cobros: Cobro[],
    private ficha: Ficha | null,
    private conceptos: Concepto[],
  ) {}

  /* ── Cálculos ─────────────────────────────────────────────── */

  private get equipoBase(): string | null {
    return this.p.equipo_asignado ?? this.p.equipos_sugeridos[0] ?? null;
  }

  private efectivos(): { cobros: Cobro[]; propuestos: boolean } {
    return cobrosEfectivos(this.cobros, this.p.desglose, this.equipoBase, this.p.id);
  }

  private reparto(): Reparto {
    return repartir(this.efectivos().cobros, this.pagos);
  }

  private puedeEditar(): boolean {
    return !!this.ctx.repo.editarDatosPostulacion && this.ctx.admin.rol !== 'coach';
  }

  private get baja(): boolean {
    return this.p.estado === 'cancelada';
  }

  private get inscrita(): boolean {
    return this.p.estado === 'asignada';
  }

  /* ── Pintado ──────────────────────────────────────────────── */

  pintar(): void {
    const { p } = this;
    this.raiz.innerHTML = `
      <header class="crm-cabecera" data-cabecera></header>
      <div class="adm-aviso" data-aviso role="status" aria-live="polite" tabindex="-1" hidden></div>

      <section class="adm-tarjeta crm-seccion" id="pagos" aria-labelledby="t-pagos">
        <div class="crm-seccion__cab">
          <h2 id="t-pagos" class="adm-h2">Pagos</h2>
          <button type="button" class="adm-btn adm-btn--chico" data-editar-cobros>Editar cobros</button>
        </div>
        <form class="crm-form" data-form-pago hidden novalidate></form>
        <div data-cobros></div>
        <div data-editor-cobros hidden></div>
        <h3 class="adm-h3">Pagos registrados</h3>
        <div data-pagos></div>
      </section>

      <section class="adm-tarjeta crm-seccion" id="ficha" aria-labelledby="t-ficha">
        <h2 id="t-ficha" class="adm-h2">Ficha de inscripción</h2>
        <div data-ficha></div>
      </section>

      <section class="adm-tarjeta crm-seccion" id="datos" aria-labelledby="t-datos">
        <h2 id="t-datos" class="adm-h2">Datos de la preinscripción</h2>
        ${this.htmlDatos()}
        ${this.puedeEditar() ? this.htmlEdicion() : ''}
      </section>`;
    this.pintarCabecera();
    this.pintarCobros();
    this.pintarPagos();
    this.pintarFicha();
    this.conectar();
    activarPistas(this.raiz);
    if (p.estado === 'cancelada') this.raiz.classList.add('crm-detalle--baja');
  }

  private pintarCabecera(): void {
    const { p } = this;
    const r = this.reparto();
    const ef = estadoFicha(this.ficha ?? undefined);
    const tel = telefonoWhatsapp(p.contacto_telefono);
    const primerPago = fechaPrimerPago(this.pagos);
    const equipos = this.ctx.datos.equipos.map((e) => e.nombre);
    const sugeridos = p.equipos_sugeridos.filter((e) => equipos.includes(e));
    const otros = equipos.filter((e) => !sugeridos.includes(e));
    const actual = p.equipo_asignado;
    const op = (e: string) => `<option value="${esc(e)}"${e === actual ? ' selected' : ''}>${esc(nombreCortoEquipo(e))}</option>`;
    const huerfano = actual && !equipos.includes(actual) ? op(actual) : '';
    const cab = consulta<HTMLElement>('[data-cabecera]');
    cab.innerHTML = `
      <div class="crm-cabecera__titulo">
        <div>
          <p class="adm-codigo">${esc(p.codigo)}</p>
          <h1 class="adm-titulo">${esc(nombreAtleta(p))}</h1>
        </div>
        ${insignia(p.estado)}
      </div>
      <p class="crm-cabecera__fechas"><span class="crm-fecha">Preinscrita el ${esc(fechaDiaMes(p.creado_en))}</span> <span class="adm-tenue">(${textoAntiguedad(diasDesde(p.creado_en, hoyChile()))})</span>${
        primerPago && (this.inscrita || this.baja) ? ` · <span class="crm-fecha">Inscrita el ${esc(fechaDiaMes(`${primerPago}T12:00:00Z`))}</span>` : ''
      }</p>
      ${this.baja ? '<p class="adm-alerta">Atleta dada de baja. Sus datos y pagos se conservan.</p>' : ''}
      <dl class="crm-resumen">
        <div>
          <dt><label for="c-equipo">Equipo</label></dt>
          <dd><select id="c-equipo" class="crm-select" data-equipo ${this.baja ? 'disabled' : ''}>
            ${actual ? '' : '<option value="" selected>Sin asignar</option>'}${huerfano}
            ${sugeridos.length ? `<optgroup label="Sugeridos">${sugeridos.map(op).join('')}</optgroup>` : ''}
            <optgroup label="${sugeridos.length ? 'Otros equipos' : 'Equipos'}">${otros.map(op).join('')}</optgroup>
          </select></dd>
        </div>
        <div>
          <dt>Pago</dt>
          <dd><span class="crm-pago crm-pago--${r.estado}">${esc(textoPago(r))}</span><span class="adm-tenue">Pagado ${esc(peso(r.pagado))} de ${esc(peso(r.total))}</span></dd>
        </div>
        <div>
          <dt>Ficha</dt>
          <dd><span class="crm-ficha crm-ficha--${ef}">${esc(ETIQUETA_FICHA[ef].replace('Ficha ', '').replace(/^./, (c) => c.toUpperCase()))}</span>${
            this.ficha?.completada_en ? `<span class="adm-tenue">el ${esc(fechaDiaMes(this.ficha.completada_en))}</span>` : this.ficha?.enlace_enviado_en ? `<span class="adm-tenue">enviada el ${esc(fechaDiaMes(this.ficha.enlace_enviado_en))}</span>` : ''
          }</dd>
        </div>
        <div>
          <dt>${p.contacto_parentesco === 'propio' ? 'Contacto' : 'Apoderado'}</dt>
          <dd>${esc(p.contacto_nombre)}<span class="adm-tenue"><a href="tel:${esc(p.contacto_telefono)}">${esc(telefonoLegible(p.contacto_telefono))}</a>${tel ? ` · <a href="https://wa.me/${tel}" target="_blank" rel="noopener noreferrer">WhatsApp<span class="solo-lectores"> (se abre en otra pestaña)</span></a>` : ''}</span></dd>
        </div>
      </dl>
      <div class="crm-acciones">
        ${this.baja ? '' : '<button type="button" class="adm-btn adm-btn--primario" data-accion="pago">Registrar pago</button>'}
        ${this.baja || ef === 'completa' ? '' : `<button type="button" class="adm-btn" data-ficha-canal="whatsapp" ${tel ? '' : 'disabled title="El teléfono no es un celular chileno"'}>Ficha por WhatsApp</button><button type="button" class="adm-btn" data-ficha-canal="correo">Ficha por correo</button>`}
        ${this.puedeEditar() ? '<button type="button" class="adm-btn" data-accion="editar">Editar datos</button>' : ''}
        <button type="button" class="adm-btn" data-accion="pdf">PDF</button>
        <span class="crm-acciones__separador"></span>
        ${
          this.baja
            ? '<button type="button" class="adm-btn" data-accion="reactivar">Reactivar</button>'
            : '<button type="button" class="adm-btn adm-btn--tenue" data-accion="baja">Dar de baja</button>'
        }
      </div>`;
  }

  private pintarCobros(): void {
    const { cobros: lista, propuestos } = this.efectivos();
    const r = this.reparto();
    const cont = consulta<HTMLElement>('[data-cobros]');
    if (lista.length === 0) {
      cont.innerHTML = '<p class="adm-tenue">No hay cobros. Agrégalos con «Editar cobros» (por ejemplo, inscripción y mensualidad).</p>';
      return;
    }
    const etiqueta = { pagado: 'Pagado', abonado: 'Abonado', pendiente: 'Pendiente' } as const;
    cont.innerHTML = `
      ${propuestos ? `<p class="adm-nota">Cobros propuestos según los valores preliminares de ${esc(nombreCortoEquipo(this.equipoBase ?? ''))}. Se guardan al registrar el primer pago; puedes ajustarlos con «Editar cobros».</p>` : ''}
      <div class="adm-tabla-contenedor" tabindex="0" role="region" aria-label="Cobros de la atleta"><table class="adm-tabla adm-tabla--compacta">
        <thead><tr><th scope="col">Concepto</th><th scope="col">Monto</th><th scope="col">Pagado</th><th scope="col">Estado</th></tr></thead>
        <tbody>${r.lineas
          .map((l) => `<tr><th scope="row">${esc(l.cobro.concepto)}</th><td>${esc(peso(l.cobro.monto))}</td><td>${esc(peso(l.pagado))}</td><td><span class="crm-cobro crm-cobro--${l.estado}">${etiqueta[l.estado]}</span></td></tr>`)
          .join('')}</tbody>
        <tfoot><tr><th scope="row">Total</th><td>${esc(peso(r.total))}</td><td>${esc(peso(r.pagado))}</td><td><strong>${esc(textoPago(r))}</strong></td></tr></tfoot>
      </table></div>`;
  }

  private pintarPagos(): void {
    const cont = consulta<HTMLElement>('[data-pagos]');
    if (this.pagos.length === 0) {
      cont.innerHTML = '<p class="adm-tenue">Todavía no hay pagos registrados.</p>';
      return;
    }
    const ordenados = [...this.pagos].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.creado_en.localeCompare(a.creado_en));
    cont.innerHTML = `<ul class="crm-pagos" role="list">${ordenados
      .map(
        (x) => `<li>
          <span class="crm-pagos__monto">${esc(peso(x.monto))}</span>
          <span>${esc(fechaDiaMes(`${x.fecha}T12:00:00Z`))} · ${esc(ETIQUETA_MEDIO[x.medio] ?? x.medio)} · ${esc(x.cobro_id ? x.concepto : 'Abono')}${x.nota ? `<span class="adm-tenue"> · ${esc(x.nota)}</span>` : ''}</span>
          <button type="button" class="adm-btn adm-btn--chico adm-btn--tenue" data-anular="${esc(x.id)}" aria-label="Anular el pago de ${esc(peso(x.monto))} del ${esc(fechaDiaMes(`${x.fecha}T12:00:00Z`))}">Anular</button>
        </li>`,
      )
      .join('')}</ul>`;
  }

  private pintarFicha(): void {
    const cont = consulta<HTMLElement>('[data-ficha]');
    const { ficha } = this;
    const ef = estadoFicha(ficha ?? undefined);
    const canal = { correo: 'por correo', whatsapp: 'por WhatsApp', enlace: 'copiando el enlace' } as const;
    let texto = 'La familia completó la preinscripción (primera etapa). Todavía no recibe el enlace de la segunda etapa.';
    if (ef === 'completa' && ficha?.completada_en) texto = `Ficha completa: la familia envió la segunda etapa el ${fechaHora(ficha.completada_en)}.`;
    else if (ficha && Object.keys(ficha.datos).length > 0) texto = `En borrador: la familia la guardó el ${fechaHora(ficha.actualizado_en)} y aún no la envía.`;
    else if (ficha?.enlace_enviado_en) texto = `Enlace enviado ${ficha.enlace_enviado_canal ? canal[ficha.enlace_enviado_canal] : ''} el ${fechaHora(ficha.enlace_enviado_en)}. La familia aún no la completa.`;
    cont.innerHTML = `
      <p>${esc(texto)}</p>
      ${this.baja ? '' : `<p class="adm-tenue">${ef === 'completa' ? 'Si hay que corregir algo, reenvía el enlace: la familia puede revisar y actualizar la ficha.' : 'Usa «Ficha por WhatsApp» o «Ficha por correo» arriba.'} <button type="button" class="adm-enlace-boton" data-ficha-canal="enlace">Copiar enlace</button></p>`}
      ${ficha && Object.keys(ficha.datos).length > 0 ? this.htmlRespuestas(ficha) : ''}`;
  }

  private htmlRespuestas(ficha: Ficha): string {
    const secciones = respuestasPorSeccion(ficha.datos as Datos, this.p.fecha_nacimiento)
      .map((s) => `<h3 class="adm-h3">${esc(s.titulo)}</h3><dl class="adm-datos">${s.filas.map((f) => dato(esc(f.etiqueta), esc(f.texto))).join('')}</dl>`)
      .join('');
    return `<details class="adm-detalles"><summary>Ver las respuestas de la familia${ficha.completada_en ? '' : ' (borrador)'}</summary>${secciones}</details>`;
  }

  private htmlDatos(): string {
    const { p } = this;
    const nombres = this.ctx.datos.habilidades;
    const desglose = leerDesglose(p.desglose);
    const habilidades = p.habilidades.length === 0 ? '<span class="adm-tenue">Ninguna declarada</span>' : esc(p.habilidades.map((h) => nombres[h] ?? h).join(', '));
    return `
      <dl class="adm-datos crm-datos">
        ${dato('Edad en 2027', `${p.edad_2027} años`)}
        ${dato('Fecha de nacimiento', esc(p.fecha_nacimiento.split('-').reverse().join('-')))}
        ${dato('Sexo', p.sexo === 'dama' ? 'Dama' : p.sexo === 'varon' ? 'Varón' : 'Otro')}
        ${dato('Comuna', esc(p.comuna))}
        ${dato('Experiencia', esc(textoExperienciaAdmin(p)))}
        ${p.posicion ? dato('Posición', esc(ETIQUETA_POSICION[p.posicion] ?? p.posicion)) : ''}
        ${dato('Habilidades', habilidades)}
        ${dato(p.contacto_parentesco === 'propio' ? 'Contacto' : 'Apoderado', `${esc(p.contacto_nombre)} (${esc(ETIQUETA_PARENTESCO[p.contacto_parentesco ?? ''] ?? p.contacto_parentesco ?? 'sin parentesco')})`)}
        ${dato('Correo', `<a href="mailto:${esc(p.contacto_correo)}">${esc(p.contacto_correo)}</a>`)}
        ${dato('Equipos sugeridos', p.equipos_sugeridos.length ? esc(p.equipos_sugeridos.map(nombreCortoEquipo).join(', ')) : '<span class="adm-tenue">Ninguno</span>')}
        ${dato('Valores preliminares', desglose.length ? esc(desglose.map((f) => `${nombreCortoEquipo(f.equipo)}: ${peso(f.total)}`).join(' · ')) : '<span class="adm-tenue">Sin desglose</span>')}
      </dl>
      <form class="crm-notas" data-form-notas>
        <label class="adm-h3" for="c-notas">Notas del coach</label>
        <textarea id="c-notas" rows="3" maxlength="2000" placeholder="Solo las ve el equipo del club.">${esc(p.notas_coach ?? '')}</textarea>
        <button type="submit" class="adm-btn adm-btn--chico">Guardar nota</button>
      </form>`;
  }

  private htmlEdicion(): string {
    const p = this.p;
    const campo = (nombre: string, titulo: string, valor: string, tipo = 'text') => `<div class="adm-campo"><label for="ed-${nombre}">${esc(titulo)}</label><input required id="ed-${nombre}" name="${nombre}" type="${tipo}" value="${esc(valor)}" /></div>`;
    const select = (nombre: string, titulo: string, actual: string, ops: [string, string][]) =>
      `<div class="adm-campo"><label for="ed-${nombre}">${esc(titulo)}</label><select required id="ed-${nombre}" name="${nombre}">${ops.map(([v, t]) => `<option value="${esc(v)}"${actual === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
    return `<details class="adm-detalles" data-edicion-caja><summary>Editar datos de la atleta y el apoderado</summary><form data-edicion class="crm-form">
      <p class="adm-tenue">Conserva el código, el estado y los pagos. Si cambia la edad o el sexo, se recalculan los equipos sugeridos y los valores preliminares.</p>
      ${campo('atletaNombre', 'Nombre del atleta', p.atleta_nombre)}${campo('atletaApellido', 'Apellido del atleta', p.atleta_apellido)}
      ${campo('fechaNacimiento', 'Fecha de nacimiento', p.fecha_nacimiento, 'date')}<p class="adm-ayuda" data-edad-edicion></p>
      ${select('sexo', 'Sexo', p.sexo, [['dama', 'Dama'], ['varon', 'Varón'], ['otro', 'Otro']])}${campo('comuna', 'Comuna', p.comuna)}
      ${campo('contactoNombre', 'Nombre del contacto', p.contacto_nombre)}
      ${select('contactoParentesco', 'Parentesco', p.contacto_parentesco ?? '', [['', 'Selecciona'], ['madre', 'Madre'], ['padre', 'Padre'], ['tutor', 'Tutor/a'], ['otro', 'Otro'], ['propio', 'Contacto propio']])}
      ${campo('contactoTelefono', 'Teléfono', p.contacto_telefono, 'tel')}${campo('contactoCorreo', 'Correo electrónico', p.contacto_correo, 'email')}
      <label class="crm-casilla"><input type="checkbox" name="enviarCorreo" /> Enviar a la familia el correo de confirmación actualizado</label>
      <div class="adm-acciones"><button type="submit" class="adm-btn adm-btn--primario" data-editar-guardar>Guardar cambios</button></div>
    </form></details>`;
  }

  /* ── Formulario de pago ───────────────────────────────────── */

  private abrirFormPago(): void {
    const form = consulta<HTMLFormElement>('[data-form-pago]');
    const r = this.reparto();
    const { cobros } = this.efectivos();
    const sugerido = montoSugerido(r);
    const pendientes = r.lineas.filter((l) => l.estado !== 'pagado');
    const necesitaEquipo = !this.p.equipo_asignado;
    const equipos = this.ctx.datos.equipos.map((e) => e.nombre);
    const sugeridos = this.p.equipos_sugeridos.filter((e) => equipos.includes(e));
    const otros = equipos.filter((e) => !sugeridos.includes(e));
    const op = (e: string) => `<option value="${esc(e)}"${e === this.equipoBase ? ' selected' : ''}>${esc(nombreCortoEquipo(e))}</option>`;
    form.innerHTML = `
      <h3 class="adm-h3">Registrar pago</h3>
      <div class="crm-form__fila">
        <div class="adm-campo"><label for="p-monto">Monto en pesos</label><input id="p-monto" name="monto" type="number" min="1" step="1" inputmode="numeric" required value="${sugerido ?? ''}" /></div>
        <div class="adm-campo"><label for="p-fecha">Fecha</label><input id="p-fecha" name="fecha" type="date" required value="${hoyChile()}" max="${hoyChile()}" /></div>
        <div class="adm-campo"><label for="p-medio">Medio</label><select id="p-medio" name="medio"><option value="transferencia">Transferencia</option><option value="efectivo">Efectivo</option><option value="otro">Otro</option></select></div>
      </div>
      <div class="crm-form__fila">
        <div class="adm-campo"><label for="p-cobro">Aplicar a</label><select id="p-cobro" name="cobro" aria-describedby="p-cobro-ayuda">
          <option value="${ABONO}">Abono: se aplica a los cobros en orden</option>
          ${pendientes.map((l) => `<option value="${esc(l.cobro.id)}">${esc(l.cobro.concepto)} (falta ${esc(peso(l.cobro.monto - l.pagado))})</option>`).join('')}
        </select><p class="adm-ayuda" id="p-cobro-ayuda">Si eliges un concepto y el pago es mayor, lo que sobra se aplica al resto en orden.</p></div>
        ${
          necesitaEquipo && !this.baja
            ? `<div class="adm-campo"><label for="p-equipo">Equipo en que queda inscrita</label><select id="p-equipo" name="equipo" required>
                ${sugeridos.length ? `<optgroup label="Sugeridos">${sugeridos.map(op).join('')}</optgroup>` : ''}<optgroup label="${sugeridos.length ? 'Otros equipos' : 'Equipos'}">${otros.map(op).join('')}</optgroup></select></div>`
            : ''
        }
      </div>
      <div class="adm-campo"><label for="p-nota">Nota (opcional)</label><input id="p-nota" name="nota" maxlength="300" placeholder="Por ejemplo: transferencia de la tía" /></div>
      ${!this.inscrita && !this.baja ? '<p class="adm-nota">Al registrar el pago, la atleta queda «Inscrita».</p>' : ''}
      ${cobros.length === 0 ? '<p class="adm-alerta">No hay cobros: el pago quedará como saldo a favor hasta que agregues cobros.</p>' : ''}
      <div class="adm-acciones"><button type="submit" class="adm-btn adm-btn--primario" data-registrar>Registrar pago</button><button type="button" class="adm-btn adm-btn--tenue" data-cancelar-pago>Cancelar</button></div>`;
    form.hidden = false;
    form.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    consulta<HTMLInputElement>('#p-monto').focus();
  }

  private async registrarPago(): Promise<void> {
    const form = consulta<HTMLFormElement>('[data-form-pago]');
    const aviso = consulta<HTMLElement>('[data-aviso]');
    const fd = new FormData(form);
    const monto = Number(fd.get('monto'));
    const fecha = String(fd.get('fecha') ?? '');
    if (!Number.isInteger(monto) || monto <= 0) {
      consulta<HTMLInputElement>('#p-monto').focus();
      return avisar(aviso, 'error', 'Indica un monto mayor que cero, en pesos y sin puntos.');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return avisar(aviso, 'error', 'Indica la fecha del pago.');
    const equipo = String(fd.get('equipo') ?? '') || this.p.equipo_asignado || this.equipoBase;
    const boton = consulta<HTMLButtonElement>('[data-registrar]');
    const liberar = ocupar(boton, 'Registrando…');
    try {
      /* Los cobros propuestos se guardan antes del primer pago, para que el abono tenga a qué aplicarse. */
      let elegido = String(fd.get('cobro') ?? ABONO);
      const { cobros, propuestos } = this.efectivos();
      if (propuestos && cobros.length > 0) {
        const indice = cobros.findIndex((c) => c.id === elegido);
        const base = equipo && equipo !== this.equipoBase ? cobrosDesdeDesglose(this.p.desglose, equipo) : cobros.map(({ concepto, monto: m, orden }) => ({ concepto, monto: m, orden }));
        this.cobros = await this.ctx.repo.guardarCobros(this.p.id, base);
        elegido = indice >= 0 ? (this.cobros[indice]?.id ?? ABONO) : ABONO;
      }
      const cobro = this.cobros.find((c) => c.id === elegido);
      const pago = await this.ctx.repo.registrarPago(
        { postulacion_id: this.p.id, monto, fecha, medio: (String(fd.get('medio')) as Pago['medio']) || 'transferencia', cobro_id: cobro?.id ?? null, concepto: cobro?.concepto ?? 'Abono', nota: String(fd.get('nota') ?? '').trim() || null },
        this.ctx.usuario.id,
      );
      this.pagos = [...this.pagos, pago];
      let quedoInscrita = false;
      if (!this.inscrita && !this.baja && equipo) {
        this.p = await this.ctx.repo.actualizarPostulacion(this.p.id, { estado: 'asignada', equipo_asignado: equipo }, this.p.actualizado_en);
        quedoInscrita = true;
      }
      form.hidden = true;
      this.repintar();
      const ef = estadoFicha(this.ficha ?? undefined);
      const nuevoAviso = consulta<HTMLElement>('[data-aviso]');
      avisar(nuevoAviso, 'ok', `Pago de ${peso(monto)} registrado.${quedoInscrita ? ` ${nombreAtleta(this.p)} quedó Inscrita en ${nombreCortoEquipo(equipo ?? '')}.` : ''}${ef === 'completa' ? '' : ' Ahora envía la ficha para que la familia la complete:'}`);
      if (ef !== 'completa') {
        const tel = telefonoWhatsapp(this.p.contacto_telefono);
        nuevoAviso.insertAdjacentHTML(
          'beforeend',
          ` <span class="adm-acciones crm-acciones--aviso">${tel ? '<button type="button" class="adm-btn adm-btn--chico adm-btn--primario" data-ficha-canal="whatsapp">Ficha por WhatsApp</button>' : ''}<button type="button" class="adm-btn adm-btn--chico" data-ficha-canal="correo">Ficha por correo</button></span>`,
        );
      }
      nuevoAviso.focus();
    } catch (e) {
      this.manejarError(e, aviso, 'No se pudo registrar el pago.');
    } finally {
      liberar();
    }
  }

  private async anularPago(id: string, boton: HTMLButtonElement): Promise<void> {
    const pago = this.pagos.find((x) => x.id === id);
    if (!pago) return;
    if (!window.confirm(`¿Anular el pago de ${peso(pago.monto)} del ${fechaDiaMes(`${pago.fecha}T12:00:00Z`)}? Se borra del registro.`)) return;
    const liberar = ocupar(boton, 'Anulando…');
    try {
      await this.ctx.repo.anularPago(id);
      this.pagos = this.pagos.filter((x) => x.id !== id);
      this.repintar();
      avisar(consulta('[data-aviso]'), 'ok', `Pago de ${peso(pago.monto)} anulado.`);
    } catch (e) {
      liberar();
      this.manejarError(e, consulta('[data-aviso]'), 'No se pudo anular el pago.');
    }
  }

  /* ── Editor de cobros ─────────────────────────────────────── */

  private abrirEditorCobros(): void {
    const editor = consulta<HTMLElement>('[data-editor-cobros]');
    const { cobros } = this.efectivos();
    const fila = (c: { id?: string; concepto: string; monto: number }) => `<li class="crm-cobro-fila" data-id="${esc(c.id ?? '')}">
        <label class="solo-lectores">Concepto</label><input class="crm-select" name="concepto" list="lista-conceptos" maxlength="80" required value="${esc(c.concepto)}" aria-label="Concepto" />
        <input class="crm-select crm-monto" name="monto" type="number" min="0" step="1" inputmode="numeric" required value="${c.monto}" aria-label="Monto de ${esc(c.concepto)}" />
        <button type="button" class="adm-btn adm-btn--chico adm-btn--tenue" data-quitar aria-label="Quitar ${esc(c.concepto)}">Quitar</button>
      </li>`;
    const activos = this.conceptos.filter((c) => c.activo);
    editor.innerHTML = `
      <form class="crm-form" data-form-cobros novalidate>
        <h3 class="adm-h3">Editar cobros</h3>
        <p class="adm-tenue">Los pagos ya registrados se vuelven a repartir con estos cobros. Los conceptos y sus montos por defecto se administran en «Conceptos de cobro».</p>
        <datalist id="lista-conceptos">${activos.map((c) => `<option value="${esc(c.nombre)}"></option>`).join('')}</datalist>
        <ul class="crm-cobros-editor" role="list" data-filas>${cobros.map((c) => fila({ ...(c.id.startsWith('propuesto-') ? {} : { id: c.id }), concepto: c.concepto, monto: c.monto })).join('')}</ul>
        <div class="crm-form__fila">
          <div class="adm-campo"><label for="c-agregar">Agregar concepto</label><select id="c-agregar">
            <option value="">Elige un concepto…</option>${activos.map((c) => `<option value="${esc(c.id)}">${esc(c.nombre)}${c.monto_defecto !== null ? ` (${esc(peso(c.monto_defecto))})` : ''}</option>`).join('')}<option value="otro">Otro (escribir)</option>
          </select></div>
        </div>
        <div class="adm-acciones"><button type="submit" class="adm-btn adm-btn--primario" data-guardar-cobros>Guardar cobros</button><button type="button" class="adm-btn adm-btn--tenue" data-cerrar-cobros>Cancelar</button></div>
      </form>`;
    editor.hidden = false;
    const filas = consulta<HTMLUListElement>('[data-filas]', editor);
    consulta<HTMLSelectElement>('#c-agregar', editor).addEventListener('change', (e) => {
      const sel = e.currentTarget as HTMLSelectElement;
      if (!sel.value) return;
      const c = this.conceptos.find((x) => x.id === sel.value);
      const monto = c?.monto_defecto ?? (c?.nombre === 'Mensualidad' ? (leerDesglose(this.p.desglose).find((f) => f.equipo === this.equipoBase)?.mensualidad ?? 0) : 0);
      filas.insertAdjacentHTML('beforeend', fila({ concepto: c?.nombre ?? '', monto }));
      sel.value = '';
      const nueva = filas.lastElementChild;
      (c ? nueva?.querySelector<HTMLInputElement>('[name="monto"]') : nueva?.querySelector<HTMLInputElement>('[name="concepto"]'))?.focus();
    });
    filas.addEventListener('click', (e) => {
      const quitar = (e.target as HTMLElement).closest('[data-quitar]');
      if (quitar) quitar.closest('li')?.remove();
    });
    consulta<HTMLButtonElement>('[data-cerrar-cobros]', editor).addEventListener('click', () => {
      editor.hidden = true;
      consulta<HTMLButtonElement>('[data-editar-cobros]').focus();
    });
    consulta<HTMLFormElement>('[data-form-cobros]', editor).addEventListener('submit', (e) => {
      e.preventDefault();
      void this.guardarCobros(filas);
    });
    filas.querySelector<HTMLInputElement>('input')?.focus();
  }

  private async guardarCobros(filas: HTMLElement): Promise<void> {
    const aviso = consulta<HTMLElement>('[data-aviso]');
    const lista = [...filas.querySelectorAll<HTMLLIElement>('li')].map((li, i) => ({
      ...(li.dataset['id'] ? { id: li.dataset['id'] } : {}),
      concepto: li.querySelector<HTMLInputElement>('[name="concepto"]')?.value.trim() ?? '',
      monto: Number(li.querySelector<HTMLInputElement>('[name="monto"]')?.value),
      orden: (i + 1) * 10,
    }));
    const mala = lista.findIndex((c) => !c.concepto || !Number.isInteger(c.monto) || c.monto < 0);
    if (mala >= 0) {
      filas.querySelectorAll('li')[mala]?.querySelector<HTMLInputElement>('input')?.focus();
      return avisar(aviso, 'error', 'Cada cobro necesita un concepto y un monto en pesos (0 o más).');
    }
    const boton = consulta<HTMLButtonElement>('[data-guardar-cobros]');
    const liberar = ocupar(boton, 'Guardando…');
    try {
      this.cobros = await this.ctx.repo.guardarCobros(this.p.id, lista);
      /* Si se borró un cobro con pagos asignados, la base los deja como abonos. */
      this.pagos = await this.ctx.repo.listarPagos(this.p.id);
      consulta<HTMLElement>('[data-editor-cobros]').hidden = true;
      this.repintar();
      avisar(consulta('[data-aviso]'), 'ok', 'Cobros guardados.');
    } catch (e) {
      liberar();
      this.manejarError(e, aviso, 'No se pudieron guardar los cobros.');
    }
  }

  /* ── Otras acciones ───────────────────────────────────────── */

  private async cambiarEquipo(select: HTMLSelectElement): Promise<void> {
    const aviso = consulta<HTMLElement>('[data-aviso]');
    const equipo = select.value || null;
    if (equipo === this.p.equipo_asignado) return;
    select.disabled = true;
    try {
      this.p = await this.ctx.repo.actualizarPostulacion(this.p.id, { equipo_asignado: equipo }, this.p.actualizado_en);
      this.repintar();
      avisar(
        consulta('[data-aviso]'),
        'ok',
        `Equipo actualizado: ${equipo ? nombreCortoEquipo(equipo) : 'sin asignar'}.${this.cobros.length > 0 ? ' Los cobros guardados no cambian; ajústalos con «Editar cobros» si corresponde.' : ''}`,
      );
    } catch (e) {
      select.disabled = false;
      this.manejarError(e, aviso, 'No se pudo cambiar el equipo.');
    }
  }

  private async cambiarBaja(darDeBaja: boolean, boton: HTMLButtonElement): Promise<void> {
    const aviso = consulta<HTMLElement>('[data-aviso]');
    const liberar = ocupar(boton, 'Guardando…');
    try {
      const estado = darDeBaja ? 'cancelada' : this.pagos.length > 0 && this.p.equipo_asignado ? 'asignada' : 'preinscrita';
      this.p = await this.ctx.repo.actualizarPostulacion(this.p.id, { estado }, this.p.actualizado_en);
      this.raiz.classList.toggle('crm-detalle--baja', darDeBaja);
      this.repintar();
      const nuevo = consulta<HTMLElement>('[data-aviso]');
      avisar(nuevo, 'ok', darDeBaja ? `${nombreAtleta(this.p)} quedó dada de baja. Puedes reactivarla cuando quieras.` : `${nombreAtleta(this.p)} quedó reactivada como ${estado === 'asignada' ? 'Inscrita' : 'Preinscrita'}.`);
      if (darDeBaja) {
        nuevo.insertAdjacentHTML('beforeend', ' <button type="button" class="adm-btn adm-btn--chico" data-accion="reactivar">Deshacer</button>');
      }
    } catch (e) {
      liberar();
      this.manejarError(e, aviso, 'No se pudo cambiar el estado.');
    }
  }

  private async guardarNota(form: HTMLFormElement): Promise<void> {
    const aviso = consulta<HTMLElement>('[data-aviso]');
    const texto = consulta<HTMLTextAreaElement>('#c-notas').value.trim() || null;
    const boton = form.querySelector<HTMLButtonElement>('button');
    const liberar = ocupar(boton, 'Guardando…');
    try {
      this.p = await this.ctx.repo.actualizarPostulacion(this.p.id, { notas_coach: texto }, this.p.actualizado_en);
      avisar(aviso, 'ok', 'Nota guardada.');
    } catch (e) {
      this.manejarError(e, aviso, 'No se pudo guardar la nota.');
    } finally {
      liberar();
    }
  }

  private async entregarFicha(canal: 'correo' | 'whatsapp' | 'enlace', boton: HTMLButtonElement): Promise<void> {
    const aviso = consulta<HTMLElement>('[data-aviso]');
    const tel = telefonoWhatsapp(this.p.contacto_telefono);
    if (canal === 'whatsapp' && !tel) return avisar(aviso, 'error', 'El teléfono no es un celular chileno: envía la ficha por correo.');
    /* WhatsApp se abre antes de esperar al servidor: así el navegador no bloquea la ventana. */
    const ventana = canal === 'whatsapp' ? window.open('about:blank', '_blank') : null;
    const liberar = ocupar(boton, 'Un momento…');
    try {
      const r = await this.ctx.repo.entregarFicha(this.p.id, canal);
      this.ficha = (await this.ctx.repo.leerFicha(this.p.id).catch(() => null)) ?? this.ficha;
      this.repintar();
      const nuevo = consulta<HTMLElement>('[data-aviso]');
      if (canal === 'whatsapp') {
        if (ventana && tel) ventana.location.href = `https://wa.me/${tel}?text=${encodeURIComponent(mensajeFicha(this.p, r.enlace))}`;
        avisar(nuevo, 'ok', 'Se abrió WhatsApp con el mensaje y el enlace de la ficha. Envíalo desde allí.');
      } else if (canal === 'enlace') {
        try {
          await navigator.clipboard.writeText(r.enlace);
          avisar(nuevo, 'ok', 'Enlace de la ficha copiado.');
        } catch {
          avisar(nuevo, 'info', `No se pudo copiar automáticamente. Copia este enlace: ${r.enlace}`);
        }
      } else {
        avisar(nuevo, 'ok', `Ficha enviada por correo a ${this.p.contacto_correo}.`);
      }
    } catch (e) {
      ventana?.close();
      liberar();
      this.manejarError(e, aviso, 'No se pudo entregar la ficha.');
    }
  }

  private conectarEdicion(): void {
    const form = document.querySelector<HTMLFormElement>('[data-edicion]');
    if (!form || !this.ctx.repo.editarDatosPostulacion) return;
    const fecha = consulta<HTMLInputElement>('#ed-fechaNacimiento');
    const mostrarEdad = () => {
      const edad = edadTemporada(fecha.value);
      fecha.setCustomValidity(edad !== null && edad < EDAD_MIN_INGRESO ? `La edad mínima es ${EDAD_MIN_INGRESO} años durante 2027.` : '');
      consulta('[data-edad-edicion]').textContent = edad === null ? 'Indica una fecha válida.' : `Edad en 2027: ${edad} años${edad < EDAD_MIN_INGRESO ? ` (mínimo ${EDAD_MIN_INGRESO})` : ''}`;
    };
    fecha.addEventListener('input', mostrarEdad);
    mostrarEdad();
    const clave = `huracan-edicion-${this.p.id}`;
    try {
      const msg = sessionStorage.getItem(clave);
      if (msg) {
        sessionStorage.removeItem(clave);
        avisar(consulta('[data-aviso]'), msg.startsWith('Atención') ? 'error' : 'ok', msg);
      }
    } catch {
      /* sin almacenamiento */
    }
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      const fd = new FormData(form);
      const datos: Record<string, string> = {};
      for (const n of ['atletaNombre', 'atletaApellido', 'fechaNacimiento', 'sexo', 'comuna', 'contactoNombre', 'contactoParentesco', 'contactoTelefono', 'contactoCorreo']) datos[n] = String(fd.get(n) ?? '');
      const enviarCorreo = fd.has('enviarCorreo');
      const liberar = ocupar(consulta<HTMLButtonElement>('[data-editar-guardar]'), 'Guardando…');
      try {
        const r = await this.ctx.repo.editarDatosPostulacion!({ id: this.p.id, version: this.p.actualizado_en, accion: 'editar', datos, enviarCorreo });
        const mensaje = `${r.correoEnviado === false ? 'Atención: ' : ''}${r.guardado ? 'Datos guardados. ' : ''}${r.correoEnviado === true ? 'Correo enviado a la familia.' : r.correoEnviado === false ? 'No se pudo enviar el correo.' : ''}`;
        try {
          sessionStorage.setItem(clave, mensaje);
        } catch {
          window.alert(mensaje);
        }
        location.reload();
      } catch (err) {
        liberar();
        this.manejarError(err, consulta('[data-aviso]'), 'No se pudieron guardar los datos.');
      }
    });
  }

  private repintar(): void {
    this.pintarCabecera();
    this.pintarCobros();
    this.pintarPagos();
    this.pintarFicha();
    activarPistas(this.raiz);
  }

  private manejarError(e: unknown, aviso: HTMLElement, generico: string): void {
    if (e instanceof ErrorAdmin && e.tipo === 'conflicto') {
      avisar(aviso, 'error', 'Otra persona modificó esta atleta mientras la tenías abierta.');
      aviso.insertAdjacentHTML('beforeend', ' <button type="button" class="adm-btn adm-btn--chico" data-recargar>Recargar</button>');
      return;
    }
    avisar(aviso, 'error', e instanceof ErrorAdmin ? e.message : generico);
  }

  private conectar(): void {
    this.raiz.addEventListener('click', (e) => {
      const el = e.target as HTMLElement;
      const boton = el.closest<HTMLButtonElement>('button');
      if (!boton || boton.disabled) return;
      if (boton.dataset['fichaCanal']) return void this.entregarFicha(boton.dataset['fichaCanal'] as 'correo' | 'whatsapp' | 'enlace', boton);
      if (boton.dataset['anular']) return void this.anularPago(boton.dataset['anular'], boton);
      if (boton.hasAttribute('data-recargar')) return location.reload();
      if (boton.hasAttribute('data-editar-cobros')) return this.abrirEditorCobros();
      if (boton.hasAttribute('data-cancelar-pago')) {
        consulta<HTMLFormElement>('[data-form-pago]').hidden = true;
        return consulta<HTMLButtonElement>('[data-accion="pago"]').focus();
      }
      switch (boton.dataset['accion']) {
        case 'pago':
          return this.abrirFormPago();
        case 'editar': {
          const caja = consulta<HTMLDetailsElement>('[data-edicion-caja]');
          caja.open = true;
          caja.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
          return consulta<HTMLInputElement>('#ed-atletaNombre').focus();
        }
        case 'pdf':
          return void abrirFichaPdf(this.ctx.repo, this.p, boton, consulta('[data-aviso]'));
        case 'baja':
          return void this.cambiarBaja(true, boton);
        case 'reactivar':
          return void this.cambiarBaja(false, boton);
      }
    });
    this.raiz.addEventListener('change', (e) => {
      const el = e.target as HTMLElement;
      if (el.matches('[data-equipo]')) void this.cambiarEquipo(el as HTMLSelectElement);
    });
    this.raiz.addEventListener('submit', (e) => {
      const form = e.target as HTMLFormElement;
      if (form.matches('[data-form-pago]')) {
        e.preventDefault();
        void this.registrarPago();
      } else if (form.matches('[data-form-notas]')) {
        e.preventDefault();
        void this.guardarNota(form);
      }
    });
    this.conectarEdicion();
  }
}

void iniciar();
