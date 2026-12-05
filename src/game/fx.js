// Little effects: tire smoke and skid marks when drifting, sparks on contact, brake lights,
// headlights at night, and rain. Everything is pooled, so a busy race allocates nothing.
import * as THREE from 'three';
import { glowTexture } from './style.js?v=20261205-154231';

const SMOKE = 90, SKIDS = 700, SPARKS = 240, RAIN = 700;

export function createFx(scene) {
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

  // ---- tire smoke: soft grey sprites that grow and fade ----
  const smoke = [];
  for (let i = 0; i < SMOKE; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xe8e8ee, transparent: true, opacity: 0, depthWrite: false }));
    s.visible = false; s.renderOrder = 3; scene.add(s);
    smoke.push({ s, life: 0, max: 1 });
  }
  let smokeNext = 0, smokeColor = 0xe8e8ee;
  // drift spray takes the colour of the ground: sand in the canyon, snow on the pass
  function setSurface(style) { smokeColor = { desert: 0xe0b27a, snow: 0xffffff, city: 0xc8ccd6 }[style] || 0xe8e8ee; }
  function puff(p, size = 0.7, color = smokeColor) {
    const q = smoke[smokeNext++ % SMOKE];
    q.s.material.color.setHex(color);
    q.s.position.copy(p); q.s.position.y += 0.2; q.life = q.max = 0.7 + Math.random() * 0.4; q.size = size;
    q.s.visible = true;
  }

  // ---- skid marks: dark strips left on the road, oldest replaced first ----
  const skidGeo = new THREE.PlaneGeometry(0.14, 0.42).rotateX(-Math.PI / 2);
  const skids = new THREE.InstancedMesh(skidGeo, new THREE.MeshBasicMaterial({ color: 0x1a1a1f, transparent: true, opacity: 0.32, depthWrite: false }), SKIDS);
  skids.count = 0; skids.renderOrder = 1; skids.frustumCulled = false;
  scene.add(skids);
  let skidNext = 0;
  const dummy = new THREE.Object3D();
  function skid(p, yaw, y) {
    dummy.position.set(p.x, y + 0.015, p.z); dummy.rotation.set(0, yaw, 0); dummy.updateMatrix();
    skids.setMatrixAt(skidNext % SKIDS, dummy.matrix); skidNext++;
    skids.count = Math.min(SKIDS, skidNext); skids.instanceMatrix.needsUpdate = true;
  }

  // ---- sparks: bright points thrown out and pulled down ----
  const sparkGeo = new THREE.BufferGeometry();
  const sp = new Float32Array(SPARKS * 3), sv = new Float32Array(SPARKS * 3), sl = new Float32Array(SPARKS);
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const sparkPts = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ color: 0xffd36b, size: 4, sizeAttenuation: false, transparent: true, depthWrite: false }));
  sparkPts.frustumCulled = false; sparkPts.renderOrder = 4; scene.add(sparkPts);
  let sparkNext = 0;
  function sparks(p, count = 28) {
    for (let k = 0; k < count; k++) {
      const i = sparkNext++ % SPARKS;
      sp[i * 3] = p.x; sp[i * 3 + 1] = p.y + 0.35; sp[i * 3 + 2] = p.z;
      const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 4;
      sv[i * 3] = Math.cos(a) * s; sv[i * 3 + 1] = 1.5 + Math.random() * 3; sv[i * 3 + 2] = Math.sin(a) * s;
      sl[i] = 0.35 + Math.random() * 0.3;
    }
  }

  // ---- rain: streaks falling around the camera's focus ----
  const rainGeo = new THREE.BufferGeometry(), rp = new Float32Array(RAIN * 6);
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rp, 3));
  const rain = new THREE.LineSegments(rainGeo, new THREE.LineBasicMaterial({ color: 0xbcd6ee, transparent: true, opacity: 0.55 }));
  rain.frustumCulled = false; rain.visible = false; scene.add(rain);
  let rainSize = 40;
  function seedRain(cx, cz) {
    for (let i = 0; i < RAIN; i++) { const x = cx + (Math.random() - 0.5) * 2 * rainSize, z = cz + (Math.random() - 0.5) * 2 * rainSize, y = Math.random() * 14; rp.set([x, y, z, x + 0.15, y + 0.9, z + 0.1], i * 6); }
  }

  // ---- snowfall (the snow pass) and drifting dust motes (the desert): slow points around the focus ----
  const FLAKES = 500, flakeGeo = new THREE.BufferGeometry(), fp = new Float32Array(FLAKES * 3);
  flakeGeo.setAttribute('position', new THREE.BufferAttribute(fp, 3));
  const flakes = new THREE.Points(flakeGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 3, sizeAttenuation: false, transparent: true, opacity: 0.85, depthWrite: false }));
  flakes.frustumCulled = false; flakes.visible = false; scene.add(flakes);
  let flakeFall = 2;
  function setParticles(kind, focus) {
    flakes.visible = !!kind;
    if (!kind) return;
    const k = { snow: [0xffffff, 3, 0.85, 2.2], dust: [0xf0d0a0, 2, 0.5, 0.25], leaves: [0xd99a3c, 3, 0.75, 0.9], petals: [0xffc0d8, 3, 0.85, 0.6] }[kind];
    flakes.material.color.setHex(k[0]); flakes.material.size = k[1]; flakes.material.opacity = k[2]; flakeFall = k[3];
    for (let i = 0; i < FLAKES; i++) fp.set([focus.x + (Math.random() - 0.5) * 80, focus.y + Math.random() * 14, focus.z + (Math.random() - 0.5) * 80], i * 3);
    flakeGeo.attributes.position.needsUpdate = true;
  }

  // ---- per-car lights ----
  // Brake lights: two red glows at the back. Headlights: two warm glows and a beam on the road.
  // A soft pool of light just ahead of the car: short, so it stays on the road through bends.
  const beamGeo = new THREE.PlaneGeometry(1.5, 3.4).rotateX(-Math.PI / 2).translate(0, 0.05, 1.8);
  const beamTex = (() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d');
    g.filter = 'blur(6px)';
    const gr = g.createLinearGradient(0, 128, 0, 0); gr.addColorStop(0, 'rgba(255,240,205,0.55)'); gr.addColorStop(0.6, 'rgba(255,240,205,0.22)'); gr.addColorStop(1, 'rgba(255,240,205,0)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(22, 124); g.lineTo(42, 124); g.lineTo(58, 8); g.lineTo(6, 8); g.closePath(); g.fill();
    return new THREE.CanvasTexture(c);
  })();
  const lightMat = (color) => new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const brakeMat = lightMat(0xff3030), headMat = lightMat(0xfff1c0);
  const beamMat = new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  function attachLights(car) {
    const { group, rear, front, width, height } = car;
    const scale = group.scale.x || 1;
    const mk = (mat, x, y, z, s) => { const m = new THREE.Sprite(mat); m.position.set(x, y, z); m.scale.setScalar(s / scale); m.renderOrder = 5; group.add(m); return m; };
    const w = width * 0.32, y = height * 0.45;
    const bm = brakeMat.clone(); // own material: each car's brake lights dim and brighten on their own
    car.brakes = [mk(bm, -w, y, rear - 0.02, 0.45), mk(bm, w, y, rear - 0.02, 0.45)];
    car.heads = [mk(headMat, -w, y, front + 0.02, 0.5), mk(headMat, w, y, front + 0.02, 0.5)];
    const beam = new THREE.Mesh(beamGeo, beamMat); beam.position.z = front; beam.scale.setScalar(1 / scale); beam.renderOrder = 1;
    group.add(beam); car.beam = beam;
    car.skidAt = 0;
  }

  let night = false;
  function setWeather(w, focus, alsoRain = false) {
    night = w === 'night' || w === 'dusk';
    rain.visible = w === 'rain' || alsoRain;
    if (rain.visible) seedRain(focus.x, focus.z);
  }
  function clear() {
    for (const q of smoke) { q.life = 0; q.s.visible = false; }
    skidNext = 0; skids.count = 0; sl.fill(0);
  }

  // Per frame. racers: sim racers; looks: racer -> car (group, brakes, heads, beam); y: road height.
  function update(dt, racers, looks, y, focus, viewSize) {
    for (const r of racers) {
      const car = looks.get(r); if (!car || !car.brakes) continue;
      const g = car.group;
      const braking = r.braking && r.v > 3;
      for (const b of car.brakes) { b.visible = braking || night; b.material.opacity = braking ? 1 : 0.35; }
      for (const h of car.heads) h.visible = night;
      car.beam.visible = night;
      // rain: a fine spray kicked up behind every fast car
      if (rain.visible && r.v > 9 && Math.random() < dt * 9) { g.localToWorld(tmp.set((Math.random() - 0.5) * car.width * 0.6, 0, car.rear - 0.2)); puff(tmp, 0.45, 0xc8d4e4); }
      // drifting: smoke from the rear wheels and marks on the road
      if (Math.abs(r.drift) > 0.12 && r.v > 4) {
        car.skidAt += r.v * dt;
        const w = car.width * 0.4;
        for (const side of [-1, 1]) {
          g.localToWorld(tmp.set(side * w, 0, car.rear + 0.3));
          if (Math.random() < dt * 22) puff(tmp, 0.5 + Math.abs(r.drift));
          if (car.skidAt > 0.35 && !car.airborne) skid(tmp, g.rotation.y, tmp.y);
        }
        if (car.skidAt > 0.35) car.skidAt = 0;
      }
    }
    for (const q of smoke) {
      if (q.life <= 0) continue;
      q.life -= dt;
      const t = 1 - q.life / q.max;
      q.s.scale.setScalar(q.size * (0.6 + t * 2.2));
      q.s.material.opacity = Math.max(0, 0.55 * (1 - t));
      q.s.position.y += dt * 0.6;
      if (q.life <= 0) q.s.visible = false;
    }
    let anySpark = false;
    for (let i = 0; i < SPARKS; i++) {
      if (sl[i] <= 0) { sp[i * 3 + 1] = -999; continue; }
      anySpark = true; sl[i] -= dt;
      sv[i * 3 + 1] -= 18 * dt;
      sp[i * 3] += sv[i * 3] * dt; sp[i * 3 + 1] = Math.max(y + 0.05, sp[i * 3 + 1] + sv[i * 3 + 1] * dt); sp[i * 3 + 2] += sv[i * 3 + 2] * dt;
    }
    if (anySpark || sparkPts.visible) { sparkGeo.attributes.position.needsUpdate = true; sparkPts.visible = anySpark; }
    if (rain.visible) {
      rainSize = Math.max(25, viewSize * 0.7);
      for (let i = 0; i < RAIN; i++) {
        const o = i * 6, fall = 26 * dt;
        rp[o + 1] -= fall; rp[o + 4] -= fall; rp[o] -= fall * 0.15; rp[o + 3] -= fall * 0.15;
        if (rp[o + 1] < y || Math.abs(rp[o] - focus.x) > rainSize || Math.abs(rp[o + 2] - focus.z) > rainSize) {
          const x = focus.x + (Math.random() - 0.5) * 2 * rainSize, z = focus.z + (Math.random() - 0.5) * 2 * rainSize, yy = y + 8 + Math.random() * 6;
          rp.set([x, yy, z, x + 0.15, yy + 0.9, z + 0.1], o);
        }
      }
      rainGeo.attributes.position.needsUpdate = true;
    }
    if (flakes.visible) {
      const R = Math.max(25, viewSize * 0.7), tt = performance.now() / 1000;
      for (let i = 0; i < FLAKES; i++) {
        const o = i * 3;
        fp[o + 1] -= flakeFall * dt * (0.7 + (i % 5) * 0.12); fp[o] += Math.sin(tt * 0.9 + i) * dt * 0.6; fp[o + 2] += Math.cos(tt * 0.7 + i * 1.3) * dt * 0.4;
        if (fp[o + 1] < y - 1 || Math.abs(fp[o] - focus.x) > R || Math.abs(fp[o + 2] - focus.z) > R) fp.set([focus.x + (Math.random() - 0.5) * 2 * R, y + 6 + Math.random() * 8, focus.z + (Math.random() - 0.5) * 2 * R], o);
      }
      flakeGeo.attributes.position.needsUpdate = true;
    }
  }
  return { attachLights, update, sparks, puff, setWeather, setSurface, setParticles, clear, tmp2 };
}
