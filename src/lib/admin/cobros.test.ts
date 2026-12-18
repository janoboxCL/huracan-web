/* Pruebas del reparto de pagos entre cobros (`npm test`). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cobrosDesdeDesglose, cobrosEfectivos, fechaPrimerPago, montoSugerido, repartir, repartosPorPostulacion, textoPago } from './cobros.ts';
import type { Cobro } from './tipos.ts';

const cobro = (id: string, concepto: string, monto: number, orden: number): Cobro => ({ id, postulacion_id: 'p', concepto, monto, orden, creado_en: '2026-12-18T10:00:00Z' });
const COBROS = [cobro('ins', 'Inscripción', 15000, 10), cobro('men', 'Mensualidad', 32000, 20), cobro('ves', 'Vestimenta · cuota 1', 25000, 30)];

test('sin pagos: todo pendiente y estado «sin pagos»', () => {
  const r = repartir(COBROS, []);
  assert.equal(r.total, 72000);
  assert.equal(r.saldo, 72000);
  assert.equal(r.estado, 'sin-pagos');
  assert.deepEqual(r.lineas.map((l) => l.estado), ['pendiente', 'pendiente', 'pendiente']);
});

test('un abono se aplica en orden y deja el cobro siguiente abonado', () => {
  const r = repartir(COBROS, [{ monto: 40000, cobro_id: null }]);
  assert.deepEqual(r.lineas.map((l) => [l.estado, l.pagado]), [['pagado', 15000], ['abonado', 25000], ['pendiente', 0]]);
  assert.equal(r.saldo, 32000);
  assert.equal(r.estado, 'debe');
});

test('un pago asignado cubre su cobro primero; lo que sobra pasa a la bolsa', () => {
  const r = repartir(COBROS, [{ monto: 30000, cobro_id: 'ves' }]);
  assert.deepEqual(r.lineas.map((l) => [l.cobro.id, l.pagado]), [['ins', 5000], ['men', 0], ['ves', 25000]]);
});

test('pagar todo deja «al día»; pagar de más deja saldo a favor', () => {
  assert.equal(repartir(COBROS, [{ monto: 72000, cobro_id: null }]).estado, 'al-dia');
  const r = repartir(COBROS, [{ monto: 50000, cobro_id: null }, { monto: 30000, cobro_id: 'men' }]);
  assert.equal(r.estado, 'a-favor');
  assert.equal(r.saldo, -8000);
  assert.ok(r.lineas.every((l) => l.estado === 'pagado'));
});

test('un pago asignado a un cobro que ya no existe cuenta como abono', () => {
  const r = repartir(COBROS, [{ monto: 15000, cobro_id: 'borrado' }]);
  assert.equal(r.lineas[0]?.estado, 'pagado');
});

test('el orden de los cobros manda, no el orden en que llegan', () => {
  const desordenados = [COBROS[2]!, COBROS[0]!, COBROS[1]!];
  assert.equal(repartir(desordenados, [{ monto: 15000, cobro_id: null }]).lineas[0]?.cobro.id, 'ins');
});

test('cobros desde el desglose: del equipo asignado, sin montos en cero, con cinta solo si corresponde', () => {
  const desglose = [
    { equipo: 'A', inscripcion: 15000, mensualidad: 32000, ropaPrimeraCuota: 25000, cinta: 0, total: 72000 },
    { equipo: 'B', inscripcion: 15000, mensualidad: 45000, ropaPrimeraCuota: 25000, cinta: 10000, total: 95000 },
  ];
  assert.deepEqual(cobrosDesdeDesglose(desglose, 'B').map((c) => [c.concepto, c.monto]), [
    ['Inscripción', 15000],
    ['Mensualidad', 45000],
    ['Vestimenta de entrenamiento · cuota 1', 25000],
    ['Cinta de entrenamiento', 10000],
  ]);
  assert.equal(cobrosDesdeDesglose(desglose, null).length, 3);
  assert.equal(cobrosDesdeDesglose(desglose, 'Otro')[1]?.monto, 32000);
  assert.deepEqual(cobrosDesdeDesglose('basura', 'A'), []);
});

test('cobros efectivos: los guardados mandan; si no hay, se proponen desde el desglose', () => {
  const desglose = [{ equipo: 'A', inscripcion: 15000, mensualidad: 32000, ropaPrimeraCuota: 25000, cinta: 0, total: 72000 }];
  assert.equal(cobrosEfectivos(COBROS, desglose, 'A', 'p').propuestos, false);
  const e = cobrosEfectivos([], desglose, 'A', 'p');
  assert.equal(e.propuestos, true);
  assert.equal(e.cobros.length, 3);
});

test('monto sugerido y fecha del primer pago', () => {
  assert.equal(montoSugerido(repartir(COBROS, [{ monto: 40000, cobro_id: null }])), 32000);
  assert.equal(montoSugerido(repartir(COBROS, [{ monto: 72000, cobro_id: null }])), null);
  assert.equal(fechaPrimerPago([{ fecha: '2026-12-20' }, { fecha: '2026-12-18' }]), '2026-12-18');
  assert.equal(fechaPrimerPago([]), null);
});

test('repartos por postulación y texto del estado de pago', () => {
  const desglose = [{ equipo: 'A', inscripcion: 15000, mensualidad: 32000, ropaPrimeraCuota: 25000, cinta: 0, total: 72000 }];
  const ps = [
    { id: 'p', desglose, equipo_asignado: 'A', equipos_sugeridos: ['A'] },
    { id: 'q', desglose, equipo_asignado: null, equipos_sugeridos: ['A'] },
  ];
  const pagos = [{ id: 'x', postulacion_id: 'p', concepto: 'Abono', monto: 40000, fecha: '2026-12-18', medio: 'transferencia' as const, cobro_id: null, nota: null, comprobante_url: null, confirmado_por: null, confirmado_en: null, creado_en: '' }];
  const m = repartosPorPostulacion(ps, [], pagos);
  assert.equal(textoPago(m.get('p')!), 'Debe $32.000');
  assert.equal(textoPago(m.get('q')!), 'Sin pagos');
  assert.equal(textoPago({ estado: 'a-favor', saldo: -8000 }), 'A favor $8.000');
  assert.equal(textoPago({ estado: 'al-dia', saldo: 0 }), 'Al día');
});
