/* PDF de la ficha del atleta para el CRM: resumen de la postulación, datos de preinscripción, respuestas de la
   ficha definitiva, pagos y notas del coach. Se arma en el navegador de quien administra (jsPDF se carga solo
   al pedir un PDF), así los datos de la familia no pasan por ningún servicio externo.
   Contiene datos de salud: el documento se marca como confidencial. */
import { HABILIDADES } from '../postulacion/reglas.ts';
import { respuestasPorSeccion } from '../ficha/vista.ts';
import { ETIQUETA_PARENTESCO, ETIQUETA_POSICION, ETIQUETA_PROGRAMA, ETIQUETA_PROMOCION_DECLARADA, ETIQUETA_TIPO_POSTULACION, fechaHora, nombreAtleta, peso, telefonoLegible } from './formato.ts';
import { ETIQUETA_ESTADO } from './estados.ts';
import type { Ficha, Pago, Postulacion } from './tipos.ts';

export interface EntradaFichaPdf {
  postulacion: Postulacion;
  pagos: readonly Pago[];
  ficha: Ficha | null;
  /** Para que el PDF sea reproducible en pruebas. */
  ahora?: Date;
}

interface Fila {
  etiqueta: string;
  texto: string;
}

interface Bloque {
  titulo: string;
  filas: Fila[];
  nota?: string;
}

const INVISIBLES = new RegExp('[\\u200B-\\u200F\\u2028\\u2029\\uFEFF]', 'g');

/** jsPDF usa fuentes estándar (Latin-1): se reemplazan los pocos caracteres que no existen en ellas. */
export function paraPdf(texto: string): string {
  return texto
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/[→➔]/g, '->')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(INVISIBLES, '')
    .replace(/[^\u0009\u000A -~ -ÿ–—•€]/gu, '?');
}

const si = (v: boolean) => (v ? 'Sí' : 'No');
const o = (valor: string | null | undefined, vacio = 'No indicado') => (valor && valor.trim() ? valor : vacio);

