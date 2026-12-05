// Styled cars: repaint the body, carbon-fibre hood and roof, a rear spoiler and underglow,
// all made from the stock Kenney models. Kenney colours every surface by pointing it at a
// swatch in a shared palette image, so the body is found by reading that palette: the biggest
// strongly coloured area of the car. Hood and roof are the up-facing body panels at the front
// and on top. Cars face +z.
import * as THREE from 'three';
import { loadCar, loadModel } from '../lib/models.js?v=20261205-054317';

const analysed = new Map(); // model -> which triangles are body, hood and roof
const built = new Map();    // model + style -> geometry with material groups
const paintMats = new Map();
let carbonMat = null, glowTex = null;

// A small woven carbon-fibre texture, tiled across the panel.
function carbonMaterial() {
  if (carbonMat) return carbonMat;
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const g = c.getContext('2d');
  g.fillStyle = '#17181d'; g.fillRect(0, 0, 32, 32);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    const horiz = (x + y) % 2 === 0, grad = horiz ? g.createLinearGradient(x * 8, 0, x * 8 + 8, 0) : g.createLinearGradient(0, y * 8, 0, y * 8 + 8);
    grad.addColorStop(0, '#2b2d36'); grad.addColorStop(0.5, '#4a4d5c'); grad.addColorStop(1, '#22242b');
    g.fillStyle = grad; g.fillRect(x * 8 + 0.5, y * 8 + 0.5, 7, 7);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.NearestFilter;
  carbonMat = new THREE.MeshLambertMaterial({ map: tex });
  return carbonMat;
}
function paintMaterial(color) {
  if (!paintMats.has(color)) paintMats.set(color, new THREE.MeshLambertMaterial({ color: new THREE.Color(color) }));
  return paintMats.get(color);
}
// Soft round glow for underglow and lights.
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(0.4, 'rgba(255,255,255,0.5)'); grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

// Read the palette image once so triangle colours can be looked up.
const palettes = new WeakMap();
function palette(map) {
  if (!map || !map.image) return null;
  if (palettes.has(map)) return palettes.get(map);
  const img = map.image, w = img.width, h = img.height;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, w, h).data;
  const p = { w, h, data, flipY: map.flipY };
  palettes.set(map, p);
  return p;
}
function analyse(model) {
  if (analysed.has(model)) return analysed.get(model);
  const geo = model.geo, pos = geo.attributes.position, uv = geo.attributes.uv, nTri = pos.count / 3;
  const pal = palette(model.mat.map);
  const bb = geo.boundingBox, len = bb.max.z - bb.min.z, hgt = bb.max.y - bb.min.y;
  const colour = new Array(nTri), area = new Float32Array(nTri), cy = new Float32Array(nTri), cz = new Float32Array(nTri), ny = new Float32Array(nTri);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const byColour = new Map();
  for (let t = 0; t < nTri; t++) {
    a.fromBufferAttribute(pos, t * 3); b.fromBufferAttribute(pos, t * 3 + 1); c.fromBufferAttribute(pos, t * 3 + 2);
    n.crossVectors(b.clone().sub(a), c.clone().sub(a)); area[t] = n.length() / 2; n.normalize(); ny[t] = n.y;
    cy[t] = (a.y + b.y + c.y) / 3; cz[t] = (a.z + b.z + c.z) / 3;
    if (!pal || !uv) continue;
    const u = (uv.getX(t * 3) + uv.getX(t * 3 + 1) + uv.getX(t * 3 + 2)) / 3, v = (uv.getY(t * 3) + uv.getY(t * 3 + 1) + uv.getY(t * 3 + 2)) / 3;
    const px = Math.min(pal.w - 1, Math.max(0, Math.floor((u - Math.floor(u)) * pal.w)));
    const vv = v - Math.floor(v), py = Math.min(pal.h - 1, Math.max(0, Math.floor((pal.flipY ? 1 - vv : vv) * pal.h)));
    const k = (py * pal.w + px) * 4, r = pal.data[k], gg = pal.data[k + 1], bl = pal.data[k + 2];
    // Kenney shades each colour with a little gradient, so group strong colours by hue, not exact value
    const mx = Math.max(r, gg, bl), mn = Math.min(r, gg, bl), sat = mx - mn;
    const glassy = bl > r + 25 && bl > gg - 10 && r > 120; // pale blue windows
    if (sat < 45 || glassy) { colour[t] = -1; continue; }
    let hue = mx === r ? (gg - bl) / sat : mx === gg ? 2 + (bl - r) / sat : 4 + (r - gg) / sat;
    hue = ((hue * 60) + 360) % 360;
    const key = Math.round(hue / 20) % 18;
    colour[t] = key;
    byColour.set(key, (byColour.get(key) || 0) + area[t]);
  }
  let bodyKey = null, best = 0, total = 0;
  for (let t = 0; t < nTri; t++) total += area[t];
  for (const [k, ar] of byColour) { // score each hue with its neighbours, since shades straddle buckets
    const ar3 = ar + (byColour.get((k + 1) % 18) || 0) + (byColour.get((k + 17) % 18) || 0);
    if (ar3 > best) { best = ar3; bodyKey = k; }
  }
  if (best < total * 0.07) bodyKey = null; // no clear body colour (e.g. a white police car)
  const body = [], hood = [], roof = [];
  // the body colour plus its neighbouring hues (darker and lighter shades of the same paint)
  const isBody = (t) => bodyKey !== null && colour[t] >= 0 && Math.min((colour[t] - bodyKey + 18) % 18, (bodyKey - colour[t] + 18) % 18) <= 1;
  let topY = -Infinity;
  for (let t = 0; t < nTri; t++) if (isBody(t) && ny[t] > 0.75) topY = Math.max(topY, cy[t]);
  for (let t = 0; t < nTri; t++) {
    if (!isBody(t)) continue;
    body.push(t);
    if (ny[t] > 0.75 && cy[t] > topY - 0.12 * hgt) roof.push(t);
    else if (ny[t] > 0.6 && cz[t] > bb.min.z + 0.6 * len && cy[t] < topY - 0.12 * hgt) hood.push(t);
  }
  // rear deck height, for the spoiler
  let deck = bb.min.y + hgt * 0.55;
  for (let t = 0; t < nTri; t++) if (ny[t] > 0.6 && cz[t] < bb.min.z + 0.25 * len) deck = Math.max(deck, cy[t]);
  const out = { body: new Set(body), hood: new Set(hood), roof: new Set(roof), deck, bb, hasBody: bodyKey !== null };
  analysed.set(model, out);
  return out;
}

