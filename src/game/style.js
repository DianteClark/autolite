// Styled cars: repaint the body, carbon-fibre hood and roof, a rear spoiler and underglow,
// all made from the stock Kenney models. Kenney colours every surface by pointing it at a
// swatch in a shared palette image, so the body is found by reading that palette: the biggest
// strongly coloured area of the car. Hood and roof are the up-facing body panels at the front
// and on top. Cars face +z.
import * as THREE from 'three';
import { loadCar, loadModel } from '../lib/models.js?v=20261205-154823';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';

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
// Paint finishes: gloss (the default), metallic and pearl (shine from the scene's environment
// light), and matte (flat, a touch darker).
export const FINISHES = { gloss: 'Gloss', metallic: 'Metallic', pearl: 'Pearl', matte: 'Matte' };
function paintMaterial(color, finish = 'gloss') {
  const key = color + finish;
  if (!paintMats.has(key)) {
    const c = new THREE.Color(color);
    paintMats.set(key, finish === 'metallic' ? new THREE.MeshStandardMaterial({ color: c, metalness: 0.75, roughness: 0.28, envMapIntensity: 1.2 })
      : finish === 'pearl' ? new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.2, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.1, iridescence: 0.6, iridescenceIOR: 1.4, envMapIntensity: 1 })
      : finish === 'matte' ? new THREE.MeshLambertMaterial({ color: c.clone().multiplyScalar(0.82) })
      : new THREE.MeshLambertMaterial({ color: c }));
  }
  return paintMats.get(key);
}
const tintMat = new THREE.MeshLambertMaterial({ color: 0x1c1f2a });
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
  const colour = new Array(nTri), area = new Float32Array(nTri), cy = new Float32Array(nTri), cz = new Float32Array(nTri), ny = new Float32Array(nTri), nx = new Float32Array(nTri), lum = new Float32Array(nTri);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const byColour = new Map();
  for (let t = 0; t < nTri; t++) {
    a.fromBufferAttribute(pos, t * 3); b.fromBufferAttribute(pos, t * 3 + 1); c.fromBufferAttribute(pos, t * 3 + 2);
    n.crossVectors(b.clone().sub(a), c.clone().sub(a)); area[t] = n.length() / 2; n.normalize(); ny[t] = n.y; nx[t] = n.x;
    cy[t] = (a.y + b.y + c.y) / 3; cz[t] = (a.z + b.z + c.z) / 3;
    if (!pal || !uv) continue;
    const u = (uv.getX(t * 3) + uv.getX(t * 3 + 1) + uv.getX(t * 3 + 2)) / 3, v = (uv.getY(t * 3) + uv.getY(t * 3 + 1) + uv.getY(t * 3 + 2)) / 3;
    const px = Math.min(pal.w - 1, Math.max(0, Math.floor((u - Math.floor(u)) * pal.w)));
    const vv = v - Math.floor(v), py = Math.min(pal.h - 1, Math.max(0, Math.floor((pal.flipY ? 1 - vv : vv) * pal.h)));
    const k = (py * pal.w + px) * 4, r = pal.data[k], gg = pal.data[k + 1], bl = pal.data[k + 2];
    // Kenney shades each colour with a little gradient, so group strong colours by hue, not exact value
    const mx = Math.max(r, gg, bl), mn = Math.min(r, gg, bl), sat = mx - mn; lum[t] = mx;
    const glassy = bl > r + 25 && bl > gg - 10 && r > 120; // pale blue windows
    if (glassy) { colour[t] = -2; continue; }
    if (sat < 45) { colour[t] = mx > 190 ? -3 : -1; continue; } // -3: white paint, the body of a white car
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
  if (best < total * 0.07) bodyKey = null; // no clear body colour (e.g. a white police car): use its white panels
  let white = 0; for (let t = 0; t < nTri; t++) if (colour[t] === -3) white += area[t];
  const whiteBody = bodyKey === null && white > total * 0.07;
  const body = [], hood = [], roof = [];
  // the body colour plus its neighbouring hues (darker and lighter shades of the same paint)
  // rims: light grey, sideways-facing faces low on the car (the hubs inside the dark tyres)
  // Find each axle's tyres (dark faces low down, front and back), then take light faces inside their outline.
  const rims = new Set(), midZ = (bb.min.z + bb.max.z) / 2, tyre = [[Infinity, -Infinity, Infinity, -Infinity], [Infinity, -Infinity, Infinity, -Infinity]];
  for (let t = 0; t < nTri; t++) if (colour[t] === -1 && lum[t] < 105 && Math.abs(nx[t]) > 0.7 && cy[t] < bb.min.y + 0.5 * hgt) {
    const w = tyre[cz[t] > midZ ? 0 : 1]; w[0] = Math.min(w[0], cz[t]); w[1] = Math.max(w[1], cz[t]); w[2] = Math.min(w[2], cy[t]); w[3] = Math.max(w[3], cy[t]);
  }
  for (let t = 0; t < nTri; t++) {
    if (!(colour[t] === -1 || colour[t] === -2 || colour[t] === -3) || lum[t] < 125 || Math.abs(nx[t]) < 0.7) continue; // pale blue-grey hubs read as glass
    const w = tyre[cz[t] > midZ ? 0 : 1], pz = (w[1] - w[0]) * 0.12, py = (w[3] - w[2]) * 0.12;
    if (cz[t] > w[0] + pz && cz[t] < w[1] - pz && cy[t] > w[2] + py && cy[t] < w[3] - py) rims.add(t);
  }
  const isBody = (t) => whiteBody ? colour[t] === -3 && !rims.has(t) : bodyKey !== null && colour[t] >= 0 && Math.min((colour[t] - bodyKey + 18) % 18, (bodyKey - colour[t] + 18) % 18) <= 1;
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
  const glass = new Set(); for (let t = 0; t < nTri; t++) if (colour[t] === -2 && !rims.has(t)) glass.add(t); // (tinted windows never darken the hubs)
  const out = { body: new Set(body), hood: new Set(hood), roof: new Set(roof), glass, rims, deck, bb, hasBody: bodyKey !== null || whiteBody };
  analysed.set(model, out);
  return out;
}

