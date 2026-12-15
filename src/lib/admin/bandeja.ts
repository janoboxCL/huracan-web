/* Bandeja del head coach (flujo simplificado, dic 2026). Lógica pura, con pruebas.

   Objetivo: que el head coach resuelva cada atleta con 1 o 2 toques desde el celular.
   · Pendientes: preinscritas sin gestionar (o con pago/evaluación registrados, pero sin inscribir).
   · Inscritas: estado `asignada` con su equipo y la fecha del primer entrenamiento.
   · Ficha por enviar: inscritas cuyo primer entrenamiento ya ocurrió y aún no reciben el enlace.
   · No siguió: estado `cancelada`. */

import { franjasPorEquipo, type DiaHorario } from '../postulacion/horarios.ts';
import type { Estado, FichaResumen, Postulacion } from './tipos.ts';

export type Vista = 'pendientes' | 'inscritas' | 'ficha' | 'no-siguio';
export type EstadoFicha = 'sin-enviar' | 'enviada' | 'completa';

export const ESTADOS_PENDIENTES: readonly Estado[] = ['preinscrita', 'pago_informado', 'pago_confirmado', 'evaluada'];

export const esPendiente = (p: Pick<Postulacion, 'estado'>): boolean => ESTADOS_PENDIENTES.includes(p.estado);

/** Equipo que la bandeja propone: el ya asignado o, si no hay, el primero de los sugeridos. */
export function equipoPreseleccionado(p: Pick<Postulacion, 'equipo_asignado' | 'equipos_sugeridos'>): string | null {
  return p.equipo_asignado ?? p.equipos_sugeridos[0] ?? null;
}

/* ── Búsqueda ─────────────────────────────────────────────────── */

const sinTildes = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Parte del código sin prefijo ni separadores: `hur - 4k7p2x` → `4K7P2X`. */
export function nucleoCodigo(texto: string): string {
  return texto
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/^HUR/, '');
}

/** Filtra por código (con o sin «HUR-», mayúsculas o minúsculas, pegado desde WhatsApp) o por nombre. */
export function buscar<T extends Pick<Postulacion, 'codigo' | 'atleta_nombre' | 'atleta_apellido' | 'contacto_nombre'>>(lista: readonly T[], texto: string): T[] {
  const q = texto.trim();
  if (!q) return [...lista];
  /* Si el texto trae un código completo (p. ej. se pegó el mensaje entero), se busca solo ese código. */
  const codigoPegado = /HUR[\s-]*([A-Z0-9]{6})\b/i.exec(q);
  if (codigoPegado?.[1]) {
    const buscado = codigoPegado[1].toUpperCase();
    return lista.filter((p) => nucleoCodigo(p.codigo) === buscado);
  }
  const nucleo = nucleoCodigo(q);
  const nombre = sinTildes(q);
  return lista.filter(
    (p) =>
      (nucleo.length >= 3 && nucleoCodigo(p.codigo).includes(nucleo)) ||
      sinTildes(`${p.atleta_nombre} ${p.atleta_apellido}`).includes(nombre) ||
      sinTildes(p.contacto_nombre).includes(nombre),
  );
}

/* ── Fechas ───────────────────────────────────────────────────── */

const DIAS: Record<string, number> = { domingo: 0, lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6 };

const aFecha = (iso: string): Date => new Date(`${iso}T12:00:00Z`);
const aIso = (d: Date): string => d.toISOString().slice(0, 10);

/** Próxima fecha (desde hoy, incluido) en que entrena el equipo según su horario habitual. `null` si no tiene horario. */
export function proximaSesion(equipo: string, horarios: readonly DiaHorario[], hoy: string): string | null {
  const franjas = franjasPorEquipo(horarios, [equipo])[equipo] ?? [];
  const dias = new Set(franjas.map((f) => DIAS[sinTildes(f.dia)]).filter((d): d is number => d !== undefined));
  if (dias.size === 0) return null;
  const fecha = aFecha(hoy);
  for (let i = 0; i < 7; i++) {
    if (dias.has(fecha.getUTCDay())) return aIso(fecha);
    fecha.setUTCDate(fecha.getUTCDate() + 1);
  }
  return null;
}

/** Días completos entre una marca de tiempo y hoy (AAAA-MM-DD, hora de Chile). */
export function diasDesde(iso: string, hoy: string): number {
  const desde = aFecha(iso.slice(0, 10));
  return Math.max(0, Math.round((aFecha(hoy).getTime() - desde.getTime()) / 86_400_000));
}

export function textoAntiguedad(dias: number): string {
  if (dias === 0) return 'hoy';
  if (dias === 1) return 'hace 1 día';
  return `hace ${dias} días`;
}

/* ── Ficha ────────────────────────────────────────────────────── */

