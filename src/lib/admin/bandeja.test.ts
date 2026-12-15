/* Pruebas de la bandeja del head coach (`npm test`). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buscar,
  clasificar,
  diasDesde,
  equipoPreseleccionado,
  equiposDeVista,
  estadoFicha,
  filtrarPorEquipo,
  mensajeFicha,
  nucleoCodigo,
  proximaSesion,
  telefonoWhatsapp,
  textoExperienciaAdmin,
  tocaEnviarFicha,
} from './bandeja.ts';
import type { DiaHorario } from '../postulacion/horarios.ts';
import type { FichaResumen, Postulacion } from './tipos.ts';

function post(parcial: Partial<Postulacion>): Postulacion {
  return {
    id: 'x', codigo: 'HUR-AAAAAA', estado: 'preinscrita', atleta_nombre: 'Ana', atleta_apellido: 'Pérez', fecha_nacimiento: '2015-01-01',
    edad_2027: 12, sexo: 'dama', comuna: 'La Cisterna', es_antiguo: false, experiencia: 'ninguna', club_anterior: null, anios_experiencia: null,
    posicion: null, habilidades: [], modalidad_deseada: null, equipo_interes: null, tipo_postulacion: 'individual', promociones_declaradas: [],
    contacto_nombre: 'Rosa Pérez', contacto_parentesco: 'madre', contacto_telefono: '+56912345678', contacto_correo: 'r@x.cl',
    programa_sugerido: 'novice', equipos_sugeridos: [], jornada_id: null, jornada_tipo: 'por-asignar', equipo_evaluacion: null, evaluacion_horario: null, evaluacion_enviada_en: null, monto_estimado: 0, desglose: [],
    equipo_asignado: null, promocion_validada: null, notas_coach: null, primer_entrenamiento: null, creado_en: '2026-11-25T12:00:00Z', actualizado_en: '2026-11-25T12:00:00Z',
    ...parcial,
  };
}

const HORARIOS: DiaHorario[] = [
  { dia: 'Lunes', bloques: [{ inicio: '18:00', fin: '20:00', texto: 'Super Mafia · Blackout', tipo: 'equipo' }] },
  { dia: 'Miércoles', bloques: [{ inicio: '18:00', fin: '20:00', texto: 'Xplotion', tipo: 'equipo' }] },
  { dia: 'Sábado', bloques: [{ inicio: '10:00', fin: '12:00', texto: 'Xplotion · Blackout', tipo: 'equipo' }, { inicio: '08:00', fin: '10:00', texto: 'Gimnasia', tipo: 'extra' }] },
];

test('nucleoCodigo quita prefijo, guiones, espacios y pasa a mayúsculas', () => {
  assert.equal(nucleoCodigo('hur-4k7p2x'), '4K7P2X');
  assert.equal(nucleoCodigo(' HUR 4K7P2X '), '4K7P2X');
  assert.equal(nucleoCodigo('4k7p2x'), '4K7P2X');
});

test('buscar encuentra por código con o sin prefijo, y por nombre sin tildes', () => {
  const lista = [post({ id: '1', codigo: 'HUR-4K7P2X', atleta_nombre: 'María José', atleta_apellido: 'Núñez' }), post({ id: '2', codigo: 'HUR-ZZZZZZ', atleta_nombre: 'Sofía' })];
  assert.deepEqual(buscar(lista, 'hur-4k7p2x').map((p) => p.id), ['1']);
  assert.deepEqual(buscar(lista, '4K7P2X').map((p) => p.id), ['1']);
  assert.deepEqual(buscar(lista, 'k7p').map((p) => p.id), ['1']);
  assert.deepEqual(buscar(lista, 'maria jose').map((p) => p.id), ['1']);
  assert.deepEqual(buscar(lista, 'sofia').map((p) => p.id), ['2']);
  assert.equal(buscar(lista, '').length, 2);
});

test('buscar acepta el mensaje de WhatsApp pegado completo', () => {
  const lista = [post({ id: '1', codigo: 'HUR-4K7P2X' }), post({ id: '2', codigo: 'HUR-ZZZZZZ', atleta_nombre: 'Código' })];
  const pegado = 'Hola Franco, quiero inscribir a Ana Pérez en Huracán All Stars 2027.\nCódigo: HUR-4K7P2X\nEdad: 12 años';
  assert.deepEqual(buscar(lista, pegado).map((p) => p.id), ['1']);
});

test('equipoPreseleccionado: el asignado o el primer sugerido', () => {
  assert.equal(equipoPreseleccionado(post({ equipos_sugeridos: ['A', 'B'] })), 'A');
  assert.equal(equipoPreseleccionado(post({ equipos_sugeridos: ['A', 'B'], equipo_asignado: 'B' })), 'B');
  assert.equal(equipoPreseleccionado(post({})), null);
});

test('proximaSesion: hoy si el equipo entrena hoy, si no el próximo día de su horario', () => {
  /* 2026-12-14 es lunes; 2026-12-15 martes; 2026-12-19 sábado. */
  assert.equal(proximaSesion('Huracán Blackout', HORARIOS, '2026-12-14'), '2026-12-14');
  assert.equal(proximaSesion('Huracán Blackout', HORARIOS, '2026-12-15'), '2026-12-19');
  assert.equal(proximaSesion('Huracán Xplotion', HORARIOS, '2026-12-15'), '2026-12-16');
  assert.equal(proximaSesion('Huracán Xplotion', HORARIOS, '2026-12-20'), '2026-12-23');
});

