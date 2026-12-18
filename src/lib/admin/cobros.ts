/* Cobros y abonos (modelo acordado el 18 dic 2026). Lógica pura, con pruebas.

   · Cada atleta tiene cobros: lo que debe (inscripción, mensualidad, vestimenta…).
   · Un pago es un monto con fecha y medio. Si se asigna a un cobro, cubre primero ese cobro;
     si no (abono), o si sobra, se aplica a los cobros en orden.
   · El saldo es único: total de cobros menos total pagado. Lo que sobra queda «a favor». */

import type { Cobro, Pago, Postulacion } from './tipos.ts';

export type EstadoCobro = 'pagado' | 'abonado' | 'pendiente';
export type EstadoPago = 'sin-pagos' | 'debe' | 'al-dia' | 'a-favor';

export interface LineaCobro {
  cobro: Cobro;
  pagado: number;
  estado: EstadoCobro;
}

export interface Reparto {
  lineas: LineaCobro[];
  total: number;
  pagado: number;
  /** Positivo: lo que falta pagar. Negativo: saldo a favor. */
  saldo: number;
  estado: EstadoPago;
}

export const ETIQUETA_ESTADO_PAGO: Record<EstadoPago, string> = {
  'sin-pagos': 'Sin pagos',
  debe: 'Con saldo',
  'al-dia': 'Al día',
  'a-favor': 'Saldo a favor',
};

export const ETIQUETA_MEDIO: Record<Pago['medio'], string> = { transferencia: 'Transferencia', efectivo: 'Efectivo', otro: 'Otro' };

const ordenCobros = (a: Pick<Cobro, 'orden' | 'creado_en'>, b: Pick<Cobro, 'orden' | 'creado_en'>) => a.orden - b.orden || a.creado_en.localeCompare(b.creado_en);

/** Reparte los pagos entre los cobros: primero los asignados a un cobro, después los abonos en orden. */
export function repartir(cobros: readonly Cobro[], pagos: readonly Pick<Pago, 'monto' | 'cobro_id'>[]): Reparto {
  const ordenados = [...cobros].sort(ordenCobros);
  const pagadoPor = new Map<string, number>(ordenados.map((c) => [c.id, 0]));
  const restante = (c: Cobro) => c.monto - (pagadoPor.get(c.id) ?? 0);
  let bolsa = 0;

  for (const p of pagos) {
    const cobro = p.cobro_id ? ordenados.find((c) => c.id === p.cobro_id) : undefined;
    if (!cobro) {
      bolsa += p.monto;
      continue;
    }
    const aplica = Math.min(p.monto, Math.max(restante(cobro), 0));
    pagadoPor.set(cobro.id, (pagadoPor.get(cobro.id) ?? 0) + aplica);
    bolsa += p.monto - aplica;
  }
  for (const c of ordenados) {
    if (bolsa <= 0) break;
    const aplica = Math.min(bolsa, Math.max(restante(c), 0));
    pagadoPor.set(c.id, (pagadoPor.get(c.id) ?? 0) + aplica);
    bolsa -= aplica;
  }

  const lineas = ordenados.map((cobro) => {
    const pagado = pagadoPor.get(cobro.id) ?? 0;
    const estado: EstadoCobro = pagado >= cobro.monto ? 'pagado' : pagado > 0 ? 'abonado' : 'pendiente';
    return { cobro, pagado, estado };
  });
  const total = ordenados.reduce((s, c) => s + c.monto, 0);
  const pagado = pagos.reduce((s, p) => s + p.monto, 0);
  const saldo = total - pagado;
  const estado: EstadoPago = pagos.length === 0 ? 'sin-pagos' : saldo > 0 ? 'debe' : saldo < 0 ? 'a-favor' : 'al-dia';
  return { lineas, total, pagado, saldo, estado };
}

/* ── Cobros iniciales desde el desglose de la preinscripción ───── */

export interface FilaDesglose {
  equipo: string;
  inscripcion: number;
  mensualidad: number;
  ropaPrimeraCuota: number;
  cinta: number;
  total: number;
}

export function leerDesglose(d: unknown): FilaDesglose[] {
  if (!Array.isArray(d)) return [];
  return d.filter((f): f is FilaDesglose => typeof f === 'object' && f !== null && typeof (f as FilaDesglose).total === 'number' && typeof (f as FilaDesglose).equipo === 'string');
}

