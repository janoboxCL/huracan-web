/* Respuestas de la ficha agrupadas por sección, tal como las ve el CRM y como salen en el PDF.
   Oculta lo que no corresponde (por ejemplo, el apoderado de una persona mayor de edad) y los «No» de las
   casillas, salvo la autorización de imagen, que sí debe quedar explícita. */
import { CAMPOS, SECCIONES, campoVisible, esMenorDeEdad, sinCamposOcultos, textoRespuesta, type Datos } from './esquema.ts';

export interface SeccionRespondida {
  titulo: string;
  filas: { etiqueta: string; texto: string }[];
}

export function respuestasPorSeccion(datos: Datos, fechaNacimientoRespaldo: string, hoy: Date = new Date()): SeccionRespondida[] {
  const ctx = { esMenor: esMenorDeEdad(String(datos['fecha_nacimiento'] ?? fechaNacimientoRespaldo), hoy) };
  const limpios = sinCamposOcultos(datos, ctx);
  return SECCIONES.map((s) => ({
    titulo: s.titulo,
    filas: CAMPOS.filter((c) => c.seccion === s.id && campoVisible(c, limpios, ctx))
      .map((c) => ({ c, texto: textoRespuesta(c, limpios) }))
      .filter((f) => f.texto !== '' && !(f.c.tipo === 'check' && f.texto === 'No' && f.c.id !== 'acepta_imagen'))
      .map((f) => ({ etiqueta: f.c.etiqueta, texto: f.texto })),
  })).filter((s) => s.filas.length > 0);
}
