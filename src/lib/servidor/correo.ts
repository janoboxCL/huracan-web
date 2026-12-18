/* Correo de confirmación de la preinscripción (Resend). Si falta la clave o el remitente,
   no se envía y la API lo informa: la postulación igual queda guardada. */
import type { Entorno } from './entorno.ts';
import { conceptosInicioDiferido, formatoPeso, type Evaluacion } from '../postulacion/reglas.ts';

export interface DatosCorreo {
  codigo: string;
  atleta: string;
  para: string;
  evaluacion: Evaluacion;
  whatsappHeadCoach: string;
  whatsappTexto: string;
  /** Dirección del gimnasio e indicaciones desde el metro (salen del contenido del club). */
  direccion?: string;
  comoLlegar?: string[];
  /** Correo alternativo para enviar el comprobante de pago. */
  correoPagos?: string;
  /** Copias ocultas adicionales a las de `CORREO_COACH` (p. ej. desde `ajustes_privados`). */
  copiasOcultas?: string[];
  actualizada?: boolean;
  sinInstruccionesPago?: boolean;
  evaluacionPendiente?: boolean;
  /** Nombre de pila del head coach (p. ej. «Franco»). */
  headCoach?: string;
  /** Mensaje prellenado para que la familia envíe sus datos al head coach por WhatsApp (ver `mensajeWhatsapp`). */
  whatsappMensaje?: string;
}

const escapar = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function lineaJornada(d: DatosCorreo): string {
  if (d.evaluacionPendiente) return 'El head coach te confirmará el equipo, los horarios y los valores, y coordinará contigo el día de tu primer entrenamiento.';
  const j = d.evaluacion.jornada;
  if (j.tipo === 'sin-evaluacion' && j.motivo === 'sin-equipo') return 'El head coach te contactará por WhatsApp para orientarte y coordinar tu evaluación.';
  if (j.tipo === 'sin-evaluacion') return 'Los equipos Tiny no tienen evaluación: pasan directo a su primera práctica. El head coach te indicará día y hora.';
  if (j.tipo === 'inicio-diferido') {
    const inicios = j.inicios.map((i) => `${i.equipo.replace('Huracán ', '')} comienza en ${i.inicio}`).join('; ');
    return `${inicios}. No pasa por la evaluación de diciembre: el head coach te avisará por WhatsApp.`;
  }
  return 'El head coach te confirmará el equipo, los horarios y los valores, y coordinará contigo el día de tu primer entrenamiento.';
}

/** Enlace de WhatsApp al head coach con el mensaje prellenado, o `null` si falta el número o el mensaje. */
function enlaceDatosHeadCoach(d: DatosCorreo): string | null {
  const numero = d.whatsappHeadCoach.replace(/\D/g, '');
  return numero && d.whatsappMensaje ? `https://wa.me/${numero}?text=${encodeURIComponent(d.whatsappMensaje)}` : null;
}

const quienCoach = (d: DatosCorreo) => (d.headCoach ? `a ${d.headCoach}, tu head coach,` : 'al head coach');

/* ── HTML de marca ──────────────────────────────────────────
   Compatible con clientes de correo: tablas, estilos en línea, Arial/Helvetica, sin JS ni CSS
   externo ni fuentes web. Fondo exterior negro, tarjeta blanca con texto negro (nunca amarillo
   sobre blanco): el amarillo solo va sobre negro. Todo valor dinámico se escapa. */
const NEGRO = '#0A0A0A';
const AMARILLO = '#FFF30B';
const FUENTE = "Arial,Helvetica,sans-serif";
const MONO = "'Courier New',Courier,monospace";

const parrafo = (t: string, extra = '') => `<p style="margin:0 0 12px;font-family:${FUENTE};font-size:15px;line-height:22px;color:${NEGRO};${extra}">${escapar(t).replace(/\n/g, '<br>')}</p>`;

/** Bloque con título (rótulo en mayúsculas con filete negro) y contenido, separado del siguiente. */
const bloque = (titulo: string, contenido: string) =>
  `<tr><td style="padding:0 28px 24px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding:0 0 8px 0;border-bottom:3px solid ${NEGRO};font-family:${FUENTE};font-size:12px;line-height:16px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;color:${NEGRO}">${escapar(titulo)}</td></tr><tr><td style="padding:14px 0 0 0">${contenido}</td></tr></table></td></tr>`;

