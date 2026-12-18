/* Tipos del CRM /admin. Reflejan las tablas de supabase/migrations (sin `token_gestion`,
   que es el enlace secreto de la familia y el CRM nunca lo necesita). */

export const ESTADOS = ['preinscrita', 'pago_informado', 'pago_confirmado', 'evaluada', 'asignada', 'cancelada'] as const;
export type Estado = (typeof ESTADOS)[number];

export type ProgramaClave = 'recreativo' | 'novice' | 'prep' | 'international';
export type GrupoJornadaClave = 'youth-junior-senior-prep' | 'open' | 'sin-experiencia-7-19';
export type TipoJornada = 'jornadas' | 'sin-evaluacion' | 'inicio-diferido' | 'horario-equipo' | 'por-asignar';

export interface Postulacion {
  id: string;
  codigo: string;
  estado: Estado;
  atleta_nombre: string;
  atleta_apellido: string;
  fecha_nacimiento: string;
  edad_2027: number;
  sexo: 'dama' | 'varon' | 'otro';
  comuna: string;
  es_antiguo: boolean;
  experiencia: 'ninguna' | 'basica' | 'con';
  club_anterior: string | null;
  anios_experiencia: number | null;
  posicion: string | null;
  habilidades: string[];
  modalidad_deseada: ProgramaClave | null;
  equipo_interes: string | null;
  tipo_postulacion: 'individual' | 'dupla' | 'grupo';
  promociones_declaradas: string[];
  contacto_nombre: string;
  contacto_parentesco: string | null;
  contacto_telefono: string;
  contacto_correo: string;
  programa_sugerido: ProgramaClave | null;
  equipos_sugeridos: string[];
  jornada_id: string | null;
  jornada_tipo: TipoJornada;
  /** Equipo en cuyo horario habitual se evalúa (tipo `horario-equipo`). */
  equipo_evaluacion: string | null;
  /** Día y hora de la evaluación que el head coach envió a la familia (texto libre). */
  evaluacion_horario: string | null;
  /** Cuándo se envió a la familia el correo con el equipo y el horario. */
  evaluacion_enviada_en: string | null;
  monto_estimado: number;
  /** Lo guarda la API: un `Ingreso` por equipo sugerido (ver reglas.ts). */
  desglose: unknown;
  equipo_asignado: string | null;
  promocion_validada: string | null;
  notas_coach: string | null;
  /** Fecha (AAAA-MM-DD) en que la atleta se presenta a su primer entrenamiento. Opcional. */
  primer_entrenamiento: string | null;
  creado_en: string;
  actualizado_en: string;
}

/** Campos que el coach puede cambiar desde el CRM. */
export interface CambiosPostulacion {
  estado?: Estado;
  equipo_asignado?: string | null;
  promocion_validada?: string | null;
  notas_coach?: string | null;
  primer_entrenamiento?: string | null;
}

export interface Pago {
  id: string;
  postulacion_id: string;
  /** Texto para mostrar: el concepto del cobro al que se asignó o «Abono». */
  concepto: string;
  monto: number;
  /** Fecha del pago (AAAA-MM-DD). */
  fecha: string;
  medio: 'transferencia' | 'efectivo' | 'otro';
  /** Cobro al que se asignó; `null` = abono que se aplica a los cobros en orden. */
  cobro_id: string | null;
  nota: string | null;
  comprobante_url: string | null;
  confirmado_por: string | null;
  confirmado_en: string | null;
  creado_en: string;
}

export interface NuevoPago {
  postulacion_id: string;
  monto: number;
  fecha: string;
  medio: Pago['medio'];
  cobro_id: string | null;
  concepto: string;
  nota?: string | null;
}

/** Lo que debe una atleta por un concepto (inscripción, mensualidad, vestimenta…). */
export interface Cobro {
  id: string;
  postulacion_id: string;
  concepto: string;
  monto: number;
  orden: number;
  creado_en: string;
}

/** Concepto del catálogo, con su monto por defecto (`null` = depende del equipo o se escribe a mano). */
export interface Concepto {
  id: string;
  nombre: string;
  monto_defecto: number | null;
  orden: number;
  activo: boolean;
}

/** Ficha de inscripción definitiva: respuestas de la familia y estado del envío del enlace. */
export interface Ficha {
  postulacion_id: string;
  datos: Record<string, string | boolean | undefined>;
  completada_en: string | null;
  enlace_enviado_en: string | null;
  enlace_enviado_canal: 'correo' | 'whatsapp' | 'enlace' | null;
  actualizado_en: string;
}

/** Estado de la ficha sin las respuestas (para las listas del CRM). */
export type FichaResumen = Pick<Ficha, 'postulacion_id' | 'completada_en' | 'enlace_enviado_en'>;

export type CanalFicha = 'correo' | 'whatsapp' | 'enlace';

export interface JornadaAdmin {
  id: string;
  /** AAAA-MM-DD. */
  fecha: string;
  /** HH:MM. */
  inicio: string;
  fin: string;
  grupo: GrupoJornadaClave;
  /** `null`: sin límite de cupos. */
  cupos: number | null;
  abierta: boolean;
}

export interface Administrador {
  user_id: string;
  nombre: string;
  rol: 'head_coach' | 'administracion' | 'coach';
  correo?: string | null;
}

export interface Banner {
  visible: boolean;
  texto: string;
  enlace: string;
}

export interface Inscripciones {
  estado: 'abiertas' | 'cerradas';
}

export interface Ajustes {
  banner: Banner;
  inscripciones: Inscripciones;
}

export interface Usuario {
  id: string;
  correo: string;
  /** Cuenta creada con contraseña temporal: debe definir la suya antes de usar el CRM. */
  debeCambiarClave?: boolean;
}

export type RolAdmin = Administrador['rol'];

export interface DatosNuevoUsuario {
  nombre: string;
  correo: string;
  rol: RolAdmin;
  claveTemporal: string;
}
