/* Las funciones de Cloudflare importan docs/contenido/huracan-2027.json sin atributo, porque
   Wrangler 3 no entiende `with { type: 'json' }`. Node sí lo exige: este gancho se lo agrega
   solo al ejecutar las pruebas (`npm test`). */
import { registerHooks } from 'node:module';

if (typeof registerHooks === 'function') {
  registerHooks({
    load(url, contexto, siguiente) {
      if (url.endsWith('.json')) contexto = { ...contexto, importAttributes: { ...contexto.importAttributes, type: 'json' } };
      return siguiente(url, contexto);
    },
  });
}