interface FilaMonto {
  etiqueta: string;
  valor: string;
  total?: boolean;
}

function tablaMontos(filas: FilaMonto[]): string {
  const celdas = filas
    .map((f, n) => {
      const borde = n < filas.length - 1 ? 'border-bottom:1px solid #D4D4D4;' : '';
      const peso = f.total ? 'font-weight:bold;' : '';
      const fondo = f.total ? 'background-color:#F2F2F2;' : '';
      return `<tr><td style="padding:10px 12px;${borde}${fondo}font-family:${FUENTE};font-size:14px;line-height:20px;color:${NEGRO};${peso}">${escapar(f.etiqueta)}</td><td align="right" style="padding:10px 12px;${borde}${fondo}white-space:nowrap;font-family:${FUENTE};font-size:14px;line-height:20px;color:${NEGRO};font-weight:bold">${escapar(f.valor)}</td></tr>`;
    })
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #D4D4D4;margin:0 0 12px 0">${celdas}</table>`;
}

function htmlCorreo(d: DatosCorreo, p: { equipos: string; filas: FilaMonto[]; notasMontos: string[]; diferido: boolean; sinEquipo: boolean; transferencia: string | undefined; cierre: string }): string {
  const intro = `<tr><td style="padding:28px 28px 20px 28px">${parrafo(d.actualizada ? `Información actualizada de la preinscripción de ${d.atleta} para la temporada 2027. Este correo reemplaza al anterior; no es una nueva inscripción. Edad durante 2027: ${d.evaluacion.edad} años.` : `Recibimos la preinscripción de ${d.atleta} para la temporada 2027.`, 'font-size:17px;line-height:24px;font-weight:bold;margin:0')}</td></tr>`;
  const codigo = `<tr><td style="padding:0 28px 24px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="background-color:${AMARILLO};padding:16px 12px;font-family:${FUENTE};color:${NEGRO}"><div style="font-size:12px;line-height:16px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;color:${NEGRO}">Código de postulación</div><div style="padding-top:4px;font-size:28px;line-height:34px;font-weight:bold;letter-spacing:2px;color:${NEGRO}">${escapar(d.codigo)}</div></td></tr></table></td></tr>`;
  const enlace = enlaceDatosHeadCoach(d);
  const siguiente = enlace
    ? bloque(
        'Próximo paso',
        parrafo(`Contacta ${quienCoach(d)} por WhatsApp. Con este botón le envías tus datos ya escritos (código, edad, experiencia y habilidades): él te confirmará el equipo, los horarios y los valores.`, 'margin:0 0 12px') +
          botonEnlace(enlace, `Enviar mis datos${d.headCoach ? ` a ${d.headCoach}` : ''} por WhatsApp`),
      )
    : '';
  const equipos = p.sinEquipo
    ? bloque('Equipos sugeridos', parrafo('Por ahora no tenemos un equipo sugerido para estos datos. El head coach te orientará por WhatsApp.', 'margin:0'))
    : bloque('Equipos sugeridos (preliminares)', parrafo(p.equipos, 'font-weight:bold;margin:0 0 6px') + parrafo(AVISO_EQUIPOS, 'margin:0'));
  const jornada = bloque('Primer entrenamiento', parrafo(lineaJornada(d), 'margin:0'));
  const llegar =
    d.comoLlegar && d.comoLlegar.length > 0
      ? bloque(
          'Cómo llegar',
          (d.direccion ? parrafo(d.direccion, 'font-weight:bold;margin:0 0 8px') : '') +
            d.comoLlegar.map((paso, k) => parrafo(`${k + 1}. ${paso}`, 'margin:0 0 4px')).join(''),
        )
      : '';
  const montos = p.filas.length > 0 || p.notasMontos.length > 0 ? bloque('Valores preliminares', (p.filas.length > 0 ? tablaMontos(p.filas) : '') + p.notasMontos.map((n, k) => parrafo(n, k === p.notasMontos.length - 1 ? 'margin:0' : '')).join('')) : '';
  let pago = '';
  if (!p.diferido) {
    const caja = p.transferencia
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px 0"><tr><td style="background-color:#EDEDED;border:1px solid #D4D4D4;padding:14px 16px;font-family:${MONO};font-size:14px;line-height:21px;color:${NEGRO};white-space:pre-wrap">${escapar(p.transferencia).replace(/\n/g, '<br>')}</td></tr></table>`
      : parrafo('Los datos de transferencia te los enviará el head coach.', 'margin:0 0 12px');
    pago = bloque('Datos de transferencia', caja + parrafo(p.cierre, 'margin:0'));
  } else {
    pago = bloque('Dudas', parrafo(p.cierre, 'margin:0'));
  }
  return envolverHtml(`Postulación ${d.codigo} · Huracán All Stars 2027`, `${intro}${codigo}${siguiente}${equipos}${jornada}${montos}${pago}${llegar}`, d);
}