// Geometry with three material groups: 0 stock, 1 paint, 2 carbon.
function styledGeometry(model, style) {
  const key = model.geo.uuid + JSON.stringify([style.paint, style.carbonHood, style.carbonRoof]);
  if (built.has(key)) return built.get(key);
  const info = analyse(model), src = model.geo, nTri = src.attributes.position.count / 3;
  const groupOf = (t) => {
    if (style.carbonHood && info.hood.has(t)) return 2;
    if (style.carbonRoof && info.roof.has(t)) return 2;
    if (style.paint && style.paint !== 'stock' && info.body.has(t)) return 1;
    return 0;
  };
  const order = [[], [], []];
  for (let t = 0; t < nTri; t++) order[groupOf(t)].push(t);
  const geo = new THREE.BufferGeometry();
  for (const name of Object.keys(src.attributes)) {
    const at = src.attributes[name], size = at.itemSize, arr = new Float32Array(at.count * size);
    let o = 0;
    for (const list of order) for (const t of list) for (let v = 0; v < 3; v++) for (let c = 0; c < size; c++) arr[o++] = at.array[(t * 3 + v) * size + c];
    geo.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  // carbon panels get flat top-down texture coordinates so the weave tiles across them
  const start2 = (order[0].length + order[1].length) * 3, pos = geo.attributes.position, uvs = geo.attributes.uv;
  if (uvs) for (let i = start2; i < pos.count; i++) uvs.setXY(i, pos.getX(i) * 2.2, pos.getZ(i) * 2.2);
  let s = 0;
  order.forEach((list, gi) => { if (list.length) geo.addGroup(s, list.length * 3, gi); s += list.length * 3; });
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  built.set(key, geo);
  return geo;
}

// A ready-to-add car: the body mesh plus optional spoiler and underglow. Returns
// { group, body, rear } where rear is the z of the back bumper (for exhaust and lights).
export async function makeCar(kit, name, style = {}) {
  const model = await loadCar(kit, name);
  const group = new THREE.Group();
  const needsStyle = style.paint && style.paint !== 'stock' || style.carbonHood || style.carbonRoof;
  let body;
  if (needsStyle) {
    const geo = styledGeometry(model, style);
    body = new THREE.Mesh(geo, [model.mat, paintMaterial(style.paint === 'stock' ? '#ffffff' : style.paint), carbonMaterial()]);
  } else body = new THREE.Mesh(model.geo, model.mat);
  body.castShadow = true;
  group.add(body);
  const bb = model.geo.boundingBox;
  if (style.spoiler) {
    const sp = await loadModel('car', 'debris-spoiler-a');
    const m = new THREE.Mesh(sp.geo, needsStyle && style.carbonRoof ? carbonMaterial() : sp.mat);
    const info = analyse(model);
    m.scale.setScalar(((bb.max.x - bb.min.x) * 0.8) / sp.width);
    m.position.set(0, info.deck - 0.02, bb.min.z + 0.28);
    m.castShadow = true;
    group.add(m);
  }
  if (style.glow) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry((bb.max.x - bb.min.x) * 1.9, (bb.max.z - bb.min.z) * 1.35),
      new THREE.MeshBasicMaterial({ map: glowTexture(), color: new THREE.Color(style.glow), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
    g.rotation.x = -Math.PI / 2; g.position.y = 0.04; g.renderOrder = 1;
    group.add(g);
  }
  return { group, body, model, rear: bb.min.z, front: bb.max.z, width: model.width, height: bb.max.y };
}
// Whether a car can be repainted (some stock liveries, like the police car, have no single body colour).
export async function canRepaint(kit, name) { return analyse(await loadCar(kit, name)).hasBody; }