/** Todo el contenido del documento, en bloques; separado del dibujo para poder probarlo sin navegador. */
export function bloquesFichaPdf({ postulacion: p, pagos, ficha, ahora = new Date() }: EntradaFichaPdf): Bloque[] {
  const habilidades = p.habilidades.length === 0 ? 'Ninguna declarada' : p.habilidades.map((id) => HABILIDADES.find((h) => h.id === id)?.texto ?? id).join('; ');
  const menor = p.edad_2027 < 18;
  const bloques: Bloque[] = [
    {
      titulo: 'Resumen',
      filas: [
        { etiqueta: 'Estado', texto: ETIQUETA_ESTADO[p.estado] },
        { etiqueta: 'Equipo asignado', texto: o(p.equipo_asignado, 'Sin asignar') },
        { etiqueta: 'Programa sugerido', texto: p.programa_sugerido ? ETIQUETA_PROGRAMA[p.programa_sugerido] : 'Sin programa' },
        { etiqueta: 'Equipos sugeridos', texto: p.equipos_sugeridos.length ? p.equipos_sugeridos.join(', ') : 'Ninguno: define el coach' },
        { etiqueta: 'Evaluación', texto: o(p.evaluacion_horario, 'Aún sin horario enviado') },
        { etiqueta: 'Promoción validada', texto: o(p.promocion_validada, 'Ninguna') },
        { etiqueta: 'Monto estimado de ingreso', texto: peso(p.monto_estimado) },
      ],
    },
    {
      titulo: 'Atleta (preinscripción)',
      filas: [
        { etiqueta: 'Nombre', texto: nombreAtleta(p) },
        { etiqueta: 'Edad en 2027', texto: `${p.edad_2027} años` },
        { etiqueta: 'Fecha de nacimiento', texto: p.fecha_nacimiento.split('-').reverse().join('-') },
        { etiqueta: 'Sexo', texto: p.sexo === 'dama' ? 'Dama' : p.sexo === 'varon' ? 'Varón' : 'Otro' },
        { etiqueta: 'Comuna', texto: p.comuna },
        { etiqueta: 'Atleta antiguo de Huracán', texto: si(p.es_antiguo) },
        { etiqueta: 'Experiencia', texto: p.experiencia === 'con' ? 'Con experiencia' : p.experiencia === 'basica' ? 'Experiencia muy básica' : 'Sin experiencia' },
        ...(p.experiencia === 'con'
          ? [
              { etiqueta: 'Club anterior', texto: o(p.club_anterior) },
              ...(p.anios_experiencia !== null ? [{ etiqueta: 'Años de experiencia', texto: String(p.anios_experiencia) }] : []),
            ]
          : []),
        ...(p.posicion ? [{ etiqueta: 'Posición', texto: ETIQUETA_POSICION[p.posicion] ?? p.posicion }] : []),
        { etiqueta: 'Tipo de postulación', texto: ETIQUETA_TIPO_POSTULACION[p.tipo_postulacion] },
        ...(p.modalidad_deseada ? [{ etiqueta: 'Modalidad elegida', texto: ETIQUETA_PROGRAMA[p.modalidad_deseada] }] : []),
        ...(p.equipo_interes ? [{ etiqueta: 'Equipo de interés', texto: p.equipo_interes }] : []),
        { etiqueta: 'Habilidades declaradas', texto: habilidades },
        ...(p.promociones_declaradas.length ? [{ etiqueta: 'Promociones declaradas', texto: p.promociones_declaradas.map((x) => ETIQUETA_PROMOCION_DECLARADA[x] ?? x).join(', ') }] : []),
      ],
    },
    {
      titulo: menor ? 'Apoderado (preinscripción)' : 'Contacto (preinscripción)',
      filas: [
        { etiqueta: 'Nombre', texto: p.contacto_nombre },
        { etiqueta: 'Parentesco', texto: ETIQUETA_PARENTESCO[p.contacto_parentesco ?? ''] ?? o(p.contacto_parentesco) },
        { etiqueta: 'Teléfono', texto: telefonoLegible(p.contacto_telefono) },
        { etiqueta: 'Correo', texto: p.contacto_correo },
      ],
    },
  ];

  const respondidas = ficha && Object.keys(ficha.datos).length > 0 ? respuestasPorSeccion(ficha.datos, p.fecha_nacimiento, ahora) : [];
  if (respondidas.length === 0) {
    bloques.push({
      titulo: 'Ficha de inscripción',
      filas: [],
      nota: ficha?.enlace_enviado_en
        ? `La familia todavía no completa la ficha. El enlace se envió el ${fechaHora(ficha.enlace_enviado_en)}.`
        : 'La familia todavía no completa la ficha ni recibe el enlace.',
    });
  } else {
    for (const s of respondidas) bloques.push({ titulo: `Ficha · ${s.titulo}`, filas: s.filas });
    if (ficha && !ficha.completada_en) bloques[bloques.length - respondidas.length]!.nota = 'Borrador: la familia aún no envía la ficha.';
  }

  bloques.push({
    titulo: 'Pagos',
    filas: pagos.length
      ? pagos.map((x) => ({
          etiqueta: x.cobro_id ? x.concepto : 'Abono',
          texto: x.fecha ? `${peso(x.monto)} · ${x.fecha.split('-').reverse().join('-')} · ${x.medio === 'efectivo' ? 'efectivo' : x.medio === 'otro' ? 'otro medio' : 'transferencia'}` : `${peso(x.monto)} · ${x.confirmado_en ? `confirmado el ${fechaHora(x.confirmado_en)}` : 'sin confirmar'}`,
        }))
      : [],
    ...(pagos.length === 0 ? { nota: 'Aún no hay pagos registrados.' } : {}),
  });
  if (p.notas_coach?.trim()) bloques.push({ titulo: 'Notas del coach', filas: [{ etiqueta: 'Notas', texto: p.notas_coach.trim() }] });
  return bloques;
}

const NEGRO: [number, number, number] = [10, 10, 10];
const AMARILLO: [number, number, number] = [255, 243, 11];
const GRIS: [number, number, number] = [90, 90, 90];

