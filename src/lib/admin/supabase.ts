/* Repositorio real: supabase-js en el navegador con la clave publicable y la sesión de
   Supabase Auth (correo y contraseña). Todo lo protege RLS (`es_admin()`); la clave
   `service_role` no existe en el cliente. supabase-js se carga solo desde las páginas /admin. */

import type { SupabaseClient } from '@supabase/supabase-js';
import { leerBanner, leerInscripciones } from './ajustes.ts';
import { ErrorAdmin, MENSAJE_CONFLICTO, traducirError } from './errores.ts';
import { ocupacionPorJornada } from './jornadas.ts';
import type { Repositorio } from './repositorio.ts';
import type { Administrador, Ajustes, CambiosPostulacion, Cobro, Concepto, DatosNuevoUsuario, JornadaAdmin, Ficha, FichaResumen, Pago, Postulacion } from './tipos.ts';

export const URL_SUPABASE_POR_DEFECTO = 'https://edvvueaduetlruiushvz.supabase.co';
export const CLAVE_PUBLICABLE_POR_DEFECTO = 'sb_publishable_S7G3potppIsjlbFQ1sZmBw_y4AH2ToG';

/* Todas las columnas menos `token_gestion` (enlace secreto de la familia). */
const COLUMNAS_POSTULACION = [
  'id', 'codigo', 'estado', 'atleta_nombre', 'atleta_apellido', 'fecha_nacimiento', 'edad_2027', 'sexo', 'comuna',
  'es_antiguo', 'experiencia', 'club_anterior', 'anios_experiencia', 'posicion', 'habilidades', 'modalidad_deseada',
  'equipo_interes', 'tipo_postulacion', 'promociones_declaradas', 'contacto_nombre', 'contacto_parentesco',
  'contacto_telefono', 'contacto_correo', 'programa_sugerido', 'equipos_sugeridos', 'jornada_id', 'jornada_tipo', 'equipo_evaluacion',
  'monto_estimado', 'desglose', 'evaluacion_horario', 'evaluacion_enviada_en', 'equipo_asignado', 'promocion_validada', 'notas_coach', 'primer_entrenamiento', 'creado_en', 'actualizado_en',
].join(',');

const MENSAJE_GENERICO_FUNCION = 'No se pudo completar la operación. Inténtalo de nuevo; si persiste, avisa a quien administra el sitio.';

const MENSAJES_FUNCION: Record<string, string> = {
  sin_equipo: 'Primero asigna un equipo en «Gestión del coach» y guarda los cambios.',
  sin_pago_confirmado: 'Confirma el pago antes de enviar el horario: la familia no debe recibirlo sin pagar.',
  cancelada: 'La postulación está cancelada: no se envía el horario.',
  no_encontrada: 'La postulación ya no existe.',
  equipo_sin_horario: 'Este equipo no tiene horario definido en el contenido oficial. Coordina el día y la hora con la familia por WhatsApp.',
  horario_no_disponible: 'Ese horario ya no está disponible para este atleta. Vuelve a elegirlo en la lista.',
  correo_no_enviado: 'No se pudo enviar el correo. Revisa la configuración de Resend e inténtalo de nuevo.',
  no_disponible: 'El servicio no respondió. Inténtalo de nuevo en un momento.',

  sin_sesion: 'Tu sesión venció. Vuelve a iniciar sesión.',
  sin_permiso: 'Tu cuenta no tiene permiso para crear usuarios.',
  correo_existente: 'Ya existe una cuenta con ese correo.',
  correo_invalido: 'El correo no es válido.',
  nombre_invalido: 'Escribe el nombre de la persona (entre 2 y 80 caracteres).',
  rol_invalido: 'Elige un rol válido.',
  clave_invalida: 'La contraseña temporal debe tener al menos 10 caracteres.',
  clave_debil: 'Esa contraseña temporal es demasiado débil. Usa una más larga o genera una.',
};

