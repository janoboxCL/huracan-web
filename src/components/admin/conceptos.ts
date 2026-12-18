/* Administrador de conceptos de cobro. Cada cambio se guarda al salir del campo. */

import { arrancar, mostrarContenido, mostrarErrorGeneral } from '../../lib/admin/arranque.ts';
import { ErrorAdmin } from '../../lib/admin/errores.ts';
import { esc, peso } from '../../lib/admin/formato.ts';
import type { Concepto } from '../../lib/admin/tipos.ts';
import { avisar, consulta, ocupar } from './ui.ts';

async function iniciar(): Promise<void> {
  try {
    const ctx = await arrancar();
    let conceptos: Concepto[] = await ctx.repo.listarConceptos();
    const aviso = consulta<HTMLElement>('[data-aviso]');
    const cont = consulta<HTMLElement>('[data-lista]');

    const pintar = () => {
      cont.innerHTML = conceptos.length
        ? `<div class="adm-tabla-contenedor" tabindex="0" role="region" aria-label="Conceptos de cobro"><table class="adm-tabla adm-tabla--compacta crm-conceptos">
          <thead><tr><th scope="col">Concepto</th><th scope="col">Monto por defecto</th><th scope="col">Se ofrece</th></tr></thead>
          <tbody>${conceptos
            .map(
              (c) => `<tr data-id="${esc(c.id)}">
              <th scope="row"><input class="crm-select" name="nombre" maxlength="80" required value="${esc(c.nombre)}" aria-label="Nombre del concepto" /></th>
              <td><input class="crm-select crm-monto" name="monto" type="number" min="0" step="1" inputmode="numeric" value="${c.monto_defecto ?? ''}" placeholder="Sin monto" aria-label="Monto por defecto de ${esc(c.nombre)}" /></td>
              <td><label class="crm-casilla"><input type="checkbox" name="activo" ${c.activo ? 'checked' : ''} /> <span>${c.activo ? 'Sí' : 'No'}</span></label></td>
            </tr>`,
            )
            .join('')}</tbody></table></div>`
        : '<p class="adm-vacio">Todavía no hay conceptos. Agrega el primero abajo.</p>';
    };

    const guardar = async (c: Omit<Concepto, 'id'> & { id?: string }, texto: string) => {
      try {
        const g = await ctx.repo.guardarConcepto(c);
        conceptos = [...conceptos.filter((x) => x.id !== g.id), g].sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es'));
        avisar(aviso, 'ok', texto);
        return g;
      } catch (e) {
        avisar(aviso, 'error', e instanceof ErrorAdmin ? e.message : 'No se pudo guardar el concepto.');
        return null;
      }
    };

    cont.addEventListener('change', async (e) => {
      const campo = e.target as HTMLInputElement;
      const fila = campo.closest<HTMLTableRowElement>('tr[data-id]');
      const c = conceptos.find((x) => x.id === fila?.dataset['id']);
      if (!fila || !c) return;
      const nombre = fila.querySelector<HTMLInputElement>('[name="nombre"]')!.value.trim();
      const montoTxt = fila.querySelector<HTMLInputElement>('[name="monto"]')!.value.trim();
      const activo = fila.querySelector<HTMLInputElement>('[name="activo"]')!.checked;
      const monto = montoTxt === '' ? null : Number(montoTxt);
      if (!nombre) return avisar(aviso, 'error', 'El concepto necesita un nombre.');
      if (monto !== null && (!Number.isInteger(monto) || monto < 0)) return avisar(aviso, 'error', 'El monto debe ser un número entero en pesos, sin puntos.');
      const g = await guardar({ ...c, nombre, monto_defecto: monto, activo }, `«${nombre}» guardado${monto !== null ? ` (${peso(monto)})` : ''}.`);
      if (!g) pintar();
      else if (campo.name === 'activo') fila.querySelector('label span')!.textContent = activo ? 'Sí' : 'No';
    });

    const nuevo = consulta<HTMLFormElement>('[data-nuevo]');
    nuevo.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(nuevo);
      const nombre = String(fd.get('nombre') ?? '').trim();
      const montoTxt = String(fd.get('monto') ?? '').trim();
      const monto = montoTxt === '' ? null : Number(montoTxt);
      if (!nombre) {
        consulta<HTMLInputElement>('#n-nombre').focus();
        return avisar(aviso, 'error', 'Escribe el nombre del concepto.');
      }
      if (monto !== null && (!Number.isInteger(monto) || monto < 0)) return avisar(aviso, 'error', 'El monto debe ser un número entero en pesos, sin puntos.');
      const liberar = ocupar(nuevo.querySelector('button'), 'Agregando…');
      const orden = Math.max(0, ...conceptos.map((c) => c.orden)) + 10;
      const g = await guardar({ nombre, monto_defecto: monto, orden, activo: true }, `«${nombre}» agregado.`);
      liberar();
      if (g) {
        nuevo.reset();
        pintar();
      }
    });

    pintar();
    mostrarContenido();
  } catch (e) {
    mostrarErrorGeneral(e, () => location.reload());
  }
}

void iniciar();
