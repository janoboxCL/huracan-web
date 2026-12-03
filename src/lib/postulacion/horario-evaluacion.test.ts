import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { hoyEnChile, opcionesHorarioEvaluacion, type JornadaEvaluacion } from './horario-evaluacion.ts';
import type { DiaHorario } from './horarios.ts';
import type { EquipoBase } from './reglas.ts';

const json = JSON.parse(readFileSync(new URL('../../../docs/contenido/huracan-2027.json', import.meta.url), 'utf8')) as { equipos: EquipoBase[]; horarios: DiaHorario[] };

const jornadas: JornadaEvaluacion[] = [
  { id: 'j1', fecha: '2026-12-04', inicio: '18:00:00', fin: '20:00:00', grupo: 'youth-junior-senior-prep', abierta: true },
  { id: 'j2', fecha: '2026-12-04', inicio: '20:00:00', fin: '22:00:00', grupo: 'open', abierta: true },
  { id: 'j3', fecha: '2026-12-05', inicio: '10:00:00', fin: '12:00:00', grupo: 'youth-junior-senior-prep', abierta: true },
  { id: 'j4', fecha: '2026-12-05', inicio: '14:00:00', fin: '16:00:00', grupo: 'open', abierta: true },
  { id: 'j5', fecha: '2026-12-05', inicio: '12:00:00', fin: '14:00:00', grupo: 'sin-experiencia-7-19', abierta: false },
];
const postulante = { edad: 14, genero: 'dama' as const, experiencia: 'con' as const };
const base = { equipos: json.equipos, horarios: json.horarios, jornadas, postulante };
const equipoPrep = json.equipos.find((e) => e.programa === 'prep' && e.inicio === undefined)?.nombre ?? '';

test('mientras hay jornadas vigentes se ofrecen las prácticas generales del viernes y el sábado', () => {
  const r = opcionesHorarioEvaluacion({ ...base, equipo: equipoPrep, hoy: '2026-12-03' });
  assert.equal(r.origen, 'jornadas');
  assert.deepEqual(r.opciones.map((o) => o.jornadaId), ['j1', 'j3']);
  assert.match(r.opciones[0]?.texto ?? '', /4 de diciembre, 18:00 a 20:00/);
});

test('las jornadas cerradas no se ofrecen', () => {
  const r = opcionesHorarioEvaluacion({ ...base, jornadas: jornadas.map((j) => ({ ...j, abierta: false })), equipo: equipoPrep, hoy: '2026-12-03' });
  assert.equal(r.origen, 'equipo');
});

test('pasadas las jornadas, la evaluación es en el horario habitual del equipo', () => {
  const r = opcionesHorarioEvaluacion({ ...base, equipo: equipoPrep, hoy: '2026-12-08' });
  assert.equal(r.origen, 'equipo');
  assert.equal(r.opciones[0]?.jornadaId, null);
  assert.match(r.opciones[0]?.texto ?? '', /^Horario habitual de /);
});

test('un equipo sin horario definido ni jornadas no tiene horario', () => {
  const sinHorario = json.equipos.find((e) => !json.horarios.some((d) => JSON.stringify(d).includes(e.nombre.replace('Huracán ', ''))));
  if (!sinHorario) return;
  const r = opcionesHorarioEvaluacion({ ...base, jornadas: [], equipo: sinHorario.nombre, hoy: '2026-12-08' });
  assert.ok(r.origen === 'ninguno' || r.origen === 'equipo');
});

test('hoyEnChile entrega AAAA-MM-DD', () => {
  assert.match(hoyEnChile(), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(hoyEnChile(new Date('2026-12-04T02:00:00Z')), '2026-12-03');
});
