/* POST /api/admin/ficha: entrega el enlace de la ficha de inscripción de una postulación.

   canal 'correo'   → envía el correo con el enlace al contacto de la postulación.
   canal 'whatsapp' → devuelve el enlace y el mensaje para abrir WhatsApp desde el CRM.
   canal 'enlace'   → devuelve solo el enlace (para copiarlo).
   Cualquier cuenta administradora puede usarla. El envío queda registrado en `fichas`. */
import contenido from '../../../docs/contenido/huracan-2027.json' with { type: 'json' };
import { cabecerasServicio, error, quienLlama, rolDe } from '../../../src/lib/servidor/admin.ts';
import { enviarCorreoFicha } from '../../../src/lib/servidor/correo.ts';
import type { ContextoFuncion } from '../../../src/lib/servidor/entorno.ts';
import { enlaceFicha, registrarEnvio, UUID } from '../../../src/lib/servidor/ficha.ts';
import { leerCopiasOcultas } from '../../../src/lib/servidor/supabase.ts';

const contacto = (contenido as unknown as { contacto: { whatsappHeadCoach: string; whatsappTexto: string } }).contacto;
const CANALES = ['correo', 'whatsapp', 'enlace'] as const;
type Canal = (typeof CANALES)[number];

interface FilaPostulacion {
  codigo: string;
  atleta_nombre: string;
  atleta_apellido: string;
  contacto_correo: string;
  contacto_telefono: string;
  estado: string;
}

export const onRequestPost = async ({ request, env }: ContextoFuncion): Promise<Response> => {
  if (Number(request.headers.get('content-length') ?? '0') > 2_000) return error(413, 'cuerpo_muy_grande');
  let llamador: string | null;
  try {
    llamador = await quienLlama(env, request);
    if (!llamador) return error(401, 'sin_sesion');
    if (!(await rolDe(env, llamador))) return error(403, 'sin_permiso');
  } catch {
    return error(503, 'no_disponible');
  }

  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return error(400, 'json_invalido');
  }
  const id = typeof cuerpo['id'] === 'string' ? cuerpo['id'] : '';
  const canal = cuerpo['canal'] as Canal;
  if (!UUID.test(id)) return error(400, 'id_invalido');
  if (!CANALES.includes(canal)) return error(400, 'canal_invalido');

  try {
    const lectura = await fetch(`${env.SUPABASE_URL}/rest/v1/postulaciones?id=eq.${id}&select=codigo,atleta_nombre,atleta_apellido,contacto_correo,contacto_telefono,estado`, { headers: cabecerasServicio(env) });
    if (!lectura.ok) return error(502, 'no_disponible');
    const post = ((await lectura.json()) as FilaPostulacion[])[0];
    if (!post) return error(404, 'no_encontrada');
    if (post.estado === 'cancelada') return error(409, 'cancelada');

    const enlace = await enlaceFicha(env, id);
    const atleta = `${post.atleta_nombre} ${post.atleta_apellido}`;

    if (canal === 'correo') {
      const enviado = await enviarCorreoFicha(env, {
        codigo: post.codigo,
        atleta,
        para: post.contacto_correo,
        enlace,
        whatsappHeadCoach: contacto.whatsappHeadCoach,
        whatsappTexto: contacto.whatsappTexto,
        copiasOcultas: await leerCopiasOcultas(env),
      });
      if (!enviado) return error(502, 'correo_no_enviado');
    }
    const registrado = await registrarEnvio(env, id, canal, llamador);
    return Response.json({ ok: true, enlace, atleta, registrado, enviado_en: new Date().toISOString() });
  } catch {
    return error(503, 'no_disponible');
  }
};
