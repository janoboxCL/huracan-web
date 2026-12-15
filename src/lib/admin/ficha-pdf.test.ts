import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bloquesFichaPdf, generarFichaPdf, paraPdf } from './ficha-pdf.ts';
import type { Ficha, Pago, Postulacion } from './tipos.ts';

const post: Postulacion = {
  id: 'id-1', codigo: 'HUR-ABC234', estado: 'pago_confirmado', atleta_nombre: 'Sofía', atleta_apellido: 'Núñez Pérez', fecha_nacimiento: '2016-05-04', edad_2027: 11, sexo: 'dama',
  comuna: 'San Miguel', es_antiguo: false, experiencia: 'con', club_anterior: 'Club Ñandú', anios_experiencia: 3, posicion: null, habilidades: ['n2-handvault'], modalidad_deseada: null,
  equipo_interes: null, tipo_postulacion: 'individual', promociones_declaradas: ['hermanos'], contacto_nombre: 'María Pérez', contacto_parentesco: 'madre', contacto_telefono: '+56912345678',
  contacto_correo: 'familia@ejemplo.cl', programa_sugerido: 'prep', equipos_sugeridos: ['Huracán Xtreme Force'], jornada_id: null, jornada_tipo: 'por-asignar', equipo_evaluacion: null,
  evaluacion_horario: 'Viernes 4 de diciembre, 18:00 a 20:00', evaluacion_enviada_en: '2026-12-03T22:00:00Z', monto_estimado: 95000, desglose: [], equipo_asignado: 'Huracán Xtreme Force',
  promocion_validada: null, notas_coach: 'Buena flexibilidad.', primer_entrenamiento: null, creado_en: '2026-12-01T15:00:00Z', actualizado_en: '2026-12-03T22:00:00Z',
};
const pagos: Pago[] = [{ id: 'p1', postulacion_id: 'id-1', concepto: 'Inscripción, ropa y primera mensualidad', monto: 95000, comprobante_url: null, confirmado_en: '2026-12-03T21:00:00Z', confirmado_por: 'u1', creado_en: '2026-12-03T20:00:00Z' } as Pago];
const ficha: Ficha = { postulacion_id: 'id-1', datos: { talla_polera: 'M', acepta_imagen: true }, completada_en: null, enlace_enviado_en: '2026-12-03T22:00:00Z', enlace_enviado_canal: 'correo', actualizado_en: '2026-12-03T22:00:00Z' };

test('arma los bloques con preinscripción, ficha, pagos y notas', () => {
  const titulos = bloquesFichaPdf({ postulacion: post, pagos, ficha }).map((b) => b.titulo);
  assert.deepEqual(titulos.slice(0, 3), ['Resumen', 'Atleta (preinscripción)', 'Apoderado (preinscripción)']);
  assert.ok(titulos.some((t) => t.startsWith('Ficha ·')));
  assert.ok(titulos.includes('Pagos') && titulos.includes('Notas del coach'));
});

test('sin ficha avisa que la familia aún no la completa', () => {
  const bloque = bloquesFichaPdf({ postulacion: post, pagos: [], ficha: null }).find((b) => b.titulo === 'Ficha de inscripción');
  assert.match(bloque?.nota ?? '', /todavía no completa la ficha/);
});

test('reemplaza solo lo que las fuentes estándar no tienen', () => {
  assert.equal(paraPdf('Ñandú «sí» – “ok” → 😀'), 'Ñandú «sí» – "ok" -> ?');
});

test('genera un PDF válido', async () => {
  const blob = await generarFichaPdf({ postulacion: post, pagos, ficha, ahora: new Date('2026-12-03T23:00:00Z') });
  const cabecera = Buffer.from(await blob.arrayBuffer()).subarray(0, 5).toString();
  assert.equal(cabecera, '%PDF-');
  assert.ok(blob.size > 2000);
});
