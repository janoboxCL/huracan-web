/* Esquema de la ficha de inscripción definitiva (temporada 2027).
   Un solo origen para el formulario público (`/ficha`), la validación del servidor y la vista
   del CRM. Los campos salen de la ficha del club; lo que ya se pregunta en la preinscripción
   (modalidad, equipos, tipo de postulación, promociones) no se repite: el head coach asigna el equipo.

   Valores: texto como string; casillas como boolean; «sino-detalle» guarda 'si' | 'no' en `id` y la
   explicación en `${id}_detalle`. */

export type TipoCampo = 'texto' | 'textarea' | 'fecha' | 'tel' | 'correo' | 'numero' | 'select' | 'sino' | 'sino-detalle' | 'check';
export type Valor = string | boolean | undefined;
export type Datos = Record<string, Valor>;
export interface Contexto {
  /** El atleta es menor de 18 años a la fecha de hoy. */
  esMenor: boolean;
}

export interface Opcion {
  valor: string;
  texto: string;
}

export interface Campo {
  id: string;
  etiqueta: string;
  tipo: TipoCampo;
  seccion: string;
  obligatorio?: boolean | ((d: Datos, c: Contexto) => boolean);
  mostrarSi?: (d: Datos, c: Contexto) => boolean;
  opciones?: Opcion[];
  ayuda?: string;
  placeholder?: string;
  autocomplete?: string;
  /** Largo máximo del texto. */
  max?: number;
  /** Rango para `numero`. */
  rango?: [number, number];
  /** Validación adicional; devuelve el mensaje de error o `null`. */
  validar?: (valor: string, d: Datos) => string | null;
}

export interface Seccion {
  id: string;
  titulo: string;
  intro?: string;
}

const SI_NO: Opcion[] = [
  { valor: 'si', texto: 'Sí' },
  { valor: 'no', texto: 'No' },
];

/** RUT chileno con dígito verificador (módulo 11). Acepta puntos y guion. */
export function rutValido(texto: string): boolean {
  const limpio = texto.replace(/[.\s-]/g, '').toUpperCase();
  if (!/^\d{7,8}[\dK]$/.test(limpio)) return false;
  const cuerpo = limpio.slice(0, -1);
  const dv = limpio.slice(-1);
  let suma = 0;
  let factor = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const resto = 11 - (suma % 11);
  const esperado = resto === 11 ? '0' : resto === 10 ? 'K' : String(resto);
  return dv === esperado;
}

const validarRut = (v: string): string | null => (rutValido(v) ? null : 'Revisa el RUT: el dígito verificador no coincide.');
const validarDocumento = (v: string, d: Datos): string | null => (d['documento_tipo'] === 'rut' ? validarRut(v) : v.length < 5 ? 'Escribe el número del pasaporte completo.' : null);

/** Menor de 18 años a la fecha indicada. Una fecha inválida se trata como menor (pide los datos del apoderado). */
export function esMenorDeEdad(fechaNacimiento: string, hoy: Date): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fechaNacimiento);
  if (!m) return true;
  const [, a, mes, dia] = m;
  let edad = hoy.getFullYear() - Number(a);
  if (hoy.getMonth() + 1 < Number(mes) || (hoy.getMonth() + 1 === Number(mes) && hoy.getDate() < Number(dia))) edad -= 1;
  return edad < 18;
}

const siEs = (campo: string, valor = 'si') => (d: Datos) => d[campo] === valor;
const menor = (_: Datos, c: Contexto) => c.esMenor;