/** Llama a una función de servidor del CRM con la sesión de quien está conectada y traduce sus errores. */
async function llamarFuncion<T>(db: SupabaseClient, ruta: string, cuerpo: unknown): Promise<T> {
  const { data: sesion } = await db.auth.getSession();
  const token = sesion.session?.access_token;
  if (!token) throw new ErrorAdmin('Tu sesión venció. Vuelve a iniciar sesión.', 'permisos');
  let respuesta: Response;
  try {
    respuesta = await fetch(ruta, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(cuerpo) });
  } catch {
    throw new ErrorAdmin('No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.', 'red');
  }
  const datos = (await respuesta.json().catch(() => ({}))) as { error?: string } & T;
  if (respuesta.ok) return datos;
  throw new ErrorAdmin(MENSAJES_FUNCION[datos.error ?? ''] ?? MENSAJE_GENERICO_FUNCION, datos.error === 'correo_existente' ? 'duplicado' : 'otro');
}

const hora = (v: string) => v.slice(0, 5);

function aJornada(f: Record<string, unknown>): JornadaAdmin {
  return {
    id: String(f['id']),
    fecha: String(f['fecha']),
    inicio: hora(String(f['inicio'])),
    fin: hora(String(f['fin'])),
    grupo: f['grupo'] as JornadaAdmin['grupo'],
    cupos: f['cupos'] === null || f['cupos'] === undefined ? null : Number(f['cupos']),
    abierta: f['abierta'] === true,
  };
}

function aFila(j: JornadaAdmin) {
  return { fecha: j.fecha, inicio: j.inicio, fin: j.fin, grupo: j.grupo, cupos: j.cupos, abierta: j.abierta };
}

