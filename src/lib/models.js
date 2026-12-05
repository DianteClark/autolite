// Kenney models: loading, per-kit materials, car classes and the car/road size constants.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------- sizes ----------
// Every car is scaled to the same width, CAR_W. Island roads vary from 1.1 to 3.5 cars wide;
// the Racing Kit circuit road is 3.68 m between its walls, which is 3.5 cars.
export const ROAD_W = 3.68;
export const CAR_W = ROAD_W / 3.5;
export const MIN_CARS_WIDE = 1.1, MAX_CARS_WIDE = 3.5;

// ---------- models ----------
export const KITS = {
  car: { dir: 'assets/models/car-kit/' },
  toy: { dir: 'assets/models/toy-car-kit/' },
  race: { dir: 'assets/models/racing-kit/' },
  suburban: { dir: 'assets/models/suburban/' },
  nature: { dir: 'assets/models/nature-kit/', flat: true }, // plain material colours, no texture
  roads: { dir: 'assets/models/city-roads/' },
  city: { dir: 'assets/models/city-commercial/' },
};
export const CLASSES = {
  street: [['car', 'sedan'], ['car', 'hatchback-sports'], ['car', 'suv'], ['car', 'suv-luxury'], ['car', 'taxi'], ['car', 'police'], ['car', 'van'], ['car', 'truck'], ['car', 'truck-flat']],
  sport: [['car', 'race'], ['car', 'race-future'], ['car', 'sedan-sports'], ['car', 'hatchback-sports']],
  open: [['race', 'racer-blue'], ['race', 'racer-green'], ['race', 'racer-red'], ['race', 'racer-yellow']],
  toy: ['drag-racer', 'monster-truck', 'racer', 'racer-low', 'speedster', 'suv', 'truck', 'vintage-racer'].map((n) => ['toy', 'vehicle-' + n]),
  wild: [['car', 'ambulance'], ['car', 'firetruck'], ['car', 'garbage-truck'], ['car', 'delivery'], ['car', 'delivery-flat'], ['car', 'tractor'], ['car', 'tractor-police'], ['car', 'tractor-shovel']],
};
CLASSES.mixed = [...CLASSES.street, ...CLASSES.sport, ...CLASSES.open, ...CLASSES.toy, ...CLASSES.wild];
export const CLASS_SPEED = { street: 9, sport: 13, open: 15, toy: 11, wild: 8, mixed: 11 };

const loader = new GLTFLoader();
const modelCache = new Map();
const materials = new Map();

const NATURE_FIX = { leafsGreen: new THREE.Color(0.25, 0.70, 0.42), leafsDark: new THREE.Color(0.13, 0.50, 0.36), grass: new THREE.Color(0.30, 0.74, 0.40),
  stone: new THREE.Color(0.70, 0.74, 0.76), stoneDark: new THREE.Color(0.50, 0.55, 0.60) };
// Course variants of nature models: 'rock_tallA~sand' grows sand instead of grass, '~snow' a cap of snow
const VARIANT = { sand: { grass: new THREE.Color(0.80, 0.55, 0.30) }, snow: { grass: new THREE.Color(0.92, 0.95, 1.0), leafsDark: new THREE.Color(0.10, 0.42, 0.32) },
  frost: { leafsGreen: new THREE.Color(0.78, 0.88, 0.90), leafsDark: new THREE.Color(0.70, 0.82, 0.86) } }; // snow-laden pines
// Load a GLB and flatten it into one geometry plus its kit's shared material.
export async function loadModel(kit, fullName, mirror = false) {
  const key = kit + '/' + fullName + (mirror ? '#m' : '');
  const [name, variant] = fullName.split('~'), fix = { ...NATURE_FIX, ...(VARIANT[variant] || {}) };
  if (modelCache.has(key)) return modelCache.get(key);
  const flat = !!KITS[kit].flat;
  const keep = flat ? ['position', 'normal', 'color'] : ['position', 'normal', 'uv'];
  const gltf = await loader.loadAsync(KITS[kit].dir + name + '.glb');
  gltf.scene.updateMatrixWorld(true);
  const parts = [];
  let srcMat = null;
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    let g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    if (g.index) g = g.toNonIndexed();
    if (flat) { // bake the material colour into vertex colours so one material serves the whole kit
      // Kenney's nature palette is cool and teal; warm it toward greens and greys so woods and rocks sit with the ground
      const c = fix[o.material.name] || o.material.color, n = g.attributes.position.count, col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    for (const a of Object.keys(g.attributes)) if (!keep.includes(a)) g.deleteAttribute(a);
    parts.push(g);
    srcMat = srcMat || o.material;
  });
  const geo = mergeGeometries(parts);
  if (mirror) {
    geo.scale(-1, 1, 1);
    for (let i = 0; i < geo.attributes.position.count; i += 3) for (const at of Object.values(geo.attributes)) { // swap 2nd and 3rd vertex to fix winding
      for (let c = 0; c < at.itemSize; c++) { const t = at.array[(i + 1) * at.itemSize + c]; at.array[(i + 1) * at.itemSize + c] = at.array[(i + 2) * at.itemSize + c]; at.array[(i + 2) * at.itemSize + c] = t; }
    }
  }
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  if (!materials.has(kit)) {
    const m = flat ? new THREE.MeshLambertMaterial({ vertexColors: true }) : new THREE.MeshLambertMaterial({ map: srcMat.map });
    if (m.map) m.map.colorSpace = THREE.SRGBColorSpace;
    materials.set(kit, m);
  }
  const bb = geo.boundingBox;
  const model = { geo, mat: materials.get(kit), width: bb.max.x - bb.min.x };
  modelCache.set(key, model);
  return model;
}


// Kenney's vehicles face +z (headlights at +z, tail lights at -z), the same way the game drives,
// so cars need no turning. loadCar is the one place cars are loaded, in case a kit ever differs.
export async function loadCar(kit, name) {
  return loadModel(kit, name);
}
