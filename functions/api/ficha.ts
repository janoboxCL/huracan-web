/* /api/ficha: ficha de inscripción definitiva, para la familia.

   GET  ?i=<postulación>&t=<firma>  → datos para precargar y respuestas guardadas.
   POST {i, t, datos, enviar}       → guarda un borrador o, con `enviar`, valida y completa la ficha.

   El acceso lo da la firma del enlace (ver src/lib/servidor/ficha.ts). Las respuestas se guardan con la
   clave de servicio; ninguna política permite escribir desde el navegador. */
import { esMenorDeEdad, limpiarDatos, sinCamposOcultos, validarFicha, type Datos } from '../../src/lib/ficha/esquema.ts';
import type { ContextoFuncion } from '../../src/lib/servidor/entorno.ts';
import { firmaValida, UUID } from '../../src/lib/servidor/ficha.ts';
import { cabecerasServicio } from '../../src/lib/servidor/admin.ts';

const LIMITE_CUERPO = 30_000;
const SIN_CACHE = { 'Cache-Control': 'no-store' };
const responder = (cuerpo: unknown, estado = 200) => Response.json(cuerpo, { status: estado, headers: SIN_CACHE });
const falla = (estado: number, error: string, extra: Record<string, unknown> = {}) => responder({ error, ...extra }, estado);

interface FilaPostulacion {
  codigo: string;
  estado: string;
  atleta_nombre: string;
  atleta_apellido: string;
  fecha_nacimiento: string;
  comuna: string;
  contacto_nombre: string;
  contacto_parentesco: string | null;
  contacto_telefono: string;
  contacto_correo: string;
  experiencia: string;
  club_anterior: string | null;
  anios_experiencia: number | null;
  posicion: string | null;
  equipo_asignado: string | null;
}

const COLUMNAS = 'codigo,estado,atleta_nombre,atleta_apellido,fecha_nacimiento,comuna,contacto_nombre,contacto_parentesco,contacto_telefono,contacto_correo,experiencia,club_anterior,anios_experiencia,posicion,equipo_asignado';

const PARENTESCO: Record<string, string> = { madre: 'Madre', padre: 'Padre', tutor: 'Tutor legal', otro: 'Otro familiar' };

/** Lo que la preinscripción ya sabe, para no pedirlo dos veces. Lo guardado por la familia prevalece. */
function precarga(p: FilaPostulacion): Datos {
  const menor = p.contacto_parentesco !== 'propio';
  const base: Datos = {
    nombres_apellidos: `${p.atleta_nombre} ${p.atleta_apellido}`,
    fecha_nacimiento: p.fecha_nacimiento,
    comuna: p.comuna,
    practicado: p.experiencia === 'con' ? 'si' : 'no',
    ...(p.club_anterior ? { club_anterior: p.club_anterior } : {}),
    ...(p.anios_experiencia !== null ? { anios_experiencia: String(p.anios_experiencia) } : {}),
  };
  if (menor) {
    return {
      ...base,
      apoderado_nombre: p.contacto_nombre,
      apoderado_parentesco: PARENTESCO[p.contacto_parentesco ?? ''] ?? p.contacto_parentesco ?? '',
      apoderado_telefono: p.contacto_telefono,
      apoderado_correo: p.contacto_correo,
    };
  }
  return { ...base, telefono: p.contacto_telefono, correo: p.contacto_correo };
}

async function cargar(env: ContextoFuncion['env'], id: string): Promise<{ post: FilaPostulacion; ficha: { datos: Datos; completada_en: string | null } | null } | Response> {
  const [r1, r2] = await Promise.all([
    fetch(`${env.SUPABASE_URL}/rest/v1/postulaciones?id=eq.${id}&select=${COLUMNAS}`, { headers: cabecerasServicio(env) }),
    fetch(`${env.SUPABASE_URL}/rest/v1/fichas?postulacion_id=eq.${id}&select=datos,completada_en`, { headers: cabecerasServicio(env) }),
  ]);
  if (!r1.ok || !r2.ok) return falla(502, 'no_disponible');
  const post = ((await r1.json()) as FilaPostulacion[])[0];
  if (!post) return falla(404, 'no_encontrada');
  if (post.estado === 'cancelada') return falla(410, 'cancelada');
  const ficha = ((await r2.json()) as { datos: Datos; completada_en: string | null }[])[0] ?? null;
  return { post, ficha };
}

export const onRequestGet = async ({ request, env }: ContextoFuncion): Promise<Response> => {
  const url = new URL(request.url);
  const id = url.searchParams.get('i') ?? '';
  try {
    if (!(await firmaValida(env, id, url.searchParams.get('t') ?? ''))) return falla(403, 'enlace_invalido');
    const r = await cargar(env, id);
    if (r instanceof Response) return r;
    return responder({
      codigo: r.post.codigo,
      atleta: `${r.post.atleta_nombre} ${r.post.atleta_apellido}`,
      equipo: r.post.equipo_asignado,
      precarga: precarga(r.post),
      datos: r.ficha?.datos ?? {},
      completada_en: r.ficha?.completada_en ?? null,
    });
  } catch {
    return falla(503, 'no_disponible');
  }
};

export const onRequestPost = async ({ request, env }: ContextoFuncion): Promise<Response> => {
  if (Number(request.headers.get('content-length') ?? '0') > LIMITE_CUERPO) return falla(413, 'cuerpo_muy_grande');
  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return falla(400, 'json_invalido');
  }
  const id = typeof cuerpo['i'] === 'string' ? cuerpo['i'] : '';
  const firma = typeof cuerpo['t'] === 'string' ? cuerpo['t'] : '';
  const enviar = cuerpo['enviar'] === true;
  if (!UUID.test(id)) return falla(400, 'enlace_invalido');

  try {
    if (!(await firmaValida(env, id, firma))) return falla(403, 'enlace_invalido');
    const r = await cargar(env, id);
    if (r instanceof Response) return r;

    const hoy = new Date();
    let datos = limpiarDatos(cuerpo['datos']);
    const ctx = { esMenor: esMenorDeEdad(String(datos['fecha_nacimiento'] ?? r.post.fecha_nacimiento), hoy) };
    let completada: string | null = r.ficha?.completada_en ?? null;

    if (enviar) {
      const errores = validarFicha(datos, ctx, hoy);
      if (Object.keys(errores).length > 0) return falla(422, 'datos_invalidos', { campos: errores });
      datos = sinCamposOcultos(datos, ctx);
      completada = hoy.toISOString();
    }

    const guardado = await fetch(`${env.SUPABASE_URL}/rest/v1/fichas?on_conflict=postulacion_id`, {
      method: 'POST',
      headers: { ...cabecerasServicio(env), Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ postulacion_id: id, datos, completada_en: completada, actualizado_en: hoy.toISOString() }),
    });
    if (!guardado.ok) {
      console.error('No se pudo guardar la ficha', guardado.status);
      return falla(502, 'no_guardada');
    }
    return responder({ ok: true, completada_en: completada });
  } catch {
    return falla(503, 'no_disponible');
  }
};

