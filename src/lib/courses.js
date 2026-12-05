// Course generation: public-road loops (mountain, lake, island, seaside) and Racing Kit circuits.
import * as THREE from 'three';
import { rng } from './rng.js?v=20261205-154823';
import { CAR_W, MIN_CARS_WIDE, MAX_CARS_WIDE } from './models.js?v=20261205-154823';

export const STEP = 0.25; // metres between centreline samples

// ---------- public-road courses ----------
// Inspired by mountain passes, lake loops, peninsulas and coastal highways. Every course is a
// closed loop so the field keeps lapping; widths drift between a one-lane squeeze and 3.5 cars.
const SCALE = { s: 0.8, m: 1.35, l: 2.1, xl: 3 }; // long enough for a rolling start before the racing

// Turn a list of [x, z] control points into evenly spaced centreline samples. The curve is
// smoothed until its tightest bend is at least MIN_BEND metres, which removes kinks.
const MIN_BEND = 5;
function coarseMinBend(xs, zs) { // points are ~1 m apart; same measure as minBendRadius
  const n = xs.length; let minR = Infinity;
  const hd = (i) => { const j = (i + 1) % n; return Math.atan2(xs[j] - xs[i], zs[j] - zs[i]); };
  for (let i = 0; i < n; i++) {
    let dh = hd((i + 2) % n) - hd(i); dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    minR = Math.min(minR, 2 / Math.max(1e-6, Math.abs(dh)));
  }
  return minR;
}
function samplesFromControl(ctrl) {
  let curve = new THREE.CatmullRomCurve3(ctrl.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'centripetal');
  const m = Math.max(40, Math.floor(curve.getLength()));
  const pts = curve.getSpacedPoints(m).slice(0, m);
  let xs = pts.map((v) => v.x), zs = pts.map((v) => v.z);
  for (let pass = 0; pass < 150 && coarseMinBend(xs, zs) < MIN_BEND + 0.5; pass++) {
    for (let it = 0; it < 4; it++) {
      const nx = xs.slice(), nz = zs.slice();
      for (let i = 0; i < m; i++) { const a = (i - 1 + m) % m, c = (i + 1) % m; nx[i] = (xs[a] + 2 * xs[i] + xs[c]) / 4; nz[i] = (zs[a] + 2 * zs[i] + zs[c]) / 4; }
      xs = nx; zs = nz;
    }
  }
  curve = new THREE.CatmullRomCurve3(xs.map((x, i) => new THREE.Vector3(x, 0, zs[i])), true, 'centripetal');
  const length = curve.getLength(), n = Math.floor(length / STEP);
  const fine = curve.getSpacedPoints(n);
  const px = new Float32Array(n), pz = new Float32Array(n), ph = new Float32Array(n);
  for (let i = 0; i < n; i++) { px[i] = fine[i].x; pz[i] = fine[i].z; }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; ph[i] = Math.atan2(px[j] - px[i], pz[j] - pz[i]); }
  return { px, pz, ph, pw: new Float32Array(n), n, length: n * STEP };
}
function samplesFromPolar(rFn) {
  const ctrl = []; for (let i = 0; i < 160; i++) { const t = i / 160 * Math.PI * 2, r = rFn(t); ctrl.push([r * Math.cos(t), r * Math.sin(t)]); }
  return samplesFromControl(ctrl);
}
// Tightest bend radius, in metres.
function minBendRadius(p) {
  let minR = Infinity;
  for (let i = 0; i < p.n; i += 4) {
    const j = (i + 8) % p.n; let dh = p.ph[j] - p.ph[i]; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    minR = Math.min(minR, 2 / Math.max(1e-6, Math.abs(dh)));
  }
  return minR;
}
// Parts of the road that are far apart along the route must not touch on the ground.
function roadClear(p) {
  const s = 4, gapAlong = 30 / STEP;
  for (let i = 0; i < p.n; i += s) for (let j = i + gapAlong; j < p.n; j += s) {
    if (p.n - j + i < gapAlong) break;
    if (Math.hypot(p.px[i] - p.px[j], p.pz[i] - p.pz[j]) < (p.pw[i] + p.pw[j]) / 2 + 2.5) return false;
  }
  return true;
}
// Smooth periodic noise in 0..1 along the route, pushed toward plateaus.
function widthNoise(n) {
  const k1 = 2 + Math.floor(rng() * 3), k2 = 5 + Math.floor(rng() * 5), p1 = rng() * 6.28, p2 = rng() * 6.28;
  return (i) => {
    const u = i / n * Math.PI * 2;
    let f = 0.5 + 0.5 * (0.65 * Math.sin(k1 * u + p1) + 0.35 * Math.sin(k2 * u + p2));
    f = Math.min(1, Math.max(0, (f - 0.2) / 0.6)); return f * f * (3 - 2 * f);
  };
}
function setWidths(p, minCars, maxCars, bias = null) {
  const f = widthNoise(p.n);
  const raw = new Float32Array(p.n);
  for (let i = 0; i < p.n; i++) {
    // squeezes are short pinch points, not the norm: most of the road fits two abreast
    let t = Math.pow(f(i), 0.45); if (bias) t = bias(i, t);
    raw[i] = minCars + (maxCars - minCars) * Math.min(1, Math.max(0, t));
  }
  const win = 60; // smooth over ~15 m so width changes read as tapers, not steps
  for (let i = 0; i < p.n; i++) {
    let s = 0; for (let k = -win; k <= win; k += 6) s += raw[(i + k + p.n) % p.n];
    p.pw[i] = CAR_W * s / (Math.floor(2 * win / 6) + 1);
  }
}
function polarWobble(R, amount) {
  const harm = []; let total = 0;
  for (let k = 2; k <= 8; k++) { const a = rng() * 0.2 / k; harm.push([k, a, rng() * Math.PI * 2]); total += a; }
  for (const h of harm) h[1] *= Math.min(1, amount / total);
  return (t) => { let r = R; for (const [k, a, ph] of harm) r += R * a * Math.sin(k * t + ph); return r; };
}
// A serpentine of hairpins starting at (x, z) and travelling along dir. Legs run `leg` metres
// to one side (negative = the other side), joined by half circles `gap` metres across.
// `count` should be even so the road comes back to its line.
function switchbacks(x, z, dir, count, leg, gap) {
  const dx = Math.cos(dir), dz = Math.sin(dir), nx = -dz, nz = dx, pts = [], r = gap / 2;
  const at = (a, o) => [x + dx * a + nx * o, z + dz * a + nz * o];
  for (let k = 0; k < count; k++) {
    const a = k * gap, o0 = k % 2 === 0 ? 0 : leg, o1 = k % 2 === 0 ? leg : 0, sg = Math.sign(o1 - o0);
    pts.push(at(a, o0 + (o1 - o0) * 0.2), at(a, o0 + (o1 - o0) * 0.8));
    for (let s = 1; s < 6; s++) { const ang = Math.PI * s / 6; pts.push(at(a + r - r * Math.cos(ang), o1 + sg * r * Math.sin(ang))); }
  }
  return pts;
}
// Smooth sum-of-sines wiggle of the given amplitude.
function wiggle(amp, scale) {
  const w = [0, 1, 2].map(() => [rng() * 2 * Math.PI, (0.5 + rng()) * 2 * Math.PI / (scale * (1 + rng()))]);
  return (x) => amp * (0.5 * Math.sin(w[0][1] * x + w[0][0]) + 0.3 * Math.sin(w[1][1] * x * 2.3 + w[1][0]) + 0.2 * Math.sin(w[2][1] * x * 4.1 + w[2][0]));
}
// Stadium-shaped loop: out along z = 0, a U-turn, back along z = D, a U-turn home. Each leg
// wiggles and can hold a run of hairpins that climbs away from the other leg.
function stadium(Lx, D, outAmp, backAmp, outPins, backPins) {
  const ctrl = [], wo = wiggle(outAmp, 40), wb = wiggle(backAmp, 30);
  const leg = (from, to, z0, w, pins, outward) => {
    const dir = Math.sign(to - from), pinAt = pins ? from + (to - from) * (0.35 + rng() * 0.2) : null;
    for (let x = from; dir > 0 ? x < to : x > to; x += dir * 9) {
      if (pinAt !== null && Math.abs(x - pinAt) < 4.5) {
        const zz = z0 + w(x);
        ctrl.push(...switchbacks(x, zz, dir > 0 ? 0 : Math.PI, pins, outward * 15, 13));
        x += dir * (pins * 13 + 4);
        continue;
      }
      ctrl.push([x, z0 + w(x)]);
    }
  };
  leg(0, Lx, 0, wo, outPins, -1); // outward from the loop is -z here
  for (let k = 1; k < 12; k++) { const t = -Math.PI / 2 + Math.PI * k / 12; ctrl.push([Lx + D / 2 * Math.cos(t), D / 2 + D / 2 * Math.sin(t)]); }
  leg(Lx, 0, D, wb, backPins, -1); // travelling -x, outward (+z) is the -normal side
  for (let k = 1; k < 12; k++) { const t = Math.PI / 2 + Math.PI * k / 12; ctrl.push([D / 2 * Math.cos(t), D / 2 + D / 2 * Math.sin(t)]); }
  return ctrl;
}

