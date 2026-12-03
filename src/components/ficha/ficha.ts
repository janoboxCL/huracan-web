/* Isla de /ficha: arma el formulario desde el esquema compartido, precarga lo que el club ya sabe,
   guarda borradores y envía la ficha. Toda la validación se repite en el servidor. */
import { CAMPOS, SECCIONES, campoVisible, claveDetalle, esMenorDeEdad, limpiarDatos, validarFicha, OPCIONES_SI_NO, type Campo, type Contexto, type Datos } from '../../lib/ficha/esquema.ts';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Falta #${id}`);
  return el as T;
};

const esc = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const params = new URLSearchParams(location.search);
const id = params.get('i') ?? '';
const firma = params.get('t') ?? '';

const estado = $('ficha-estado');
const form = $<HTMLFormElement>('ficha-form');
const barra = $('ficha-barra');
const bajada = $('ficha-bajada');
const guardadoTxt = $('ficha-guardado');
let sucio = false;
let atleta = '';

function avisar(texto: string, tipo: 'info' | 'error' = 'info'): void {
  estado.hidden = texto === '';
  estado.textContent = texto;
  estado.classList.toggle('aviso--error', tipo === 'error');
  if (texto) estado.focus({ preventScroll: false });
}

const fechaLarga = (iso: string): string => new Date(iso).toLocaleString('es-CL', { dateStyle: 'long', timeStyle: 'short' });

/* ── Construcción del formulario ──────────────────────────────── */

const errorHtml = (clave: string): string => `<p class="campo__error" id="error-${clave}" hidden></p>`;
const opcionalHtml = '<span class="campo__opc" data-opc hidden> (opcional)</span>';

function htmlRadios(clave: string, opciones: { valor: string; texto: string }[]): string {
  return `<div class="grupo-opciones__lista">${opciones.map((o) => `<label class="opcion"><input type="radio" name="${clave}" value="${esc(o.valor)}" /><span>${esc(o.texto)}</span></label>`).join('')}</div>`;
}

function htmlCampo(c: Campo): string {
  const ayuda = c.ayuda && c.tipo !== 'sino-detalle' ? `<p class="campo__ayuda" id="ayuda-${c.id}">${esc(c.ayuda)}</p>` : '';
  const describe = `aria-describedby="${c.ayuda && c.tipo !== 'sino-detalle' ? `ayuda-${c.id} ` : ''}error-${c.id}"`;
  const cabecera = `<label for="f-${c.id}">${esc(c.etiqueta)}${opcionalHtml}</label>`;
  switch (c.tipo) {
    case 'textarea':
      return `<div class="campo" data-campo="${c.id}" style="grid-column:1/-1">${cabecera}${ayuda}<textarea id="f-${c.id}" name="${c.id}" maxlength="${c.max ?? 500}" rows="4" ${describe}></textarea>${errorHtml(c.id)}</div>`;
    case 'select':
      return `<div class="campo" data-campo="${c.id}">${cabecera}${ayuda}<select id="f-${c.id}" name="${c.id}" ${describe}><option value="">Selecciona…</option>${(c.opciones ?? []).map((o) => `<option value="${esc(o.valor)}">${esc(o.texto)}</option>`).join('')}</select>${errorHtml(c.id)}</div>`;
    case 'sino':
      return `<fieldset class="grupo-opciones" data-campo="${c.id}" id="grupo-${c.id}" ${describe}><legend>${esc(c.etiqueta)}${opcionalHtml}</legend>${htmlRadios(c.id, OPCIONES_SI_NO)}${errorHtml(c.id)}</fieldset>`;
    case 'sino-detalle': {
      const d = claveDetalle(c.id);
      return `<fieldset class="grupo-opciones" data-campo="${c.id}" id="grupo-${c.id}" style="grid-column:1/-1" ${describe}><legend>${esc(c.etiqueta)}</legend>${htmlRadios(c.id, OPCIONES_SI_NO)}${errorHtml(c.id)}
        <div class="campo ficha__detalle" data-detalle="${c.id}" hidden><label for="f-${d}">${esc(c.ayuda ?? 'Cuéntanos más')}</label><input id="f-${d}" name="${d}" maxlength="400" aria-describedby="error-${d}" />${errorHtml(d)}</div></fieldset>`;
    }
    case 'check':
      return `<div class="campo" data-campo="${c.id}" style="grid-column:1/-1"><label class="opcion opcion--check"><input type="checkbox" name="${c.id}" aria-describedby="error-${c.id}" /><span>${esc(c.etiqueta)}${c.ayuda ? `<small>${esc(c.ayuda)}</small>` : ''}</span></label>${errorHtml(c.id)}</div>`;
    default: {
      const tipo = c.tipo === 'texto' ? 'text' : c.tipo === 'correo' ? 'email' : c.tipo === 'numero' ? 'number' : c.tipo === 'fecha' ? 'date' : 'tel';
      const extra = c.tipo === 'numero' ? ` min="${c.rango?.[0] ?? 0}" max="${c.rango?.[1] ?? 99}" inputmode="numeric"` : c.tipo === 'tel' ? ' inputmode="tel"' : c.tipo === 'fecha' ? ` max="${new Date().toISOString().slice(0, 10)}"` : '';
      return `<div class="campo" data-campo="${c.id}">${cabecera}${ayuda}<input id="f-${c.id}" name="${c.id}" type="${tipo}" maxlength="${c.max ?? 200}" autocomplete="${c.autocomplete ?? 'off'}"${c.placeholder ? ` placeholder="${esc(c.placeholder)}"` : ''}${extra} ${describe} /><p class="campo__error" id="error-${c.id}" hidden></p></div>`;
    }
  }
}

