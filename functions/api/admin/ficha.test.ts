import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { onRequestPost } from './ficha.ts';

const env = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'servicio', RESEND_API_KEY: 're_x', CORREO_ORIGEN: 'Huracán <hola@huracanallstars.cl>' };
const original = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = original;
});
const ID = '3f6c1f0e-8d3e-4c5a-9a55-0f2b2f6d9a11';

function simular(opc: { rol?: string | null; estado?: string; resend?: number } = {}) {
  const llamadas: { url: string; cuerpo?: string }[] = [];
  globalThis.fetch = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = String(entrada);
    llamadas.push({ url, ...(typeof init?.body === 'string' ? { cuerpo: init.body } : {}) });
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: 'u1' });
    if (url.includes('/administradores?')) return Response.json(opc.rol === null ? [] : [{ rol: opc.rol ?? 'coach' }]);
    if (url.includes('/ajustes_privados')) return Response.json([]);
    if (url.includes('/rest/v1/postulaciones')) return Response.json([{ codigo: 'HUR-ABC234', atleta_nombre: 'Sofía', atleta_apellido: 'Pérez', contacto_correo: 'marta@ejemplo.cl', contacto_telefono: '+56911112222', estado: opc.estado ?? 'preinscrita' }]);
    if (url.includes('/rest/v1/fichas')) return new Response(null, { status: 201 });
    if (url.startsWith('https://api.resend.com')) return new Response('{}', { status: opc.resend ?? 200 });
    return new Response('?', { status: 500 });
  }) as typeof fetch;
  return llamadas;
}
const pedir = (cuerpo: unknown) => onRequestPost({ request: new Request('https://huracanallstars.cl/api/admin/ficha', { method: 'POST', headers: { Authorization: 'Bearer tk', 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }), env });

describe('POST /api/admin/ficha', () => {
  it('exige ser administradora y validar id y canal', async () => {
    simular({ rol: null });
    assert.equal((await pedir({ id: ID, canal: 'correo' })).status, 403);
    simular();
    assert.equal((await pedir({ id: 'x', canal: 'correo' })).status, 400);
    assert.equal((await pedir({ id: ID, canal: 'sms' })).status, 400);
  });

  it('por correo envía el enlace al contacto y registra el envío', async () => {
    const llamadas = simular();
    const r = await pedir({ id: ID, canal: 'correo' });
    assert.equal(r.status, 200);
    const enlace = ((await r.json()) as { enlace: string }).enlace;
    assert.match(enlace, /^https:\/\/huracanallstars\.cl\/ficha\?i=3f6c1f0e-.*&t=[\w-]{43}$/);
    const correo = JSON.parse(llamadas.find((l) => l.url.includes('api.resend.com'))?.cuerpo ?? '{}');
    assert.deepEqual(correo.to, ['marta@ejemplo.cl']);
    assert.ok(String(correo.text).includes(enlace));
    assert.equal(JSON.parse(llamadas.find((l) => l.url.includes('/rest/v1/fichas'))?.cuerpo ?? '{}').enlace_enviado_canal, 'correo');
  });

  it('por WhatsApp no envía correo y devuelve el enlace', async () => {
    const llamadas = simular();
    const r = await pedir({ id: ID, canal: 'whatsapp' });
    assert.equal(r.status, 200);
    assert.ok(!llamadas.some((l) => l.url.includes('api.resend.com')));
  });

  it('si el correo falla responde 502 y no registra', async () => {
    const llamadas = simular({ resend: 500 });
    assert.equal((await pedir({ id: ID, canal: 'correo' })).status, 502);
    assert.ok(!llamadas.some((l) => l.url.includes('/rest/v1/fichas')));
  });

  it('una postulación cancelada no recibe la ficha', async () => {
    simular({ estado: 'cancelada' });
    assert.equal((await pedir({ id: ID, canal: 'correo' })).status, 409);
  });
});