export const SECCIONES: Seccion[] = [
  { id: 'atleta', titulo: '1 · Datos personales del atleta' },
  { id: 'apoderado', titulo: '2 · Apoderado o representante legal', intro: 'Obligatorio para menores de edad.' },
  { id: 'deportivo', titulo: '3 · Antecedentes deportivos' },
  { id: 'temporada', titulo: '4 · Temporada 2027', intro: 'El equipo lo asigna el head coach después de la evaluación; aquí solo necesitamos tu disponibilidad.' },
  { id: 'salud', titulo: '5 · Antecedentes de salud', intro: 'Esta información es confidencial: solo la ve el equipo de coaches y administración del club.' },
  { id: 'emergencia', titulo: '6 · Contacto de emergencia' },
  { id: 'vestuario', titulo: '7 · Vestuario deportivo tentativo', intro: 'Las tallas son tentativas; se confirman al probar el vestuario.' },
  { id: 'conocio', titulo: '8 · Sobre tu llegada al club' },
  { id: 'autorizaciones', titulo: '9 · Autorizaciones y compromisos' },
  { id: 'firma', titulo: '10 · Formalización de la inscripción', intro: 'La fecha de inscripción se registra automáticamente al enviar la ficha.' },
];

const sd = (id: string, etiqueta: string, seccion: string, detalleEtiqueta = 'Cuéntanos más'): Campo => ({ id, etiqueta, tipo: 'sino-detalle', seccion, obligatorio: true, ayuda: detalleEtiqueta, max: 400 });

