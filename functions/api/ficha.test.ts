import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { enlaceFicha } from '../../src/lib/servidor/ficha.ts';
import { onRequestGet, onRequestPost } from './ficha.ts';

const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'clave-de-servicio-de-prueba' };
const original = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = original;
});

const ID = '3f6c1f0e-8d3e-4c5a-9a55-0f2b2f6d9a11';
const POST = { codigo: 'HUR-ABC234', estado: 'pago_confirmado', atleta_nombre: 'Sofía', atleta_apellido: 'Pérez', fecha_nacimiento: '2012-03-04', comuna: 'La Cisterna', contacto_nombre: 'Marta Pérez', contacto_parentesco: 'madre', contacto_telefono: '+56911112222', contacto_correo: 'marta@ejemplo.cl', experiencia: 'con', club_anterior: 'Club X', anios_experiencia: 2, posicion: null, equipo_asignado: 'Huracán Rockstar' };

function simular(opciones: { post?: unknown; guardar?: number } = {}) {
  const guardados: string[] = [];
  globalThis.fetch = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = String(entrada);
    if (url.includes('/rest/v1/postulaciones')) return Response.json(opciones.post === undefined ? [POST] : opciones.post);
    if (url.includes('/rest/v1/fichas') && (init?.method ?? 'GET') === 'GET') return Response.json([]);
    if (url.includes('/rest/v1/fichas')) {
      guardados.push(String(init?.body));
      return new Response(null, { status: opciones.guardar ?? 201 });
    }
    return new Response('?', { status: 500 });
  }) as typeof fetch;
  return guardados;
}

async function firmado(): Promise<{ i: string; t: string }> {
  const u = new URL(await enlaceFicha(env, ID));
  return { i: u.searchParams.get('i') ?? '', t: u.searchParams.get('t') ?? '' };
}

const get = (q: string) => onRequestGet({ request: new Request(`https://huracanallstars.cl/api/ficha?${q}`), env });
const post = (cuerpo: unknown) => onRequestPost({ request: new Request('https://huracanallstars.cl/api/ficha', { method: 'POST', body: JSON.stringify(cuerpo) }), env });

describe('/api/ficha', () => {
  it('rechaza enlaces sin firma o con firma ajena', async () => {
    simular();
    const { i } = await firmado();
    assert.equal((await get(`i=${i}&t=${'a'.repeat(43)}`)).status, 403);
    assert.equal((await get('i=nada&t=x')).status, 403);
  });

  it('el enlace firmado entrega la precarga del apoderado (menor) y no cachea', async () => {
    simular();
    const { i, t } = await firmado();
    const r = await get(`i=${i}&t=${t}`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const c = (await r.json()) as { precarga: Record<string, string>; atleta: string };
    assert.equal(c.atleta, 'Sofía Pérez');
    assert.equal(c.precarga['apoderado_nombre'], 'Marta Pérez');
    assert.equal(c.precarga['apoderado_parentesco'], 'Madre');
    assert.equal(c.precarga['practicado'], 'si');
    assert.equal(c.precarga['telefono'], undefined);
  });

  it('una postulación cancelada responde 410', async () => {
    simular({ post: [{ ...POST, estado: 'cancelada' }] });
    const { i, t } = await firmado();
    assert.equal((await get(`i=${i}&t=${t}`)).status, 410);
  });

  it('guarda un borrador sin exigir todos los campos y descarta claves ajenas', async () => {
    const guardados = simular();
    const { i, t } = await firmado();
    const r = await post({ i, t, enviar: false, datos: { talla_polera: 'M', intruso: 'x' } });
    assert.equal(r.status, 200);
    const fila = JSON.parse(guardados[0] ?? '{}');
    assert.deepEqual(fila.datos, { talla_polera: 'M' });
    assert.equal(fila.completada_en, null);
  });

  it('al enviar una ficha incompleta responde 422 con los campos y no guarda', async () => {
    const guardados = simular();
    const { i, t } = await firmado();
    const r = await post({ i, t, enviar: true, datos: { talla_polera: 'M' } });
    assert.equal(r.status, 422);
    assert.ok(((await r.json()) as { campos: Record<string, string> }).campos['documento']);
    assert.equal(guardados.length, 0);
  });

  it('sin firma no guarda nada', async () => {
    const guardados = simular();
    const { i } = await firmado();
    assert.equal((await post({ i, t: 'x'.repeat(43), enviar: false, datos: {} })).status, 403);
    assert.equal(guardados.length, 0);
  });
});