export function estadoFicha(f: FichaResumen | undefined): EstadoFicha {
  if (f?.completada_en) return 'completa';
  if (f?.enlace_enviado_en) return 'enviada';
  return 'sin-enviar';
}

export const ETIQUETA_FICHA: Record<EstadoFicha, string> = {
  'sin-enviar': 'Ficha sin enviar',
  enviada: 'Ficha enviada',
  completa: 'Ficha completa',
};

/** ¿Corresponde enviarle la ficha? Inscrita, con primer entrenamiento hoy o antes, y sin enlace enviado. */
export function tocaEnviarFicha(p: Pick<Postulacion, 'estado' | 'primer_entrenamiento'>, f: FichaResumen | undefined, hoy: string): boolean {
  return p.estado === 'asignada' && estadoFicha(f) === 'sin-enviar' && !!p.primer_entrenamiento && p.primer_entrenamiento <= hoy;
}

/* ── Clasificación por vista ──────────────────────────────────── */

export interface Clasificacion<T> {
  pendientes: T[];
  inscritas: T[];
  ficha: T[];
  'no-siguio': T[];
}

/** Reparte las postulaciones en las vistas de la bandeja. Pendientes: las más antiguas primero. */
export function clasificar<T extends Postulacion>(lista: readonly T[], fichas: ReadonlyMap<string, FichaResumen>, hoy: string): Clasificacion<T> {
  const porFecha = (a: T, b: T) => a.creado_en.localeCompare(b.creado_en);
  const pendientes = lista.filter(esPendiente).sort(porFecha);
  const inscritas = lista
    .filter((p) => p.estado === 'asignada')
    .sort((a, b) => (a.equipo_asignado ?? '').localeCompare(b.equipo_asignado ?? '', 'es') || a.atleta_nombre.localeCompare(b.atleta_nombre, 'es'));
  const ficha = inscritas.filter((p) => tocaEnviarFicha(p, fichas.get(p.id), hoy)).sort((a, b) => (a.primer_entrenamiento ?? '').localeCompare(b.primer_entrenamiento ?? ''));
  const noSiguio = lista.filter((p) => p.estado === 'cancelada').sort((a, b) => b.actualizado_en.localeCompare(a.actualizado_en));
  return { pendientes, inscritas, ficha, 'no-siguio': noSiguio };
}

/** Equipos con los que se puede filtrar una vista: sugeridos (pendientes) o asignados (las demás), sin repetir. */
export function equiposDeVista(lista: readonly Postulacion[], vista: Vista): string[] {
  const nombres = new Set<string>();
  for (const p of lista) {
    if (vista === 'pendientes') p.equipos_sugeridos.forEach((e) => nombres.add(e));
    else if (p.equipo_asignado) nombres.add(p.equipo_asignado);
  }
  return [...nombres].sort((a, b) => a.localeCompare(b, 'es'));
}

export function filtrarPorEquipo<T extends Postulacion>(lista: readonly T[], vista: Vista, equipo: string): T[] {
  if (!equipo) return [...lista];
  return lista.filter((p) => (vista === 'pendientes' ? p.equipos_sugeridos.includes(equipo) : p.equipo_asignado === equipo));
}

/* ── Textos ───────────────────────────────────────────────────── */

export function textoExperienciaAdmin(p: Pick<Postulacion, 'experiencia' | 'anios_experiencia' | 'club_anterior'>): string {
  if (p.experiencia === 'ninguna') return 'Sin experiencia';
  if (p.experiencia === 'basica') return 'Poca experiencia';
  const detalle = [p.anios_experiencia !== null ? `${p.anios_experiencia} ${p.anios_experiencia === 1 ? 'año' : 'años'}` : '', p.club_anterior ?? ''].filter(Boolean).join(', ');
  return detalle ? `Con experiencia (${detalle})` : 'Con experiencia';
}

/** Mensaje de WhatsApp a la familia con el enlace de la segunda etapa de la ficha. */
export function mensajeFicha(p: Pick<Postulacion, 'contacto_nombre' | 'atleta_nombre' | 'atleta_apellido'>, enlace: string): string {
  const nombre = p.contacto_nombre.trim().split(/\s+/)[0] ?? '';
  return [
    `Hola ${nombre}, te escribimos de Huracán All Stars.`,
    `Para terminar la inscripción de ${p.atleta_nombre} ${p.atleta_apellido}, completa la ficha en este enlace (puedes guardarla y terminarla después):`,
    enlace,
  ].join('\n');
}

/** Teléfono para wa.me (solo celulares chilenos) o `null`. */
export function telefonoWhatsapp(telefono: string): string | null {
  const digitos = telefono.replace(/\D/g, '');
  if (/^569\d{8}$/.test(digitos)) return digitos;
  if (/^9\d{8}$/.test(digitos)) return `56${digitos}`;
  return null;
}