// Geometry with five material groups: 0 stock, 1 paint, 2 carbon, 3 tinted glass, 4 rims.
function styledGeometry(model, style) {
  const key = model.geo.uuid + JSON.stringify([style.paint, style.carbonHood, style.carbonRoof, !!style.tint, !!style.rims]);
  if (built.has(key)) return built.get(key);
  const info = analyse(model), src = model.geo, nTri = src.attributes.position.count / 3;
  const groupOf = (t) => {
    if (style.carbonHood && info.hood.has(t)) return 2;
    if (style.carbonRoof && info.roof.has(t)) return 2;
    if (style.paint && style.paint !== 'stock' && info.body.has(t)) return 1;
    if (style.tint && info.glass.has(t)) return 3;
    if (style.rims && info.rims.has(t)) return 4;
    return 0;
  };
  const order = [[], [], [], [], []];
  for (let t = 0; t < nTri; t++) order[groupOf(t)].push(t);
  const geo = new THREE.BufferGeometry();
  for (const name of Object.keys(src.attributes)) {
    const at = src.attributes[name], size = at.itemSize, arr = new Float32Array(at.count * size);
    let o = 0;
    for (const list of order) for (const t of list) for (let v = 0; v < 3; v++) for (let c = 0; c < size; c++) arr[o++] = at.array[(t * 3 + v) * size + c];
    geo.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  // carbon panels get flat top-down texture coordinates so the weave tiles across them
  const start2 = (order[0].length + order[1].length) * 3, end2 = start2 + order[2].length * 3, pos = geo.attributes.position, uvs = geo.attributes.uv;
  if (uvs) for (let i = start2; i < end2; i++) uvs.setXY(i, pos.getX(i) * 2.2, pos.getZ(i) * 2.2);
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
  const needsStyle = style.paint && style.paint !== 'stock' || style.carbonHood || style.carbonRoof || style.tint || style.rims;
  let body;
  if (needsStyle) {
    const geo = styledGeometry(model, style);
    body = new THREE.Mesh(geo, [model.mat, paintMaterial(style.paint === 'stock' ? '#ffffff' : style.paint, style.finish), carbonMaterial(), tintMat, paintMaterial(style.rims || '#cccccc', 'metallic')]);
  } else body = new THREE.Mesh(model.geo, model.mat);
  body.castShadow = true;
  group.add(body);
  const bb = model.geo.boundingBox;
  if (style.spoiler) {
    const sp = await loadModel('car', style.spoilerType === 'b' ? 'debris-spoiler-b' : 'debris-spoiler-a');
    const m = new THREE.Mesh(sp.geo, needsStyle && style.carbonRoof ? carbonMaterial() : style.paint && style.paint !== 'stock' ? paintMaterial(style.paint, style.finish) : sp.mat);
    const info = analyse(model);
    m.scale.setScalar(((bb.max.x - bb.min.x) * 0.8) / sp.width);
    m.position.set(0, info.deck - 0.02, bb.min.z + 0.28);
    m.castShadow = true;
    group.add(m);
  }
  if (style.decal || (style.decals && style.decals.length) || style.number || style.sticker) addDecals(model, bb, style, group);
  if (style.glow) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry((bb.max.x - bb.min.x) * 1.9, (bb.max.z - bb.min.z) * 1.35),
      new THREE.MeshBasicMaterial({ map: glowTexture(), color: new THREE.Color(style.glow), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
    g.rotation.x = -Math.PI / 2; g.position.y = 0.04; g.renderOrder = 1;
    group.add(g);
  }
  return { group, body, model, rear: bb.min.z, front: bb.max.z, width: model.width, height: bb.max.y };
}
// ---- decals: race numbers and liveries, projected onto the body so they wrap its shape ----
const decalTex = new Map(), decalGeo = new Map();
export const NUM_FONTS = { italic: 'italic 900 {s}px system-ui, sans-serif', block: '900 {s}px Impact, "Arial Black", sans-serif', mono: '800 {s}px ui-monospace, Menlo, monospace', round: '800 {s}px "Arial Rounded MT Bold", "Trebuchet MS", sans-serif' };
// Sponsor stickers, earned from contracts and hunts: [text, ink, background]
export const STICKERS = { kaze: ['KAZE TIRES', '#f2f2f5', '#e5484d'], ryu: ['RYU OIL', '#f5c542', '#16171f'], neon: ['NEON FIZZ', '#16171f', '#ec4899'], toge: ['TOGE WORKS', '#16171f', '#5ed3e0'], hoshi: ['HOSHI BRAKES', '#f2f2f5', '#3b82f6'], kumo: ['KUMO RACING', '#16171f', '#f2f2f5'] };
function texFor(kind, color, number = 0, upright = false, font = 'italic') {
  const key = kind + color + number + upright + font;
  if (decalTex.has(key)) return decalTex.get(key);
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = color; g.strokeStyle = color; g.lineJoin = 'round';
  if (kind === 'number') {
    c.width = c.height = 256; if (upright) { g.translate(256, 256); g.rotate(Math.PI); } g.fillStyle = '#f2f2f5'; g.beginPath(); g.arc(128, 128, 112, 0, 7); g.fill();
    g.lineWidth = 10; g.strokeStyle = '#16171f'; g.stroke();
    g.fillStyle = '#16171f'; g.font = (NUM_FONTS[font] || NUM_FONTS.italic).replace('{s}', number > 9 ? 130 : 160); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(number), 128, 138);
  } else if (kind === 'sticker') { // a sponsor sticker: a rounded badge with the brand
    const [text, ink, bg] = STICKERS[color] || STICKERS.kaze; c.width = 512; c.height = 160;
    g.fillStyle = bg; g.beginPath(); g.roundRect(8, 8, 496, 144, 30); g.fill(); g.lineWidth = 8; g.strokeStyle = ink; g.stroke();
    g.fillStyle = ink; g.font = 'italic 900 78px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 86, 470);
  } else if (kind === 'stripes') { // top view: two bars running the length (v axis)
    c.width = 256; c.height = 512; g.fillRect(70, 0, 40, 512); g.fillRect(146, 0, 40, 512);
  } else if (kind === 'gt') { // top view: one wide band with pinstripes either side
    c.width = 256; c.height = 512; g.fillRect(96, 0, 64, 512); g.fillRect(76, 0, 8, 512); g.fillRect(172, 0, 8, 512);
  } else if (kind === 'waves') { // rolling waves along the side, crest curls at the front
    g.lineWidth = 22; g.lineCap = 'round';
    for (let row = 0; row < 2; row++) { g.beginPath(); for (let x = 0; x <= 512; x += 4) { const y = 112 + row * 40 + Math.sin(x / 36 + row * 1.6) * 14; x ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
  } else if (kind === 'sun') { // a rising sun with rays fanning back along the side
    g.beginPath(); g.arc(420, 140, 54, 0, 7); g.fill();
    for (let k = 0; k < 9; k++) { const a = Math.PI * (0.62 + k * 0.095); g.beginPath(); g.moveTo(420, 140); g.lineTo(420 + Math.cos(a) * 520, 140 + Math.sin(a) * 520 * 0.4 - 0); g.lineTo(420 + Math.cos(a + 0.045) * 520, 140 + Math.sin(a + 0.045) * 520 * 0.4); g.closePath(); g.fill(); }
  } else if (kind === 'flames') {
    for (let k = 0; k < 6; k++) { const y = 60 + k * 26; g.beginPath(); g.moveTo(0, y - 20); g.quadraticCurveTo(220 + k * 30, y - 40, 300 + (k % 2) * 90, y); g.quadraticCurveTo(200, y + 10, 0, y + 22); g.fill(); }
  } else if (kind === 'bolt') {
    g.beginPath(); g.moveTo(10, 110); g.lineTo(200, 90); g.lineTo(180, 140); g.lineTo(380, 100); g.lineTo(350, 160); g.lineTo(500, 120); g.lineTo(330, 190); g.lineTo(350, 140); g.lineTo(160, 180); g.lineTo(180, 130); g.lineTo(10, 140); g.closePath(); g.fill();
  } else if (kind === 'checker') {
    for (let x = 0; x < 512; x += 32) for (let y = 96; y < 160; y += 32) if (((x + y) / 32) % 2 < 1) g.fillRect(x, y, 32, 32);
  } else if (kind === 'sakura') {
    const petal = (x, y, r, a) => { g.save(); g.translate(x, y); g.rotate(a); for (let k = 0; k < 5; k++) { g.rotate(Math.PI * 2 / 5); g.beginPath(); g.ellipse(0, -r * 0.6, r * 0.42, r * 0.62, 0, 0, 7); g.fill(); } g.restore(); };
    [[90, 120, 34], [200, 90, 22], [300, 150, 28], [400, 110, 18], [460, 160, 14], [150, 170, 16], [350, 70, 12]].forEach(([x, y, r], k) => petal(x, y, r, k));
  } else if (kind === 'tiger') {
    for (let k = 0; k < 7; k++) { const x = 40 + k * 66; g.beginPath(); g.moveTo(x, 40); g.lineTo(x + 30, 120); g.lineTo(x + 6, 128); g.lineTo(x + 26, 216); g.lineTo(x - 10, 120); g.lineTo(x + 8, 112); g.closePath(); g.fill(); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  decalTex.set(key, t); return t;
}
function decalMat(tex) {
  return new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
}
// Only the painted body panels take decals: never the tyres, glass, lights or trim.
const bodyOnly = new Map();
function bodyMesh(model) {
  if (bodyOnly.has(model)) return bodyOnly.get(model);
  const info = analyse(model), src = model.geo.attributes, tris = [...info.body];
  const pos = new Float32Array(tris.length * 9), nor = new Float32Array(tris.length * 9);
  tris.forEach((t, k) => { for (let v = 0; v < 9; v++) { pos[k * 9 + v] = src.position.array[t * 9 + v]; nor[k * 9 + v] = src.normal.array[t * 9 + v]; } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  const m = new THREE.Mesh(g); m.updateMatrixWorld(true);
  bodyOnly.set(model, m); return m;
}
function addDecals(model, bb, style, group) {
  if (!analyse(model).hasBody) return;
  const body = bodyMesh(model);
  const W = bb.max.x - bb.min.x, Lz = bb.max.z - bb.min.z, H = bb.max.y - bb.min.y, cz = (bb.max.z + bb.min.z) / 2, midY = bb.min.y + H * 0.5;
  const proj = (key, pos, rot, size) => {
    const k = body.geometry.uuid + key;
    if (!decalGeo.has(k)) decalGeo.set(k, new DecalGeometry(body, pos, rot, size));
    return decalGeo.get(k);
  };
  const add = (geo, tex, layer = 0) => { const m = new THREE.Mesh(geo, decalMat(tex)); m.renderOrder = 3 + layer; group.add(m); };
  const col = style.decalColor || '#f2f2f5';
  // up to three liveries stacked: each in its own layer, the first at the bottom
  const list = (style.decals && style.decals.length ? style.decals : style.decal ? [style.decal] : []).slice(0, 3);
  list.forEach((d, layer) => {
    const c = layer && style.decalColor2 ? style.decalColor2 : col;
    if (d === 'gt' || d === 'stripes') add(proj(d, new THREE.Vector3(0, bb.max.y, cz), new THREE.Euler(-Math.PI / 2, 0, 0), new THREE.Vector3(W * 0.55, Lz * 1.05, H * 1.4)), texFor(d, c), layer);
    else for (const sg of [-1, 1]) add(proj(d + sg, new THREE.Vector3(sg * bb.max.x, midY, cz), new THREE.Euler(0, sg * Math.PI / 2, 0), new THREE.Vector3(Lz * 0.9, H * 0.5, W * 0.7)), texFor(d, c), layer);
  });
  if (style.sticker && STICKERS[style.sticker]) { // the sponsor on each rear quarter
    const t = texFor('sticker', style.sticker), w = Lz * 0.26;
    for (const sg of [-1, 1]) add(proj('stk' + sg, new THREE.Vector3(sg * bb.max.x, bb.min.y + H * 0.42, cz - Lz * 0.3), new THREE.Euler(0, sg * Math.PI / 2, 0), new THREE.Vector3(w, w * 0.31, W * 0.6)), t, 4);
  }
  if (style.number) {
    const t = texFor('number', '#fff', style.number, false, style.numFont), s = Math.min(H * 0.34, Lz * 0.2);
    const open = H < W * 0.85; // open-wheel racers: number on the nose, not the cockpit
    if (!open) for (const sg of [-1, 1]) add(proj('num' + sg, new THREE.Vector3(sg * bb.max.x, bb.min.y + H * 0.56, cz + Lz * 0.04), new THREE.Euler(0, sg * Math.PI / 2, 0), new THREE.Vector3(s, s, W * 0.5)), t, 5);
    add(proj('numtop' + open, new THREE.Vector3(0, bb.max.y, open ? cz + Lz * 0.3 : cz - Lz * 0.08), new THREE.Euler(-Math.PI / 2, 0, 0), new THREE.Vector3(W * (open ? 0.3 : 0.42), W * (open ? 0.3 : 0.42), H * (open ? 1.2 : 0.6))), texFor('number', '#fff', style.number, true, style.numFont), 5);
  }
}