export type CobroNuevo = Pick<Cobro, 'concepto' | 'monto' | 'orden'>;

/** Nombres de concepto que usa el desglose (coinciden con el catálogo inicial). */
export const CONCEPTO = {
  inscripcion: 'Inscripción',
  mensualidad: 'Mensualidad',
  vestimenta1: 'Vestimenta de entrenamiento · cuota 1',
  cinta: 'Cinta de entrenamiento',
} as const;

/** Cobros de ingreso según el desglose del equipo (el asignado o, si no hay, el primero sugerido). */
export function cobrosDesdeDesglose(desglose: unknown, equipo: string | null): CobroNuevo[] {
  const filas = leerDesglose(desglose);
  const fila = filas.find((f) => f.equipo === equipo) ?? filas[0];
  if (!fila) return [];
  const lista: CobroNuevo[] = [
    { concepto: CONCEPTO.inscripcion, monto: fila.inscripcion, orden: 10 },
    { concepto: CONCEPTO.mensualidad, monto: fila.mensualidad, orden: 20 },
    { concepto: CONCEPTO.vestimenta1, monto: fila.ropaPrimeraCuota, orden: 30 },
  ];
  if (fila.cinta > 0) lista.push({ concepto: CONCEPTO.cinta, monto: fila.cinta, orden: 40 });
  return lista.filter((c) => c.monto > 0);
}

/** Cobros que se usan para calcular: los guardados o, si no hay ninguno, los propuestos desde el desglose. */
export function cobrosEfectivos(guardados: readonly Cobro[], desglose: unknown, equipo: string | null, postulacionId: string): { cobros: Cobro[]; propuestos: boolean } {
  if (guardados.length > 0) return { cobros: [...guardados], propuestos: false };
  const cobros = cobrosDesdeDesglose(desglose, equipo).map((c, i) => ({ ...c, id: `propuesto-${i}`, postulacion_id: postulacionId, creado_en: '' }));
  return { cobros, propuestos: true };
}

/** Monto que se propone al registrar un pago: el saldo pendiente, o vacío si no hay. */
export function montoSugerido(r: Reparto): number | null {
  return r.saldo > 0 ? r.saldo : null;
}

/** Fecha del primer pago (AAAA-MM-DD): se usa como fecha de inscripción. */
export function fechaPrimerPago(pagos: readonly Pick<Pago, 'fecha'>[]): string | null {
  return pagos.reduce<string | null>((min, p) => (min === null || p.fecha < min ? p.fecha : min), null);
}

/** Reparto de cada postulación (para la grilla): agrupa cobros y pagos por atleta. */
export function repartosPorPostulacion(
  postulaciones: readonly Pick<Postulacion, 'id' | 'desglose' | 'equipo_asignado' | 'equipos_sugeridos'>[],
  cobros: readonly Cobro[],
  pagos: readonly Pago[],
): Map<string, Reparto> {
  const cobrosDe = new Map<string, Cobro[]>();
  for (const c of cobros) cobrosDe.set(c.postulacion_id, [...(cobrosDe.get(c.postulacion_id) ?? []), c]);
  const pagosDe = new Map<string, Pago[]>();
  for (const p of pagos) pagosDe.set(p.postulacion_id, [...(pagosDe.get(p.postulacion_id) ?? []), p]);
  return new Map(
    postulaciones.map((p) => {
      const { cobros: efectivos } = cobrosEfectivos(cobrosDe.get(p.id) ?? [], p.desglose, p.equipo_asignado ?? p.equipos_sugeridos[0] ?? null, p.id);
      return [p.id, repartir(efectivos, pagosDe.get(p.id) ?? [])];
    }),
  );
}

/** Texto corto del estado de pago: «Sin pagos», «Debe $32.000», «Al día», «A favor $8.000». */
export function textoPago(r: Pick<Reparto, 'estado' | 'saldo'>): string {
  const peso = (n: number) => `$${n.toLocaleString('es-CL')}`;
  if (r.estado === 'debe') return `Debe ${peso(r.saldo)}`;
  if (r.estado === 'a-favor') return `A favor ${peso(-r.saldo)}`;
  return ETIQUETA_ESTADO_PAGO[r.estado];
}