const COURSES = {
  // Forest loop: a twisting ribbon through dense woods, narrow and rolling.
  forest(sc) {
    const roadR = polarWobble(38 * sc, 0.55);
    const p = samplesFromPolar(roadR);
    setWidths(p, 1.3, 2.6);
    p.style = 'forest';
    return p;
  },
  // The touge: a pass with a long run of hairpins on both legs.
  touge(sc) {
    const p = samplesFromControl(stadium(130 * sc, 46 * sc, 4, 6, 4, 4));
    setWidths(p, 1.25, 2.6);
    p.style = 'touge';
    return p;
  },
  // Snowy mountain pass: same bones as the mountain, steeper, ice in the shade.
  snow(sc) { const p = COURSES.mountain(sc); p.style = 'snow'; return p; },
  // Desert canyon: a long wide run between rock walls, a twisty climb back, a broken bridge to jump.
  desert(sc) {
    const p = samplesFromControl(stadium(150 * sc, 40 * sc, 4, 8, 0, 2));
    setWidths(p, 1.4, 3.2);
    p.style = 'desert';
    return p;
  },
  // City expressway at night: wide, fast, elevated sections and a tunnel under the docks.
  city(sc) {
    const p = samplesFromControl(stadium(160 * sc, 34 * sc, 2, 3, 0, 0));
    setWidths(p, 2.2, MAX_CARS_WIDE);
    p.style = 'city';
    return p;
  },
  // Coast road all the way round an island.
  island(sc) {
    const roadR = polarWobble(36 * sc, 0.4);
    const p = samplesFromPolar(roadR);
    setWidths(p, MIN_CARS_WIDE, MAX_CARS_WIDE);
    const q = rng() * 6.28;
    p.coastR = (t) => roadR(t) + 9 + 7 * (0.5 + 0.5 * Math.sin(3 * t + q)) + 3 * Math.sin(7 * t + q * 2);
    p.style = 'island';
    return p;
  },
  // Road around a lake, hills outside.
  lake(sc) {
    const roadR = polarWobble(34 * sc, 0.32);
    const p = samplesFromPolar(roadR);
    setWidths(p, MIN_CARS_WIDE, 3.2);
    const q = rng() * 6.28;
    p.lakeR = (t) => roadR(t) - 5 - 3 * (0.5 + 0.5 * Math.sin(4 * t + q));
    p.style = 'lake';
    return p;
  },
  // Climb one road with hairpins, come back down another: a narrow mountain pass.
  mountain(sc) {
    const p = samplesFromControl(stadium(120 * sc, 44 * sc, 5, 7, rng() < 0.5 ? 2 : 0, 2 + 2 * Math.floor(rng() * 2)));
    setWidths(p, 1.25, 2.9);
    p.style = 'mountain';
    return p;
  },
  // A wide coastal highway one way, a twisty inland road back.
  // Cliff road: a narrow coast road high above the sea, in and out of rock tunnels.
  cliff(sc) {
    const D = 30 * sc;
    const p = samplesFromControl(stadium(150 * sc, D, 3, 6, 1, 3));
    let zMin = Infinity; for (let i = 0; i < p.n; i++) zMin = Math.min(zMin, p.pz[i]);
    setWidths(p, 1.15, 2.8);
    p.seaZ = zMin - 9;
    p.style = 'cliff';
    return p;
  },
  // Night harbour: flat, wide quays between container stacks and cranes.
  harbour(sc) {
    const p = samplesFromControl(stadium(150 * sc, 42 * sc, 2, 3, 0, 1));
    let zMin = Infinity; for (let i = 0; i < p.n; i++) zMin = Math.min(zMin, p.pz[i]);
    setWidths(p, 2.0, MAX_CARS_WIDE);
    p.seaZ = zMin - 14;
    p.style = 'harbour';
    return p;
  },
  seaside(sc) {
    const D = 36 * sc;
    const p = samplesFromControl(stadium(160 * sc, D, 2, 7, 0, 2));
    let zMin = Infinity; for (let i = 0; i < p.n; i++) zMin = Math.min(zMin, p.pz[i]);
    setWidths(p, 1.2, MAX_CARS_WIDE, (i, t) => (p.pz[i] < zMin + D * 0.3 ? 0.85 + 0.15 * t : 0.15 + t * 0.6));
    p.seaZ = zMin - 7;
    p.style = 'seaside';
    return p;
  },
};
export function buildCourse(style, sizeKey) {
  let p = null;
  for (let attempt = 0; attempt < 60 && !p; attempt++) {
    const c = COURSES[style](SCALE[sizeKey]);
    addPassingPlaces(c);
    if (minBendRadius(c) >= MIN_BEND - 0.8 && roadClear(c)) p = c;
  }
  if (!p) { p = COURSES.island(SCALE[sizeKey]); addPassingPlaces(p); } // the polar island never crosses itself
  startOnWideStraight(p);
  addElevation(p);
  return p;
}

