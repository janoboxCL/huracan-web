import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CAMPOS, esMenorDeEdad, limpiarDatos, rutValido, sinCamposOcultos, textoRespuesta, validarFicha, type Datos } from './esquema.ts';

const HOY = new Date('2026-12-03T12:00:00');

/** Ficha mínima válida de una mayor de edad que no ha practicado. */
function fichaMayor(): Datos {
  return {
    nombres_apellidos: 'Camila Rojas', documento_tipo: 'rut', documento: '12.345.678-5', fecha_nacimiento: '2000-05-10', nacionalidad: 'Chilena', comuna: 'La Cisterna',
    direccion: 'Calle 1 123', telefono: '+56912345678', correo: 'camila@ejemplo.cl', ocupacion: 'Universidad', responsable_pagos: 'Camila Rojas',
    practicado: 'no', competencias: 'no', motivo: 'Quiero competir', interes_internacional: 'si', clases_extra: 'no',
    salud_condicion: 'no', salud_alergias: 'no', salud_medicamentos: 'no', salud_lesiones: 'no', salud_cirugias: 'no', salud_limitacion: 'no', salud_contraindicacion: 'no',
    prevision: 'fonasa', seguro_accidentes: 'no', emergencia_nombre: 'Ana Rojas', emergencia_parentesco: 'Madre', emergencia_telefono: '+56987654321', talla_polera: 'M',
    acepta_verdad: true, acepta_informativo: true, acepta_valores: true, acepta_reglamento: true, acepta_normas: true, acepta_datos: true, firma_nombre: 'Camila Rojas',
  };
}

describe('ficha · RUT y edad', () => {
  it('valida el dígito verificador', () => {
    assert.equal(rutValido('12.345.678-5'), true);
    assert.equal(rutValido('12345678-5'), true);
    assert.equal(rutValido('12.345.678-9'), false);
    assert.equal(rutValido('abc'), false);
  });
  it('distingue menores y mayores de 18 años', () => {
    assert.equal(esMenorDeEdad('2010-01-01', HOY), true);
    assert.equal(esMenorDeEdad('2008-12-04', HOY), true);
    assert.equal(esMenorDeEdad('2008-12-03', HOY), false);
    assert.equal(esMenorDeEdad('no-es-fecha', HOY), true);
  });
});

describe('ficha · validación', () => {
  it('una ficha completa de mayor de edad no tiene errores', () => {
    assert.deepEqual(validarFicha(fichaMayor(), { esMenor: false }, HOY), {});
  });
  it('en un menor exige los datos del apoderado', () => {
    const e = validarFicha({ ...fichaMayor(), fecha_nacimiento: '2012-03-04' }, { esMenor: true }, HOY);
    assert.ok(e['apoderado_nombre'] && e['apoderado_rut'] && e['apoderado_parentesco'] && e['apoderado_telefono'] && e['apoderado_correo']);
  });
  it('si ha practicado pide club y años; si no, no los exige', () => {
    const e = validarFicha({ ...fichaMayor(), practicado: 'si' }, { esMenor: false }, HOY);
    assert.ok(e['club_anterior'] && e['anios_experiencia']);
  });
  it('un «sí» de salud exige el detalle', () => {
    const e = validarFicha({ ...fichaMayor(), salud_alergias: 'si' }, { esMenor: false }, HOY);
    assert.ok(e['salud_alergias_detalle']);
    assert.deepEqual(validarFicha({ ...fichaMayor(), salud_alergias: 'si', salud_alergias_detalle: 'Maní' }, { esMenor: false }, HOY), {});
  });
  it('las declaraciones obligatorias deben estar marcadas, pero la de imagen es voluntaria', () => {
    const d = { ...fichaMayor(), acepta_datos: false };
    assert.ok(validarFicha(d, { esMenor: false }, HOY)['acepta_datos']);
    assert.equal(validarFicha(fichaMayor(), { esMenor: false }, HOY)['acepta_imagen'], undefined);
  });
  it('rechaza RUT con dígito incorrecto, pero acepta pasaporte', () => {
    assert.ok(validarFicha({ ...fichaMayor(), documento: '12.345.678-9' }, { esMenor: false }, HOY)['documento']);
    assert.deepEqual(validarFicha({ ...fichaMayor(), documento_tipo: 'pasaporte', documento: 'P1234567' }, { esMenor: false }, HOY), {});
  });
  it('valida correo, teléfono y fecha futura', () => {
    const e = validarFicha({ ...fichaMayor(), correo: 'x', telefono: '12', fecha_nacimiento: '2030-01-01' }, { esMenor: false }, HOY);
    assert.ok(e['correo'] && e['telefono'] && e['fecha_nacimiento']);
  });
});

describe('ficha · limpieza', () => {
  it('descarta claves desconocidas y recorta textos', () => {
    const d = limpiarDatos({ nombres_apellidos: '  Camila   Rojas ', intruso: 'x', acepta_datos: 'true', acepta_verdad: true, talla_polera: 'M'.repeat(100) });
    assert.equal(d['nombres_apellidos'], 'Camila Rojas');
    assert.equal(d['intruso'], undefined);
    assert.equal(d['acepta_datos'], false);
    assert.equal(d['acepta_verdad'], true);
    assert.equal(String(d['talla_polera']).length, 20);
  });
  it('quita las respuestas de campos que no aplican', () => {
    const d = sinCamposOcultos({ ...fichaMayor(), practicado: 'no', club_anterior: 'Club', salud_alergias: 'no', salud_alergias_detalle: 'resto' }, { esMenor: false });
    assert.equal(d['club_anterior'], undefined);
    assert.equal(d['salud_alergias_detalle'], undefined);
  });
  it('muestra las respuestas legibles', () => {
    const c = CAMPOS.find((x) => x.id === 'salud_alergias');
    assert.ok(c);
    assert.equal(textoRespuesta(c, { salud_alergias: 'si', salud_alergias_detalle: 'Maní' }), 'Sí: Maní');
  });
});