test('proximaSesion: null si el equipo no tiene horario o solo aparece en bloques que no son de equipo', () => {
  assert.equal(proximaSesion('Huracán Spirit', HORARIOS, '2026-12-15'), null);
  assert.equal(proximaSesion('Huracán Gimnasia', HORARIOS, '2026-12-15'), null);
});

test('diasDesde cuenta días completos', () => {
  assert.equal(diasDesde('2026-12-05T23:30:00Z', '2026-12-15'), 10);
  assert.equal(diasDesde('2026-12-15T10:00:00Z', '2026-12-15'), 0);
});

test('estado de la ficha y cuándo toca enviarla', () => {
  const sin: FichaResumen | undefined = undefined;
  const enviada: FichaResumen = { postulacion_id: '1', enlace_enviado_en: '2026-12-10T10:00:00Z', completada_en: null };
  const completa: FichaResumen = { postulacion_id: '1', enlace_enviado_en: '2026-12-10T10:00:00Z', completada_en: '2026-12-11T10:00:00Z' };
  assert.equal(estadoFicha(sin), 'sin-enviar');
  assert.equal(estadoFicha(enviada), 'enviada');
  assert.equal(estadoFicha(completa), 'completa');

  const inscrita = post({ estado: 'asignada', equipo_asignado: 'A', primer_entrenamiento: '2026-12-14' });
  assert.equal(tocaEnviarFicha(inscrita, sin, '2026-12-14'), true);
  assert.equal(tocaEnviarFicha(inscrita, sin, '2026-12-13'), false);
  assert.equal(tocaEnviarFicha(inscrita, enviada, '2026-12-20'), false);
  assert.equal(tocaEnviarFicha({ ...inscrita, primer_entrenamiento: null }, sin, '2026-12-20'), false);
  assert.equal(tocaEnviarFicha({ ...inscrita, estado: 'preinscrita' }, sin, '2026-12-20'), false);
});

test('clasificar reparte las vistas y ordena pendientes de la más antigua a la más nueva', () => {
  const lista = [
    post({ id: 'n', creado_en: '2026-12-10T10:00:00Z' }),
    post({ id: 'v', creado_en: '2026-11-27T10:00:00Z', estado: 'pago_confirmado' }),
    post({ id: 'i', estado: 'asignada', equipo_asignado: 'Huracán Xplotion', primer_entrenamiento: '2026-12-12' }),
    post({ id: 'j', estado: 'asignada', equipo_asignado: 'Huracán Blackout', primer_entrenamiento: '2026-12-30' }),
    post({ id: 'c', estado: 'cancelada' }),
  ];
  const c = clasificar(lista, new Map(), '2026-12-15');
  assert.deepEqual(c.pendientes.map((p) => p.id), ['v', 'n']);
  assert.deepEqual(c.inscritas.map((p) => p.id), ['j', 'i']);
  assert.deepEqual(c.ficha.map((p) => p.id), ['i']);
  assert.deepEqual(c['no-siguio'].map((p) => p.id), ['c']);
});

test('equipos y filtro por vista: sugeridos en pendientes, asignados en las demás', () => {
  const lista = [post({ id: '1', equipos_sugeridos: ['B', 'A'] }), post({ id: '2', equipos_sugeridos: ['A'], estado: 'asignada', equipo_asignado: 'C' })];
  assert.deepEqual(equiposDeVista(lista, 'pendientes'), ['A', 'B']);
  assert.deepEqual(equiposDeVista(lista, 'inscritas'), ['C']);
  assert.deepEqual(filtrarPorEquipo(lista, 'pendientes', 'A').map((p) => p.id), ['1', '2']);
  assert.deepEqual(filtrarPorEquipo(lista, 'inscritas', 'C').map((p) => p.id), ['2']);
  assert.equal(filtrarPorEquipo(lista, 'pendientes', '').length, 2);
});

test('textos de experiencia, mensaje de la ficha y teléfono de WhatsApp', () => {
  assert.equal(textoExperienciaAdmin(post({ experiencia: 'ninguna' })), 'Sin experiencia');
  assert.equal(textoExperienciaAdmin(post({ experiencia: 'con', anios_experiencia: 2, club_anterior: 'Firehouse' })), 'Con experiencia (2 años, Firehouse)');
  assert.equal(textoExperienciaAdmin(post({ experiencia: 'con', anios_experiencia: 1, club_anterior: null })), 'Con experiencia (1 año)');
  const m = mensajeFicha(post({ contacto_nombre: 'Rosa Pérez', atleta_nombre: 'Ana', atleta_apellido: 'Pérez' }), 'https://x/ficha');
  assert.match(m, /^Hola Rosa,/);
  assert.match(m, /https:\/\/x\/ficha$/);
  assert.equal(telefonoWhatsapp('+56 9 1234 5678'), '56912345678');
  assert.equal(telefonoWhatsapp('912345678'), '56912345678');
  assert.equal(telefonoWhatsapp('22345678'), null);
});
