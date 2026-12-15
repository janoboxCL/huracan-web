/* Mensaje de WhatsApp que la familia envía al head coach, armado en el servidor para el correo de
   confirmación. Es el mismo texto que ofrece la pantalla final de /postula (ver `mensajeWhatsapp`). */
import contenido from '../../../docs/contenido/huracan-2027.json';
import { mensajeWhatsapp, nombreHeadCoach, textoExperiencia, textosHabilidades } from '../postulacion/formulario.ts';
import type { Evaluacion } from '../postulacion/reglas.ts';

export const HEAD_COACH = nombreHeadCoach((contenido as unknown as { staff: { direccion: { nombre: string; rol: string }[] } }).staff.direccion);

export interface DatosMensajeServidor {
  atletaNombre: string;
  atletaApellido: string;
  contactoNombre: string;
  experiencia: string;
  aniosExperiencia: number | null;
  clubAnterior: string | null;
  habilidades: readonly string[];
}

export function mensajeHeadCoach(d: DatosMensajeServidor, codigo: string, evaluacion: Evaluacion): string {
  const j = evaluacion.jornada;
  return mensajeWhatsapp({
    atleta: `${d.atletaNombre} ${d.atletaApellido}`,
    codigo,
    jornada: j.tipo === 'inicio-diferido' ? j.inicios.map((i) => `${i.equipo.replace('Huracán ', '')} en ${i.inicio}`).join('; ') : '',
    edad: evaluacion.edad,
    experiencia: textoExperiencia(d.experiencia, d.aniosExperiencia, d.clubAnterior),
    habilidades: textosHabilidades(d.habilidades),
    equipos: evaluacion.equipos.map((e) => e.nombre),
    contacto: d.contactoNombre,
    ...(HEAD_COACH ? { headCoach: HEAD_COACH } : {}),
    inicioDiferido: j.tipo === 'inicio-diferido',
    sinEquipo: evaluacion.equipos.length === 0,
  });
}