// ---------- hills, jumps and tunnels ----------
// Road height along the loop: a few smooth waves whose steepest grade stays drivable, set per
// style. path.py[i] is metres above the base level (always above the water).
const HILLS = { cliff: 9, harbour: 0.5, mountain: 9, touge: 10, forest: 5, snow: 11, desert: 5, seaside: 3, island: 2.5, lake: 1.5, city: 4 };
const MAX_GRADE = 0.1;
function addElevation(p) {
  const n = p.n, L = p.length, amp = HILLS[p.style] || 0, py = new Float32Array(n);
  const waves = [1, 2, 3, 5].map((k, j) => ({ k, a: Math.min(amp * [0.55, 0.3, 0.2, 0.1][j], MAX_GRADE * L / (2 * Math.PI * k) * 0.6), ph: rng() * 6.28 }));
  for (let i = 0; i < n; i++) { const t = i / n * 2 * Math.PI; let y = 0; for (const w of waves) y += w.a * Math.sin(w.k * t + w.ph); py[i] = y; }
  // the start straight is level, blending in over 30 m either side
  const flat = 30 / STEP, y0 = py[0];
  for (let i = -flat; i <= flat; i++) { const j = (i + n) % n, f = Math.min(1, Math.abs(i) / flat); py[j] = y0 + (py[j] - y0) * f * f; }
  p.jumps = []; p.tunnels = [];
  // the city expressway lifts onto a viaduct along one leg
  if (p.style === 'city') { const a = Math.floor(n * 0.2), len = Math.floor(n * 0.25); for (let i = 0; i < len; i++) py[(a + i) % n] += 4 * Math.sin(Math.PI * i / len) ** 0.6; }
  // a broken-bridge jump on the longest straight away from the start (desert and seaside)
  if (p.style === 'desert' || p.style === 'seaside') {
    // the straightest 40 m away from the start
    const run = 40 / STEP; let best = -1, bestS = Infinity;
    for (let i = Math.floor(n * 0.25); i < n * 0.8; i += 8) {
      let m = 0; for (let k = 0; k < run; k += 8) { let dh = p.ph[(i + k + 8) % n] - p.ph[(i + k) % n]; m = Math.max(m, Math.abs(Math.atan2(Math.sin(dh), Math.cos(dh)))); }
      if (m < bestS) { bestS = m; best = i; }
    }
    if (best >= 0) {
      const up = 16 / STEP, gap = 7 / STEP, crest = best + up, rise = 2.4;
      for (let k = 0; k <= up; k++) py[(best + k) % n] += rise * (k / up);           // ramp up
      for (let k = 1; k <= gap + 12; k++) py[(crest + k) % n] += rise * Math.max(0, 1 - k / 6); // drop away fast
      p.jumps.push({ crest: crest % n, end: (crest + gap) % n });
    }
  }
  // tunnels (rock galleries in the mountains, an underpass in the city)
  if (p.style === 'mountain' || p.style === 'touge' || p.style === 'snow' || p.style === 'city' || p.style === 'cliff') {
    const len = (p.style === 'city' ? 45 : 35) / STEP;
    let best = -1, bestB = Infinity; // the least bendy stretch in the middle of the lap, away from any jump
    for (let a = Math.floor(n * 0.3); a < n * 0.7; a += 16) {
      let bendy = 0; for (let k = 0; k < len; k += 8) { let dh = p.ph[(a + k + 8) % n] - p.ph[(a + k) % n]; bendy = Math.max(bendy, Math.abs(Math.atan2(Math.sin(dh), Math.cos(dh)))); }
      if (bendy < bestB && !p.jumps.some((j) => Math.abs(j.crest - a) < len * 2)) { bestB = bendy; best = a; }
    }
    if (best >= 0) p.tunnels.push({ a: best, b: (best + len) % n });
  }
  let lo = Infinity; for (let i = 0; i < n; i++) lo = Math.min(lo, py[i]);
  for (let i = 0; i < n; i++) py[i] += 0.35 - lo; // the lowest point sits just above the water
  p.py = py;
}
// Is sample i inside a tunnel / a jump gap?
export const inTunnel = (p, i) => (p.tunnels || []).some((t) => (t.a <= t.b ? i >= t.a && i <= t.b : i >= t.a || i <= t.b));
export const inGap = (p, i) => (p.jumps || []).some((j) => (j.crest <= j.end ? i > j.crest && i < j.end : i > j.crest || i < j.end));

