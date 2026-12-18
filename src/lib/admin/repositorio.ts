/* Capa de acceso a datos del CRM. Las páginas solo conocen esta interfaz: hay una
   implementación real (Supabase, `supabase.ts`) y una de demostración en memoria (`demo.ts`). */

import type { Administrador, Ajustes, CambiosPostulacion, DatosNuevoUsuario, JornadaAdmin, Pago, Postulacion, Usuario, CanalFicha, Cobro, Concepto, Ficha, FichaResumen, NuevoPago } from './tipos.ts';

export type ResultadoLogin = { ok: true } | { ok: false; motivo: 'credenciales' | 'red' | 'otro' };

export interface Repositorio {
  readonly modo: 'supabase' | 'demo';
  obtenerUsuario(): Promise<Usuario | null>;
  iniciarSesion(correo: string, clave: string): Promise<ResultadoLogin>;
  cerrarSesion(): Promise<void>;
  /** Envía el correo con el enlace para definir una nueva contraseña. No revela si el correo existe. */
  pedirRecuperacion(correo: string, volverA: string): Promise<'ok' | 'red' | 'otro'>;
  /** Toma la sesión temporal que trae el enlace del correo. `false` si el enlace no es válido o venció. */
  abrirSesionDeRecuperacion(): Promise<boolean>;
  /** Define la contraseña propia y retira la marca de contraseña temporal. */
  cambiarClave(clave: string): Promise<'ok' | 'debil' | 'red' | 'otro'>;
  /** Fila del usuario en `administradores`; `null` si no es administrador. */
  obtenerAdministrador(usuarioId: string): Promise<Administrador | null>;

  /** Solo jefatura en el CRM real; nunca crea registros nuevos. */
  editarDatosPostulacion?(solicitud: { id: string; version: string; accion: 'editar' | 'reenviar'; datos?: Record<string, string>; enviarCorreo?: boolean }): Promise<{ guardado: boolean; correoEnviado: boolean | null; jornadaPendiente: boolean }>;
  listarPostulaciones(): Promise<Postulacion[]>;
  obtenerPostulacion(codigo: string): Promise<Postulacion | null>;
  /** `version` es el `actualizado_en` que vio quien edita: si cambió, lanza `ErrorAdmin` de tipo `conflicto` sin pisar. */
  actualizarPostulacion(id: string, cambios: CambiosPostulacion, version?: string): Promise<Postulacion>;

  /** Aplica los mismos cambios a varias postulaciones (acciones masivas de la bandeja). Devuelve las filas actualizadas. */
  actualizarVarias(ids: readonly string[], cambios: CambiosPostulacion): Promise<Postulacion[]>;
  /** Estado de la ficha de todas las postulaciones que tienen una (sin las respuestas). */
  listarFichasResumen(): Promise<FichaResumen[]>;

  /** Borra la postulación y sus pagos. Solo la jefatura (lo exige RLS). */
  eliminarPostulacion(id: string): Promise<void>;

  /** Envía a la familia el correo con el equipo asignado, el horario de evaluación y el enlace de la ficha; exige pago confirmado y equipo.
   *  `jornadaId` elige una de las jornadas ofrecidas para el grupo del atleta; sin él se usa la primera (o el horario habitual del equipo
   *  cuando ya no quedan jornadas). Lanza `ErrorAdmin` con el motivo. */
  enviarCorreoEvaluacion(postulacionId: string, jornadaId?: string | null): Promise<{ evaluacion_horario: string; evaluacion_enviada_en: string }>;

  /** Cuentas del CRM (solo la jefatura las ve completas). */
  listarAdministradores(): Promise<Administrador[]>;
  /** Crea una cuenta con contraseña temporal; en su primer ingreso deberá cambiarla. Lanza `ErrorAdmin` con el motivo. */
  crearUsuario(datos: DatosNuevoUsuario): Promise<Administrador>;

  listarPagos(postulacionId: string): Promise<Pago[]>;
  /** Ficha de inscripción de la postulación; `null` si todavía no hay enlace enviado ni respuestas. */
  leerFicha(postulacionId: string): Promise<Ficha | null>;
  /** Entrega el enlace de la ficha: por correo lo envía el servidor; por WhatsApp y «enlace» lo devuelve para usarlo. */
  entregarFicha(postulacionId: string, canal: CanalFicha): Promise<{ enlace: string; enviado_en: string }>;
  /** Todos los pagos registrados (para el reporte). */
  listarTodosLosPagos(): Promise<Pago[]>;
  crearPago(postulacionId: string, concepto: string, monto: number): Promise<Pago>;
  confirmarPago(pagoId: string, usuarioId: string): Promise<Pago>;
  /** Registra un pago ya confirmado por quien lo anota (modelo de cobros y abonos). */
  registrarPago(pago: NuevoPago, usuarioId: string): Promise<Pago>;
  /** Anula (borra) un pago registrado por error. */
  anularPago(pagoId: string): Promise<void>;

  /** Cobros de una atleta, en orden. */
  listarCobros(postulacionId: string): Promise<Cobro[]>;
  /** Todos los cobros (para calcular el estado de pago en la lista). */
  listarTodosLosCobros(): Promise<Cobro[]>;
  /** Deja los cobros de la atleta tal como la lista: actualiza los que traen id, crea los nuevos y borra los que faltan. */
  guardarCobros(postulacionId: string, cobros: readonly (Omit<Cobro, 'id' | 'postulacion_id' | 'creado_en'> & { id?: string })[]): Promise<Cobro[]>;

  /** Catálogo de conceptos de cobro (activos e inactivos), en orden. */
  listarConceptos(): Promise<Concepto[]>;
  /** Crea (sin id) o actualiza un concepto del catálogo. */
  guardarConcepto(concepto: Omit<Concepto, 'id'> & { id?: string }): Promise<Concepto>;

  /** Todas las jornadas (abiertas, cerradas y pasadas), sin filtrar. */
  listarJornadas(): Promise<JornadaAdmin[]>;
  /** Ocupación por id de jornada: postulaciones no canceladas. */
  contarOcupacion(): Promise<Record<string, number>>;
  crearJornada(jornada: JornadaAdmin): Promise<JornadaAdmin>;
  actualizarJornada(jornada: JornadaAdmin): Promise<JornadaAdmin>;

  obtenerAjustes(): Promise<Ajustes>;
  guardarAjuste(clave: 'banner' | 'inscripciones', valor: unknown, usuarioId: string): Promise<void>;
}
