import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { onRequestPost } from './evaluacion.ts';

const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'servicio', RESEND_API_KEY: 're_x', CORREO_ORIGEN: 'Huracán <hola@huracanallstars.cl>' };
const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const ID = '3f6c1f0e-8d3e-4c5a-9a55-0f2b2f6d9a11';

interface Config {
  sesion?: boolean;
  rol?: string | null;
  post?: Record<string, unknown> | null;
  pagosConfirmados?: number;
  resend?: number;
  jornadas?: Record<string, unknown>[];
}

function simular(c: Config): { url: string; metodo: string; cuerpo?: string }[] {
  const llamadas: { url: string; metodo: string; cuerpo?: string }[] = [];
  const post = c.post === undefined ? { codigo: 'HUR-ABC234', atleta_nombre: 'Sofía', atleta_apellido: 'Pérez', contacto_correo: 'familia@ejemplo.cl', equipo_asignado: 'Huracán Rockstar', estado: 'pago_confirmado', edad_2027: 14, sexo: 'dama', experiencia: 'con', modalidad_deseada: null, habilidades: [], es_antiguo: false, jornada_tipo: 'por-asignar' } : c.post;
  globalThis.fetch = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = String(entrada);
    const metodo = init?.method ?? 'GET';
    llamadas.push({ url, metodo, ...(typeof init?.body === 'string' ? { cuerpo: init.body } : {}) });
    if (url.endsWith('/auth/v1/user')) return c.sesion === false ? new Response('{}', { status: 401 }) : Response.json({ id: 'llamador-1' });
    if (url.includes('/rest/v1/administradores?user_id=')) return Response.json(c.rol === null ? [] : [{ rol: c.rol ?? 'coach' }]);
    if (url.includes('/rest/v1/ajustes_privados')) return Response.json([]);
    if (url.includes('/rest/v1/postulaciones?id=eq.') && metodo === 'GET') return Response.json(post ? [post] : []);
    if (url.includes('/rest/v1/evaluacion_jornadas')) return Response.json(c.jornadas ?? []);
    if (url.includes('/rest/v1/pagos?')) return Response.json(Array.from({ length: c.pagosConfirmados ?? 1 }, () => ({ id: 'p1' })));
    if (url.startsWith('https://api.resend.com/emails')) return new Response('{}', { status: c.resend ?? 200 });
    if (url.includes('/rest/v1/postulaciones?id=eq.') && metodo === 'PATCH') return new Response(null, { status: 204 });
    return new Response('?', { status: 500 });
  }) as typeof fetch;
  return llamadas;
}

const pedir = (cuerpo: unknown, token: string | null = 'token-valido') =>
  onRequestPost({
    request: new Request('https://huracanallstars.cl/api/admin/evaluacion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(cuerpo),
    }),
    env,
  });

