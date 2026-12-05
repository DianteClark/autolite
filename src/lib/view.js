// Orthographic 3/4 camera: frames a whole course, zooms toward a point, or follows a car.
import * as THREE from 'three';

const ELEVATION = 0.66; // radians above the ground

export class IsoView {
  constructor() {
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 4000);
    this.dir = new THREE.Vector3(); // from the target toward the camera
    this.setYaw(0.61);
    this.bounds = { cx: 0, cz: 0, w: 50, h: 50 };
    this.y = 0; // ground height the camera looks at
    // current and target focus point and zoom (1 = whole course)
    this.fx = 0; this.fz = 0; this.zoom = 1;
    this.tx = 0; this.tz = 0; this.tzoom = 1;
    this.top = 0; // screen pixels covered at the top (HUD)
    this.bottom = 0; // screen pixels covered at the bottom (panels, controls)
  }
  setYaw(yaw) {
    this.yaw = yaw;
    this.dir.set(Math.sin(yaw) * Math.cos(ELEVATION), Math.sin(ELEVATION), Math.cos(yaw) * Math.cos(ELEVATION)).normalize();
  }
  // Turn so a long course runs up the portrait screen instead of across it.
  chooseYaw(pts) {
    let mx = 0, mz = 0; for (const [x, z] of pts) { mx += x; mz += z; } mx /= pts.length; mz /= pts.length;
    let cxx = 0, czz = 0, cxz = 0; for (const [x, z] of pts) { cxx += (x - mx) ** 2; czz += (z - mz) ** 2; cxz += (x - mx) * (z - mz); }
    const ang = 0.5 * Math.atan2(2 * cxz, cxx - czz), tr = cxx + czz, det = cxx * czz - cxz * cxz;
    const d = Math.sqrt(Math.max(0, tr * tr / 4 - det)), l1 = tr / 2 + d, l2 = tr / 2 - d;
    this.setYaw(l1 < 1.6 * l2 ? 0.61 : Math.atan2(Math.cos(ang), Math.sin(ang)) + 0.35);
  }
  // Fit ground points (x, z) into the visible part of the screen.
  frame(pts, y) {
    this.y = y;
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), this.dir).normalize();
    const up = new THREE.Vector3().crossVectors(this.dir, right);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity, sx = 0, sz = 0;
    const p = new THREE.Vector3();
    for (const [x, z] of pts) {
      p.set(x, y, z); const u = p.dot(right), v = p.dot(up);
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); sx += x; sz += z;
    }
    this.bounds = { cx: sx / pts.length, cz: sz / pts.length, w: u1 - u0 + 6, h: v1 - v0 + 6 };
  }
  // Snap straight to the current target.
  jump() { this.fx = this.tx; this.fz = this.tz; this.zoom = this.tzoom; if (this.ty !== undefined) this.y = this.ty; }
  // Ease toward the target and update the camera. zoom is relative to the whole-course view.
  update(dt) {
    const k = 1 - Math.exp(-dt * 3.5);
    this.fx += (this.tx - this.fx) * k; this.fz += (this.tz - this.fz) * k;
    if (this.ty !== undefined) this.y += (this.ty - this.y) * k;
    this.zoom *= Math.pow(this.tzoom / this.zoom, k);
    const W = this.width || innerWidth, H = this.height || innerHeight, visH = Math.max(120, H - this.top - this.bottom);
    const wpp = Math.max(this.bounds.w / W, this.bounds.h / visH) / this.zoom; // world units per pixel
    const centre = this.top + visH / 2; // screen y the focus point sits at
    const c = this.camera;
    c.left = -W / 2 * wpp; c.right = W / 2 * wpp; c.top = centre * wpp; c.bottom = -(H - centre) * wpp;
    c.updateProjectionMatrix();
    const target = new THREE.Vector3(this.fx, this.y, this.fz);
    c.position.copy(target).addScaledVector(this.dir, 1500);
    c.lookAt(target);
  }
}