function construir(): void {
  form.innerHTML = SECCIONES.map(
    (s) => `<fieldset class="seccion-form" data-seccion="${s.id}"><legend>${esc(s.titulo)}</legend>${s.intro ? `<p class="ficha__intro-seccion">${esc(s.intro)}</p>` : ''}<div class="rejilla">${CAMPOS.filter((c) => c.seccion === s.id).map(htmlCampo).join('')}</div></fieldset>`,
  ).join('');
}

/* ── Lectura y escritura de valores ───────────────────────────── */

function entradas(clave: string): NodeListOf<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement> {
  return form.querySelectorAll(`[name="${clave}"]`);
}

function escribir(datos: Datos): void {
  for (const [clave, valor] of Object.entries(datos)) {
    const lista = entradas(clave);
    lista.forEach((el) => {
      if (el instanceof HTMLInputElement && el.type === 'radio') el.checked = el.value === valor;
      else if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = valor === true;
      else if (typeof valor === 'string') el.value = valor;
    });
  }
}

function leer(): Datos {
  const crudo: Record<string, unknown> = {};
  form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('[name]').forEach((el) => {
    if (el instanceof HTMLInputElement && el.type === 'radio') {
      if (el.checked) crudo[el.name] = el.value;
    } else if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      crudo[el.name] = el.checked;
    } else {
      crudo[el.name] = el.value;
    }
  });
  return limpiarDatos(crudo);
}

const contexto = (d: Datos): Contexto => ({ esMenor: esMenorDeEdad(String(d['fecha_nacimiento'] ?? ''), new Date()) });

/** Muestra u oculta campos según las respuestas y marca cuáles son opcionales. */
function actualizar(): void {
  const d = leer();
  const ctx = contexto(d);
  for (const c of CAMPOS) {
    const envoltorio = form.querySelector<HTMLElement>(`[data-campo="${c.id}"]`);
    if (!envoltorio) continue;
    envoltorio.hidden = !campoVisible(c, d, ctx);
    const obligatorio = typeof c.obligatorio === 'function' ? c.obligatorio(d, ctx) : Boolean(c.obligatorio);
    const opc = envoltorio.querySelector<HTMLElement>('[data-opc]');
    if (opc) opc.hidden = obligatorio || c.tipo === 'check';
    envoltorio.querySelectorAll('input:not([type=radio]):not([type=checkbox]), select, textarea').forEach((el) => el.setAttribute('aria-required', obligatorio ? 'true' : 'false'));
    if (c.tipo === 'sino-detalle') {
      const detalle = envoltorio.querySelector<HTMLElement>('[data-detalle]');
      if (detalle) detalle.hidden = d[c.id] !== 'si';
    }
  }
  const apoderado = form.querySelector<HTMLElement>('[data-seccion="apoderado"] .ficha__intro-seccion');
  if (apoderado) apoderado.textContent = ctx.esMenor ? 'Obligatorio: el atleta es menor de edad.' : 'Opcional: el atleta es mayor de edad. Solo indica quién se responsabiliza de los pagos.';
}

/* ── Errores ──────────────────────────────────────────────────── */

function limpiarErrores(): void {
  form.querySelectorAll<HTMLElement>('.campo__error').forEach((e) => {
    e.hidden = true;
    e.textContent = '';
  });
  form.querySelectorAll('[aria-invalid]').forEach((e) => e.removeAttribute('aria-invalid'));
}

function mostrarErrores(errores: Record<string, string>): void {
  limpiarErrores();
  let primero: HTMLElement | null = null;
  for (const [clave, mensaje] of Object.entries(errores)) {
    const caja = document.getElementById(`error-${clave}`);
    if (!caja) continue;
    caja.textContent = mensaje;
    caja.hidden = false;
    const campo = entradas(clave)[0];
    campo?.setAttribute('aria-invalid', 'true');
    primero ??= campo ?? caja;
  }
  const n = Object.keys(errores).length;
  avisar(`Revisa ${n} ${n === 1 ? 'dato' : 'datos'} antes de enviar: están marcados en el formulario.`, 'error');
  primero?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  (primero as HTMLElement | null)?.focus?.({ preventScroll: true });
}

/* ── Guardado ─────────────────────────────────────────────────── */