export const CAMPOS: Campo[] = [
  /* 1 · Atleta */
  { id: 'nombres_apellidos', etiqueta: 'Nombres y apellidos', tipo: 'texto', seccion: 'atleta', obligatorio: true, autocomplete: 'name', max: 120 },
  { id: 'documento_tipo', etiqueta: 'Documento de identidad', tipo: 'select', seccion: 'atleta', obligatorio: true, opciones: [{ valor: 'rut', texto: 'RUT' }, { valor: 'pasaporte', texto: 'Pasaporte' }] },
  { id: 'documento', etiqueta: 'Número de RUT o pasaporte', tipo: 'texto', seccion: 'atleta', obligatorio: true, max: 20, placeholder: '12.345.678-5', validar: validarDocumento },
  { id: 'fecha_nacimiento', etiqueta: 'Fecha de nacimiento', tipo: 'fecha', seccion: 'atleta', obligatorio: true },
  { id: 'nacionalidad', etiqueta: 'Nacionalidad', tipo: 'texto', seccion: 'atleta', obligatorio: true, max: 60 },
  { id: 'comuna', etiqueta: 'Comuna de residencia', tipo: 'texto', seccion: 'atleta', obligatorio: true, max: 60 },
  { id: 'direccion', etiqueta: 'Dirección particular', tipo: 'texto', seccion: 'atleta', obligatorio: true, autocomplete: 'street-address', max: 160 },
  { id: 'telefono', etiqueta: 'Teléfono del atleta', tipo: 'tel', seccion: 'atleta', obligatorio: (_, c) => !c.esMenor, autocomplete: 'tel', max: 20, ayuda: 'Obligatorio para mayores de edad.' },
  { id: 'correo', etiqueta: 'Correo electrónico del atleta', tipo: 'correo', seccion: 'atleta', obligatorio: (_, c) => !c.esMenor, autocomplete: 'email', max: 120, ayuda: 'Obligatorio para mayores de edad.' },
  { id: 'ocupacion', etiqueta: 'Establecimiento educacional, universidad u ocupación', tipo: 'texto', seccion: 'atleta', obligatorio: true, max: 120 },

  /* 2 · Apoderado */
  { id: 'apoderado_nombre', etiqueta: 'Nombre completo', tipo: 'texto', seccion: 'apoderado', obligatorio: menor, max: 120 },
  { id: 'apoderado_rut', etiqueta: 'RUT', tipo: 'texto', seccion: 'apoderado', obligatorio: menor, max: 20, placeholder: '12.345.678-5', validar: validarRut },
  { id: 'apoderado_parentesco', etiqueta: 'Parentesco con el atleta', tipo: 'texto', seccion: 'apoderado', obligatorio: menor, max: 40 },
  { id: 'apoderado_telefono', etiqueta: 'Teléfono', tipo: 'tel', seccion: 'apoderado', obligatorio: menor, autocomplete: 'tel', max: 20 },
  { id: 'apoderado_correo', etiqueta: 'Correo electrónico', tipo: 'correo', seccion: 'apoderado', obligatorio: menor, max: 120 },
  { id: 'responsable_pagos', etiqueta: 'Nombre del responsable de los pagos', tipo: 'texto', seccion: 'apoderado', obligatorio: true, max: 120 },

  /* 3 · Deportivos */
  { id: 'practicado', etiqueta: '¿Has practicado cheerleading anteriormente?', tipo: 'sino', seccion: 'deportivo', obligatorio: true },
  { id: 'club_anterior', etiqueta: '¿En qué club o establecimiento?', tipo: 'texto', seccion: 'deportivo', obligatorio: siEs('practicado'), mostrarSi: siEs('practicado'), max: 120 },
  { id: 'anios_experiencia', etiqueta: '¿Cuántos años de experiencia tienes?', tipo: 'numero', seccion: 'deportivo', obligatorio: siEs('practicado'), mostrarSi: siEs('practicado'), rango: [0, 40] },
  { id: 'categorias_niveles', etiqueta: '¿En qué categorías y niveles has participado?', tipo: 'texto', seccion: 'deportivo', mostrarSi: siEs('practicado'), max: 200 },
  {
    id: 'posicion',
    etiqueta: '¿Qué posición desempeñas?',
    tipo: 'select',
    seccion: 'deportivo',
    opciones: [
      { valor: 'flyer', texto: 'Flyer' },
      { valor: 'base-principal', texto: 'Base principal' },
      { valor: 'base-secundaria', texto: 'Base secundaria' },
      { valor: 'backspot', texto: 'Backspot' },
      { valor: 'ninguna', texto: 'Aún no tengo posición' },
    ],
  },
  { id: 'habilidades_gimnasia', etiqueta: '¿Qué habilidades de gimnasia dominas actualmente?', tipo: 'textarea', seccion: 'deportivo', max: 500 },
  { id: 'otro_deporte', etiqueta: '¿Practicas algún otro deporte?', tipo: 'texto', seccion: 'deportivo', max: 120 },
  {
    id: 'competencias',
    etiqueta: '¿Has participado en competencias nacionales o internacionales?',
    tipo: 'select',
    seccion: 'deportivo',
    obligatorio: true,
    opciones: [
      { valor: 'no', texto: 'No' },
      { valor: 'nacionales', texto: 'Nacionales' },
      { valor: 'internacionales', texto: 'Internacionales' },
      { valor: 'ambas', texto: 'Nacionales e internacionales' },
    ],
  },
  { id: 'motivo', etiqueta: '¿Por qué decidiste ingresar a Huracán All Stars? ¿Qué te motivó a inscribirte?', tipo: 'textarea', seccion: 'deportivo', obligatorio: true, max: 600 },

  /* 4 · Temporada 2027 */
  { id: 'interes_internacional', etiqueta: '¿Tienes interés en participar en competencias internacionales?', tipo: 'sino', seccion: 'temporada', obligatorio: true },
  { id: 'clases_extra', etiqueta: '¿Tienes disponibilidad para asistir a clases extras?', tipo: 'sino', seccion: 'temporada', obligatorio: true },
  { id: 'restriccion_horarios', etiqueta: '¿Tienes alguna restricción de horarios?', tipo: 'textarea', seccion: 'temporada', max: 400, ayuda: 'Por ejemplo, días en que no puedes asistir.' },

  /* 5 · Salud */
  sd('salud_condicion', '¿Presentas alguna enfermedad o condición médica relevante para la práctica deportiva?', 'salud', 'Indica cuál'),
  sd('salud_alergias', '¿Tienes alguna alergia?', 'salud', 'Indica a qué'),
  sd('salud_medicamentos', '¿Consumes medicamentos de manera permanente?', 'salud', 'Indica cuáles'),
  sd('salud_lesiones', '¿Has sufrido lesiones deportivas?', 'salud', 'Indica cuáles y cuándo'),
  sd('salud_cirugias', '¿Has sido sometido a alguna intervención quirúrgica relevante?', 'salud', 'Indica cuál y cuándo'),
  sd('salud_limitacion', '¿Presentas alguna limitación física?', 'salud', 'Indica cuál'),
  sd('salud_contraindicacion', '¿Tienes alguna contraindicación médica para realizar actividad física?', 'salud', 'Indica cuál'),
  {
    id: 'prevision',
    etiqueta: 'Previsión de salud',
    tipo: 'select',
    seccion: 'salud',
    obligatorio: true,
    opciones: [
      { valor: 'fonasa', texto: 'Fonasa' },
      { valor: 'isapre', texto: 'Isapre' },
      { valor: 'otra', texto: 'Otra' },
      { valor: 'ninguna', texto: 'Sin previsión' },
    ],
  },
  { id: 'prevision_detalle', etiqueta: 'Nombre de la Isapre o previsión', tipo: 'texto', seccion: 'salud', obligatorio: (d) => d['prevision'] === 'isapre' || d['prevision'] === 'otra', mostrarSi: (d) => d['prevision'] === 'isapre' || d['prevision'] === 'otra', max: 80 },
  { id: 'seguro_accidentes', etiqueta: '¿Cuentas con seguro de accidentes?', tipo: 'sino', seccion: 'salud', obligatorio: true },
  { id: 'observaciones_medicas', etiqueta: 'Observaciones médicas relevantes', tipo: 'textarea', seccion: 'salud', max: 600 },

  /* 6 · Emergencia */
  { id: 'emergencia_nombre', etiqueta: 'Nombre completo', tipo: 'texto', seccion: 'emergencia', obligatorio: true, max: 120 },
  { id: 'emergencia_parentesco', etiqueta: 'Parentesco', tipo: 'texto', seccion: 'emergencia', obligatorio: true, max: 40 },
  { id: 'emergencia_telefono', etiqueta: 'Teléfono principal', tipo: 'tel', seccion: 'emergencia', obligatorio: true, max: 20 },
  { id: 'emergencia_telefono_alt', etiqueta: 'Teléfono alternativo', tipo: 'tel', seccion: 'emergencia', max: 20 },

  /* 7 · Vestuario */
  { id: 'talla_polera', etiqueta: 'Talla de polera', tipo: 'texto', seccion: 'vestuario', obligatorio: true, max: 20, placeholder: 'Ejemplo: S, M o 12' },
  { id: 'talla_short', etiqueta: 'Talla de short o calza', tipo: 'texto', seccion: 'vestuario', max: 20 },
  { id: 'talla_poleron', etiqueta: 'Talla de polerón', tipo: 'texto', seccion: 'vestuario', max: 20 },
  { id: 'talla_uniforme', etiqueta: 'Talla de uniforme de competencia', tipo: 'texto', seccion: 'vestuario', max: 20 },
  { id: 'calzado', etiqueta: 'Número de calzado', tipo: 'texto', seccion: 'vestuario', max: 10 },

  /* 8 · Cómo conoció el club */
  {
    id: 'conocio',
    etiqueta: '¿Cómo conociste a Huracán All Stars?',
    tipo: 'select',
    seccion: 'conocio',
    opciones: [
      { valor: 'instagram', texto: 'Instagram' },
      { valor: 'tiktok', texto: 'TikTok' },
      { valor: 'facebook', texto: 'Facebook' },
      { valor: 'google', texto: 'Google' },
      { valor: 'web', texto: 'Página web' },
      { valor: 'recomendacion', texto: 'Recomendación de un amigo o familiar' },
      { valor: 'competencias', texto: 'Competencias de cheerleading' },
      { valor: 'publicidad', texto: 'Publicidad' },
      { valor: 'otro', texto: 'Otro' },
    ],
  },
  { id: 'conocio_detalle', etiqueta: 'Cuéntanos cómo', tipo: 'texto', seccion: 'conocio', mostrarSi: (d) => d['conocio'] === 'otro', max: 120 },

  /* 9 · Autorizaciones */
  { id: 'acepta_verdad', etiqueta: 'Declaro que la información proporcionada es verdadera.', tipo: 'check', seccion: 'autorizaciones', obligatorio: true },
  { id: 'acepta_informativo', etiqueta: 'He leído el informativo de la temporada 2027.', tipo: 'check', seccion: 'autorizaciones', obligatorio: true },
  { id: 'acepta_valores', etiqueta: 'Conozco y acepto los valores y compromisos económicos y de tiempo.', tipo: 'check', seccion: 'autorizaciones', obligatorio: true },
  { id: 'acepta_reglamento', etiqueta: 'He leído y acepto el reglamento interno del club.', tipo: 'check', seccion: 'autorizaciones', obligatorio: true },
  { id: 'acepta_normas', etiqueta: 'Me comprometo a respetar las normas de asistencia, puntualidad y convivencia.', tipo: 'check', seccion: 'autorizaciones', obligatorio: true },
  { id: 'acepta_datos', etiqueta: 'Autorizo el tratamiento de mis datos personales para fines administrativos y deportivos.', tipo: 'check', seccion: 'autorizaciones', obligatorio: true },
  { id: 'acepta_imagen', etiqueta: 'Autorizo voluntariamente el uso de fotografías y videos con fines institucionales y publicitarios.', tipo: 'check', seccion: 'autorizaciones', ayuda: 'Es voluntaria: no marcarla no afecta tu inscripción.' },

  /* 10 · Formalización */
  { id: 'firma_nombre', etiqueta: 'Firma electrónica: escribe tu nombre completo (o el del apoderado, si el atleta es menor)', tipo: 'texto', seccion: 'firma', obligatorio: true, max: 120, ayuda: 'Al escribirlo y enviar la ficha, aceptas electrónicamente lo declarado arriba.' },
];