/** Cascarón común de los correos: cabecera de marca, tarjeta blanca con las filas y pie con el WhatsApp del head coach. */
function envolverHtml(titulo: string, filas: string, d: { whatsappHeadCoach: string; whatsappTexto: string }): string {
  const numero = d.whatsappHeadCoach.replace(/\D/g, '');
  const contacto = numero
    ? `<a href="https://wa.me/${escapar(numero)}" style="color:${AMARILLO};text-decoration:underline">${escapar(d.whatsappTexto)}</a>`
    : escapar(d.whatsappTexto);
  const pie = `<tr><td align="center" style="background-color:${NEGRO};padding:22px 28px;font-family:${FUENTE};font-size:13px;line-height:20px;color:#D4D4D4"><div style="font-weight:bold;color:#FFFFFF">Head coach · WhatsApp ${contacto}</div><div style="padding-top:8px;color:#A3A3A3">Huracán All Stars · The power from the wind</div></td></tr>`;
  return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${escapar(titulo)}</title></head><body style="margin:0;padding:0;background-color:${NEGRO}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:${NEGRO}"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%"><tr><td align="left" style="background-color:${NEGRO};padding:8px 28px 22px 28px;border-bottom:6px solid ${AMARILLO}"><div style="font-family:${FUENTE};font-size:28px;line-height:32px;font-weight:bold;font-style:italic;letter-spacing:1px;text-transform:uppercase;color:${AMARILLO}">HURACÁN ALL STARS</div><div style="padding-top:4px;font-family:${FUENTE};font-size:14px;line-height:20px;color:#FFFFFF">The power from the wind</div></td></tr><tr><td style="background-color:#FFFFFF"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${filas}</table></td></tr>${pie}</table></td></tr></table></body></html>`;
}

/* Flujo simplificado (dic 2026): el head coach decide el equipo y el valor final; el correo lo dice siempre. */
const AVISO_EQUIPOS = 'Son preliminares: tu head coach te confirmará por WhatsApp el equipo al que te presentas.';
const AVISO_VALORES = 'Son valores preliminares, sin promociones: tu head coach te confirmará por WhatsApp el equipo y el valor final antes de que pagues.';

