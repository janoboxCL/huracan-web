/* Grilla de postulaciones (inicio del CRM). Solo muestra y filtra: las acciones viven en el detalle. */

import { arrancar, mostrarContenido, mostrarErrorGeneral } from '../../lib/admin/arranque.ts';
import { fechaPrimerPago, repartosPorPostulacion, textoPago, type EstadoPago, type Reparto } from '../../lib/admin/cobros.ts';
import { ESTADOS, ETIQUETA_ESTADO } from '../../lib/admin/estados.ts';
import {
  contarPorEstado,
  contarPorFicha,
  contarPorPago,
  equipoDe,
  equiposDeLista,
  FILTROS_VACIOS,
  filtrarPostulaciones,
  filtrosAParametros,
  filtrosDesdeParametros,
  hayFiltros,
  type Filtros,
} from '../../lib/admin/filtros.ts';
import { esc, fechaDiaMes, hoyChile, nombreAtleta } from '../../lib/admin/formato.ts';
import { diasDesde, estadoFicha, textoAntiguedad, type EstadoFicha } from '../../lib/admin/seguimiento.ts';
import type { Estado, Pago, Postulacion } from '../../lib/admin/tipos.ts';
import { nombreCortoEquipo } from '../../lib/postulacion/horarios.ts';
import { activarPistas, CLAVE_FILTROS, consulta, insignia, opciones } from './ui.ts';

const CORTA_FICHA: Record<EstadoFicha, string> = { completa: 'Completa', enviada: 'Enviada', 'sin-enviar': 'Sin enviar' };
/* Estados que se ofrecen siempre; los del flujo anterior solo si alguna postulación los tiene. */
const ESTADOS_PRINCIPALES: readonly Estado[] = ['preinscrita', 'asignada', 'cancelada'];

