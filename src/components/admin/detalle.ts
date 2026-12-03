import { arrancar, mostrarContenido, mostrarErrorGeneral, type Contexto } from '../../lib/admin/arranque.ts';
import { edadTemporada } from '../../lib/postulacion/formulario.ts';
import { EDAD_MIN_INGRESO } from '../../lib/postulacion/reglas.ts';
import { ErrorAdmin } from '../../lib/admin/errores.ts';
import { ESTADOS, estadoTrasConfirmarPago, ETIQUETA_ESTADO, planearGestion, transicionesDesde } from '../../lib/admin/estados.ts';
import { filtrosAParametros, filtrosDesdeParametros } from '../../lib/admin/filtros.ts';
import {
  enlaceWhatsappApoderado,
  esc,
  ETIQUETA_PARENTESCO,
  ETIQUETA_POSICION,
  ETIQUETA_PROGRAMA,
  ETIQUETA_PROMOCION_DECLARADA,
  ETIQUETA_TIPO_JORNADA,
  ETIQUETA_TIPO_POSTULACION,
  fechaHora,
  nombreAtleta,
  peso,
  telefonoLegible,
  textoJornada,
} from '../../lib/admin/formato.ts';
import type { Datos } from '../../lib/ficha/esquema.ts';
import { respuestasPorSeccion } from '../../lib/ficha/vista.ts';
import { hoyEnChile, opcionesHorarioEvaluacion } from '../../lib/postulacion/horario-evaluacion.ts';
import type { Postulante } from '../../lib/postulacion/reglas.ts';
import type { CambiosPostulacion, Estado, Ficha, JornadaAdmin, Pago, Postulacion } from '../../lib/admin/tipos.ts';
import { abrirFichaPdf } from './ficha-pdf-accion.ts';
import { activarPistas, avisar, CLAVE_FILTROS, consulta, enfocarAviso, insignia, ocupar } from './ui.ts';

interface FilaDesglose {
  equipo: string;
  programa: string;
  inscripcion: number;
  mensualidad: number;
  ropaPrimeraCuota: number;
  cinta: number;
  total: number;
  mensualidadEnEfectivo: boolean;
  promo: { nombre: string; mensualidad: number } | null;
}

function leerDesglose(d: unknown): FilaDesglose[] {
  if (!Array.isArray(d)) return [];
  return d.filter((f): f is FilaDesglose => typeof f === 'object' && f !== null && typeof (f as FilaDesglose).total === 'number');
}

/** Filtros de la lista que la persona tenía al abrir la ficha (normalizados). */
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