export async function generarFichaPdf(entrada: EntradaFichaPdf): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const { postulacion: p } = entrada;
  const ahora = entrada.ahora ?? new Date();
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: paraPdf(`Ficha ${p.codigo} · ${nombreAtleta(p)}`), subject: 'Ficha del atleta · Huracán All Stars 2027', creator: 'Huracán All Stars' });

  const ancho = 210;
  const alto = 297;
  const margen = 16;
  const util = ancho - margen * 2;
  const colEtiqueta = 52;
  const pie = alto - 16;
  let y = 0;

  const cabecera = () => {
    doc.setFillColor(...NEGRO);
    doc.rect(0, 0, ancho, 30, 'F');
    doc.setFillColor(...AMARILLO);
    doc.rect(0, 30, ancho, 1.6, 'F');
    doc.setTextColor(...AMARILLO);
    doc.setFont('helvetica', 'bolditalic');
    doc.setFontSize(18);
    doc.text('HURACÁN ALL STARS', margen, 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(255, 255, 255);
    doc.text(paraPdf('Ficha del atleta · Temporada 2027'), margen, 21);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...AMARILLO);
    doc.text(paraPdf(p.codigo), ancho - margen, 14, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text(paraPdf(`Generada el ${fechaHora(ahora.toISOString())}`), ancho - margen, 21, { align: 'right' });
  };

  const nuevaPagina = () => {
    doc.addPage();
    doc.setFillColor(...NEGRO);
    doc.rect(0, 0, ancho, 10, 'F');
    doc.setTextColor(...AMARILLO);
    doc.setFont('helvetica', 'bolditalic');
    doc.setFontSize(8);
    doc.text(paraPdf(`HURACÁN ALL STARS · ${nombreAtleta(p)} · ${p.codigo}`), margen, 6.5);
    y = 18;
  };

  const asegurar = (alturaNecesaria: number) => {
    if (y + alturaNecesaria > pie) nuevaPagina();
  };

  cabecera();
  y = 42;
  doc.setTextColor(...NEGRO);
  doc.setFont('helvetica', 'bolditalic');
  doc.setFontSize(20);
  doc.text(paraPdf(nombreAtleta(p).toUpperCase()), margen, y);
  y += 7;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...GRIS);
  doc.text(paraPdf(`${p.edad_2027} años en 2027 · ${p.comuna} · Preinscrita el ${fechaHora(p.creado_en)}`), margen, y);
  y += 9;

  for (const b of bloquesFichaPdf(entrada)) {
    asegurar(24);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...NEGRO);
    doc.text(paraPdf(b.titulo.toUpperCase()), margen, y);
    y += 1.8;
    doc.setFillColor(...AMARILLO);
    doc.rect(margen, y, 22, 1.2, 'F');
    y += 6;
    if (b.nota) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9);
      doc.setTextColor(...GRIS);
      const lineas = doc.splitTextToSize(paraPdf(b.nota), util) as string[];
      asegurar(lineas.length * 4.6);
      doc.text(lineas, margen, y);
      y += lineas.length * 4.6 + 1;
    }
    for (const f of b.filas) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      const etiqueta = doc.splitTextToSize(paraPdf(f.etiqueta), colEtiqueta - 4) as string[];
      const valor = doc.splitTextToSize(paraPdf(f.texto), util - colEtiqueta) as string[];
      const alturaFila = Math.max(etiqueta.length, valor.length) * 4.4 + 1.6;
      asegurar(alturaFila);
      doc.setTextColor(...GRIS);
      doc.text(etiqueta, margen, y);
      doc.setTextColor(...NEGRO);
      doc.setFont('helvetica', 'bold');
      doc.text(valor, margen + colEtiqueta, y);
      doc.setDrawColor(225, 225, 225);
      doc.setLineWidth(0.15);
      const linea = y + (Math.max(etiqueta.length, valor.length) - 1) * 4.4 + 1.9;
      doc.line(margen, linea, ancho - margen, linea);
      y += alturaFila;
    }
    y += 5;
  }

  const paginas = doc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...GRIS);
    doc.text('Documento confidencial: contiene datos personales y de salud. Uso exclusivo del equipo de Huracán All Stars.', margen, alto - 8);
    doc.text(`Página ${i} de ${paginas}`, ancho - margen, alto - 8, { align: 'right' });
  }
  return doc.output('blob');
}
