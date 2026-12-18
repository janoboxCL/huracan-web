/* Filtros, búsqueda y orden de la grilla de postulaciones. Funciones puras (con pruebas).
   Desde el 18 dic 2026 la grilla es la pantalla de inicio del CRM: estado, equipo, pago y ficha. */

import type { EstadoPago } from './cobros.ts';
import { esEstado } from './estados.ts';
import type { EstadoFicha } from './seguimiento.ts';
import type { Estado, Postulacion } from './tipos.ts';

/** Filtro por la ficha (segunda etapa): `incompleta` = solo la preinscripción (enviada o no). */
export type FiltroFicha = '' | 'completa' | 'incompleta' | 'enviada' | 'sin-enviar';
const FILTROS_FICHA: readonly FiltroFicha[] = ['completa', 'incompleta', 'enviada', 'sin-enviar'];

export type FiltroPago = '' | EstadoPago;
const FILTROS_PAGO: readonly FiltroPago[] = ['sin-pagos', 'debe', 'al-dia', 'a-favor'];

export interface Filtros {
  estado: Estado | '';
  /** Equipo asignado o, si no tiene, el primero sugerido. */
  equipo: string;
  pago: FiltroPago;
  ficha: FiltroFicha;
  busqueda: string;
  orden: 'recientes' | 'antiguas';
}

export const FILTROS_VACIOS: Filtros = { estado: '', equipo: '', pago: '', ficha: '', busqueda: '', orden: 'recientes' };

/** Estado de ficha y de pago por id de postulación (los que faltan: «sin enviar» y «sin pagos»). */
export interface Seguimiento {
  fichas?: ReadonlyMap<string, EstadoFicha>;
  pagos?: ReadonlyMap<string, EstadoPago>;
}

/** Minúsculas, sin tildes y con espacios colapsados: «  Cámila  Rojas » → «camila rojas». */
export function normalizarTexto(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function coincideBusqueda(p: Postulacion, busqueda: string): boolean {
  const consulta = normalizarTexto(busqueda);
  if (consulta === '') return true;
  const pajar = normalizarTexto([p.codigo, p.codigo.replace(/^HUR-/i, ''), p.atleta_nombre, p.atleta_apellido, p.contacto_nombre].join(' '));
  return consulta.split(' ').every((parte) => pajar.includes(parte));
}

/** Equipo que muestra la grilla: el asignado o, si no hay, el primero sugerido. */
export const equipoDe = (p: Pick<Postulacion, 'equipo_asignado' | 'equipos_sugeridos'>): string | null => p.equipo_asignado ?? p.equipos_sugeridos[0] ?? null;

/** ¿La ficha cumple el filtro? Sin registro de ficha cuenta como «sin enviar». */
export function cumpleFiltroFicha(estado: EstadoFicha | undefined, filtro: FiltroFicha): boolean {
  const e = estado ?? 'sin-enviar';
  if (filtro === '') return true;
  if (filtro === 'incompleta') return e !== 'completa';
  return e === filtro;
}

export function filtrarPostulaciones(lista: readonly Postulacion[], f: Filtros, s: Seguimiento = {}): Postulacion[] {
  const resultado = lista.filter((p) => {
    if (f.estado !== '' && p.estado !== f.estado) return false;
    if (f.equipo !== '' && equipoDe(p) !== f.equipo) return false;
    if (f.pago !== '' && (s.pagos?.get(p.id) ?? 'sin-pagos') !== f.pago) return false;
    if (!cumpleFiltroFicha(s.fichas?.get(p.id), f.ficha)) return false;
    return coincideBusqueda(p, f.busqueda);
  });
  const signo = f.orden === 'recientes' ? -1 : 1;
  return resultado.sort((a, b) => signo * (Date.parse(a.creado_en) - Date.parse(b.creado_en)) || a.codigo.localeCompare(b.codigo));
}

export function contarPorEstado(lista: readonly Postulacion[]): Record<Estado, number> {
  const cuentas: Record<Estado, number> = { preinscrita: 0, pago_informado: 0, pago_confirmado: 0, evaluada: 0, asignada: 0, cancelada: 0 };
  for (const p of lista) cuentas[p.estado] += 1;
  return cuentas;
}

/** Cuántas postulaciones tienen la ficha completa, enviada sin completar y sin enviar. */
export function contarPorFicha(lista: readonly Postulacion[], fichas: ReadonlyMap<string, EstadoFicha>): Record<EstadoFicha, number> {
  const cuentas: Record<EstadoFicha, number> = { completa: 0, enviada: 0, 'sin-enviar': 0 };
  for (const p of lista) cuentas[fichas.get(p.id) ?? 'sin-enviar'] += 1;
  return cuentas;
}

export function contarPorPago(lista: readonly Postulacion[], pagos: ReadonlyMap<string, EstadoPago>): Record<EstadoPago, number> {
  const cuentas: Record<EstadoPago, number> = { 'sin-pagos': 0, debe: 0, 'al-dia': 0, 'a-favor': 0 };
  for (const p of lista) cuentas[pagos.get(p.id) ?? 'sin-pagos'] += 1;
  return cuentas;
}

/** Equipos presentes en la lista (asignados o primer sugerido), ordenados. */
export function equiposDeLista(lista: readonly Postulacion[]): string[] {
  return [...new Set(lista.map(equipoDe).filter((e): e is string => !!e))].sort((a, b) => a.localeCompare(b, 'es'));
}

/** Lee los filtros de la URL; los valores desconocidos se ignoran. */
export function filtrosDesdeParametros(parametros: URLSearchParams): Filtros {
  const estado = parametros.get('estado') ?? '';
  const pago = parametros.get('pago') ?? '';
  const ficha = parametros.get('ficha') ?? '';
  return {
    estado: esEstado(estado) ? estado : '',
    equipo: (parametros.get('equipo') ?? '').slice(0, 80),
    pago: (FILTROS_PAGO as readonly string[]).includes(pago) ? (pago as FiltroPago) : '',
    ficha: (FILTROS_FICHA as readonly string[]).includes(ficha) ? (ficha as FiltroFicha) : '',
    busqueda: (parametros.get('q') ?? '').slice(0, 80),
    orden: parametros.get('orden') === 'antiguas' ? 'antiguas' : 'recientes',
  };
}

/** Parámetros de URL de los filtros no vacíos (la URL queda corta y compartible). */
export function filtrosAParametros(f: Filtros): URLSearchParams {
  const p = new URLSearchParams();
  if (f.estado) p.set('estado', f.estado);
  if (f.equipo) p.set('equipo', f.equipo);
  if (f.pago) p.set('pago', f.pago);
  if (f.ficha) p.set('ficha', f.ficha);
  if (f.busqueda.trim()) p.set('q', f.busqueda.trim());
  if (f.orden !== 'recientes') p.set('orden', f.orden);
  return p;
}

export function hayFiltros(f: Filtros): boolean {
  return f.estado !== '' || f.equipo !== '' || f.pago !== '' || f.ficha !== '' || f.busqueda.trim() !== '';
}