const DETALLE = (id: string) => `${id}_detalle`;
const SUFIJO_DETALLE = '_detalle';

/** Todas las claves que puede traer una ficha, incluidas las de detalle. */
const CLAVES = new Set<string>(CAMPOS.flatMap((c) => (c.tipo === 'sino-detalle' ? [c.id, DETALLE(c.id)] : [c.id])));
const CAMPO_POR_CLAVE = new Map<string, Campo>(CAMPOS.flatMap((c) => (c.tipo === 'sino-detalle' ? [[c.id, c], [DETALLE(c.id), c]] : [[c.id, c]])) as [string, Campo][]);

export const campoVisible = (c: Campo, d: Datos, ctx: Contexto): boolean => (c.mostrarSi ? c.mostrarSi(d, ctx) : true);
const esObligatorio = (c: Campo, d: Datos, ctx: Contexto): boolean => (typeof c.obligatorio === 'function' ? c.obligatorio(d, ctx) : Boolean(c.obligatorio));

/** Se queda solo con las claves conocidas y recorta los textos. No valida: sirve también para borradores. */
export function limpiarDatos(crudo: unknown): Datos {
  const salida: Datos = {};
  if (typeof crudo !== 'object' || crudo === null) return salida;
  for (const [clave, valor] of Object.entries(crudo as Record<string, unknown>)) {
    if (!CLAVES.has(clave)) continue;
    const campo = CAMPO_POR_CLAVE.get(clave);
    if (!campo) continue;
    if (campo.tipo === 'check') {
      salida[clave] = valor === true;
    } else if (typeof valor === 'string') {
      const max = clave.endsWith(SUFIJO_DETALLE) && campo.tipo === 'sino-detalle' ? 400 : (campo.max ?? 200);
      const texto = valor.trim().replace(/[ \t]+/g, ' ').slice(0, max);
      if (texto !== '') salida[clave] = texto;
    }
  }
  return salida;
}

