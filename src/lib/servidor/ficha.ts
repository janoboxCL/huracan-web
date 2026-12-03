/* Enlace personal de la ficha de inscripción.

   No se guarda ningún token: el enlace lleva el id de la postulación y una firma HMAC-SHA256 que
   solo el servidor puede calcular (la clave es la de servicio de Supabase, que nunca sale del
   servidor). Así el mismo enlace sirve en el correo, en WhatsApp y al copiarlo, y no se puede
   adivinar ni fabricar. Si algún día se rota la clave de servicio, los enlaces antiguos dejan de
   funcionar y hay que reenviarlos. */
import type { Entorno } from './entorno.ts';

export const SITIO = 'https://huracanallstars.cl';
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const aBase64Url = (bytes: ArrayBuffer): string => {
  let texto = '';
  for (const b of new Uint8Array(bytes)) texto += String.fromCharCode(b);
  return btoa(texto).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

async function firmar(env: Entorno, id: string): Promise<string> {
  const codificar = new TextEncoder();
  const clave = await crypto.subtle.importKey('raw', codificar.encode(env.SUPABASE_SERVICE_ROLE_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return aBase64Url(await crypto.subtle.sign('HMAC', clave, codificar.encode(`ficha:${id.toLowerCase()}`)));
}

/** Enlace de la ficha para una postulación. */
export async function enlaceFicha(env: Entorno, postulacionId: string): Promise<string> {
  return `${SITIO}/ficha?i=${encodeURIComponent(postulacionId.toLowerCase())}&t=${await firmar(env, postulacionId)}`;
}

/** Comprueba en tiempo constante que la firma corresponde a la postulación. */
export async function firmaValida(env: Entorno, postulacionId: string, firma: string): Promise<boolean> {
  if (!UUID.test(postulacionId) || firma.length !== 43) return false;
  const esperada = await firmar(env, postulacionId);
  let diferencia = 0;
  for (let k = 0; k < esperada.length; k++) diferencia |= esperada.charCodeAt(k) ^ firma.charCodeAt(k);
  return diferencia === 0;
}

/** Anota que se compartió el enlace (sin tocar las respuestas que ya existan). Devuelve si quedó registrado. */
export async function registrarEnvio(env: Entorno, postulacionId: string, canal: 'correo' | 'whatsapp' | 'enlace', usuarioId: string): Promise<boolean> {
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/fichas?on_conflict=postulacion_id`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify({ postulacion_id: postulacionId, enlace_enviado_en: new Date().toISOString(), enlace_enviado_canal: canal, enlace_enviado_por: usuarioId }),
  });
  return r.ok;
}
