/* Día y hora de la evaluación que recibe la familia. Nadie lo escribe: sale de las reglas del club.
   1. Mientras haya jornadas de evaluación abiertas y vigentes para el grupo del atleta (por ahora, las
      prácticas generales del viernes y el sábado), se ofrecen esas jornadas.
   2. Cuando ya no quedan jornadas vigentes (a partir de la semana siguiente), la evaluación es en el
      horario habitual del equipo asignado.
   Se usa tanto en el CRM como en la función de servidor que envía el correo. */
import { textoDiaJornada } from './formulario.ts';
import { horarioEvaluacionDe, type DiaHorario } from './horarios.ts';
import { jornadasDelGrupo, resolverJornada, type EquipoBase, type Jornada, type Postulante } from './reglas.ts';

export interface JornadaEvaluacion {
  id: string;
  /** AAAA-MM-DD. */
  fecha: string;
  inicio: string;
  fin: string;
  grupo: Jornada['grupo'];
  abierta: boolean;
}

export interface OpcionHorario {
  /** Id de la jornada elegida; `null` cuando el horario es el habitual del equipo. */
  jornadaId: string | null;
  texto: string;
}

export interface OpcionesHorario {
  origen: 'jornadas' | 'equipo' | 'ninguno';
  opciones: OpcionHorario[];
}

/** Fecha de hoy (AAAA-MM-DD) en Chile, que es la que importa para saber si una jornada sigue vigente. */
export function hoyEnChile(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(ahora);
}

export function opcionesHorarioEvaluacion(a: {
  equipo: string;
  equipos: readonly EquipoBase[];
  horarios: readonly DiaHorario[];
  jornadas: readonly JornadaEvaluacion[];
  postulante: Postulante;
  hoy: string;
}): OpcionesHorario {
  const equipo = a.equipos.find((e) => e.nombre === a.equipo);
  if (equipo) {
    const resultado = resolverJornada(a.postulante, [equipo]);
    if (resultado.tipo === 'jornadas') {
      const vigentes = a.jornadas.filter((j) => j.abierta && j.fecha >= a.hoy);
      const delGrupo = jornadasDelGrupo(vigentes as unknown as Jornada[], resultado.grupos) as unknown as JornadaEvaluacion[];
      if (delGrupo.length > 0) {
        const ordenadas = [...delGrupo].sort((x, y) => `${x.fecha} ${x.inicio}`.localeCompare(`${y.fecha} ${y.inicio}`));
        return {
          origen: 'jornadas',
          opciones: ordenadas.map((j) => ({ jornadaId: j.id, texto: `${textoDiaJornada(j.fecha)}, ${j.inicio.slice(0, 5)} a ${j.fin.slice(0, 5)}` })),
        };
      }
    }
  }
  const habitual = horarioEvaluacionDe(a.horarios, a.equipo);
  return habitual ? { origen: 'equipo', opciones: [{ jornadaId: null, texto: habitual }] } : { origen: 'ninguno', opciones: [] };
}