const valido = { id: ID };
const manana = new Date(Date.now() + 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const pasado = new Date(Date.now() - 3 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Santiago' });
const JORNADAS = [
  { id: 'j-vie', fecha: manana, inicio: '18:00:00', fin: '20:00:00', grupo: 'sin-experiencia-7-19', abierta: true },
  { id: 'j-sab', fecha: manana, inicio: '10:00:00', fin: '12:00:00', grupo: 'sin-experiencia-7-19', abierta: true },
  { id: 'j-vieja', fecha: pasado, inicio: '10:00:00', fin: '12:00:00', grupo: 'sin-experiencia-7-19', abierta: true },
];

describe('POST /api/admin/evaluacion', () => {
  it('sin sesión responde 401 y quien no es administrador, 403', async () => {
    simular({});
    assert.equal((await pedir(valido, null)).status, 401);
    simular({ rol: null });
    assert.equal((await pedir(valido)).status, 403);
  });

  it('valida el id', async () => {
    simular({});
    assert.equal((await pedir({ id: 'no-es-uuid' })).status, 400);
  });

  it('un equipo sin horario definido no envía nada', async () => {
    const llamadas = simular({ post: { codigo: 'HUR-ABC234', atleta_nombre: 'S', atleta_apellido: 'P', contacto_correo: 'f@e.cl', equipo_asignado: 'Huracán Spirit', estado: 'pago_confirmado', edad_2027: 14, sexo: 'dama', experiencia: 'con', modalidad_deseada: null, habilidades: [], es_antiguo: false, jornada_tipo: 'por-asignar' } });
    const r = await pedir(valido);
    assert.equal(r.status, 409);
    assert.equal(((await r.json()) as { error: string }).error, 'equipo_sin_horario');
    assert.ok(!llamadas.some((l) => l.url.includes('api.resend.com')));
  });

  it('sin equipo asignado no envía nada', async () => {
    const llamadas = simular({ post: { codigo: 'HUR-ABC234', atleta_nombre: 'S', atleta_apellido: 'P', contacto_correo: 'f@e.cl', equipo_asignado: null, estado: 'pago_confirmado', edad_2027: 14, sexo: 'dama', experiencia: 'con', modalidad_deseada: null, habilidades: [], es_antiguo: false, jornada_tipo: 'por-asignar' } });
    assert.equal((await pedir(valido)).status, 409);
    assert.ok(!llamadas.some((l) => l.url.includes('api.resend.com')));
  });

  it('sin pago confirmado no envía el horario', async () => {
    const llamadas = simular({ pagosConfirmados: 0 });
    const r = await pedir(valido);
    assert.equal(r.status, 409);
    assert.equal(((await r.json()) as { error: string }).error, 'sin_pago_confirmado');
    assert.ok(!llamadas.some((l) => l.url.includes('api.resend.com')));
  });

  it('una postulación cancelada no recibe el correo', async () => {
    simular({ post: { codigo: 'HUR-ABC234', atleta_nombre: 'S', atleta_apellido: 'P', contacto_correo: 'f@e.cl', equipo_asignado: 'Huracán Rockstar', estado: 'cancelada', edad_2027: 14, sexo: 'dama', experiencia: 'con', modalidad_deseada: null, habilidades: [], es_antiguo: false, jornada_tipo: 'por-asignar' } });
    assert.equal((await pedir(valido)).status, 409);
  });

  it('con pago y equipo envía el correo al contacto y registra el envío', async () => {
    const llamadas = simular({});
    const r = await pedir(valido);
    assert.equal(r.status, 200);
    const correo = JSON.parse(llamadas.find((l) => l.url.includes('api.resend.com'))?.cuerpo ?? '{}');
    assert.deepEqual(correo.to, ['familia@ejemplo.cl']);
    assert.match(correo.text, /Huracán Rockstar/);
    assert.match(correo.text, /Horario habitual de Rockstar: /);
    const marca = JSON.parse(llamadas.find((l) => l.metodo === 'PATCH')?.cuerpo ?? '{}');
    assert.match(marca.evaluacion_horario, /^Horario habitual de Rockstar: /);
    assert.equal(marca.evaluacion_enviada_por, 'llamador-1');
  });

  it('si el correo falla responde 502 y no marca el envío', async () => {
    const llamadas = simular({ resend: 500 });
    assert.equal((await pedir(valido)).status, 502);
    assert.ok(!llamadas.some((l) => l.metodo === 'PATCH'));
  });

  it('mientras hay jornadas vigentes usa la práctica general y no el horario habitual del equipo', async () => {
    const llamadas = simular({ jornadas: JORNADAS });
    const r = await pedir(valido);
    assert.equal(r.status, 200);
    const marca = JSON.parse(llamadas.find((l) => l.metodo === 'PATCH')?.cuerpo ?? '{}');
    assert.match(marca.evaluacion_horario, /10:00 a 12:00/);
    assert.doesNotMatch(marca.evaluacion_horario, /habitual/);
    assert.equal(marca.jornada_tipo, 'jornadas');
    assert.equal(marca.jornada_id, 'j-sab');
  });

  it('permite elegir otra jornada de las ofrecidas y rechaza una que no lo es', async () => {
    const llamadas = simular({ jornadas: JORNADAS });
    assert.equal((await pedir({ id: ID, jornada_id: 'j-vie' })).status, 200);
    assert.equal(JSON.parse(llamadas.find((l) => l.metodo === 'PATCH')?.cuerpo ?? '{}').jornada_id, 'j-vie');
    for (const invalida of ['j-vieja', 'inventada']) {
      const llamadas2 = simular({ jornadas: JORNADAS });
      const r = await pedir({ id: ID, jornada_id: invalida });
      assert.equal(r.status, 409);
      assert.equal(((await r.json()) as { error: string }).error, 'horario_no_disponible');
      assert.ok(!llamadas2.some((l) => l.url.includes('api.resend.com')));
    }
  });

  it('sin jornadas vigentes deja la evaluación en el horario habitual del equipo', async () => {
    const llamadas = simular({ jornadas: [JORNADAS[2] as Record<string, unknown>] });
    assert.equal((await pedir(valido)).status, 200);
    const marca = JSON.parse(llamadas.find((l) => l.metodo === 'PATCH')?.cuerpo ?? '{}');
    assert.equal(marca.jornada_tipo, 'horario-equipo');
    assert.equal(marca.equipo_evaluacion, 'Huracán Rockstar');
  });
});