export function construirCorreo(d: DatosCorreo, transferencia: string | undefined): { asunto: string; texto: string; html: string } {
  const i = d.evaluacion.ingresoEstimado;
  const equipos = d.evaluacion.equipos.map((e) => e.nombre).join(', ') || 'por definir con el head coach';
  const diferido = d.evaluacion.jornada.tipo === 'inicio-diferido';
  const sinEquipo = d.evaluacion.equipos.length === 0;
  /* Sin pago por ahora: inicio diferido o sin equipo sugerido (el head coach orienta). */
  const sinPago = diferido || sinEquipo || d.sinInstruccionesPago === true;
  const filas: FilaMonto[] = [];
  const notasMontos: string[] = [];
  if (i && diferido) {
    filas.push({ etiqueta: 'Mensualidad Recreativo (en efectivo al head coach en la primera clase)', valor: formatoPeso(i.mensualidad) });
    if (!d.sinInstruccionesPago) notasMontos.push(`Por transferencia pagarás ${conceptosInicioDiferido(d.evaluacion.equipos)}. Esos valores se informarán más adelante; el head coach te los confirmará antes del inicio.`);
  } else if (i) {
    filas.push({ etiqueta: 'Inscripción', valor: formatoPeso(i.inscripcion) });
    filas.push({ etiqueta: i.mensualidadEnEfectivo ? 'Mensualidad (en efectivo al head coach en la primera clase)' : 'Mensualidad', valor: formatoPeso(i.mensualidad) });
    filas.push({ etiqueta: 'Primera cuota de vestimenta de entrenamiento', valor: formatoPeso(i.ropaPrimeraCuota) });
    if (i.cinta > 0) filas.push({ etiqueta: 'Cinta de entrenamiento', valor: formatoPeso(i.cinta) });
    filas.push({ etiqueta: d.sinInstruccionesPago ? 'Total estimado de ingreso (no es saldo pendiente)' : 'Total preliminar de ingreso', valor: formatoPeso(i.total), total: true });
  }
  /* El orden de notas y filas es el del texto plano: en inicio diferido la nota va tras la fila. */
  if (d.sinInstruccionesPago) notasMontos.push('Si ya realizaste pagos, se conservan. No realices un nuevo pago por este correo; consulta el saldo con el head coach.');
  const cierre = sinPago
    ? `Si tienes dudas, escribe al head coach por WhatsApp (${d.whatsappTexto}) indicando tu código ${d.codigo}.`
    : `Contacta al head coach por WhatsApp (${d.whatsappTexto}) indicando tu código ${d.codigo}: te confirmará el equipo, los horarios y los valores. Después de pagar, envíale el comprobante y coordinan el día de tu primer entrenamiento.${
        d.correoPagos
          ? ` También puedes enviarlo al correo ${d.correoPagos}, indicando en el asunto el nombre del atleta, quién paga y qué pagas.`
          : ''
      }`;
  const montos = [...filas.map((f) => `${f.etiqueta}: ${f.valor}`), ...notasMontos];
  if (!sinPago) notasMontos.push(AVISO_VALORES);
  const lineas = [
    d.actualizada ? `Información actualizada de la preinscripción de ${d.atleta} para la temporada 2027. Este correo reemplaza al anterior; no es una nueva inscripción. Edad durante 2027: ${d.evaluacion.edad} años.` : `Recibimos la preinscripción de ${d.atleta} para la temporada 2027.`,
    `Código de postulación: ${d.codigo}`,
    ...(enlaceDatosHeadCoach(d) ? ['', `Próximo paso: envía tus datos ${quienCoach(d)} por WhatsApp con este enlace (el mensaje ya va escrito): ${enlaceDatosHeadCoach(d)}`] : []),
    '',
    sinEquipo
      ? 'Por ahora no tenemos un equipo sugerido para estos datos. El head coach te orientará por WhatsApp.'
      : `Equipos sugeridos (preliminares): ${equipos}. ${AVISO_EQUIPOS}`,
    lineaJornada(d),
    '',
    ...montos,
    ...(sinPago
      ? ['', cierre]
      : [
          AVISO_VALORES,
          '',
          transferencia ? `Datos de transferencia:\n${transferencia}` : 'Los datos de transferencia te los enviará el head coach.',
          '',
          cierre,
        ]),
    ...(d.comoLlegar && d.comoLlegar.length > 0
      ? ['', `Cómo llegar${d.direccion ? ` · ${d.direccion}` : ''}:`, ...d.comoLlegar.map((paso, k) => `${k + 1}. ${paso}`)]
      : []),
    '',
    'Huracán All Stars · The power from the wind',
  ];
  const texto = lineas.join('\n');
  const html = htmlCorreo(d, { equipos, filas, notasMontos, diferido: sinPago, sinEquipo, transferencia, cierre });
  return { asunto: d.actualizada ? `Huracán All Stars | Preinscripción actualizada ${d.codigo}` : `Postulación ${d.codigo} · Huracán All Stars 2027`, texto, html };
}