export async function crearRepositorioSupabase(url: string, clave: string): Promise<Repositorio> {
  const { createClient } = await import('@supabase/supabase-js');
  const db: SupabaseClient = createClient(url, clave, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });

  /** Lanza un error traducido si la respuesta trae uno. */
  const comprobar = <T>(r: { data: T | null; error: unknown }): T | null => {
    if (r.error) throw traducirError(r.error);
    return r.data;
  };

  return {
    modo: 'supabase',

    async obtenerUsuario() {
      try {
        /* getUser consulta al servidor: detecta sesiones revocadas, a diferencia de getSession. */
        const { data, error } = await db.auth.getUser();
        if (error || !data.user) return null;
        return { id: data.user.id, correo: data.user.email ?? '', debeCambiarClave: data.user.user_metadata?.['debe_cambiar_clave'] === true };
      } catch {
        throw new ErrorAdmin('No se pudo verificar tu sesión. Revisa tu conexión e inténtalo de nuevo.', 'red');
      }
    },

    async iniciarSesion(correo, clave) {
      try {
        const { error } = await db.auth.signInWithPassword({ email: correo, password: clave });
        if (!error) return { ok: true };
        if (error.status === 400 || error.status === 401 || /invalid login/i.test(error.message)) return { ok: false, motivo: 'credenciales' };
        return { ok: false, motivo: error.status === 0 || /fetch|network/i.test(error.message) ? 'red' : 'otro' };
      } catch {
        return { ok: false, motivo: 'red' };
      }
    },

    async cerrarSesion() {
      await db.auth.signOut();
    },

    async pedirRecuperacion(correo, volverA) {
      try {
        const { error } = await db.auth.resetPasswordForEmail(correo, { redirectTo: volverA });
        if (!error) return 'ok';
        return error.status === 0 || /fetch|network/i.test(error.message) ? 'red' : 'otro';
      } catch {
        return 'red';
      }
    },

    async abrirSesionDeRecuperacion() {
      /* El enlace del correo vuelve con los tokens en el fragmento (#access_token=…&type=recovery). */
      const datos = new URLSearchParams(location.hash.replace(/^#/, ''));
      const acceso = datos.get('access_token');
      const renovacion = datos.get('refresh_token');
      history.replaceState(null, '', location.pathname);
      if (datos.get('type') !== 'recovery' || !acceso || !renovacion) return false;
      try {
        const { data, error } = await db.auth.setSession({ access_token: acceso, refresh_token: renovacion });
        return !error && data.session !== null;
      } catch {
        return false;
      }
    },

    async cambiarClave(clave) {
      try {
        const { error } = await db.auth.updateUser({ password: clave, data: { debe_cambiar_clave: false } });
        if (!error) return 'ok';
        if (/password|contraseña/i.test(error.message) && error.status === 422) return 'debil';
        return error.status === 0 || /fetch|network/i.test(error.message) ? 'red' : 'otro';
      } catch {
        return 'red';
      }
    },

    async obtenerAdministrador(usuarioId) {
      const r = await db.from('administradores').select('user_id,nombre,rol').eq('user_id', usuarioId).maybeSingle();
      return comprobar<Administrador>(r as never);
    },

    async listarAdministradores() {
      const r = await db.from('administradores').select('user_id,nombre,rol,correo').order('creado_en', { ascending: true });
      return (comprobar(r as never) ?? []) as Administrador[];
    },

    async crearUsuario(datos: DatosNuevoUsuario) {
      const cuerpo = await llamarFuncion<{ administrador?: Administrador }>(db, '/api/admin/usuarios', { nombre: datos.nombre, correo: datos.correo, rol: datos.rol, clave: datos.claveTemporal });
      if (!cuerpo.administrador) throw new ErrorAdmin(MENSAJE_GENERICO_FUNCION, 'otro');
      return cuerpo.administrador;
    },

    async enviarCorreoEvaluacion(postulacionId, jornadaId) {
      const cuerpo = await llamarFuncion<{ evaluacion_horario?: string; evaluacion_enviada_en?: string }>(db, '/api/admin/evaluacion', { id: postulacionId, ...(jornadaId ? { jornada_id: jornadaId } : {}) });
      if (!cuerpo.evaluacion_horario || !cuerpo.evaluacion_enviada_en) throw new ErrorAdmin(MENSAJE_GENERICO_FUNCION, 'otro');
      return { evaluacion_horario: cuerpo.evaluacion_horario, evaluacion_enviada_en: cuerpo.evaluacion_enviada_en };
    },

    async editarDatosPostulacion(solicitud) {
      const { data } = await db.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new ErrorAdmin('Tu sesión venció. Vuelve a iniciar sesión.', 'permisos');
      const r = await fetch('/api/admin/editar-postulacion', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(solicitud),
      });
      const c = await r.json().catch(() => ({})) as { ok?: boolean; guardado: boolean; correoEnviado: boolean | null; jornadaPendiente: boolean; error?: string; campos?: string[] };
      if (r.ok && c.ok) return c;
      const etiquetas: Record<string, string> = { atletaNombre: 'nombre del atleta', atletaApellido: 'apellido del atleta', fechaNacimiento: 'fecha de nacimiento (mínimo 4 años en 2027)', sexo: 'sexo', comuna: 'comuna', contactoNombre: 'nombre del contacto', contactoParentesco: 'parentesco', contactoTelefono: 'teléfono', contactoCorreo: 'correo' };
      if (c.error === 'conflicto') throw new ErrorAdmin(MENSAJE_CONFLICTO, 'conflicto');
      if (c.error === 'datos_invalidos') throw new ErrorAdmin('Revisa los datos: ' + (c.campos ?? []).map(x => etiquetas[x] ?? x).join(', ') + '.', 'otro');
      if (c.error === 'equipo_incompatible') throw new ErrorAdmin('La corrección no coincide con el equipo ya asignado. Revisa la asignación en Gestión del coach antes de continuar.', 'otro');
      if (c.error === 'cancelada') throw new ErrorAdmin('No se envían correos de confirmación de postulaciones canceladas. Puedes guardar sin enviar.', 'otro');
      if (r.status === 401 || r.status === 403) throw new ErrorAdmin('No tienes permiso o tu sesión venció.', 'permisos');
      throw new ErrorAdmin('No se pudo completar la operación. Recarga la ficha antes de reintentar.', 'otro');
    },

    async eliminarPostulacion(id) {
      /* `select` devuelve las filas borradas: si no hay ninguna, RLS no lo permitió o ya no existía. */
      const r = await db.from('postulaciones').delete().eq('id', id).select('id');
      const filas = (comprobar(r as never) ?? []) as { id: string }[];
      if (filas.length === 0) throw new ErrorAdmin('No se pudo eliminar: la inscripción ya no existe o tu cuenta no tiene permiso para borrar.', 'permisos');
    },

    async listarPostulaciones() {
      const r = await db.from('postulaciones').select(COLUMNAS_POSTULACION).order('creado_en', { ascending: false }).limit(2000);
      return (comprobar(r as never) ?? []) as Postulacion[];
    },

    async obtenerPostulacion(codigo) {
      const r = await db.from('postulaciones').select(COLUMNAS_POSTULACION).eq('codigo', codigo).maybeSingle();
      return comprobar<Postulacion>(r as never);
    },

    async actualizarPostulacion(id, cambios: CambiosPostulacion, version?: string) {
      let consulta = db.from('postulaciones').update(cambios).eq('id', id);
      /* Control optimista: solo actualiza si nadie más modificó la fila desde que se leyó. */
      if (version) consulta = consulta.eq('actualizado_en', version);
      const r = await consulta.select(COLUMNAS_POSTULACION).maybeSingle();
      const fila = comprobar<Postulacion>(r as never);
      if (!fila) {
        if (version) throw new ErrorAdmin(MENSAJE_CONFLICTO, 'conflicto');
        throw new ErrorAdmin('No se encontró la postulación o no tienes permiso para modificarla.', 'permisos');
      }
      return fila;
    },

    async actualizarVarias(ids, cambios: CambiosPostulacion) {
      if (ids.length === 0) return [];
      const r = await db.from('postulaciones').update(cambios).in('id', [...ids]).select(COLUMNAS_POSTULACION);
      return (comprobar<Postulacion[]>(r as never) ?? []) as Postulacion[];
    },

    async listarFichasResumen() {
      const r = await db.from('fichas').select('postulacion_id,completada_en,enlace_enviado_en').limit(5000);
      return (comprobar(r as never) ?? []) as FichaResumen[];
    },

    async listarPagos(postulacionId) {
      const r = await db.from('pagos').select('*').eq('postulacion_id', postulacionId).order('creado_en', { ascending: true });
      return (comprobar(r as never) ?? []) as Pago[];
    },

    async leerFicha(postulacionId) {
      const r = await db.from('fichas').select('postulacion_id,datos,completada_en,enlace_enviado_en,enlace_enviado_canal,actualizado_en').eq('postulacion_id', postulacionId).maybeSingle();
      return (comprobar(r as never) ?? null) as Ficha | null;
    },

    async entregarFicha(postulacionId, canal) {
      const cuerpo = await llamarFuncion<{ enlace?: string; enviado_en?: string }>(db, '/api/admin/ficha', { id: postulacionId, canal });
      if (!cuerpo.enlace || !cuerpo.enviado_en) throw new ErrorAdmin(MENSAJE_GENERICO_FUNCION, 'otro');
      return { enlace: cuerpo.enlace, enviado_en: cuerpo.enviado_en };
    },

    async registrarPago(pago, usuarioId) {
      const r = await db
        .from('pagos')
        .insert({ ...pago, nota: pago.nota ?? null, confirmado_por: usuarioId, confirmado_en: new Date().toISOString() })
        .select('*')
        .single();
      return comprobar<Pago>(r as never) as Pago;
    },

    async anularPago(pagoId) {
      const r = await db.from('pagos').delete().eq('id', pagoId);
      comprobar(r as never);
    },

    async listarCobros(postulacionId) {
      const r = await db.from('cobros').select('*').eq('postulacion_id', postulacionId).order('orden').order('creado_en');
      return (comprobar(r as never) ?? []) as Cobro[];
    },

    async listarTodosLosCobros() {
      const r = await db.from('cobros').select('*').order('orden').limit(10000);
      return (comprobar(r as never) ?? []) as Cobro[];
    },

    async guardarCobros(postulacionId, lista) {
      const actuales = (comprobar(await db.from('cobros').select('id').eq('postulacion_id', postulacionId) as never) ?? []) as { id: string }[];
      const conservar = new Set(lista.filter((c) => c.id).map((c) => c.id as string));
      const borrar = actuales.map((c) => c.id).filter((id) => !conservar.has(id));
      if (borrar.length) comprobar((await db.from('cobros').delete().in('id', borrar)) as never);
      for (const c of lista.filter((x) => x.id)) {
        comprobar((await db.from('cobros').update({ concepto: c.concepto, monto: c.monto, orden: c.orden }).eq('id', c.id as string)) as never);
      }
      const nuevos = lista.filter((x) => !x.id).map((c) => ({ postulacion_id: postulacionId, concepto: c.concepto, monto: c.monto, orden: c.orden }));
      if (nuevos.length) comprobar((await db.from('cobros').insert(nuevos)) as never);
      const r = await db.from('cobros').select('*').eq('postulacion_id', postulacionId).order('orden').order('creado_en');
      return (comprobar(r as never) ?? []) as Cobro[];
    },

    async listarConceptos() {
      const r = await db.from('conceptos').select('id,nombre,monto_defecto,orden,activo').order('orden').order('nombre');
      return (comprobar(r as never) ?? []) as Concepto[];
    },

    async guardarConcepto(c) {
      const fila = { nombre: c.nombre.trim(), monto_defecto: c.monto_defecto, orden: c.orden, activo: c.activo };
      const r = c.id
        ? await db.from('conceptos').update(fila).eq('id', c.id).select('id,nombre,monto_defecto,orden,activo').single()
        : await db.from('conceptos').insert(fila).select('id,nombre,monto_defecto,orden,activo').single();
      return comprobar<Concepto>(r as never) as Concepto;
    },

    async listarTodosLosPagos() {
      const r = await db.from('pagos').select('*').order('creado_en', { ascending: true }).limit(5000);
      return (comprobar(r as never) ?? []) as Pago[];
    },

    async crearPago(postulacionId, concepto, monto) {
      const r = await db.from('pagos').insert({ postulacion_id: postulacionId, concepto, monto }).select('*').single();
      return comprobar<Pago>(r as never) as Pago;
    },

    async confirmarPago(pagoId, usuarioId) {
      /* `.is('confirmado_en', null)`: no se vuelve a confirmar (ni se pisa quién lo confirmó) un pago ya confirmado. */
      const r = await db
        .from('pagos')
        .update({ confirmado_por: usuarioId, confirmado_en: new Date().toISOString() })
        .eq('id', pagoId)
        .is('confirmado_en', null)
        .select('*')
        .maybeSingle();
      const fila = comprobar<Pago>(r as never);
      if (!fila) throw new ErrorAdmin('Ese pago ya estaba confirmado o no existe. Recarga la ficha para ver su estado actual.', 'conflicto');
      return fila;
    },

    async listarJornadas() {
      const r = await db.from('evaluacion_jornadas').select('id,fecha,inicio,fin,grupo,cupos,abierta').order('fecha').order('inicio');
      return ((comprobar(r as never) ?? []) as Record<string, unknown>[]).map(aJornada);
    },

    async contarOcupacion() {
      const r = await db.from('postulaciones').select('jornada_id,estado').not('jornada_id', 'is', null).limit(5000);
      return ocupacionPorJornada((comprobar(r as never) ?? []) as { jornada_id: string | null; estado: string }[]);
    },

    async crearJornada(j) {
      const r = await db.from('evaluacion_jornadas').insert({ id: j.id, ...aFila(j) }).select('id,fecha,inicio,fin,grupo,cupos,abierta').single();
      return aJornada(comprobar<Record<string, unknown>>(r as never) as Record<string, unknown>);
    },

    async actualizarJornada(j) {
      const r = await db.from('evaluacion_jornadas').update({ ...aFila(j), actualizada_en: new Date().toISOString() }).eq('id', j.id).select('id,fecha,inicio,fin,grupo,cupos,abierta').maybeSingle();
      const fila = comprobar<Record<string, unknown>>(r as never);
      if (!fila) throw new ErrorAdmin('No se encontró la jornada o no tienes permiso para modificarla.', 'permisos');
      return aJornada(fila);
    },

    async obtenerAjustes(): Promise<Ajustes> {
      const r = await db.from('ajustes_sitio').select('clave,valor').in('clave', ['banner', 'inscripciones']);
      const filas = (comprobar(r as never) ?? []) as { clave: string; valor: unknown }[];
      const valor = (clave: string) => filas.find((f) => f.clave === clave)?.valor;
      return { banner: leerBanner(valor('banner')), inscripciones: leerInscripciones(valor('inscripciones')) };
    },

    async guardarAjuste(clave, valor, usuarioId) {
      const r = await db.from('ajustes_sitio').upsert({ clave, valor, actualizado_por: usuarioId }, { onConflict: 'clave' });
      if (r.error) throw traducirError(r.error);
    },
  };
}
