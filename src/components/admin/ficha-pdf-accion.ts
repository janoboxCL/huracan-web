/* Acción «Ver ficha»: arma el PDF de la ficha del atleta y lo abre en otra pestaña.
   La pestaña se abre antes de esperar al navegador de PDF para que no la bloquee el navegador;
   si no se puede abrir, el PDF se descarga. */
import { ErrorAdmin } from '../../lib/admin/errores.ts';
import type { Repositorio } from '../../lib/admin/repositorio.ts';
import type { Postulacion } from '../../lib/admin/tipos.ts';
import { avisar, ocupar } from './ui.ts';

export async function abrirFichaPdf(repo: Repositorio, p: Postulacion, boton: HTMLButtonElement, aviso: HTMLElement | null): Promise<void> {
  const ventana = window.open('about:blank', '_blank');
  const liberar = ocupar(boton, 'Generando…');
  try {
    const [pagos, ficha] = await Promise.all([repo.listarPagos(p.id), repo.leerFicha(p.id).catch(() => null)]);
    const { generarFichaPdf } = await import('../../lib/admin/ficha-pdf.ts');
    const blob = await generarFichaPdf({ postulacion: p, pagos, ficha });
    const url = URL.createObjectURL(blob);
    if (ventana) {
      ventana.location.href = url;
    } else {
      const a = document.createElement('a');
      a.href = url;
      a.download = `Ficha ${p.codigo}.pdf`;
      document.body.append(a);
      a.click();
      a.remove();
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
    avisar(aviso, 'ok', `Ficha de ${p.atleta_nombre} ${p.atleta_apellido} lista${ventana ? ' en otra pestaña' : ' en tus descargas'}.`);
  } catch (e) {
    ventana?.close();
    avisar(aviso, 'error', e instanceof ErrorAdmin ? e.message : 'No se pudo generar el PDF de la ficha. Inténtalo de nuevo.');
  } finally {
    liberar();
  }
}
