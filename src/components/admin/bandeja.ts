/* Isla de la bandeja del head coach (/admin). La lógica pura vive en src/lib/admin/bandeja.ts.

   Principios: cada atleta se resuelve en la misma fila, sin abrir el detalle; todo se guarda al
   instante, sin ventanas de confirmación, y cada acción ofrece «Deshacer» por unos segundos.
   Ninguna acción de esta pantalla envía correos automáticos (solo «Ficha por correo», a pedido). */

import { arrancar, mostrarContenido, mostrarErrorGeneral } from '../../lib/admin/arranque.ts';
import {
  buscar,
  clasificar,
  diasDesde,
  equipoPreseleccionado,
  equiposDeVista,
  estadoFicha,
  ETIQUETA_FICHA,
  filtrarPorEquipo,
  mensajeFicha,
  proximaSesion,
  telefonoWhatsapp,
  textoAntiguedad,
  textoExperienciaAdmin,
  type Clasificacion,
  type Vista,
} from '../../lib/admin/bandeja.ts';
import { ErrorAdmin } from '../../lib/admin/errores.ts';
import { esc, fechaCorta, hoyChile, nombreAtleta } from '../../lib/admin/formato.ts';
import type { CambiosPostulacion, FichaResumen, Postulacion } from '../../lib/admin/tipos.ts';
import { nombreCortoEquipo } from '../../lib/postulacion/horarios.ts';
import { consulta, opciones } from './ui.ts';

const VISTAS: readonly Vista[] = ['pendientes', 'inscritas', 'ficha', 'no-siguio'];
const NOMBRE_VISTA: Record<Vista, string> = { pendientes: 'Pendientes', inscritas: 'Inscritas', ficha: 'Ficha por enviar', 'no-siguio': 'No siguió' };
const DURACION_DESHACER = 7000;

type Previo = Pick<Postulacion, 'estado' | 'equipo_asignado' | 'primer_entrenamiento'>;