async function iniciar(): Promise<void> {
  try {
    const ctx = await arrancar();
    let postulaciones: Postulacion[] = [];
    let fichas = new Map<string, EstadoFicha>();
    let repartos = new Map<string, Reparto>();
    let pagosDe = new Map<string, Pago[]>();

    const form = consulta<HTMLFormElement>('[data-filtros]');
    const q = consulta<HTMLInputElement>('#f-q');
    const estado = consulta<HTMLSelectElement>('#f-estado');
    const equipo = consulta<HTMLSelectElement>('#f-equipo');
    const pago = consulta<HTMLSelectElement>('#f-pago');
    const ficha = consulta<HTMLSelectElement>('#f-ficha');
    const orden = consulta<HTMLSelectElement>('#f-orden');

    const estadosPago = () => new Map<string, EstadoPago>([...repartos].map(([id, r]) => [id, r.estado]));

    const leerFiltros = (): Filtros => ({
      busqueda: q.value,
      estado: estado.value as Filtros['estado'],
      equipo: equipo.value,
      pago: pago.value as Filtros['pago'],
      ficha: ficha.value as Filtros['ficha'],
      orden: orden.value === 'antiguas' ? 'antiguas' : 'recientes',
    });

    const pintarOpciones = (f: Filtros) => {
      const ce = contarPorEstado(postulaciones);
      const estados = ESTADOS.filter((e) => ESTADOS_PRINCIPALES.includes(e) || ce[e] > 0);
      estado.innerHTML = opciones([{ valor: '', texto: 'Todos' }, ...estados.map((e) => ({ valor: e, texto: `${ETIQUETA_ESTADO[e]} (${ce[e]})` }))], f.estado);
      const equipos = equiposDeLista(postulaciones);
      if (f.equipo && !equipos.includes(f.equipo)) equipos.unshift(f.equipo);
      equipo.innerHTML = opciones([{ valor: '', texto: 'Todos' }, ...equipos.map((e) => ({ valor: e, texto: nombreCortoEquipo(e) }))], f.equipo);
      const cp = contarPorPago(postulaciones, estadosPago());
      pago.innerHTML = opciones(
        [
          { valor: '', texto: 'Todos' },
          { valor: 'sin-pagos', texto: `Sin pagos (${cp['sin-pagos']})` },
          { valor: 'debe', texto: `Con saldo (${cp.debe})` },
          { valor: 'al-dia', texto: `Al día (${cp['al-dia']})` },
          { valor: 'a-favor', texto: `Saldo a favor (${cp['a-favor']})` },
        ],
        f.pago,
      );
      const cf = contarPorFicha(postulaciones, fichas);
      ficha.innerHTML = opciones(
        [
          { valor: '', texto: 'Todas' },
          { valor: 'completa', texto: `Completa (${cf.completa})` },
          { valor: 'incompleta', texto: `Incompleta (${cf.enviada + cf['sin-enviar']})` },
          { valor: 'enviada', texto: `· Enviada, sin completar (${cf.enviada})` },
          { valor: 'sin-enviar', texto: `· Sin enviar (${cf['sin-enviar']})` },
        ],
        f.ficha,
      );
      orden.value = f.orden;
      q.value = f.busqueda;
    };

    const celdaFechas = (p: Postulacion) => {
      const inscrita = p.estado === 'asignada' ? fechaPrimerPago(pagosDe.get(p.id) ?? []) : null;
      return `<span class="crm-fecha">${esc(fechaDiaMes(p.creado_en))}</span><span class="adm-tenue">${textoAntiguedad(diasDesde(p.creado_en, hoyChile()))}</span>${
        inscrita ? `<span class="crm-fecha-sec">Inscrita el ${esc(fechaDiaMes(`${inscrita}T12:00:00Z`))}</span>` : ''
      }`;
    };

    const celdaEquipo = (p: Postulacion) => {
      if (p.equipo_asignado) return esc(nombreCortoEquipo(p.equipo_asignado));
      const e = equipoDe(p);
      return e ? `<span class="adm-tenue">Sugerido: ${esc(nombreCortoEquipo(e))}</span>` : '<span class="adm-tenue">Sin equipo</span>';
    };

    const celdaPago = (p: Postulacion) => {
      const r = repartos.get(p.id);
      return r ? `<span class="crm-pago crm-pago--${r.estado}">${esc(textoPago(r))}</span>` : '';
    };

    const pintar = () => {
      const f = leerFiltros();
      const url = new URL(location.href);
      url.search = filtrosAParametros(f).toString();
      history.replaceState(null, '', url);
      try {
        sessionStorage.setItem(CLAVE_FILTROS, url.search);
      } catch {
        /* sin almacenamiento: «Volver» llevará a la grilla sin filtros */
      }

      const lista = filtrarPostulaciones(postulaciones, f, { fichas, pagos: estadosPago() });
      const cf = contarPorFicha(lista, fichas);
      const inscritas = lista.filter((p) => p.estado === 'asignada').length;
      consulta('[data-conteo]').textContent =
        postulaciones.length === 0
          ? ''
          : `${lista.length} de ${postulaciones.length} · ${inscritas} ${inscritas === 1 ? 'inscrita' : 'inscritas'} · fichas completas: ${cf.completa} de ${lista.length}`;
      consulta<HTMLButtonElement>('[data-limpiar]').hidden = !hayFiltros(f);

      const cont = consulta('[data-lista]');
      if (postulaciones.length === 0) {
        cont.innerHTML = '<p class="adm-vacio">Todavía no hay postulaciones. Aparecerán aquí cuando una familia complete la preinscripción.</p>';
        return;
      }
      if (lista.length === 0) {
        cont.innerHTML = '<p class="adm-vacio">Ninguna postulación coincide con los filtros. Prueba quitar alguno o limpiar la búsqueda.</p>';
        return;
      }
      cont.innerHTML = `<div class="adm-tabla-contenedor" tabindex="0" role="region" aria-label="Lista de postulaciones"><table class="adm-tabla crm-grilla">
        <thead><tr><th scope="col">Atleta</th><th scope="col">Preinscripción</th><th scope="col">Estado</th><th scope="col" class="adm-col-media">Equipo</th><th scope="col">Pago</th><th scope="col">Ficha</th></tr></thead>
        <tbody>${lista
          .map((p) => {
            const ef = fichas.get(p.id) ?? 'sin-enviar';
            return `<tr>
          <th scope="row"><a class="crm-nombre" href="/admin/postulaciones/ver?codigo=${encodeURIComponent(p.codigo)}">${esc(nombreAtleta(p))}</a><span class="adm-tenue"><span class="adm-codigo">${esc(p.codigo)}</span> · ${esc(p.contacto_nombre)}</span></th>
          <td>${celdaFechas(p)}</td>
          <td>${insignia(p.estado)}</td>
          <td class="adm-col-media">${celdaEquipo(p)}</td>
          <td>${celdaPago(p)}</td>
          <td><span class="crm-ficha crm-ficha--${ef}">${CORTA_FICHA[ef]}</span></td>
        </tr>`;
          })
          .join('')}</tbody></table></div>`;
      activarPistas(cont);
    };

    const cargar = async () => {
      const [ps, fs, cobros, pagos] = await Promise.all([ctx.repo.listarPostulaciones(), ctx.repo.listarFichasResumen(), ctx.repo.listarTodosLosCobros(), ctx.repo.listarTodosLosPagos()]);
      postulaciones = ps;
      fichas = new Map(fs.map((x) => [x.postulacion_id, estadoFicha(x)]));
      repartos = repartosPorPostulacion(ps, cobros, pagos);
      pagosDe = new Map();
      for (const x of pagos) pagosDe.set(x.postulacion_id, [...(pagosDe.get(x.postulacion_id) ?? []), x]);
    };

    await cargar();
    pintarOpciones(filtrosDesdeParametros(new URLSearchParams(location.search)));
    pintar();
    mostrarContenido();

    form.addEventListener('input', pintar);
    form.addEventListener('change', pintar);
    form.addEventListener('submit', (e) => e.preventDefault());
    consulta<HTMLButtonElement>('[data-limpiar]').addEventListener('click', () => {
      pintarOpciones({ ...FILTROS_VACIOS, orden: leerFiltros().orden });
      pintar();
      q.focus();
    });
    consulta<HTMLButtonElement>('[data-actualizar]').addEventListener('click', () => {
      const f = leerFiltros();
      void cargar()
        .then(() => {
          pintarOpciones(f);
          pintar();
        })
        .catch((e: unknown) => mostrarErrorGeneral(e, () => location.reload()));
    });
  } catch (e) {
    mostrarErrorGeneral(e, () => location.reload());
  }
}

void iniciar();