/** Datos del correo que se envía al confirmar el pago y asignar equipo y horario de evaluación (desde el CRM). */
export interface DatosCorreoEvaluacion {
  codigo: string;
  atleta: string;
  para: string;
  /** Equipo asignado por el head coach. */
  equipo: string;
  /** Día y hora de la evaluación, tal como los escribió el head coach. */
  horario: string;
  whatsappHeadCoach: string;
  whatsappTexto: string;
  direccion?: string;
  comoLlegar?: string[];
  /** Enlace personal para completar la ficha de inscripción. */
  enlaceFicha?: string;
  copiasOcultas?: string[];
}

/** Botón de enlace con tabla, que es lo que respetan los clientes de correo. */
function botonEnlace(url: string, texto: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="background-color:${AMARILLO};padding:12px 20px"><a href="${escapar(url)}" style="font-family:${FUENTE};font-size:15px;line-height:20px;font-weight:bold;color:${NEGRO};text-decoration:none">${escapar(texto)}</a></td></tr></table>`;
}

export function construirCorreoEvaluacion(d: DatosCorreoEvaluacion): { asunto: string; texto: string; html: string } {
  const llegar = d.comoLlegar && d.comoLlegar.length > 0;
  const texto = [
    `Confirmamos el pago de la postulación ${d.codigo} de ${d.atleta}.`,
    '',
    `Equipo asignado: ${d.equipo}`,
    `Evaluación: ${d.horario}. Llega 10 minutos antes.`,
    ...(llegar ? ['', `Cómo llegar${d.direccion ? ` · ${d.direccion}` : ''}:`, ...(d.comoLlegar ?? []).map((paso, k) => `${k + 1}. ${paso}`)] : []),
    '',
    ...(d.enlaceFicha ? ['', 'Completa tu ficha (segunda etapa; la primera ya quedó guardada al preinscribirte):', d.enlaceFicha] : []),
    '',
    `Si necesitas cambiar el horario, escribe al head coach por WhatsApp (${d.whatsappTexto}) indicando tu código ${d.codigo}.`,
    '',
    'Huracán All Stars · The power from the wind',
  ].join('\n');
  const intro = `<tr><td style="padding:28px 28px 20px 28px">${parrafo(`Confirmamos el pago de ${d.atleta}.`, 'font-size:17px;line-height:24px;font-weight:bold;margin:0')}</td></tr>`;
  const codigo = `<tr><td style="padding:0 28px 24px 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="background-color:${AMARILLO};padding:16px 12px;font-family:${FUENTE};color:${NEGRO}"><div style="font-size:12px;line-height:16px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;color:${NEGRO}">Código de postulación</div><div style="padding-top:4px;font-size:28px;line-height:34px;font-weight:bold;letter-spacing:2px;color:${NEGRO}">${escapar(d.codigo)}</div></td></tr></table></td></tr>`;
  const equipo = bloque('Equipo asignado', parrafo(d.equipo, 'font-weight:bold;margin:0'));
  const evaluacion = bloque('Evaluación', parrafo(d.horario, 'font-weight:bold;margin:0 0 6px') + parrafo('Llega 10 minutos antes.', 'margin:0'));
  const comoLlegar = llegar
    ? bloque('Cómo llegar', (d.direccion ? parrafo(d.direccion, 'font-weight:bold;margin:0 0 8px') : '') + (d.comoLlegar ?? []).map((paso, k) => parrafo(`${k + 1}. ${paso}`, 'margin:0 0 4px')).join(''))
    : '';
  const ficha = d.enlaceFicha
    ? bloque('Ficha de inscripción', parrafo('Ya tenemos los datos de tu preinscripción. Con este enlace completas la misma ficha: datos personales, salud, contacto de emergencia y tallas.', 'margin:0 0 8px') + botonEnlace(d.enlaceFicha, 'Completar la ficha'))
    : '';
  const cambios = bloque('Cambios', parrafo(`Si necesitas cambiar el horario, escribe al head coach por WhatsApp indicando tu código ${d.codigo}.`, 'margin:0'));
  const asunto = `Tu evaluación · ${d.codigo} · Huracán All Stars 2027`;
  return { asunto, texto, html: envolverHtml(asunto, `${intro}${codigo}${equipo}${evaluacion}${ficha}${comoLlegar}${cambios}`, d) };
}