async function iniciar(): Promise<void> {
  try {
    const ctx = await arrancar();
    const repo = ctx.repo;
    const horarios = ctx.datos.horarios;
    const todosLosEquipos = ctx.datos.equipos.map((e) => e.nombre);

    let postulaciones: Postulacion[] = [];
    let fichas = new Map<string, FichaResumen>();
    let grupos: Clasificacion<Postulacion> = { pendientes: [], inscritas: [], ficha: [], 'no-siguio': [] };
    const params = new URLSearchParams(location.search);
    let vista: Vista = VISTAS.includes(params.get('vista') as Vista) ? (params.get('vista') as Vista) : 'pendientes';
    let filtroEquipo = params.get('equipo') ?? '';
    const seleccion = new Set<string>();

    const q = consulta<HTMLInputElement>('#b-q');
    const selEquipo = consulta<HTMLSelectElement>('#b-equipo');
    const lista = consulta<HTMLUListElement>('[data-lista]');
    const panel = consulta<HTMLElement>('#bnd-panel');
    const barra = consulta<HTMLElement>('[data-barra]');
    const selMasivo = consulta<HTMLSelectElement>('#b-equipo-masivo');
    const casillaTodas = consulta<HTMLInputElement>('[data-todas]');
    const toast = consulta<HTMLElement>('[data-toast]');

    /* ── Avisos con «Deshacer» ─────────────────────────────── */

    let temporizador: ReturnType<typeof setTimeout> | undefined;
    const avisar = (texto: string, tipo: 'ok' | 'error' = 'ok', deshacer?: () => Promise<void>) => {
      clearTimeout(temporizador);
      toast.className = `bnd-toast bnd-toast--${tipo}`;
      toast.innerHTML = `<span>${esc(texto)}</span>${deshacer ? '<button type="button" class="bnd-toast__accion" data-deshacer>Deshacer</button>' : ''}<button type="button" class="bnd-toast__cerrar" data-cerrar-toast aria-label="Cerrar aviso">×</button>`;
      toast.hidden = false;
      const boton = toast.querySelector<HTMLButtonElement>('[data-deshacer]');
      if (boton && deshacer) {
        boton.addEventListener('click', async () => {
          boton.disabled = true;
          try {
            await deshacer();
            avisar('Se deshizo el cambio.');
          } catch (e) {
            avisar(e instanceof ErrorAdmin ? e.message : 'No se pudo deshacer. Revisa la atleta en su detalle.', 'error');
          }
        });
      }
      temporizador = setTimeout(() => (toast.hidden = true), tipo === 'error' ? 12000 : DURACION_DESHACER);
    };
    toast.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-cerrar-toast]')) toast.hidden = true;
    });

    /* ── Datos ─────────────────────────────────────────────── */

    const reemplazar = (filas: readonly Postulacion[]) => {
      const porId = new Map(filas.map((f) => [f.id, f]));
      postulaciones = postulaciones.map((p) => porId.get(p.id) ?? p);
    };

    const cargar = async () => {
      const [ps, fs] = await Promise.all([repo.listarPostulaciones(), repo.listarFichasResumen()]);
      postulaciones = ps;
      fichas = new Map(fs.map((f) => [f.postulacion_id, f]));
    };

    /* ── Pintado ───────────────────────────────────────────── */

    const selectEquipo = (p: Postulacion, id: string, actual: string | null, etiqueta: string) => {
      const sugeridos = p.equipos_sugeridos.filter((e) => todosLosEquipos.includes(e));
      const otros = todosLosEquipos.filter((e) => !sugeridos.includes(e));
      const op = (e: string) => `<option value="${esc(e)}"${e === actual ? ' selected' : ''}>${esc(nombreCortoEquipo(e))}</option>`;
      return `<label class="solo-lectores" for="${id}">${esc(etiqueta)}</label><select id="${id}" class="bnd-select" data-equipo>
        ${actual ? '' : '<option value="" selected>Elegir equipo</option>'}
        ${sugeridos.length ? `<optgroup label="Sugeridos">${sugeridos.map(op).join('')}</optgroup>` : ''}
        <optgroup label="${sugeridos.length ? 'Otros equipos' : 'Equipos'}">${otros.map(op).join('')}</optgroup></select>`;
    };

    const cabecera = (p: Postulacion, conCasilla: boolean) => {
      const nombre = nombreAtleta(p);
      const dias = diasDesde(p.creado_en, hoyChile());
      return `<div class="bnd-item__cab">
        ${conCasilla ? `<input type="checkbox" class="bnd-item__casilla" data-sel${seleccion.has(p.id) ? ' checked' : ''} aria-label="Seleccionar a ${esc(nombre)}" />` : ''}
        <div class="bnd-item__quien">
          <a class="bnd-item__nombre" href="/admin/postulaciones/ver?codigo=${encodeURIComponent(p.codigo)}">${esc(nombre)}</a>
          <span class="bnd-item__meta">${p.edad_2027} años · ${esc(textoExperienciaAdmin(p))}</span>
          <span class="bnd-item__meta"><span class="adm-codigo">${esc(p.codigo)}</span> · ${esc(p.contacto_nombre)} · ${textoAntiguedad(dias)}</span>
        </div>
      </div>`;
    };

    const itemPendiente = (p: Postulacion) => {
      const nombre = nombreAtleta(p);
      const equipo = equipoPreseleccionado(p);
      return `<li class="bnd-item" data-id="${esc(p.id)}">
        ${cabecera(p, true)}
        <div class="bnd-item__acciones">
          ${selectEquipo(p, `e-${p.id}`, equipo, `Equipo de ${nombre}`)}
          <button type="button" class="adm-btn adm-btn--primario bnd-principal" data-accion="inscribir" aria-label="Marcar a ${esc(nombre)} como inscrita">Inscrita</button>
          <button type="button" class="adm-btn adm-btn--tenue" data-accion="no-siguio" aria-label="Marcar que ${esc(nombre)} no siguió">No siguió</button>
        </div>
      </li>`;
    };

    const itemInscrita = (p: Postulacion) => {
      const nombre = nombreAtleta(p);
      const ef = estadoFicha(fichas.get(p.id));
      const tel = telefonoWhatsapp(p.contacto_telefono);
      return `<li class="bnd-item" data-id="${esc(p.id)}">
        ${cabecera(p, false)}
        <div class="bnd-item__campos">
          <div class="bnd-item__campo">
            <span class="bnd-item__rotulo" aria-hidden="true">Equipo</span>
            ${selectEquipo(p, `e-${p.id}`, p.equipo_asignado, `Equipo de ${nombre}`)}
          </div>
          <div class="bnd-item__campo">
            <label class="bnd-item__rotulo" for="f-${esc(p.id)}">Primer entrenamiento</label>
            <input type="date" id="f-${esc(p.id)}" class="bnd-select" data-fecha value="${esc(p.primer_entrenamiento ?? '')}" />
          </div>
        </div>
        <div class="bnd-item__acciones">
          <span class="bnd-ficha bnd-ficha--${ef}">${ETIQUETA_FICHA[ef]}</span>
          ${
            ef === 'completa'
              ? ''
              : `${tel ? `<button type="button" class="adm-btn ${ef === 'sin-enviar' ? 'adm-btn--primario bnd-principal' : ''}" data-accion="ficha-whatsapp" aria-label="${ef === 'enviada' ? 'Reenviar' : 'Enviar'} la ficha de ${esc(nombre)} por WhatsApp">${ef === 'enviada' ? 'Reenviar ficha' : 'Enviar ficha por WhatsApp'}</button>` : ''}
                 <button type="button" class="adm-btn adm-btn--tenue" data-accion="ficha-correo" aria-label="Enviar la ficha de ${esc(nombre)} por correo">Por correo</button>`
          }
        </div>
      </li>`;
    };

    const itemNoSiguio = (p: Postulacion) => `<li class="bnd-item" data-id="${esc(p.id)}">
        ${cabecera(p, false)}
        <div class="bnd-item__acciones">
          <button type="button" class="adm-btn bnd-principal" data-accion="reactivar" aria-label="Volver a poner a ${esc(nombreAtleta(p))} en pendientes">Volver a pendientes</button>
        </div>
      </li>`;

    const vistaActual = (): Postulacion[] => filtrarPorEquipo(buscar(grupos[vista], q.value), vista, filtroEquipo);

    const pintarFiltro = () => {
      const equipos = equiposDeVista(grupos[vista], vista);
      if (filtroEquipo && !equipos.includes(filtroEquipo)) filtroEquipo = '';
      consulta('[data-etiqueta-filtro]').textContent = vista === 'pendientes' ? 'Equipo sugerido' : 'Equipo';
      selEquipo.innerHTML = opciones([{ valor: '', texto: vista === 'pendientes' ? 'Equipo sugerido: todos' : 'Equipo: todos' }, ...equipos.map((e) => ({ valor: e, texto: nombreCortoEquipo(e) }))], filtroEquipo);
    };

    const pintarBarra = () => {
      const visibles = new Set(vistaActual().map((p) => p.id));
      for (const id of [...seleccion]) if (!visibles.has(id)) seleccion.delete(id);
      barra.hidden = vista !== 'pendientes' || seleccion.size === 0;
      consulta('[data-barra-texto]').textContent = `${seleccion.size} ${seleccion.size === 1 ? 'seleccionada' : 'seleccionadas'}`;
      const preferido = selMasivo.value || filtroEquipo;
      selMasivo.innerHTML = opciones([{ valor: '', texto: 'Elegir equipo' }, ...todosLosEquipos.map((e) => ({ valor: e, texto: nombreCortoEquipo(e) }))], preferido);
      casillaTodas.checked = visibles.size > 0 && seleccion.size === visibles.size;
      casillaTodas.indeterminate = seleccion.size > 0 && seleccion.size < visibles.size;
    };

    const pintar = (opciones_: { enfocarUnico?: boolean } = {}) => {
      grupos = clasificar(postulaciones, fichas, hoyChile());
      for (const v of VISTAS) consulta(`[data-cuenta="${v}"]`).textContent = `(${grupos[v].length})`;
      document.querySelectorAll<HTMLButtonElement>('[role="tab"]').forEach((t) => {
        const activa = t.dataset['vista'] === vista;
        t.setAttribute('aria-selected', String(activa));
        t.tabIndex = activa ? 0 : -1;
        if (activa) panel.setAttribute('aria-labelledby', t.id);
      });

      const url = new URL(location.href);
      url.search = '';
      if (vista !== 'pendientes') url.searchParams.set('vista', vista);
      if (filtroEquipo) url.searchParams.set('equipo', filtroEquipo);
      history.replaceState(null, '', url);

      const filas = vistaActual();
      consulta<HTMLElement>('[data-fila-seleccion]').hidden = vista !== 'pendientes' || filas.length === 0;
      consulta('[data-conteo]').textContent = filas.length === grupos[vista].length ? '' : `${filas.length} de ${grupos[vista].length}`;

      if (filas.length === 0) {
        lista.innerHTML = `<li class="bnd-vacio">${mensajeVacio()}</li>`;
      } else {
        const item = vista === 'pendientes' ? itemPendiente : vista === 'no-siguio' ? itemNoSiguio : itemInscrita;
        lista.innerHTML = filas.map(item).join('');
      }
      pintarBarra();

      if (opciones_.enfocarUnico && filas.length === 1) {
        const unico = lista.querySelector<HTMLElement>('.bnd-item');
        unico?.classList.add('bnd-item--destacado');
        unico?.querySelector<HTMLButtonElement>('.bnd-principal')?.focus();
      }
    };

    const mensajeVacio = (): string => {
      const texto = q.value.trim();
      if (texto) {
        const enOtras = VISTAS.filter((v) => v !== vista && buscar(grupos[v], texto).length > 0);
        if (enOtras.length > 0) {
          return `No está en ${NOMBRE_VISTA[vista]}. La encontramos en: ${enOtras.map((v) => `<button type="button" class="adm-btn adm-btn--chico" data-ir-vista="${v}">${NOMBRE_VISTA[v]}</button>`).join(' ')}`;
        }
        return 'No encontramos a nadie con ese código o nombre.';
      }
      if (filtroEquipo) return 'No hay atletas de ese equipo en esta vista.';
      return {
        pendientes: 'No hay preinscripciones pendientes. Todo al día.',
        inscritas: 'Todavía no hay atletas inscritas.',
        ficha: 'No hay fichas por enviar: aparecen aquí cuando pasa el primer entrenamiento de una atleta inscrita.',
        'no-siguio': 'Nadie marcado como «No siguió».',
      }[vista];
    };

    /* ── Acciones ──────────────────────────────────────────── */

    const previoDe = (p: Postulacion): Previo => ({ estado: p.estado, equipo_asignado: p.equipo_asignado, primer_entrenamiento: p.primer_entrenamiento });

    /** Guarda un cambio en una atleta y ofrece deshacerlo. */
    const cambiar = async (p: Postulacion, cambios: CambiosPostulacion, texto: string, conDeshacer = true) => {
      const previo = previoDe(p);
      const actualizada = await repo.actualizarPostulacion(p.id, cambios, p.actualizado_en);
      reemplazar([actualizada]);
      pintar();
      avisar(
        texto,
        'ok',
        conDeshacer
          ? async () => {
              const actual = postulaciones.find((x) => x.id === p.id) ?? actualizada;
              reemplazar([await repo.actualizarPostulacion(p.id, previo, actual.actualizado_en)]);
              pintar();
            }
          : undefined,
      );
    };

    const manejarError = async (e: unknown, texto: string) => {
      if (e instanceof ErrorAdmin && e.tipo === 'conflicto') {
        await cargar().catch(() => undefined);
        pintar();
        avisar('Otra persona modificó esta atleta. Recargamos la bandeja: revisa y vuelve a intentarlo.', 'error');
        return;
      }
      avisar(e instanceof ErrorAdmin ? e.message : texto, 'error');
    };

    /** Tras quitar una fila, el foco pasa a la siguiente (o a la anterior, o al buscador). */
    const enfocarVecina = (idQuitado: string, ordenPrevio: string[]) => {
      const i = ordenPrevio.indexOf(idQuitado);
      const candidatos = [...ordenPrevio.slice(i + 1), ...ordenPrevio.slice(0, i).reverse()];
      for (const id of candidatos) {
        const fila = lista.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
        const boton = fila?.querySelector<HTMLElement>('.bnd-principal, [data-accion]');
        if (boton) return boton.focus();
      }
      q.focus();
    };

    const inscribir = async (p: Postulacion, equipo: string) => {
      const fecha = proximaSesion(equipo, horarios, hoyChile());
      const orden = vistaActual().map((x) => x.id);
      await cambiar(
        p,
        { estado: 'asignada', equipo_asignado: equipo, primer_entrenamiento: fecha },
        `${nombreAtleta(p)} pasó a Inscritas (${nombreCortoEquipo(equipo)}${fecha ? ` · primer entrenamiento ${fechaCorta(fecha)}` : ''}).`,
      );
      enfocarVecina(p.id, orden);
    };

    const entregarFicha = async (p: Postulacion, canal: 'whatsapp' | 'correo', boton: HTMLButtonElement) => {
      const tel = telefonoWhatsapp(p.contacto_telefono);
      if (canal === 'whatsapp' && !tel) return avisar('El teléfono no es un celular chileno: envía la ficha por correo.', 'error');
      /* WhatsApp se abre antes de esperar al servidor: así el navegador no bloquea la ventana. */
      const ventana = canal === 'whatsapp' ? window.open('about:blank', '_blank') : null;
      boton.disabled = true;
      try {
        const r = await repo.entregarFicha(p.id, canal);
        const previa = fichas.get(p.id);
        fichas.set(p.id, { postulacion_id: p.id, completada_en: previa?.completada_en ?? null, enlace_enviado_en: r.enviado_en });
        if (canal === 'whatsapp' && ventana && tel) ventana.location.href = `https://wa.me/${tel}?text=${encodeURIComponent(mensajeFicha(p, r.enlace))}`;
        pintar();
        avisar(canal === 'whatsapp' ? `Se abrió WhatsApp con la ficha de ${nombreAtleta(p)}. Envía el mensaje desde allí.` : `Ficha enviada por correo a ${p.contacto_correo}.`);
      } catch (e) {
        ventana?.close();
        boton.disabled = false;
        avisar(e instanceof ErrorAdmin ? e.message : 'No se pudo entregar la ficha.', 'error');
      }
    };

    lista.addEventListener('click', async (e) => {
      const destino = e.target as HTMLElement;
      const ir = destino.closest<HTMLButtonElement>('[data-ir-vista]');
      if (ir) {
        vista = ir.dataset['irVista'] as Vista;
        filtroEquipo = '';
        pintarFiltro();
        return pintar({ enfocarUnico: true });
      }
      const boton = destino.closest<HTMLButtonElement>('button[data-accion]');
      const fila = destino.closest<HTMLElement>('[data-id]');
      const p = fila ? postulaciones.find((x) => x.id === fila.dataset['id']) : undefined;
      if (!boton || !fila || !p) return;
      const accion = boton.dataset['accion'];
      try {
        if (accion === 'inscribir') {
          const sel = fila.querySelector<HTMLSelectElement>('[data-equipo]');
          if (!sel?.value) {
            sel?.focus();
            return avisar(`Elige el equipo de ${nombreAtleta(p)} antes de inscribir.`, 'error');
          }
          boton.disabled = true;
          await inscribir(p, sel.value);
        } else if (accion === 'no-siguio') {
          boton.disabled = true;
          const orden = vistaActual().map((x) => x.id);
          await cambiar(p, { estado: 'cancelada', equipo_asignado: null }, `${nombreAtleta(p)} pasó a «No siguió».`);
          enfocarVecina(p.id, orden);
        } else if (accion === 'reactivar') {
          boton.disabled = true;
          await cambiar(p, { estado: 'preinscrita' }, `${nombreAtleta(p)} volvió a Pendientes.`);
        } else if (accion === 'ficha-whatsapp' || accion === 'ficha-correo') {
          await entregarFicha(p, accion === 'ficha-whatsapp' ? 'whatsapp' : 'correo', boton);
        }
      } catch (err) {
        boton.disabled = false;
        await manejarError(err, 'No se pudo guardar el cambio.');
      }
    });

    /* Inscritas: el equipo y la fecha se guardan al cambiarlos. */
    lista.addEventListener('change', async (e) => {
      const campo = e.target as HTMLInputElement | HTMLSelectElement;
      const fila = campo.closest<HTMLElement>('[data-id]');
      const p = fila ? postulaciones.find((x) => x.id === fila.dataset['id']) : undefined;
      if (!fila || !p) return;
      if (campo.matches('[data-sel]')) {
        if ((campo as HTMLInputElement).checked) seleccion.add(p.id);
        else seleccion.delete(p.id);
        return pintarBarra();
      }
      if (vista === 'pendientes' || vista === 'no-siguio') return; /* en pendientes el equipo se aplica al inscribir */
      try {
        if (campo.matches('[data-equipo]') && campo.value && campo.value !== p.equipo_asignado) {
          await cambiar(p, { equipo_asignado: campo.value }, `Equipo de ${nombreAtleta(p)}: ${nombreCortoEquipo(campo.value)}.`);
        } else if (campo.matches('[data-fecha]') && (campo.value || null) !== p.primer_entrenamiento) {
          await cambiar(p, { primer_entrenamiento: campo.value || null }, campo.value ? `Primer entrenamiento de ${nombreAtleta(p)}: ${fechaCorta(campo.value)}.` : `Se quitó la fecha del primer entrenamiento de ${nombreAtleta(p)}.`);
        }
      } catch (err) {
        await manejarError(err, 'No se pudo guardar el cambio.');
      }
    });

    /* ── Selección múltiple (pendientes) ───────────────────── */

    casillaTodas.addEventListener('change', () => {
      const visibles = vistaActual();
      if (casillaTodas.checked) visibles.forEach((p) => seleccion.add(p.id));
      else seleccion.clear();
      lista.querySelectorAll<HTMLInputElement>('[data-sel]').forEach((c) => (c.checked = casillaTodas.checked));
      pintarBarra();
    });

    barra.addEventListener('click', async (e) => {
      const boton = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-masivo]');
      if (!boton) return;
      const accion = boton.dataset['masivo'];
      if (accion === 'limpiar') {
        seleccion.clear();
        return pintar();
      }
      const elegidas = postulaciones.filter((p) => seleccion.has(p.id));
      if (elegidas.length === 0) return;
      let cambios: CambiosPostulacion;
      let texto: string;
      if (accion === 'inscribir') {
        const equipo = selMasivo.value;
        if (!equipo) {
          selMasivo.focus();
          return avisar('Elige el equipo para las seleccionadas.', 'error');
        }
        const fecha = proximaSesion(equipo, horarios, hoyChile());
        cambios = { estado: 'asignada', equipo_asignado: equipo, primer_entrenamiento: fecha };
        texto = `${elegidas.length} ${elegidas.length === 1 ? 'atleta pasó' : 'atletas pasaron'} a Inscritas (${nombreCortoEquipo(equipo)}${fecha ? ` · primer entrenamiento ${fechaCorta(fecha)}` : ''}).`;
      } else {
        cambios = { estado: 'cancelada', equipo_asignado: null };
        texto = `${elegidas.length} ${elegidas.length === 1 ? 'atleta pasó' : 'atletas pasaron'} a «No siguió».`;
      }
      const previos = new Map(elegidas.map((p) => [p.id, previoDe(p)]));
      boton.disabled = true;
      try {
        reemplazar(await repo.actualizarVarias([...previos.keys()], cambios));
        seleccion.clear();
        pintar();
        avisar(texto, 'ok', async () => {
          /* Se restaura por grupos con el mismo estado anterior. */
          const grupos_ = new Map<string, { previo: Previo; ids: string[] }>();
          for (const [id, previo] of previos) {
            const clave = JSON.stringify(previo);
            const g = grupos_.get(clave) ?? { previo, ids: [] };
            g.ids.push(id);
            grupos_.set(clave, g);
          }
          for (const g of grupos_.values()) reemplazar(await repo.actualizarVarias(g.ids, g.previo));
          pintar();
        });
        q.focus();
      } catch (err) {
        await manejarError(err, 'No se pudo aplicar el cambio a las seleccionadas.');
      } finally {
        boton.disabled = false;
      }
    });

    /* ── Pestañas, búsqueda y filtro ───────────────────────── */

    const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => {
        vista = t.dataset['vista'] as Vista;
        seleccion.clear();
        pintarFiltro();
        pintar();
      });
      t.addEventListener('keydown', (e) => {
        const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!delta) return;
        e.preventDefault();
        const siguiente = tabs[(i + delta + tabs.length) % tabs.length];
        siguiente?.focus();
        siguiente?.click();
      });
    });

    let pegado = false;
    q.addEventListener('paste', () => (pegado = true));
    q.addEventListener('input', () => {
      pintar({ enfocarUnico: pegado });
      pegado = false;
    });
    q.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      pintar({ enfocarUnico: true });
    });
    selEquipo.addEventListener('change', () => {
      filtroEquipo = selEquipo.value;
      seleccion.clear();
      selMasivo.value = filtroEquipo;
      pintar();
    });
    consulta<HTMLButtonElement>('[data-actualizar]').addEventListener('click', async (e) => {
      const boton = e.currentTarget as HTMLButtonElement;
      boton.disabled = true;
      try {
        await cargar();
        pintarFiltro();
        pintar();
        avisar('Bandeja actualizada.');
      } catch (err) {
        avisar(err instanceof ErrorAdmin ? err.message : 'No se pudo actualizar.', 'error');
      } finally {
        boton.disabled = false;
      }
    });

    await cargar();
    grupos = clasificar(postulaciones, fichas, hoyChile());
    pintarFiltro();
    pintar();
    mostrarContenido();
    /* En computador el buscador queda listo para pegar; en el celular no se abre el teclado solo. */
    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) q.focus();
  } catch (e) {
    mostrarErrorGeneral(e, () => location.reload());
  }
}

void iniciar();
