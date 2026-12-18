/* Estado de seguimiento de una atleta en el CRM: ficha, antigüedad y textos. Lógica pura, con pruebas. */

import type { FichaResumen, Postulacion } from './tipos.ts';

export type EstadoFicha = 'sin-enviar' | 'enviada' | 'completa';

const aFecha = (iso: string): Date => new Date(`${iso}T12:00:00Z`);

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