async function enviarPorResend(env: Entorno, p: { para: string; asunto: string; texto: string; html: string; copiasOcultas?: string[] | undefined }): Promise<boolean> {
  if (!env.RESEND_API_KEY || !env.CORREO_ORIGEN) {
    console.warn('Correo no enviado: faltan RESEND_API_KEY o CORREO_ORIGEN.');
    return false;
  }
  const copias = [...new Set([env.CORREO_COACH, ...(p.copiasOcultas ?? [])].filter((c): c is string => !!c && c.toLowerCase() !== p.para.toLowerCase()))];
  const respuesta = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.CORREO_ORIGEN,
      to: [p.para],
      ...(copias.length > 0 ? { bcc: copias } : {}),
      subject: p.asunto,
      text: p.texto,
      html: p.html,
    }),
  });
  if (!respuesta.ok) {
    console.error('Resend rechazó el correo', respuesta.status);
    return false;
  }
  return true;
}

export async function enviarCorreo(env: Entorno, d: DatosCorreo): Promise<boolean> {
  const { asunto, texto, html } = construirCorreo(d, env.DATOS_TRANSFERENCIA);
  return enviarPorResend(env, { para: d.para, asunto, texto, html, copiasOcultas: d.copiasOcultas });
}

export async function enviarCorreoEvaluacion(env: Entorno, d: DatosCorreoEvaluacion): Promise<boolean> {
  const { asunto, texto, html } = construirCorreoEvaluacion(d);
  return enviarPorResend(env, { para: d.para, asunto, texto, html, copiasOcultas: d.copiasOcultas });
}

/** Datos del correo que lleva solo el enlace de la ficha (botón «Enviar por correo» del CRM). */
export interface DatosCorreoFicha {
  codigo: string;
  atleta: string;
  para: string;
  enlace: string;
  whatsappHeadCoach: string;
  whatsappTexto: string;
  copiasOcultas?: string[];
}

export function construirCorreoFicha(d: DatosCorreoFicha): { asunto: string; texto: string; html: string } {
  const texto = [
    `Completa la ficha de inscripción de ${d.atleta} para la temporada 2027. Es la misma ficha que comenzaste al preinscribirte: la primera etapa ya está guardada y falta la segunda.`,
    `Código de postulación: ${d.codigo}`,
    '',
    'Incluye datos personales, antecedentes deportivos y de salud, contacto de emergencia, tallas y autorizaciones. Puedes guardarla como borrador y terminarla después.',
    '',
    d.enlace,
    '',
    `Si tienes dudas, escribe al head coach por WhatsApp (${d.whatsappTexto}) indicando tu código ${d.codigo}.`,
    '',
    'Huracán All Stars · The power from the wind',
  ].join('\n');
  const intro = `<tr><td style="padding:28px 28px 20px 28px">${parrafo(`Completa la ficha de inscripción de ${d.atleta}.`, 'font-size:17px;line-height:24px;font-weight:bold;margin:0')}</td></tr>`;
  const cuerpo = bloque(
    'Ficha de inscripción 2027',
    parrafo('Es la misma ficha que comenzaste al preinscribirte: la primera etapa ya está guardada. Falta completar antecedentes deportivos y de salud, contacto de emergencia, tallas y autorizaciones. Puedes guardarla como borrador y terminarla después.', 'margin:0 0 10px') + botonEnlace(d.enlace, 'Completar la ficha'),
  );
  const ayuda = bloque('Dudas', parrafo(`Escribe al head coach por WhatsApp indicando tu código ${d.codigo}.`, 'margin:0'));
  const asunto = `Ficha de inscripción · ${d.codigo} · Huracán All Stars 2027`;
  return { asunto, texto, html: envolverHtml(asunto, `${intro}${cuerpo}${ayuda}`, d) };
}

export async function enviarCorreoFicha(env: Entorno, d: DatosCorreoFicha): Promise<boolean> {
  const { asunto, texto, html } = construirCorreoFicha(d);
  return enviarPorResend(env, { para: d.para, asunto, texto, html, copiasOcultas: d.copiasOcultas });
}
