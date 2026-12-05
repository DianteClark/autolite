// Lets Node import the browser modules: maps the bare 'three' imports to the vendored copy and
// drops ?v= stamps. Used by tools/sim-test.mjs.
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`
const base = ${JSON.stringify(new URL('../vendor/three/', import.meta.url).href)};
export async function resolve(spec, ctx, next) {
  if (spec === 'three') return next(base + 'three.module.min.js', ctx);
  if (spec.startsWith('three/addons/')) return next(base + 'addons/' + spec.slice(13), ctx);
  return next(spec.replace(/\\?v=[^/]*$/, ''), ctx);
}`));