// Public roads still need somewhere to pass: every straight-ish stretch of 25 m or more is
// widened to at least PASS_CARS cars, tapering in and out.
export const PASS_CARS = 2.4;
function addPassingPlaces(p) {
  const n = p.n, bend = new Float32Array(n), need = new Float32Array(n);
  for (let i = 0; i < n; i++) { let dh = p.ph[(i + 8) % n] - p.ph[(i - 8 + n) % n]; bend[i] = Math.abs(Math.atan2(Math.sin(dh), Math.cos(dh))) / 4; }
  const run = 25 / STEP;
  for (let i = 0; i < n; i++) {
    let straight = true;
    for (let k = 0; k < run && straight; k += 4) if (bend[(i + k) % n] > 0.04) straight = false;
    if (straight) for (let k = 0; k < run; k++) need[(i + k) % n] = 1;
  }
  const taper = 40; // samples (10 m) to blend in and out
  for (let i = 0; i < n; i++) {
    let w = 0; for (let k = -taper; k <= taper; k += 4) w = Math.max(w, need[(i + k + n) % n] * (1 - Math.abs(k) / (taper + 4)));
    p.pw[i] = Math.max(p.pw[i], CAR_W * (p.pw[i] / CAR_W + (PASS_CARS - p.pw[i] / CAR_W) * Math.min(1, w * 1.4)));
  }
}
// Re-index the loop so the start line sits on the widest straight: a clean grid two abreast.
function startOnWideStraight(p) {
  const n = p.n; let best = 0, bestScore = -Infinity;
  for (let i = 0; i < n; i += 4) {
    let wmin = Infinity, bmax = 0;
    for (let k = -120; k <= 40; k += 4) { const j = (i + k + n) % n; wmin = Math.min(wmin, p.pw[j]); let dh = p.ph[(j + 4) % n] - p.ph[j]; bmax = Math.max(bmax, Math.abs(Math.atan2(Math.sin(dh), Math.cos(dh)))); }
    const score = wmin - bmax * 20;
    if (score > bestScore) { bestScore = score; best = i; }
  }
  for (const key of ['px', 'pz', 'ph', 'pw']) { const a = p[key]; p[key] = Float32Array.from({ length: n }, (_, i) => a[(i + best) % n]); }
}