/** Quita las respuestas de campos que no aplican (por ejemplo, el club anterior de quien no ha practicado). */
export function sinCamposOcultos(d: Datos, ctx: Contexto): Datos {
  const salida: Datos = { ...d };
  for (const c of CAMPOS) {
    if (!campoVisible(c, d, ctx)) {
      delete salida[c.id];
      delete salida[DETALLE(c.id)];
    } else if (c.tipo === 'sino-detalle' && d[c.id] !== 'si') {
      delete salida[DETALLE(c.id)];
    }
  }
  return salida;
}

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Errores por clave de campo; vacío si la ficha está completa y válida. */
export function validarFicha(d: Datos, ctx: Contexto, hoy: Date): Record<string, string> {
  const errores: Record<string, string> = {};
  for (const c of CAMPOS) {
    if (!campoVisible(c, d, ctx)) continue;
    const valor = d[c.id];
    const vacio = c.tipo === 'check' ? valor !== true : valor === undefined || valor === '';
    if (vacio) {
      if (esObligatorio(c, d, ctx)) errores[c.id] = c.tipo === 'check' ? 'Debes aceptar esta declaración para enviar la ficha.' : 'Este dato es obligatorio.';
      continue;
    }
    if (c.tipo === 'check') continue;
    const texto = String(valor);
    if ((c.tipo === 'select' || c.tipo === 'sino') && !(c.opciones ?? SI_NO).some((o) => o.valor === texto)) {
      errores[c.id] = 'Elige una de las opciones.';
    } else if (c.tipo === 'sino-detalle') {
      if (texto !== 'si' && texto !== 'no') errores[c.id] = 'Elige Sí o No.';
      else if (texto === 'si' && !d[DETALLE(c.id)]) errores[DETALLE(c.id)] = 'Cuéntanos el detalle.';
    } else if (c.tipo === 'correo' && !CORREO.test(texto)) {
      errores[c.id] = 'Escribe un correo válido.';
    } else if (c.tipo === 'tel' && !/^\+?\d{8,15}$/.test(texto.replace(/[\s()-]/g, ''))) {
      errores[c.id] = 'Escribe un teléfono válido, con 8 a 15 dígitos.';
    } else if (c.tipo === 'fecha') {
      const f = new Date(`${texto}T00:00:00`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(texto) || Number.isNaN(f.getTime()) || f > hoy || f.getFullYear() < 1940) errores[c.id] = 'Escribe una fecha de nacimiento válida.';
    } else if (c.tipo === 'numero') {
      const n = Number(texto);
      const [min, max] = c.rango ?? [0, 99];
      if (!Number.isInteger(n) || n < min || n > max) errores[c.id] = `Escribe un número entero entre ${min} y ${max}.`;
    } else if (c.validar) {
      const e = c.validar(texto, d);
      if (e) errores[c.id] = e;
    }
  }
  return errores;
}

/** Texto legible de una respuesta, para la vista del CRM. */
export function textoRespuesta(c: Campo, d: Datos): string {
  const v = d[c.id];
  if (c.tipo === 'check') return v === true ? 'Sí' : 'No';
  if (v === undefined || v === '') return '';
  const texto = String(v);
  if (c.tipo === 'sino-detalle') return texto === 'si' ? `Sí: ${String(d[DETALLE(c.id)] ?? 'sin detalle')}` : 'No';
  if (c.tipo === 'sino') return texto === 'si' ? 'Sí' : 'No';
  if (c.tipo === 'select') return (c.opciones ?? []).find((o) => o.valor === texto)?.texto ?? texto;
  return texto;
}

export const OPCIONES_SI_NO = SI_NO;
export const claveDetalle = DETALLE;
