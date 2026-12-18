/* Pruebas del seguimiento de la atleta (`npm test`). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diasDesde, estadoFicha, mensajeFicha, telefonoWhatsapp, textoAntiguedad, textoExperienciaAdmin } from './seguimiento.ts';

test('días desde la preinscripción y su texto', () => {
  assert.equal(diasDesde('2026-12-05T23:30:00Z', '2026-12-15'), 10);
  assert.equal(diasDesde('2026-12-15T10:00:00Z', '2026-12-15'), 0);
  assert.equal(textoAntiguedad(0), 'hoy');
  assert.equal(textoAntiguedad(1), 'hace 1 día');
  assert.equal(textoAntiguedad(9), 'hace 9 días');
});

test('estado de la ficha', () => {
  assert.equal(estadoFicha(undefined), 'sin-enviar');
  assert.equal(estadoFicha({ postulacion_id: '1', enlace_enviado_en: '2026-12-10T10:00:00Z', completada_en: null }), 'enviada');
  assert.equal(estadoFicha({ postulacion_id: '1', enlace_enviado_en: null, completada_en: '2026-12-11T10:00:00Z' }), 'completa');
});

test('textos de experiencia, mensaje de la ficha y teléfono de WhatsApp', () => {
  assert.equal(textoExperienciaAdmin({ experiencia: 'ninguna', anios_experiencia: null, club_anterior: null }), 'Sin experiencia');
  assert.equal(textoExperienciaAdmin({ experiencia: 'con', anios_experiencia: 2, club_anterior: 'Firehouse' }), 'Con experiencia (2 años, Firehouse)');
  const m = mensajeFicha({ contacto_nombre: 'Rosa Pérez', atleta_nombre: 'Ana', atleta_apellido: 'Pérez' }, 'https://x/ficha');
  assert.match(m, /^Hola Rosa,/);
  assert.match(m, /https:\/\/x\/ficha$/);
  assert.equal(telefonoWhatsapp('+56 9 1234 5678'), '56912345678');
  assert.equal(telefonoWhatsapp('912345678'), '56912345678');
  assert.equal(telefonoWhatsapp('22345678'), null);
});