async function guardar(enviar: boolean): Promise<void> {
  const datos = leer();
  const botones = barra.querySelectorAll<HTMLButtonElement>('button');
  if (enviar) {
    const errores = validarFicha(datos, contexto(datos), new Date());
    if (Object.keys(errores).length > 0) return mostrarErrores(errores);
  }
  limpiarErrores();
  botones.forEach((b) => (b.disabled = true));
  guardadoTxt.textContent = enviar ? 'Enviando…' : 'Guardando…';
  try {
    const r = await fetch('/api/ficha', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ i: id, t: firma, datos, enviar }) });
    const cuerpo = (await r.json().catch(() => ({}))) as { error?: string; campos?: Record<string, string>; completada_en?: string | null };
    if (r.status === 422 && cuerpo.campos) return mostrarErrores(cuerpo.campos);
    if (!r.ok) throw new Error(cuerpo.error ?? 'error');
    sucio = false;
    if (enviar) return mostrarEnviada(cuerpo.completada_en ?? new Date().toISOString());
    guardadoTxt.textContent = `Borrador guardado a las ${new Date().toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
    avisar('');
  } catch {
    guardadoTxt.textContent = '';
    avisar('No se pudo guardar. Revisa tu conexión e inténtalo de nuevo; lo que escribiste sigue en pantalla.', 'error');
  } finally {
    botones.forEach((b) => (b.disabled = false));
  }
}

function mostrarEnviada(cuando: string): void {
  form.hidden = true;
  barra.hidden = true;
  guardadoTxt.textContent = '';
  bajada.textContent = `Recibimos la ficha de ${atleta}.`;
  estado.hidden = false;
  estado.classList.remove('aviso--error');
  estado.innerHTML = `Ficha enviada el ${esc(fechaLarga(cuando))}. Gracias: el club ya puede ver tus datos. Si necesitas corregir algo, <button type="button" class="ficha__enlace" id="ficha-reabrir">vuelve a abrir la ficha</button> y envíala de nuevo.`;
  $('ficha-reabrir').addEventListener('click', () => {
    estado.hidden = true;
    form.hidden = false;
    barra.hidden = false;
    bajada.textContent = `Ficha de ${atleta}.`;
    form.querySelector<HTMLElement>('input,select,textarea')?.focus();
  });
  estado.focus();
}

/* ── Carga ────────────────────────────────────────────────────── */

const MENSAJES: Record<number, string> = {
  403: 'Este enlace no es válido o está incompleto. Pide al club que te reenvíe el enlace de la ficha.',
  404: 'No encontramos esta inscripción. Escribe al head coach por WhatsApp.',
  410: 'Esta inscripción fue cancelada, por eso la ficha ya no está disponible. Si fue un error, escribe al head coach por WhatsApp.',
};

async function iniciar(): Promise<void> {
  if (!id || !firma) {
    bajada.textContent = 'Necesitamos tu enlace personal.';
    return avisar(MENSAJES[403] ?? '', 'error');
  }
  let datos: { codigo: string; atleta: string; precarga: Datos; datos: Datos; completada_en: string | null };
  try {
    const r = await fetch(`/api/ficha?i=${encodeURIComponent(id)}&t=${encodeURIComponent(firma)}`, { cache: 'no-store' });
    if (!r.ok) {
      bajada.textContent = 'No pudimos abrir tu ficha.';
      return avisar(MENSAJES[r.status] ?? 'No pudimos cargar la ficha. Inténtalo de nuevo en unos minutos.', 'error');
    }
    datos = (await r.json()) as typeof datos;
  } catch {
    bajada.textContent = 'No pudimos abrir tu ficha.';
    return avisar('No pudimos conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.', 'error');
  }
  atleta = datos.atleta;
  bajada.textContent = `Ficha de ${datos.atleta} · código ${datos.codigo}. Es la misma ficha que comenzaste al preinscribirte: la primera etapa ya está guardada y aquí completas la segunda. Puedes guardarla como borrador y terminarla después con el mismo enlace.`;
  construir();
  escribir({ ...datos.precarga, ...datos.datos });
  /* Los datos de la primera etapa (preinscripción) se marcan para que se vea qué ya estaba respondido. */
  for (const clave of Object.keys(datos.precarga)) {
    const campo = form.querySelector<HTMLElement>(`[data-campo="${clave}"]`);
    if (!campo || datos.precarga[clave] === '' || datos.precarga[clave] === undefined) continue;
    campo.insertAdjacentHTML('beforeend', '<p class="campo__ayuda ficha__precargado">Ya lo indicaste en la preinscripción. Puedes corregirlo.</p>');
  }
  actualizar();
  form.hidden = false;
  barra.hidden = false;
  if (datos.completada_en) avisar(`Esta ficha ya se envió el ${fechaLarga(datos.completada_en)}. Puedes corregirla y enviarla de nuevo.`);

  form.addEventListener('input', () => {
    sucio = true;
    actualizar();
  });
  form.addEventListener('change', actualizar);
  barra.querySelector('.js-enviar')?.addEventListener('click', () => void guardar(true));
  barra.querySelector('.js-borrador')?.addEventListener('click', () => void guardar(false));
  window.addEventListener('beforeunload', (e) => {
    if (sucio) e.preventDefault();
  });
}

void iniciar();
