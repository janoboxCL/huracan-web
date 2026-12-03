/* POST /api/admin/evaluacion: envía a la familia el correo con el equipo asignado y el horario de la evaluación.
   El horario no lo escribe nadie: sale de las reglas del club (ver `opcionesHorarioEvaluacion`). Mientras
   haya jornadas de evaluación vigentes para el grupo del atleta (las prácticas generales del viernes y el
   sábado) se usa una de ellas; después, el horario habitual del equipo asignado. El servidor recalcula las
   opciones y valida la elegida: el navegador solo puede escoger entre ellas.

   Lo usa el CRM cuando el head coach ya confirmó el pago y asignó el equipo. Cualquier cuenta
   administradora puede llamarla. Se exige equipo asignado y al menos un pago confirmado: así la
   familia no recibe día y hora antes de pagar. El envío queda registrado en la postulación. */
import contenido from '../../../docs/contenido/huracan-2027.json';
import { cabecerasServicio, error, quienLlama, rolDe } from '../../../src/lib/servidor/admin.ts';
import type { DiaHorario } from '../../../src/lib/postulacion/horarios.ts';
import { hoyEnChile, opcionesHorarioEvaluacion, type JornadaEvaluacion } from '../../../src/lib/postulacion/horario-evaluacion.ts';
import type { EquipoBase, Postulante } from '../../../src/lib/postulacion/reglas.ts';
import { enviarCorreoEvaluacion } from '../../../src/lib/servidor/correo.ts';
import type { ContextoFuncion } from '../../../src/lib/servidor/entorno.ts';
import { enlaceFicha, registrarEnvio } from '../../../src/lib/servidor/ficha.ts';
import { leerCopiasOcultas } from '../../../src/lib/servidor/supabase.ts';

const horarios = (contenido as unknown as { horarios: DiaHorario[] }).horarios;
const equipos = (contenido as unknown as { equipos: EquipoBase[] }).equipos;
const contacto = (contenido as unknown as { contacto: { whatsappHeadCoach: string; whatsappTexto: string; direccion?: string; comoLlegar?: string[] } }).contacto;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIMITE_CUERPO = 2_000;

interface FilaPostulacion {
  codigo: string;
  atleta_nombre: string;
  atleta_apellido: string;
  contacto_correo: string;
  equipo_asignado: string | null;
  estado: string;
  edad_2027: number;
  sexo: Postulante['genero'];
  experiencia: Postulante['experiencia'];
  modalidad_deseada: Postulante['modalidad'] | null;
  habilidades: string[] | null;
  es_antiguo: boolean;
  jornada_tipo: string;
}

export const onRequestPost = async ({ request, env }: ContextoFuncion): Promise<Response> => {
  if (Number(request.headers.get('content-length') ?? '0') > LIMITE_CUERPO) return error(413, 'cuerpo_muy_grande');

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
  if (!UUID.test(id)) return error(400, 'id_invalido');
  const jornadaElegida = typeof cuerpo['jornada_id'] === 'string' && cuerpo['jornada_id'] !== '' ? cuerpo['jornada_id'] : null;

  try {
    const lectura = await fetch(
      `${env.SUPABASE_URL}/rest/v1/postulaciones?id=eq.${id}&select=codigo,atleta_nombre,atleta_apellido,contacto_correo,equipo_asignado,estado,edad_2027,sexo,experiencia,modalidad_deseada,habilidades,es_antiguo,jornada_tipo`,
      { headers: cabecerasServicio(env) },
    );
    if (!lectura.ok) return error(502, 'no_disponible');
    const post = ((await lectura.json()) as FilaPostulacion[])[0];
    if (!post) return error(404, 'no_encontrada');
    if (post.estado === 'cancelada') return error(409, 'cancelada');
    if (!post.equipo_asignado) return error(409, 'sin_equipo');
    const lecturaJornadas = await fetch(`${env.SUPABASE_URL}/rest/v1/evaluacion_jornadas?select=id,fecha,inicio,fin,grupo,abierta`, { headers: cabecerasServicio(env) });
    if (!lecturaJornadas.ok) return error(502, 'no_disponible');
    const { origen, opciones } = opcionesHorarioEvaluacion({
      equipo: post.equipo_asignado,
      equipos,
      horarios,
      jornadas: (await lecturaJornadas.json()) as JornadaEvaluacion[],
      postulante: {
        edad: post.edad_2027,
        genero: post.sexo,
        experiencia: post.experiencia,
        ...(post.modalidad_deseada ? { modalidad: post.modalidad_deseada } : {}),
        habilidades: post.habilidades ?? [],
        esAntiguo: post.es_antiguo,
      },
      hoy: hoyEnChile(),
    });
    if (opciones.length === 0) return error(409, 'equipo_sin_horario');
    const elegida = jornadaElegida === null ? opciones[0] : opciones.find((o) => o.jornadaId === jornadaElegida);
    if (!elegida) return error(409, 'horario_no_disponible');
    const horario = elegida.texto;

    const pagos = await fetch(`${env.SUPABASE_URL}/rest/v1/pagos?postulacion_id=eq.${id}&confirmado_en=not.is.null&select=id&limit=1`, { headers: cabecerasServicio(env) });
    if (!pagos.ok) return error(502, 'no_disponible');
    if (((await pagos.json()) as unknown[]).length === 0) return error(409, 'sin_pago_confirmado');

    const enviado = await enviarCorreoEvaluacion(env, {
      codigo: post.codigo,
      atleta: `${post.atleta_nombre} ${post.atleta_apellido}`,
      para: post.contacto_correo,
      equipo: post.equipo_asignado,
      horario,
      whatsappHeadCoach: contacto.whatsappHeadCoach,
      whatsappTexto: contacto.whatsappTexto,
      ...(contacto.direccion ? { direccion: contacto.direccion } : {}),
      ...(contacto.comoLlegar ? { comoLlegar: contacto.comoLlegar } : {}),
      enlaceFicha: await enlaceFicha(env, id),
      copiasOcultas: await leerCopiasOcultas(env),
    });
    if (!enviado) return error(502, 'correo_no_enviado');

    const enviadaEn = new Date().toISOString();
    const marca = await fetch(`${env.SUPABASE_URL}/rest/v1/postulaciones?id=eq.${id}`, {
      method: 'PATCH',
      headers: { ...cabecerasServicio(env), Prefer: 'return=minimal' },
      body: JSON.stringify({
        evaluacion_horario: horario,
        evaluacion_enviada_en: enviadaEn,
        evaluacion_enviada_por: llamador,
        /* Solo se reubica la evaluación cuando aún depende del equipo; los demás tipos no cambian. */
        ...(['por-asignar', 'jornadas', 'horario-equipo'].includes(post.jornada_tipo)
          ? origen === 'jornadas'
            ? { jornada_tipo: 'jornadas', jornada_id: elegida.jornadaId, equipo_evaluacion: null }
            : { jornada_tipo: 'horario-equipo', jornada_id: null, equipo_evaluacion: post.equipo_asignado }
          : {}),
      }),
    });
    /* El correo incluye el enlace de la ficha: se anota igual que un envío manual. */
    await registrarEnvio(env, id, 'correo', llamador).catch(() => false);
    if (!marca.ok) console.error('El correo salió pero no se pudo registrar el envío', marca.status);
    return Response.json({ ok: true, evaluacion_horario: horario, evaluacion_enviada_en: enviadaEn, registrado: marca.ok });
  } catch {
    return error(503, 'no_disponible');
  }
};