// Road surface as one mesh: verge, edge lines, asphalt and a dashed centre line where it is wide.
export function roadMesh(path) {
  const C = { verge: new THREE.Color({ snow: 0xdfe6ee, city: 0x6a6d78, desert: 0xc89a62 }[path.style] || 0xd8c08a), white: new THREE.Color(0xeeeef4), asphalt: new THREE.Color(0x4a4c5a), yellow: new THREE.Color(0xf5c542) };
  const pos = [], col = [];
  const every = 4; // one cross-section per metre
  const checker = (i, o) => ((Math.floor((o + 9) / 0.45) + Math.floor(i * STEP / 0.45)) % 2 ? C.white : new THREE.Color(0x16171f));
  // kerbs: red and white rumble strips on the edges of tight bends (inside first, both sides when very tight)
  const n = path.n, kred = new THREE.Color(0xd8343c);
  const bendAt = (i) => { const dh = path.ph[(i + 12) % n] - path.ph[(i - 12 + n) % n]; return Math.atan2(Math.sin(dh), Math.cos(dh)) / 6; };
  const kerbsAt = (i) => {
    if (path.style === 'lake' || path.style === 'forest' || path.style === 'desert') return [0, 0];
    const c = bendAt(i); if (Math.abs(c) < 0.05) return [0, 0];
    const j = (i + 16) % n, h = path.ph[i];
    const outside = (path.px[j] - path.px[i]) * Math.cos(h) - (path.pz[j] - path.pz[i]) * Math.sin(h) > 0 ? -1 : 1;
    const both = Math.abs(c) > 0.08;
    return [outside === -1 ? both : 1, outside === 1 ? both : 1].map(Number); // [left, right]
  };
  const cross = (i, start = false, kerb = [0, 0], ki = i) => {
    const hw = path.pw[i] / 2, wide = path.pw[i] >= 2.2 * CAR_W, dash = Math.floor(i * STEP / 1.5) % 2 === 0;
    if (start) { // the start/finish line: a checkered band across the road
      const segs = [[-hw - 0.5, -hw, C.verge]]; for (let k = 0; k < 8; k++) segs.push([-hw + k * hw / 4, -hw + (k + 1) * hw / 4, checker(i, k * 0.45)]);
      segs.push([hw, hw + 0.5, C.verge]); return segs;
    }
    const kc = Math.floor(ki * STEP / 0.9) % 2 ? kred : C.white, kl = kerb[0] ? 0.32 : 0, kr = kerb[1] ? 0.32 : 0;
    return [[-hw - 0.5, -hw - kl, C.verge], [-hw - kl, -hw + 0.12, kl ? kc : C.white], [-hw + 0.12, -0.07, C.asphalt], [-0.07, 0.07, wide && dash ? C.yellow : C.asphalt],
      [0.07, hw - 0.12, C.asphalt], [hw - 0.12, hw + kr, kr ? kc : C.white], [hw + kr, hw + 0.5, C.verge]];
  };
  const py = path.py || new Float32Array(path.n);
  const pt = (i, o) => [path.px[i] + o * Math.cos(path.ph[i]), py[i], path.pz[i] - o * Math.sin(path.ph[i])];
  const dark = new THREE.Color(0x2e3038);
  for (let i = 0; i < path.n; i += every) {
    const j = (i + every) % path.n;
    if (inGap(path, i) || inGap(path, j)) continue; // the broken bridge: nothing to drive on
    const st = !!path.py && i < 8, kb = st || inTunnel(path, i) ? [0, 0] : kerbsAt(i), a = cross(i, st, kb), b = cross(j, st, kb, i);
    if (inTunnel(path, i)) for (const c of a) if (c[2] === C.asphalt) c[2] = dark;
    for (let s = 0; s < a.length; s++) {
      const p0 = pt(i, a[s][0]), p1 = pt(i, a[s][1]), q0 = pt(j, b[s][0]), q1 = pt(j, b[s][1]);
      pos.push(...p0, ...q0, ...p1, ...p1, ...q0, ...q1);
      for (let v = 0; v < 6; v++) col.push(a[s][2].r, a[s][2].g, a[s][2].b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  m.receiveShadow = true;
  return m;
}
export function islandShape(rFn, extra, y, color) {
  const shape = new THREE.Shape();
  for (let i = 0; i <= 240; i++) { const t = i / 240 * Math.PI * 2, r = rFn(t) + extra; i ? shape.lineTo(r * Math.cos(t), -r * Math.sin(t)) : shape.moveTo(r * Math.cos(t), -r * Math.sin(t)); }
  const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshLambertMaterial({ color }));
  m.rotation.x = -Math.PI / 2; m.position.y = y; m.receiveShadow = true;
  return m;
}

// ---------- race circuit (Racing Kit pieces) ----------
// Target piece counts per size. A small random layout is found first, then stretched
// by adding straights in opposite-facing pairs, which keeps the loop closed.
const SIZES = { s: 20, m: 32, l: 50, xl: 72 };
function step(x, z, th, p) {
  const c = Math.cos(th), s = Math.sin(th);
  let lx = 0, lz = 4, dt = 0;
  if (p === 'A') { lx = -4; lz = 4; dt = -Math.PI / 2; }
  if (p === 'B') { lx = 4; lz = 4; dt = Math.PI / 2; }
  return [x + lx * c + lz * s, z - lx * s + lz * c, th + dt];
}
// Walk a layout: returns end position, heading per piece, and sample points for overlap checks.
function walk(seq) {
  let x = 0, z = 0, th = 0; const pts = [], heads = [];
  for (const p of seq) {
    heads.push(((Math.round(th / (Math.PI / 2)) % 4) + 4) % 4);
    const [nx, nz, nth] = step(x, z, th, p);
    const mx = (x + nx) / 2, mz = (z + nz) / 2;
    if (p === 'S') pts.push([x, z], [mx, mz]);
    else { // the corner's start and the middle of its arc
      pts.push([x, z], [x + ((p === 'A' ? -1 : 1) * 1.17) * Math.cos(th) + 2.83 * Math.sin(th), z - ((p === 'A' ? -1 : 1) * 1.17) * Math.sin(th) + 2.83 * Math.cos(th)]);
    }
    x = nx; z = nz; th = nth;
  }
  return { x, z, th, pts, heads };
}
function noOverlap(pts) {
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    if (Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) < 1.9) return false;
  }
  return true;
}
function baseLayout() {
  for (let tries = 0; tries < 300000; tries++) {
    const n = 12 + Math.floor(rng() * 9);
    let seq = 'S';
    for (let i = 1; i < n; i++) { const r = rng(); seq += r < 0.45 ? 'S' : r < 0.78 ? 'A' : 'B'; }
    if (!seq.includes('B')) continue;
    const w = walk(seq);
    if (Math.abs(w.x) > 0.01 || Math.abs(w.z) > 0.01 || w.heads.length === 0) continue;
    if (((Math.round(w.th / (Math.PI / 2)) % 4) + 4) % 4 !== 0) continue;
    if (noOverlap(w.pts)) return seq;
  }
  return 'SSSSASSASSSSASSA';
}
function stretch(seq, target) {
  for (let tries = 0; seq.length < target && tries < 4000; tries++) {
    const { heads } = walk(seq);
    const i = Math.floor(rng() * seq.length);
    const opp = [];
    heads.forEach((h, j) => { if (h === (heads[i] + 2) % 4) opp.push(j); });
    if (!opp.length) continue;
    const j = opp[Math.floor(rng() * opp.length)];
    const [a, b] = i < j ? [i, j] : [j, i];
    const next = seq.slice(0, a) + 'S' + seq.slice(a, b) + 'S' + seq.slice(b);
    if (noOverlap(walk(next).pts)) seq = next;
  }
  return seq;
}
export function generateLayout(sizeKey) {
  return { seq: stretch(baseLayout(), SIZES[sizeKey]), unit: 1 };
}
// Dense centreline samples (every STEP metres) for O(1) lookups.
export function buildPath(layout) {
  const pts = []; const pieces = [];
  let x = 0, z = 0, th = 0;
  for (const p of layout.seq) {
    const c = Math.cos(th), s = Math.sin(th);
    if (p === 'S') {
      for (let k = 0; k < layout.unit; k++) {
        const ox = x + 4 * k * s, oz = z + 4 * k * c;
        pieces.push({ type: 'S', x: ox, z: oz, th });
        for (let d = 0; d < 4; d += STEP) pts.push([ox + d * s, oz + d * c, th]);
      }
    } else {
      const sg = p === 'A' ? -1 : 1;
      pieces.push({ type: p, x, z, th });
      const arc = 4 * Math.PI / 2;
      for (let d = 0; d < arc; d += STEP) {
        const ph = d / 4, lx = sg * (4 - 4 * Math.cos(ph)), lz = 4 * Math.sin(ph);
        pts.push([x + lx * c + lz * s, z - lx * s + lz * c, th + sg * ph]);
      }
    }
    [x, z, th] = step(x, z, th, p, layout.unit);
  }
  const n = pts.length;
  const px = new Float32Array(n), pz = new Float32Array(n), ph = new Float32Array(n);
  pts.forEach((p, i) => { px[i] = p[0]; pz[i] = p[1]; ph[i] = p[2]; });
  return { pieces, px, pz, ph, n, length: n * STEP };
}