const dato = (titulo: string, valor: string) => `<div><dt>${esc(titulo)}</dt><dd>${valor}</dd></div>`;
/* Solo se enlaza una dirección https://; cualquier otra cosa (javascript:, data:, http:) se muestra como texto. */
function comprobante(url: string | null): string {
  if (!url) return '';
  if (/^https:\/\//i.test(url)) return `<a class="adm-tenue" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Ver comprobante<span class="solo-lectores"> (se abre en otra pestaña)</span></a>`;
  return '<span class="adm-tenue">Comprobante con una dirección no segura: no se enlaza.</span>';
}

const si = (v: boolean) => (v ? 'Sí' : 'No');

async function iniciar(): Promise<void> {
  const codigo = new URLSearchParams(location.search).get('codigo')?.trim() ?? '';
  try {
    const ctx = await arrancar();
    mostrarContenido();
    if (!codigo) return noEncontrada('Falta el código de la postulación en la dirección.');
    const p = await ctx.repo.obtenerPostulacion(codigo);
    if (!p) return noEncontrada(`No existe una postulación con el código «${codigo}». Revisa el código o vuelve a la lista.`);
    const [pagos, jornadas, ficha] = await Promise.all([ctx.repo.listarPagos(p.id), ctx.repo.listarJornadas(), ctx.repo.leerFicha(p.id).catch(() => null)]);
    new Detalle(ctx, p, pagos, jornadas, ficha).pintar();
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
  /** Se activa tras confirmar que se descartan los cambios, para no preguntar dos veces. */
  private saliendo = false;

  constructor(
    private ctx: Contexto,
    private p: Postulacion,
    private pagos: Pago[],
    private jornadas: JornadaAdmin[],
    private ficha: Ficha | null,
  ) {}

  private get jornada(): JornadaAdmin | undefined {
    return this.jornadas.find((j) => j.id === this.p.jornada_id);
  }

  private textoJornada(): string {
    const j = this.jornada;
    if (j) return textoJornada(j);
    if (this.p.jornada_id) return this.p.jornada_id;
    if (this.p.jornada_tipo === 'horario-equipo' && this.p.equipo_evaluacion) return `Horario habitual de ${this.p.equipo_evaluacion.replace('Huracán ', '')}`;
    if (this.p.jornada_tipo === 'horario-equipo' && !this.p.equipo_evaluacion) return 'Horario por confirmar con el coach';
    return ETIQUETA_TIPO_JORNADA[this.p.jornada_tipo];
  }

  pintar(): void {
    const { p } = this;
    const nombres = this.ctx.datos.habilidades;
    const desglose = leerDesglose(p.desglose);
    const jornadaTxt = this.jornada || p.jornada_id ? this.textoJornada() : null;
    const wa = enlaceWhatsappApoderado(p, jornadaTxt);
    const menor = p.contacto_parentesco !== 'propio';

    const habilidades =
      p.habilidades.length === 0
        ? '<span class="adm-tenue">Ninguna declarada</span>'
        : `<ul class="adm-lista-puntos">${p.habilidades.map((h) => `<li>${esc(nombres[h] ?? h)}</li>`).join('')}</ul>`;

    this.raiz.innerHTML = `
      <header class="adm-ficha-cabecera">
        <div>
          <p class="adm-codigo adm-codigo--grande">${esc(p.codigo)}</p>
          <h1 class="adm-titulo">${esc(nombreAtleta(p))}</h1>
          <p class="adm-tenue">Preinscrita el ${esc(fechaHora(p.creado_en))} · actualizada el <span data-actualizada>${esc(fechaHora(p.actualizado_en))}</span></p>
        </div>
        <div data-insignia>${insignia(p.estado)}</div>
        <nav class="adm-saltos" aria-label="Ir a una sección de la ficha">
          <a class="adm-btn adm-btn--chico" href="#d-gestion">Ir a gestión</a>
          <a class="adm-btn adm-btn--chico" href="#d-pagos">Ir a pagos</a>
          <a class="adm-btn adm-btn--chico" href="#d-evaluacion">Ir a evaluación</a>
          <a class="adm-btn adm-btn--chico" href="#d-ficha">Ir a ficha</a>
        </nav>
        <div class="adm-ficha-cabecera__acciones">
          <button type="button" class="adm-btn" data-ficha-pdf>Ver ficha en PDF</button>
        </div>
        <div class="adm-aviso" data-aviso-pdf role="status" aria-live="polite" hidden></div>
      </header>

      <div class="adm-ficha">
        <div class="adm-ficha__columna">
          <section class="adm-tarjeta" aria-labelledby="d-atleta">
            <h2 id="d-atleta" class="adm-h2">Atleta</h2>
            <dl class="adm-datos">
              ${dato('Edad en 2027', `${p.edad_2027} años`)}
              ${dato('Fecha de nacimiento', esc(p.fecha_nacimiento.split('-').reverse().join('-')))}
              ${dato('Sexo', p.sexo === 'dama' ? 'Dama' : p.sexo === 'varon' ? 'Varón' : 'Otro')}
              ${dato('Comuna', esc(p.comuna))}
              ${dato('Atleta antiguo de Huracán', si(p.es_antiguo))}
              ${dato('Experiencia', p.experiencia === 'con' ? 'Con experiencia (Prep)' : p.experiencia === 'basica' ? 'Experiencia muy básica (Novice)' : 'Sin experiencia (Novice)')}
              ${p.experiencia === 'con' ? dato('Club anterior', esc(p.club_anterior || 'No indicó')) : ''}
              ${p.experiencia === 'con' && p.anios_experiencia !== null ? dato('Años de experiencia', String(p.anios_experiencia)) : ''}
              ${p.posicion ? dato('Posición', esc(ETIQUETA_POSICION[p.posicion] ?? p.posicion)) : ''}
              ${dato('Tipo de postulación', esc(ETIQUETA_TIPO_POSTULACION[p.tipo_postulacion]))}
              ${p.modalidad_deseada ? dato('Modalidad elegida', esc(ETIQUETA_PROGRAMA[p.modalidad_deseada])) : ''}
              ${p.equipo_interes ? dato('Equipo de interés', esc(p.equipo_interes)) : ''}
              ${dato('Habilidades declaradas', habilidades)}
            </dl>
          </section>

          <section class="adm-tarjeta" aria-labelledby="d-contacto">
            <h2 id="d-contacto" class="adm-h2">${menor ? 'Apoderado' : 'Contacto'}</h2>
            <dl class="adm-datos">
              ${dato('Nombre', esc(p.contacto_nombre))}
              ${dato('Parentesco', esc(ETIQUETA_PARENTESCO[p.contacto_parentesco ?? ''] ?? p.contacto_parentesco ?? 'No indicado'))}
              ${dato('Teléfono', `<a href="tel:${esc(p.contacto_telefono)}">${esc(telefonoLegible(p.contacto_telefono))}</a>`)}
              ${dato('Correo', `<a href="mailto:${esc(p.contacto_correo)}">${esc(p.contacto_correo)}</a>`)}
            </dl>
            ${
              wa
                ? `<a class="adm-btn adm-btn--whatsapp" href="${esc(wa)}" target="_blank" rel="noopener noreferrer">Escribir por WhatsApp<span class="solo-lectores"> (se abre en otra pestaña)</span></a>`
                : '<p class="adm-tenue">El teléfono no tiene formato de celular chileno: no se puede abrir WhatsApp.</p>'
            }
          </section>

          ${this.ctx.repo.editarDatosPostulacion && this.ctx.admin.rol !== 'coach' ? this.htmlEdicion() : ''}
          <section class="adm-tarjeta" aria-labelledby="d-sugerencia">
            <h2 id="d-sugerencia" class="adm-h2">Sugerencia del sistema</h2>
            <dl class="adm-datos">
              ${dato('Programa sugerido', p.programa_sugerido ? esc(ETIQUETA_PROGRAMA[p.programa_sugerido]) : '<span class="adm-tenue">Sin programa</span>')}
              ${dato('Equipos sugeridos', p.equipos_sugeridos.length === 0 ? '<span class="adm-tenue">Ninguno: el coach define</span>' : `<ul class="adm-etiquetas" role="list">${p.equipos_sugeridos.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`)}
              ${dato('Evaluación', esc(this.textoJornada()))}
              ${dato('Promociones declaradas', p.promociones_declaradas.length === 0 ? '<span class="adm-tenue">Ninguna</span>' : esc(p.promociones_declaradas.map((x) => ETIQUETA_PROMOCION_DECLARADA[x] ?? x).join(', ')))}
            </dl>
            <h3 class="adm-h3">Monto estimado de ingreso: ${esc(peso(p.monto_estimado))}</h3>
            ${
              desglose.length === 0
                ? '<p class="adm-tenue">Esta postulación no tiene desglose guardado.</p>'
                : `<div class="adm-tabla-contenedor" tabindex="0" role="region" aria-label="Desglose del monto por equipo"><table class="adm-tabla adm-tabla--compacta">
                <thead><tr><th scope="col">Equipo</th><th scope="col">Inscripción</th><th scope="col">Mensualidad</th><th scope="col">Ropa (1.ª cuota)</th><th scope="col">Cinta</th><th scope="col">Total</th></tr></thead>
                <tbody>${desglose
                  .map(
                    (f) => `<tr><th scope="row">${esc(f.equipo)}${f.promo ? `<span class="adm-tenue">Posible promoción «${esc(f.promo.nombre)}»: mensualidad ${esc(peso(f.promo.mensualidad))} (la valida el coach)</span>` : ''}</th>
                    <td>${esc(peso(f.inscripcion))}</td><td>${esc(peso(f.mensualidad))}${f.mensualidadEnEfectivo ? '<span class="adm-tenue">en efectivo, no suma al total</span>' : ''}</td><td>${esc(peso(f.ropaPrimeraCuota))}</td><td>${esc(peso(f.cinta))}</td><td><strong>${esc(peso(f.total))}</strong></td></tr>`,
                  )
                  .join('')}</tbody></table></div>
                <p class="adm-nota">El monto estimado se muestra sin descuentos. Las promociones las valida el coach.</p>`
            }
          </section>
        </div>

        <div class="adm-ficha__columna">
          <section class="adm-tarjeta" aria-labelledby="d-evaluacion">
            <h2 id="d-evaluacion" class="adm-h2">Confirmar pago y enviar evaluación</h2>
            <div data-evaluacion></div>
          </section>

          <section class="adm-tarjeta" aria-labelledby="d-gestion">
            <h2 id="d-gestion" class="adm-h2">Gestión del coach</h2>
            <form data-gestion novalidate>
              <div class="adm-campo">
                <label for="g-estado">Estado</label>
                <select id="g-estado" name="estado" aria-describedby="g-estado-ayuda"></select>
                <p class="adm-ayuda" id="g-estado-ayuda"></p>
              </div>
              <div class="adm-campo">
                <label for="g-equipo">Equipo asignado</label>
                <select id="g-equipo" name="equipo"></select>
                <p class="adm-ayuda">La condición de titular o reserva se registrará más adelante.</p>
              </div>
              <div class="adm-campo">
                <label for="g-promo">Promoción validada</label>
                <select id="g-promo" name="promocion"></select>
              </div>
              <div class="adm-campo">
                <label for="g-notas">Notas del coach</label>
                <textarea id="g-notas" name="notas" rows="5" maxlength="2000"></textarea>
              </div>
              <p class="adm-sucio" data-sucio hidden>Hay cambios sin guardar.</p>
              <div class="adm-aviso" data-aviso-gestion role="status" aria-live="polite" hidden></div>
              <button type="submit" class="adm-btn adm-btn--primario" data-guardar>Guardar cambios</button>
            </form>
          </section>

          <section class="adm-tarjeta" aria-labelledby="d-pagos">
            <h2 id="d-pagos" class="adm-h2">Pagos</h2>
            <div data-pagos></div>
            <details class="adm-detalles"><summary>Registrar otro pago o un pago en efectivo</summary>
            <form data-pago-nuevo class="adm-pago-nuevo" novalidate>
              <h3 class="adm-h3">Registrar un pago</h3>
              <div class="adm-campo">
                <label for="n-concepto">Concepto</label>
                <input id="n-concepto" name="concepto" list="n-conceptos" maxlength="120" required />
                <datalist id="n-conceptos">
                  <option value="Inscripción, ropa y primera mensualidad"></option>
                  <option value="Inscripción"></option>
                  <option value="Mensualidad"></option>
                  <option value="Ropa de entrenamiento (segunda cuota)"></option>
                </datalist>
              </div>
              <div class="adm-campo">
                <label for="n-monto">Monto en pesos</label>
                <input id="n-monto" name="monto" type="number" min="1" step="1" inputmode="numeric" required />
              </div>
              <div class="adm-aviso" data-aviso-pago role="status" aria-live="polite" hidden></div>
              <button type="submit" class="adm-btn" data-registrar>Registrar pago</button>
            </form>
            </details>
          </section>
          <section class="adm-tarjeta" aria-labelledby="d-ficha">
            <h2 id="d-ficha" class="adm-h2">Ficha de inscripción</h2>
            <div data-ficha></div>
          </section>
          ${this.ctx.admin.rol === 'coach' ? '' : this.htmlEliminar()}
        </div>
      </div>`;

    this.pintarGestion();
    this.pintarPagos();
    this.pintarEvaluacion();
    this.pintarFicha();
    this.conectar();
    activarPistas(this.raiz);
  }


  /* ── Ficha de inscripción: envío del enlace y respuestas de la familia ── */

  private pintarFicha(): void {
    const cont = consulta<HTMLElement>('[data-ficha]');
    const { p, ficha } = this;
    const cancelada = p.estado === 'cancelada';
    const canal = { correo: 'por correo', whatsapp: 'por WhatsApp', enlace: 'copiando el enlace' } as const;
    let estadoTxt = 'Segunda etapa sin enviar: la familia todavía no tiene el enlace.';
    if (ficha?.completada_en) estadoTxt = `Ficha completa (segunda etapa enviada) el ${fechaHora(ficha.completada_en)}.`;
    else if (ficha && Object.keys(ficha.datos).length > 0) estadoTxt = `Segunda etapa en borrador: la familia la guardó el ${fechaHora(ficha.actualizado_en)} y no la ha enviado.`;
    else if (ficha?.enlace_enviado_en) estadoTxt = `Segunda etapa pendiente. Enlace enviado ${ficha.enlace_enviado_canal ? canal[ficha.enlace_enviado_canal] : ''} el ${fechaHora(ficha.enlace_enviado_en)}. La familia todavía no guarda ni envía respuestas.`;
    const aviso = ficha?.enlace_enviado_en && (ficha.completada_en || Object.keys(ficha.datos).length > 0) ? `<p class="adm-nota">Enlace enviado ${ficha.enlace_enviado_canal ? canal[ficha.enlace_enviado_canal] : ''} el ${esc(fechaHora(ficha.enlace_enviado_en))}.</p>` : '';
    cont.innerHTML = `
      <p class="adm-tenue">Es una sola ficha en dos etapas. Primera etapa: la preinscripción (ya registrada arriba). Segunda etapa: la familia completa el resto con un enlace (salud, contacto de emergencia, tallas, autorizaciones). El correo de evaluación ya incluye el enlace; aquí puedes reenviarlo o enviarlo por otro canal.</p>
      <p class="adm-nota">Primera etapa: completa el ${esc(fechaHora(p.creado_en))}.</p>
      <p><strong>${esc(estadoTxt)}</strong></p>
      ${aviso}
      ${cancelada ? '<p class="adm-alerta">La postulación está cancelada: no se envía la ficha.</p>' : ''}
      <div class="adm-acciones">
        <button type="button" class="adm-btn adm-btn--primario" data-ficha-canal="correo" ${cancelada ? 'disabled' : ''}>Enviar por correo</button>
        <button type="button" class="adm-btn adm-btn--whatsapp" data-ficha-canal="whatsapp" ${cancelada ? 'disabled' : ''}>Enviar por WhatsApp</button>
        <button type="button" class="adm-btn" data-ficha-canal="enlace" ${cancelada ? 'disabled' : ''}>Copiar enlace</button>
      </div>
      <div class="adm-aviso" data-aviso-ficha role="status" aria-live="polite" hidden></div>
      ${ficha && Object.keys(ficha.datos).length > 0 ? this.htmlRespuestas(ficha) : ''}`;
  }

  private htmlRespuestas(ficha: Ficha): string {
    const secciones = respuestasPorSeccion(ficha.datos as Datos, this.p.fecha_nacimiento)
      .map((s) => `<h3 class="adm-h3">${esc(s.titulo)}</h3><dl class="adm-datos">${s.filas.map((f) => dato(esc(f.etiqueta), esc(f.texto))).join('')}</dl>`)
      .join('');
    return `<details class="adm-detalles"><summary>Ver las respuestas de la familia${ficha.completada_en ? '' : ' (borrador)'}</summary>${secciones}</details>`;
  }

  private async entregarFicha(canal: 'correo' | 'whatsapp' | 'enlace', boton: HTMLButtonElement): Promise<void> {
    const aviso = consulta<HTMLElement>('[data-aviso-ficha]');
    if (canal === 'correo' && !window.confirm(`Se enviará a ${this.p.contacto_correo} un correo con el enlace de la ficha. ¿Continuar?`)) return;
    const digitos = this.p.contacto_telefono.replace(/\D/g, '');
    if (canal === 'whatsapp' && !/^569\d{8}$/.test(digitos)) return avisar(aviso, 'error', 'El teléfono no tiene formato de celular chileno: no se puede abrir WhatsApp. Envía el enlace por correo.');
    /* WhatsApp se abre antes de esperar al servidor: así el navegador no bloquea la ventana. */
    const ventana = canal === 'whatsapp' ? window.open('about:blank', '_blank') : null;
    const liberar = ocupar(boton, 'Un momento…');
    try {
      const r = await this.ctx.repo.entregarFicha(this.p.id, canal);
      this.ficha = (await this.ctx.repo.leerFicha(this.p.id).catch(() => null)) ?? this.ficha;
      this.pintarFicha();
      const nuevoAviso = consulta<HTMLElement>('[data-aviso-ficha]');
      if (canal === 'whatsapp') {
        const texto = `Hola ${this.p.contacto_nombre}, te escribimos del club Huracán All Stars. Completa la ficha de inscripción de ${nombreAtleta(this.p)} aquí: ${r.enlace}`;
        const destino = `https://wa.me/${digitos}?text=${encodeURIComponent(texto)}`;
        if (ventana) ventana.location.href = destino;
        avisar(nuevoAviso, 'ok', 'Se abrió WhatsApp con el mensaje y el enlace. Envíalo desde allí.');
      } else if (canal === 'enlace') {
        try {
          await navigator.clipboard.writeText(r.enlace);
          avisar(nuevoAviso, 'ok', 'Enlace copiado. Pégalo donde quieras enviarlo.');
        } catch {
          avisar(nuevoAviso, 'info', `No se pudo copiar automáticamente. Copia este enlace: ${r.enlace}`);
        }
      } else {
        avisar(nuevoAviso, 'ok', `Correo enviado a ${this.p.contacto_correo}.`);
      }
    } catch (e) {
      ventana?.close();
      avisar(consulta<HTMLElement>('[data-aviso-ficha]'), 'error', e instanceof ErrorAdmin ? e.message : 'No se pudo entregar la ficha.');
    } finally {
      liberar();
    }
  }

  /* ── Confirmar pago y enviar la evaluación (un solo paso) ───── */

  private postulante(): Postulante {
    const { p } = this;
    return {
      edad: p.edad_2027,
      genero: p.sexo,
      experiencia: p.experiencia,
      ...(p.modalidad_deseada ? { modalidad: p.modalidad_deseada as NonNullable<Postulante['modalidad']> } : {}),
      habilidades: p.habilidades,
      esAntiguo: p.es_antiguo,
    };
  }

  private opcionesHorario(equipo: string) {
    return opcionesHorarioEvaluacion({
      equipo,
      equipos: this.ctx.datos.equipos,
      horarios: this.ctx.datos.horarios,
      jornadas: this.jornadas,
      postulante: this.postulante(),
      hoy: hoyEnChile(),
    });
  }

  private pintarEvaluacion(): void {
    const cont = consulta<HTMLElement>('[data-evaluacion]');
    const { p } = this;
    /* Se conservan las elecciones de quien está trabajando cuando el panel se vuelve a pintar. */
    const previo = {
      equipo: cont.querySelector<HTMLSelectElement>('#c-equipo')?.value,
      horario: cont.querySelector<HTMLSelectElement>('#c-horario')?.value,
      concepto: cont.querySelector<HTMLInputElement>('#c-concepto')?.value,
      monto: cont.querySelector<HTMLInputElement>('#c-monto')?.value,
    };
    const equipos = this.ctx.datos.equipos;
    const equipo = previo.equipo ?? p.equipo_asignado ?? p.equipos_sugeridos[0] ?? '';
    const sugeridos = equipos.filter((e) => p.equipos_sugeridos.includes(e.nombre));
    const otros = equipos.filter((e) => !p.equipos_sugeridos.includes(e.nombre));
    const opcion = (n: string) => `<option value="${esc(n)}"${n === equipo ? ' selected' : ''}>${esc(n)}</option>`;

    const confirmados = this.pagos.filter((x) => x.confirmado_en);
    const sinConfirmar = this.pagos.filter((x) => !x.confirmado_en);
    const sumaConfirmada = confirmados.reduce((t, x) => t + x.monto, 0);
    const pagoHtml =
      confirmados.length > 0
        ? `<p class="adm-nota">Pago confirmado: ${esc(peso(sumaConfirmada))} de ${esc(peso(p.monto_estimado))} estimados.</p>`
        : sinConfirmar.length > 0
          ? `<p class="adm-nota">Al continuar se confirmará el pago ya registrado: ${esc(sinConfirmar.map((x) => `${x.concepto} (${peso(x.monto)})`).join('; '))}.</p>`
          : `<div class="adm-campo">
              <label for="c-concepto">Concepto del pago</label>
              <input id="c-concepto" name="concepto" maxlength="120" required value="${esc(previo.concepto ?? 'Inscripción, ropa y primera mensualidad')}" />
            </div>
            <div class="adm-campo">
              <label for="c-monto">Monto recibido, en pesos</label>
              <input id="c-monto" name="monto" type="number" min="1" step="1" inputmode="numeric" required value="${esc(previo.monto ?? String(Math.max(p.monto_estimado, 0) || ''))}" aria-describedby="c-monto-ayuda" />
              <p class="adm-ayuda" id="c-monto-ayuda">Se propone el monto estimado de la preinscripción. Corrígelo si la familia transfirió otro valor.</p>
            </div>`;

    const { origen, opciones } = equipo ? this.opcionesHorario(equipo) : { origen: 'ninguno' as const, opciones: [] };
    const horarioHtml =
      opciones.length === 0
        ? '<p class="adm-alerta">Este equipo no tiene horario definido en el contenido oficial: coordina el día y la hora por WhatsApp.</p>'
        : `<div class="adm-campo">
            <label for="c-horario">Horario de la evaluación</label>
            <select id="c-horario" name="horario" aria-describedby="c-horario-ayuda">${opciones
              .map((o) => `<option value="${esc(o.jornadaId ?? '')}"${previo.horario === (o.jornadaId ?? '') ? ' selected' : ''}>${esc(o.texto)}</option>`)
              .join('')}</select>
            <p class="adm-ayuda" id="c-horario-ayuda">${
              origen === 'jornadas'
                ? 'Son las prácticas generales de evaluación abiertas para este atleta. Desde la semana siguiente la evaluación será en el horario habitual del equipo.'
                : 'Ya no quedan jornadas generales vigentes: la evaluación es en el horario habitual del equipo.'
            }</p>
          </div>`;

    const enviada = p.evaluacion_enviada_en
      ? `<p class="adm-alerta">Correo enviado el ${esc(fechaHora(p.evaluacion_enviada_en))} a ${esc(p.contacto_correo)}: ${esc(p.evaluacion_horario ?? '')}.</p>`
      : '';
    const cancelada = p.estado === 'cancelada';
    cont.innerHTML = `
      <p class="adm-tenue">Un solo paso: confirma el equipo (por lo general, el que sugiere el sistema), registra el pago y la familia recibe por correo el equipo, el horario y el enlace para completar la ficha.</p>
      ${enviada}
      ${cancelada ? '<p class="adm-alerta">La postulación está cancelada: no se envía el horario.</p>' : ''}
      <form data-evaluacion-form novalidate>
        <div class="adm-campo">
          <label for="c-equipo">Equipo</label>
          <select id="c-equipo" name="equipo">
            <option value=""${equipo ? '' : ' selected'}>Selecciona un equipo</option>
            ${sugeridos.length ? `<optgroup label="Sugeridos por el sistema">${sugeridos.map((e) => opcion(e.nombre)).join('')}</optgroup>` : ''}
            <optgroup label="${sugeridos.length ? 'Otros equipos' : 'Equipos'}">${otros.map((e) => opcion(e.nombre)).join('')}</optgroup>
          </select>
        </div>
        ${horarioHtml}
        ${pagoHtml}
        <div class="adm-aviso" data-aviso-evaluacion role="status" aria-live="polite" hidden></div>
        <button type="submit" class="adm-btn adm-btn--primario" data-enviar-evaluacion ${cancelada || opciones.length === 0 || !equipo ? 'disabled' : ''}>${
          p.evaluacion_enviada_en ? 'Reenviar correo' : confirmados.length > 0 ? 'Asignar equipo y enviar correo' : 'Confirmar pago y enviar correo'
        }</button>
      </form>`;
  }

  private async enviarEvaluacion(): Promise<void> {
    const aviso = consulta<HTMLElement>('[data-aviso-evaluacion]');
    const equipo = consulta<HTMLSelectElement>('#c-equipo').value;
    if (!equipo) return avisar(aviso, 'error', 'Selecciona el equipo.');
    const horarioSel = this.raiz.querySelector<HTMLSelectElement>('#c-horario');
    if (!horarioSel) return avisar(aviso, 'error', 'Este equipo no tiene horario definido: coordina el día y la hora por WhatsApp.');
    const jornadaId = horarioSel.value || null;
    const textoHorario = horarioSel.selectedOptions[0]?.textContent ?? '';

    const confirmados = this.pagos.filter((x) => x.confirmado_en);
    const sinConfirmar = this.pagos.filter((x) => !x.confirmado_en);
    let nuevoPago: { concepto: string; monto: number } | null = null;
    if (confirmados.length === 0 && sinConfirmar.length === 0) {
      const concepto = consulta<HTMLInputElement>('#c-concepto').value.trim();
      const montoTxt = consulta<HTMLInputElement>('#c-monto').value.trim();
      const monto = Number(montoTxt);
      if (!concepto) return avisar(aviso, 'error', 'Escribe el concepto del pago.');
      if (montoTxt === '' || !Number.isInteger(monto) || monto < 1) return avisar(aviso, 'error', 'El monto debe ser un número entero de pesos mayor que cero, sin puntos ni signos.');
      nuevoPago = { concepto, monto };
    }

    const accionPago = confirmados.length > 0 ? '' : nuevoPago ? `se registrará y confirmará un pago de ${peso(nuevoPago.monto)}, ` : 'se confirmará el pago registrado, ';
    if (!window.confirm(`Al continuar ${accionPago}el equipo será ${equipo} y se enviará un correo a ${this.p.contacto_correo} con el horario «${textoHorario}» y el enlace de la ficha. ¿Continuar?`)) return;

    const liberar = ocupar(consulta<HTMLButtonElement>('[data-enviar-evaluacion]'), 'Procesando…');
    const hecho: string[] = [];
    try {
      if (confirmados.length === 0) {
        if (nuevoPago) this.pagos.push(await this.ctx.repo.crearPago(this.p.id, nuevoPago.concepto, nuevoPago.monto));
        for (const pago of this.pagos.filter((x) => !x.confirmado_en)) {
          const i = this.pagos.findIndex((x) => x.id === pago.id);
          this.pagos[i] = await this.ctx.repo.confirmarPago(pago.id, this.ctx.usuario.id);
        }
        hecho.push('pago confirmado');
      }
      const cambios: CambiosPostulacion = {};
      if (equipo !== this.p.equipo_asignado) cambios.equipo_asignado = equipo;
      const siguiente = estadoTrasConfirmarPago(this.p.estado);
      if (siguiente) cambios.estado = siguiente;
      const { notas, promo } = this.valoresForm();
      if (promo !== this.p.promocion_validada) cambios.promocion_validada = promo;
      if (notas !== (this.p.notas_coach || null)) cambios.notas_coach = notas;
      if (Object.keys(cambios).length > 0) {
        this.p = await this.ctx.repo.actualizarPostulacion(this.p.id, cambios, this.p.actualizado_en);
        hecho.push('equipo asignado');
      }
      await this.ctx.repo.enviarCorreoEvaluacion(this.p.id, jornadaId);
      await this.refrescar();
      avisar(consulta<HTMLElement>('[data-aviso-evaluacion]'), 'ok', `Listo: ${hecho.length ? hecho.join(', ') + ' y ' : ''}correo enviado a ${this.p.contacto_correo}.`);
    } catch (e) {
      await this.refrescar().catch(() => undefined);
      const razon = e instanceof ErrorAdmin ? e.message : 'No se pudo completar el envío.';
      const previo = hecho.length ? ` Ya quedó hecho: ${hecho.join(', ')}.` : '';
      avisar(consulta<HTMLElement>('[data-aviso-evaluacion]'), 'error', `${razon}${previo}`);
    } finally {
      liberar();
    }
  }

  /** Vuelve a leer la postulación y sus pagos, sin perder lo que se escribió en las notas o la promoción. */
  private async refrescar(): Promise<void> {
    const { notas, promo } = this.valoresForm();
    const sucioAntes = notas !== (this.p.notas_coach || null) || promo !== this.p.promocion_validada;
    const [fresca, pagos] = await Promise.all([this.ctx.repo.obtenerPostulacion(this.p.codigo), this.ctx.repo.listarPagos(this.p.id)]);
    if (fresca) this.p = fresca;
    this.pagos = pagos;
    this.pintarGestion();
    if (sucioAntes) {
      consulta<HTMLTextAreaElement>('#g-notas').value = notas ?? '';
      consulta<HTMLSelectElement>('#g-promo').value = promo ?? '';
      this.actualizarSucio();
    }
    this.pintarPagos();
  }

  private htmlEdicion(): string {
    const p = this.p;
    const campo = (nombre: string, titulo: string, valor: string, tipo = 'text') => '<div class="adm-campo"><label for="ed-' + nombre + '">' + esc(titulo) + '</label><input required id="ed-' + nombre + '" name="' + nombre + '" type="' + tipo + '" value="' + esc(valor) + '" /></div>';
    const select = (nombre: string, titulo: string, actual: string, opciones: [string, string][]) => '<div class="adm-campo"><label for="ed-' + nombre + '">' + esc(titulo) + '</label><select required id="ed-' + nombre + '" name="' + nombre + '">' + opciones.map(([v,t]) => '<option value="' + esc(v) + '"' + (actual === v ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></div>';
    return '<section class="adm-tarjeta"><h2 class="adm-h2">Editar datos de preinscripción</h2><p class="adm-tenue">Conserva el código, el estado y los pagos. Si cambia la edad o el sexo se revisan equipos, montos y evaluación.</p>' +
      '<details><summary>Editar atleta y apoderado</summary><form data-edicion>' +
      campo('atletaNombre', 'Nombre del atleta', p.atleta_nombre) + campo('atletaApellido', 'Apellido del atleta', p.atleta_apellido) +
      campo('fechaNacimiento', 'Fecha de nacimiento', p.fecha_nacimiento, 'date') + '<p class="adm-ayuda" data-edad-edicion></p>' +
      select('sexo', 'Sexo', p.sexo, [['dama','Dama'],['varon','Varón'],['otro','Otro']]) + campo('comuna', 'Comuna', p.comuna) +
      campo('contactoNombre', 'Nombre del contacto', p.contacto_nombre) +
      select('contactoParentesco', 'Parentesco', p.contacto_parentesco ?? '', [['','Selecciona'],['madre','Madre'],['padre','Padre'],['tutor','Tutor/a'],['otro','Otro'],['propio','Contacto propio']]) +
      campo('contactoTelefono', 'Teléfono', p.contacto_telefono, 'tel') + campo('contactoCorreo', 'Correo electrónico', p.contacto_correo, 'email') +
      '<label><input type="checkbox" name="enviarCorreo" ' + (p.estado === 'cancelada' ? 'disabled' : 'checked') + ' /> Enviar correo actualizado al contacto</label><p class="adm-ayuda">La jornada incompatible queda pendiente de coordinación. El correo reemplaza al anterior.</p><button type="submit" class="adm-btn adm-btn--primario" data-editar-guardar>Guardar cambios</button></form></details>' +
      '<button type="button" class="adm-btn" data-reenviar-correo ' + (p.estado === 'cancelada' ? 'disabled' : '') + '>Reenviar correo de confirmación</button><div class="adm-aviso" data-aviso-edicion role="status" aria-live="polite" hidden></div></section>';
  }

  private conectarEdicion(): void {
    const form = document.querySelector<HTMLFormElement>('[data-edicion]');
    if (!form || !this.ctx.repo.editarDatosPostulacion) return;
    const aviso = consulta<HTMLElement>('[data-aviso-edicion]');
    const fecha = consulta<HTMLInputElement>('#ed-fechaNacimiento');
    const mostrarEdad = () => {
      const edad = edadTemporada(fecha.value);
      fecha.setCustomValidity(edad !== null && edad < EDAD_MIN_INGRESO ? 'La edad mínima es 4 años durante 2027.' : '');
      consulta('[data-edad-edicion]').textContent = edad === null ? 'Indica una fecha válida.' : 'Edad en 2027: ' + edad + ' años' + (edad < EDAD_MIN_INGRESO ? ' (mínimo 4)' : '');
    };
    fecha.addEventListener('input', mostrarEdad);
    mostrarEdad();
    const clave = 'huracan-edicion-' + this.p.id;
    try {
      const msg = sessionStorage.getItem(clave);
      if (msg) { sessionStorage.removeItem(clave); avisar(aviso, msg.startsWith('Atención') ? 'error' : 'ok', msg); }
    } catch { /* sin almacenamiento */ }
    const ejecutar = async (accion: 'editar' | 'reenviar', boton: HTMLButtonElement, datos?: Record<string,string>, enviarCorreo = false) => {
      if (this.esSucio()) return avisar(aviso, 'error', 'Guarda primero los cambios de Gestión del coach.');
      const destino = datos?.['contactoCorreo'] ?? this.p.contacto_correo;
      if ((accion === 'reenviar' || enviarCorreo) && !window.confirm('¿Confirmas el envío del correo a ' + destino + '?')) return;
      const guardar = consulta<HTMLButtonElement>('[data-editar-guardar]');
      const reenviar = consulta<HTMLButtonElement>('[data-reenviar-correo]');
      const liberar = ocupar(boton, 'Procesando…');
      guardar.disabled = true; reenviar.disabled = true;
      try {
        const r = await this.ctx.repo.editarDatosPostulacion!({ id: this.p.id, version: this.p.actualizado_en, accion, ...(datos ? { datos } : {}), enviarCorreo });
        const mensaje = (r.correoEnviado === false ? 'Atención: ' : '') + (r.guardado ? 'Datos guardados. ' : '') + (r.correoEnviado === true ? 'Correo aceptado por Resend.' : r.correoEnviado === false ? 'No se pudo enviar el correo. Puedes reenviarlo sin volver a guardar.' : '') + (r.jornadaPendiente ? ' Evaluación pendiente de coordinación.' : '');
        if (r.guardado) {
          try { sessionStorage.setItem(clave, mensaje); } catch { window.alert(mensaje); }
          this.saliendo = true; location.reload();
        } else avisar(aviso, r.correoEnviado === false ? 'error' : 'ok', mensaje);
      } catch (e) {
        if (e instanceof ErrorAdmin && e.tipo === 'conflicto') this.avisarConflicto(aviso, e.message);
        else avisar(aviso, 'error', e instanceof ErrorAdmin ? e.message : 'No se pudo completar la operación. Recarga la ficha antes de reintentar.');
      } finally { liberar(); guardar.disabled = false; reenviar.disabled = this.p.estado === 'cancelada'; }
    };
    form.addEventListener('submit', e => {
      e.preventDefault();
      const fd = new FormData(form);
      const datos: Record<string,string> = {};
      for (const nombre of ['atletaNombre','atletaApellido','fechaNacimiento','sexo','comuna','contactoNombre','contactoParentesco','contactoTelefono','contactoCorreo']) datos[nombre] = String(fd.get(nombre) ?? '');
      void ejecutar('editar', consulta<HTMLButtonElement>('[data-editar-guardar]'), datos, fd.has('enviarCorreo'));
    });
    consulta<HTMLButtonElement>('[data-reenviar-correo]').addEventListener('click', e => void ejecutar('reenviar', e.currentTarget as HTMLButtonElement));
  }

  /* ── Eliminar (solo jefatura; RLS lo vuelve a exigir) ────────── */

  private htmlEliminar(): string {
    return `<section class="adm-tarjeta adm-peligro" aria-labelledby="d-eliminar">
            <h2 id="d-eliminar" class="adm-h2">Eliminar inscripción</h2>
            <p class="adm-tenue">Borra la inscripción y sus pagos de forma definitiva. Úsalo solo para pruebas o duplicados: no se puede deshacer.</p>
            <button type="button" class="adm-btn adm-btn--peligro" data-eliminar-abrir>Eliminar esta inscripción</button>
            <div class="adm-aviso" data-aviso-eliminar role="alert" hidden></div>
          </section>`;
  }

  private conectarEliminar(): void {
    const abrir = document.querySelector<HTMLButtonElement>('[data-eliminar-abrir]');
    if (!abrir) return;
    const aviso = consulta<HTMLElement>('[data-aviso-eliminar]');
    abrir.addEventListener('click', async () => {
      if (!window.confirm(`¿Eliminar definitivamente la inscripción ${this.p.codigo} de ${nombreAtleta(this.p)} y sus pagos? No se puede deshacer.`)) return;
      const liberar = ocupar(abrir, 'Eliminando…');
      try {
        await this.ctx.repo.eliminarPostulacion(this.p.id);
        this.saliendo = true;
        location.replace(`/admin/postulaciones${leerFiltrosGuardados()}`);
      } catch (err) {
        liberar();
        avisar(aviso, 'error', err instanceof ErrorAdmin ? err.message : 'No se pudo eliminar la inscripción.');
      }
    });
  }

  /* ── Gestión ──────────────────────────────────────────────── */

  /** Repinta solo el estado (select, ayuda, insignia y fecha), conservando lo que la persona haya elegido y no guardado. */
  private pintarEstado(previo?: { estadoAnterior: Estado; elegido: string }): void {
    const { p } = this;
    const estados: Estado[] = [p.estado, ...transicionesDesde(p.estado)];
    const orden = (e: Estado) => ESTADOS.indexOf(e);
    estados.sort((a, b) => orden(a) - orden(b));
    const select = consulta<HTMLSelectElement>('#g-estado');
    select.innerHTML = estados
      .map((e) => `<option value="${e}"${e === p.estado ? ' selected' : ''}>${esc(ETIQUETA_ESTADO[e])}${e === p.estado ? ' (actual)' : ''}</option>`)
      .join('');
    /* Si la persona había elegido otro estado distinto del que tenía la ficha, se respeta cuando sigue siendo válido. */
    if (previo && previo.elegido !== previo.estadoAnterior && estados.includes(previo.elegido as Estado)) select.value = previo.elegido;
    consulta('#g-estado-ayuda').textContent =
      p.estado === 'cancelada'
        ? 'Una postulación cancelada solo se puede reactivar como preinscrita. Revisa que la jornada tenga cupo.'
        : p.estado === 'preinscrita' || p.estado === 'pago_informado'
          ? 'Pago informado: la familia avisó que pagó, sin verificar. Pago confirmado: tú verificaste el pago; al elegirlo y guardar, el sistema registra el pago, asigna el equipo y envía el correo con el horario y la ficha.'
        : p.jornada_id
          ? 'Cancelar libera el cupo de la jornada de evaluación.'
          : 'Solo se muestran los estados a los que se puede pasar desde el actual.';
    consulta('[data-insignia]').innerHTML = insignia(p.estado);
    consulta('[data-actualizada]').textContent = fechaHora(p.actualizado_en);
  }

  private pintarGestion(): void {
    const { p } = this;
    this.pintarEstado();

    const equipos = this.ctx.datos.equipos;
    const sugeridos = equipos.filter((e) => p.equipos_sugeridos.includes(e.nombre));
    const otros = equipos.filter((e) => !p.equipos_sugeridos.includes(e.nombre));
    const opcion = (n: string) => `<option value="${esc(n)}"${p.equipo_asignado === n ? ' selected' : ''}>${esc(n)}</option>`;
    const huerfano = p.equipo_asignado && !equipos.some((e) => e.nombre === p.equipo_asignado) ? opcion(p.equipo_asignado) : '';
    consulta('#g-equipo').innerHTML = `<option value="">Sin asignar</option>${huerfano}
      ${sugeridos.length ? `<optgroup label="Sugeridos por el sistema">${sugeridos.map((e) => opcion(e.nombre)).join('')}</optgroup>` : ''}
      <optgroup label="${sugeridos.length ? 'Otros equipos' : 'Equipos'}">${otros.map((e) => opcion(e.nombre)).join('')}</optgroup>`;

    const promos = this.ctx.datos.promociones;
    const actual = p.promocion_validada ?? '';
    const lista = actual && !promos.includes(actual) ? [actual, ...promos] : promos;
    consulta('#g-promo').innerHTML = `<option value="">Ninguna</option>${lista.map((n) => `<option value="${esc(n)}"${n === actual ? ' selected' : ''}>${esc(n)}</option>`).join('')}`;

    consulta<HTMLTextAreaElement>('#g-notas').value = p.notas_coach ?? '';
    this.actualizarSucio();
  }

  /* ── Cambios sin guardar ──────────────────────────────────── */

  private valoresForm() {
    return {
      estado: consulta<HTMLSelectElement>('#g-estado').value as Estado,
      equipo: consulta<HTMLSelectElement>('#g-equipo').value || null,
      promo: consulta<HTMLSelectElement>('#g-promo').value || null,
      notas: consulta<HTMLTextAreaElement>('#g-notas').value.trim() || null,
    };
  }

  private esSucio(): boolean {
    const v = this.valoresForm();
    const { p } = this;
    return v.estado !== p.estado || v.equipo !== p.equipo_asignado || v.promo !== p.promocion_validada || v.notas !== (p.notas_coach || null);
  }

  private actualizarSucio(): void {
    const sucio = this.esSucio();
    consulta<HTMLElement>('[data-sucio]').hidden = !sucio;
    consulta('[data-gestion]').classList.toggle('adm-form--sucio', sucio);
  }

  private avisarConflicto(aviso: HTMLElement, mensaje: string): void {
    avisar(aviso, 'error', mensaje);
    const recargar = document.createElement('button');
    recargar.type = 'button';
    recargar.className = 'adm-btn adm-btn--chico';
    recargar.textContent = 'Recargar la ficha';
    recargar.addEventListener('click', () => location.reload());
    aviso.append(' ', recargar);
  }

  private async guardar(): Promise<void> {
    const aviso = consulta<HTMLElement>('[data-aviso-gestion]');
    const { estado, equipo, promo, notas } = this.valoresForm();

    /* Para avisar si la jornada de una cancelada que se reactiva ya está llena. */
    let jornada: { cupos: number | null; ocupados: number } | null = null;
    const j = this.jornada;
    if (this.p.estado === 'cancelada' && estado !== 'cancelada' && j) {
      try {
        jornada = { cupos: j.cupos, ocupados: (await this.ctx.repo.contarOcupacion())[j.id] ?? 0 };
      } catch {
        /* sin el dato no se avisa; no bloquea el guardado */
      }
    }

    /* Pasar a «Pago confirmado» sin pago confirmado es el flujo completo: registra y confirma el pago,
       asigna el equipo y envía el correo. No se piden esos pasos por separado. */
    if (estado === 'pago_confirmado' && this.p.estado !== 'pago_confirmado' && !this.pagos.some((x) => x.confirmado_en)) {
      const selector = consulta<HTMLSelectElement>('#c-equipo');
      if (equipo && [...selector.options].some((o) => o.value === equipo)) {
        selector.value = equipo;
        this.pintarEvaluacion();
      }
      return this.enviarEvaluacion();
    }

    const plan = planearGestion({ estadoActual: this.p.estado, estadoNuevo: estado, equipoAsignado: equipo, jornada });
    if (plan.error) return avisar(aviso, 'error', plan.error);
    if (plan.confirmacion && !window.confirm(plan.confirmacion)) return;

    const cambios: CambiosPostulacion = {};
    if (estado !== this.p.estado) cambios.estado = estado;
    if (plan.equipoFinal !== this.p.equipo_asignado) cambios.equipo_asignado = plan.equipoFinal;
    if (promo !== this.p.promocion_validada) cambios.promocion_validada = promo;
    if (notas !== (this.p.notas_coach || null)) cambios.notas_coach = notas;
    if (Object.keys(cambios).length === 0) return avisar(aviso, 'info', 'No hay cambios que guardar.');

    const liberar = ocupar(consulta<HTMLButtonElement>('[data-guardar]'), 'Guardando…');
    try {
      this.p = await this.ctx.repo.actualizarPostulacion(this.p.id, cambios, this.p.actualizado_en);
      this.pintarGestion();
      this.pintarPagos();
      this.pintarEvaluacion();
      avisar(aviso, 'ok', plan.aviso ? `Cambios guardados. Atención: ${plan.aviso}` : 'Cambios guardados.');
    } catch (e) {
      if (e instanceof ErrorAdmin && e.tipo === 'conflicto') this.avisarConflicto(aviso, e.message);
      else avisar(aviso, 'error', e instanceof ErrorAdmin ? e.message : 'No se pudieron guardar los cambios.');
    } finally {
      liberar();
    }
  }

  /* ── Pagos ────────────────────────────────────────────────── */

  private pintarPagos(): void {
    const confirmados = this.pagos.filter((x) => x.confirmado_en);
    const sumaConfirmada = confirmados.reduce((s, x) => s + x.monto, 0);
    const sumaTotal = this.pagos.reduce((s, x) => s + x.monto, 0);
    const cont = consulta('[data-pagos]');

    const propuesta = confirmados.length > 0 ? estadoTrasConfirmarPago(this.p.estado) : null;
    cont.innerHTML =
      this.pagos.length === 0
        ? '<p class="adm-vacio adm-vacio--corto">Aún no hay pagos registrados.</p>'
        : `<div class="adm-tabla-contenedor" tabindex="0" role="region" aria-label="Pagos registrados"><table class="adm-tabla adm-tabla--compacta">
            <thead><tr><th scope="col">Concepto</th><th scope="col">Monto</th><th scope="col">Estado</th></tr></thead>
            <tbody>${this.pagos
              .map(
                (x) => `<tr><th scope="row">${esc(x.concepto)}${comprobante(x.comprobante_url)}</th>
                <td>${esc(peso(x.monto))}</td>
                <td>${x.confirmado_en ? `<span class="adm-insignia adm-insignia--pago_confirmado">Confirmado</span><span class="adm-tenue">${esc(fechaHora(x.confirmado_en))}</span>` : `<button type="button" class="adm-btn adm-btn--chico" data-confirmar="${esc(x.id)}">Confirmar pago</button>`}</td></tr>`,
              )
              .join('')}</tbody></table></div>
            <p class="adm-nota">Confirmado: ${esc(peso(sumaConfirmada))} de ${esc(peso(this.p.monto_estimado))} estimados.</p>`;

    if (propuesta) {
      cont.insertAdjacentHTML(
        'beforeend',
        `<p class="adm-alerta">Ya hay un pago confirmado. <button type="button" class="adm-btn adm-btn--chico" data-pasar-confirmado>Pasar la postulación a «${esc(ETIQUETA_ESTADO[propuesta])}»</button></p>`,
      );
    }

    activarPistas(cont);
    const monto = consulta<HTMLInputElement>('#n-monto');
    const concepto = consulta<HTMLInputElement>('#n-concepto');
    if (!monto.value && !concepto.value) {
      const restante = this.p.monto_estimado - sumaTotal;
      if (restante > 0) {
        monto.value = String(restante);
        concepto.value = this.pagos.length === 0 ? 'Inscripción, ropa y primera mensualidad' : '';
      }
    }
    this.pintarEvaluacion();
  }

  private async registrarPago(): Promise<void> {
    const aviso = consulta<HTMLElement>('[data-aviso-pago]');
    const concepto = consulta<HTMLInputElement>('#n-concepto');
    const monto = consulta<HTMLInputElement>('#n-monto');
    const texto = concepto.value.trim();
    const valor = Number(monto.value);
    if (!texto) return avisar(aviso, 'error', 'Escribe el concepto del pago.');
    if (monto.value.trim() === '' || !Number.isInteger(valor) || valor < 1) return avisar(aviso, 'error', 'El monto debe ser un número entero de pesos mayor que cero, sin puntos ni signos.');

    const liberar = ocupar(consulta<HTMLButtonElement>('[data-registrar]'), 'Registrando…');
    try {
      this.pagos.push(await this.ctx.repo.crearPago(this.p.id, texto, valor));
      concepto.value = '';
      monto.value = '';
      this.pintarPagos();
      avisar(aviso, 'ok', 'Pago registrado. Falta confirmarlo cuando verifiques el comprobante.');
    } catch (e) {
      avisar(aviso, 'error', e instanceof ErrorAdmin ? e.message : 'No se pudo registrar el pago.');
    } finally {
      liberar();
    }
  }

  private async confirmarPago(id: string, boton: HTMLButtonElement): Promise<void> {
    const pago = this.pagos.find((x) => x.id === id);
    if (!pago) return;
    const aviso = consulta<HTMLElement>('[data-aviso-pago]');
    if (!window.confirm(`¿Confirmar el pago «${pago.concepto}» por ${peso(pago.monto)}? Esta acción queda registrada a tu nombre.`)) return;
    const liberar = ocupar(boton, 'Confirmando…');
    try {
      const i = this.pagos.findIndex((x) => x.id === id);
      this.pagos[i] = await this.ctx.repo.confirmarPago(id, this.ctx.usuario.id);
      this.pintarPagos();
      avisar(aviso, 'ok', 'Pago confirmado.');
      /* El botón pulsado ya no existe: el foco pasa al siguiente pago por confirmar o, si no hay, al aviso. */
      const siguiente = this.raiz.querySelector<HTMLButtonElement>('[data-pagos] [data-confirmar]');
      if (siguiente) siguiente.focus();
      else enfocarAviso(aviso);
    } catch (e) {
      liberar();
      avisar(aviso, 'error', e instanceof ErrorAdmin ? e.message : 'No se pudo confirmar el pago.');
      if (e instanceof ErrorAdmin && e.tipo === 'conflicto') {
        /* Otra persona ya lo confirmó: se muestra el estado real. */
        this.pagos = await this.ctx.repo.listarPagos(this.p.id).catch(() => this.pagos);
        this.pintarPagos();
        enfocarAviso(aviso);
      }
    }
  }

  private async pasarAConfirmado(boton: HTMLButtonElement): Promise<void> {
    const aviso = consulta<HTMLElement>('[data-aviso-pago]');
    const liberar = ocupar(boton, 'Guardando…');
    const previo = { estadoAnterior: this.p.estado, elegido: consulta<HTMLSelectElement>('#g-estado').value };
    try {
      this.p = await this.ctx.repo.actualizarPostulacion(this.p.id, { estado: 'pago_confirmado' }, this.p.actualizado_en);
      /* Solo se actualiza el estado: el formulario de gestión conserva notas, equipo y promoción sin guardar. */
      this.pintarEstado(previo);
      this.actualizarSucio();
      this.pintarPagos();
      avisar(aviso, 'ok', 'La postulación pasó a «Pago confirmado».');
      enfocarAviso(aviso);
    } catch (e) {
      liberar();
      if (e instanceof ErrorAdmin && e.tipo === 'conflicto') this.avisarConflicto(aviso, e.message);
      else avisar(aviso, 'error', e instanceof ErrorAdmin ? e.message : 'No se pudo cambiar el estado.');
    }
  }

  private conectar(): void {
    const form = consulta<HTMLFormElement>('[data-gestion]');
    form.addEventListener('input', () => this.actualizarSucio());
    form.addEventListener('change', () => this.actualizarSucio());

    /* Aviso del navegador al cerrar o recargar con cambios sin guardar. */
    window.addEventListener('beforeunload', (e) => {
      if (this.saliendo || !this.esSucio()) return;
      e.preventDefault();
      e.returnValue = '';
    });

    const volver = document.querySelector<HTMLAnchorElement>('[data-volver]');
    if (volver) {
      volver.href = `/admin/postulaciones${leerFiltrosGuardados()}`;
      volver.addEventListener('click', (e) => {
        if (!this.esSucio()) return;
        if (window.confirm('Hay cambios sin guardar en la gestión. Si vuelves ahora se perderán. ¿Volver de todos modos?')) this.saliendo = true;
        else e.preventDefault();
      });
    }

    this.conectarEliminar();
    this.conectarEdicion();

    consulta<HTMLFormElement>('[data-gestion]').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.guardar();
    });
    consulta<HTMLFormElement>('[data-pago-nuevo]').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.registrarPago();
    });
    consulta<HTMLButtonElement>('[data-ficha-pdf]').addEventListener('click', (e) => {
      void abrirFichaPdf(this.ctx.repo, this.p, e.currentTarget as HTMLButtonElement, consulta('[data-aviso-pdf]'));
    });
    consulta('[data-ficha]').addEventListener('click', (e) => {
      const boton = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-ficha-canal]');
      if (boton) void this.entregarFicha(boton.getAttribute('data-ficha-canal') as 'correo' | 'whatsapp' | 'enlace', boton);
    });
    consulta('[data-evaluacion]').addEventListener('change', (e) => {
      if ((e.target as HTMLElement).id !== 'c-equipo') return;
      this.pintarEvaluacion();
      consulta<HTMLSelectElement>('#c-equipo').focus();
    });
    consulta('[data-evaluacion]').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.enviarEvaluacion();
    });
    consulta('[data-pagos]').addEventListener('click', (e) => {
      const destino = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
      if (!destino) return;
      if (destino.dataset['confirmar']) void this.confirmarPago(destino.dataset['confirmar'], destino);
      else if (destino.hasAttribute('data-pasar-confirmado')) void this.pasarAConfirmado(destino);
    });
  }
}

void iniciar();
