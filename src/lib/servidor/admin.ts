/* Verificación de quien llama a las funciones del CRM (`/api/admin/*`).
   El navegador envía su sesión (`Authorization: Bearer …`); aquí se valida contra Supabase Auth
   y contra la tabla `administradores` con la clave de servicio, que solo existe en el servidor. */
import type { Entorno } from './entorno.ts';

export const error = (estado: number, codigo: string): Response => Response.json({ error: codigo }, { status: estado });

export const cabecerasServicio = (env: Entorno): Record<string, string> => ({
  apikey: env.SUPABASE_SERVICE_ROLE_KEY,
  Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
  'Content-Type': 'application/json',
});

/** Identifica a quien llama a partir de su token de sesión; `null` si no es válido. */
export async function quienLlama(env: Entorno, request: Request): Promise<string | null> {
  const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) return null;
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${token}` } });
  if (!r.ok) return null;
  const usuario = (await r.json()) as { id?: string };
  return typeof usuario.id === 'string' ? usuario.id : null;
}

/** Rol de la cuenta en `administradores`; `null` si no es administradora. */
export async function rolDe(env: Entorno, usuarioId: string): Promise<string | null> {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/administradores?user_id=eq.${encodeURIComponent(usuarioId)}&select=rol`, { headers: cabecerasServicio(env) });
  if (!r.ok) return null;
  const filas = (await r.json()) as { rol: string }[];
  return filas[0]?.rol ?? null;
}
