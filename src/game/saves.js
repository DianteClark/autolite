import * as P from './portrait.js?v=20261205-154823';
// Save slots and transfer codes. Several named profiles live in the browser's localStorage;
// any of them can be turned into a transfer code (letters and digits in groups of five) that
// holds the whole save, works offline, and can be typed or pasted back in on another device.

const STORE = 'autolite.saves.v2', OLD = 'autolite.profile.v1', SETTINGS = 'autolite.settings';
const CAR_IDS = ['hatchback-sports', 'sedan-sports', 'race', 'race-future', 'sedan', 'taxi', 'suv-luxury', 'formula', 'police', 'suv', 'speedster', 'wedge'];
const SKILL_IDS = ['late_brake', 'inside_line', 'wall', 'slip_master', 'drift_king', 'zone'];
const PAINTS = ['stock', '#e5484d', '#f08a3c', '#f5c542', '#7fd46a', '#3ec7c2', '#3b82f6', '#8b5cf6', '#ec4899', '#f2f2f5', '#2a2c35', '#d4a017', '#c8ccd4']; // last two: unlockable gold and chrome
const GLOWS = ['#5ed3e0', '#ec4899', '#7fd46a', '#f5c542'];
const COMPOUNDS = ['soft', 'medium', 'hard'];
const DECALS = [null, 'stripes', 'flames', 'bolt', 'checker', 'sakura', 'tiger', 'gt', 'waves', 'sun'];
const DECAL_COLORS = ['#f2f2f5', '#16171f', '#f5c542', '#5ed3e0', '#ec4899', '#e5484d'];
const FINISH_IDS = ['gloss', 'metallic', 'pearl', 'matte'];
const GEAR_IDS = ['mid', 'short', 'long'], SUSP_IDS = ['mid', 'soft', 'stiff'];
const FONT_IDS = ['italic', 'block', 'mono', 'round'];
const STICKER_IDS = [null, 'kaze', 'ryu', 'neon', 'toge', 'hoshi', 'kumo'];
const RIM_IDS = [null, '#f2f2f5', '#16171f', '#f5c542', '#e5484d', '#5ed3e0', '#ec4899'];
const FLAME_IDS = ['#5ed3e0', '#f08a3c', '#ec4899', '#7fd46a', '#8b5cf6', '#f2f2f5'];
const STYLES = ['balanced', 'racer', 'drifter', 'brawler', 'tactician'];
const LOOK_KEYS = [['skin', P.SKIN], ['hair', P.HAIR], ['hairStyle', P.HAIR_STYLES], ['eyes', P.EYES], ['extra', P.EXTRAS], ['brows', P.BROWS], ['mouth', P.MOUTHS], ['jacket', P.JACKETS], ['gender', ['f', 'm']]];
export const NAME_MAX = 14;

// ---------- storage ----------
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };
function store() {
  let s = read(STORE);
  if (!s || !s.profiles) {
    s = { active: null, profiles: {} };
    const old = read(OLD); // a save from before profiles existed becomes the first profile
    if (old && old.driver) { const id = newId(); old.id = id; if (!old.driver.name || old.driver.name === 'You') old.driver.name = 'Driver'; s.profiles[id] = old; s.active = id; }
    write(STORE, s);
  }
  return s;
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export function listProfiles() { const s = store(); return Object.values(s.profiles).sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0)); }
export function activeProfile() { const s = store(); return s.active && s.profiles[s.active] ? s.profiles[s.active] : null; }
export function setActive(id) { const s = store(); if (s.profiles[id]) { s.active = id; s.profiles[id].lastPlayed = Date.now(); write(STORE, s); } }
export function putProfile(p) { const s = store(); if (!p.id) p.id = newId(); s.profiles[p.id] = p; write(STORE, s); return p; }
export function addProfile(p, makeActive = true) { p.id = newId(); p.lastPlayed = Date.now(); const s = store(); s.profiles[p.id] = p; if (makeActive) s.active = p.id; write(STORE, s); return p; }
export function deleteProfile(id) { const s = store(); delete s.profiles[id]; if (s.active === id) s.active = Object.keys(s.profiles)[0] || null; write(STORE, s); }
export function cleanName(name) { return (name || '').replace(/[^\p{L}\p{N} _\-.]/gu, '').trim().slice(0, NAME_MAX); }
// Everything the game keeps, gone: all profiles, settings and the old single save.
export function wipeEverything() {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('autolite.')) localStorage.removeItem(k); } catch { /* nothing to remove */ }
}
export function loadSettings() { return { music: 0.6, sfx: 0.8, engine: true, vibrate: true, shadows: true, units: 'kmh', quality: 'high', tips: {}, ...(read(SETTINGS) || {}) }; }
export function saveSettings(s) { write(SETTINGS, s); }

// ---------- transfer codes ----------
// The save is packed into bytes (most stats fit in half a byte), checked with a CRC, and written
// in Crockford base-32: digits and capitals without I, L, O or U, so it reads aloud and types cleanly.
const ALPHA = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function crc16(bytes) {
  let c = 0xffff;
  for (const b of bytes) { c ^= b << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff; }
  return c;
}
function toBase32(bytes) {
  let out = '', bits = 0, val = 0;
  for (const b of bytes) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += ALPHA[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits) out += ALPHA[(val << (5 - bits)) & 31];
  return out;
}
function fromBase32(str) {
  const out = []; let bits = 0, val = 0;
  for (const ch of str) {
    const i = ALPHA.indexOf(ch); if (i < 0) throw new Error('bad character');
    val = ((val << 5) | i) & 0xffff; bits += 5;
    if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; }
  }
  return out;
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v | 0));
export function encodeSave(p) {
  const b = [8]; // format version (8: stacked liveries, number font, sponsor sticker; 7: rim colour; 6: more cars, a second byte of owned cars; 5: gearing and suspension) (2 added fame and seasons; 3 the driver's look and style, car numbers and liveries; 4 finishes, tint, spoiler style, flame colour)
  const varint = (n) => { n = Math.max(0, Math.floor(n)); do { let x = n & 127; n = Math.floor(n / 128); if (n) x |= 128; b.push(x); } while (n); };
  const name = new TextEncoder().encode(cleanName(p.driver.name) || 'Driver').slice(0, 24);
  b.push(name.length, ...name);
  varint(p.cash); varint(p.races); varint(p.wins); varint(p.podiums);
  varint(p.fame || 0); varint(p.seasons || 0); varint(p.titles || 0);
  b.push(Math.max(0, STYLES.indexOf(p.style || 'balanced')));
  if (p.look) { b.push(LOOK_KEYS.length); for (const [k, list] of LOOK_KEYS) b.push(Math.max(0, list.indexOf(p.look[k]))); } else b.push(0);
  const d = p.driver;
  b.push(clamp(d.rc, 0, 15) << 4 | clamp(d.ctl, 0, 15), clamp(d.nrv, 0, 15) << 4 | clamp(d.dft, 0, 15));
  b.push(SKILL_IDS.reduce((m, s, i) => m | (p.skills.owned.includes(s) ? 1 << i : 0), 0));
  b.push(SKILL_IDS.reduce((m, s, i) => m | (p.skills.equipped.includes(s) ? 1 << i : 0), 0));
  const mask = CAR_IDS.reduce((m, id, i) => m | (p.cars[id] ? 1 << i : 0), 0);
  b.push(mask & 255, Math.max(0, CAR_IDS.indexOf(p.current)), mask >> 8 & 255);
  for (const id of CAR_IDS) {
    const c = p.cars[id]; if (!c) continue;
    b.push(clamp(c.eng, 0, 15) << 4 | clamp(c.grip, 0, 15));
    b.push(clamp(c.arm, 0, 15) << 4 | clamp(c.turbo, 0, 3) << 2 | (c.aero ? 2 : 0) | (c.glow ? 1 : 0));
    b.push((c.carbonHood ? 128 : 0) | (c.carbonRoof ? 64 : 0) | Math.max(0, COMPOUNDS.indexOf(c.compound)) << 4 | Math.max(0, GLOWS.indexOf(c.glowColor)) << 2);
    b.push(Math.max(0, PAINTS.indexOf(c.paint)), clamp(c.damage, 0, 100));
    b.push(clamp(c.number || 0, 0, 99), Math.max(0, DECALS.indexOf((c.decals && c.decals[0]) || c.decal || null)) << 4 | Math.max(0, DECAL_COLORS.indexOf(c.decalColor)));
    b.push(Math.max(0, GEAR_IDS.indexOf(c.gearing || 'mid')) << 2 | Math.max(0, SUSP_IDS.indexOf(c.susp || 'mid')));
    b.push(Math.max(0, FINISH_IDS.indexOf(c.finish || 'gloss')) << 6 | (c.tint ? 32 : 0) | (c.spoilerType === 'b' ? 16 : 0) | Math.max(0, FLAME_IDS.indexOf(c.flame || FLAME_IDS[0])));
    b.push(Math.max(0, RIM_IDS.indexOf(c.rims || null)));
    const ds = c.decals && c.decals.length ? c.decals : [];
    b.push(Math.max(0, DECALS.indexOf(ds[1] || null)) << 4 | Math.max(0, DECALS.indexOf(ds[2] || null)), FONT_IDS.indexOf(c.numFont || 'italic') << 4 | Math.max(0, STICKER_IDS.indexOf(c.sticker || null)));
  }
  b.push(STICKER_IDS.reduce((m, id, i) => m | (id && (p.stickers || []).includes(id) ? 1 << i : 0), 0) >> 1); // sponsors earned
  const crc = crc16(b); b.push(crc >> 8, crc & 255);
  return toBase32(b).match(/.{1,5}/g).join('-');
}
// Returns a profile object, or throws an Error with a message to show the player.
export function decodeSave(code) {
  const clean = String(code).toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (clean.length < 20) throw new Error('That code is too short. Check you copied all of it.');
  let b;
  try { b = fromBase32(clean); } catch { throw new Error('That code has a character that never appears in codes.'); }
  // the CRC sits in the last two whole bytes; base-32 padding may add a partial byte after them
  let end = b.length;
  while (end >= 3 && crc16(b.slice(0, end - 2)) !== (b[end - 2] << 8 | b[end - 1])) end--;
  if (end < 3) throw new Error("That code doesn't check out. A character may be mistyped.");
  b = b.slice(0, end - 2);
  let i = 0;
  const next = () => { if (i >= b.length) throw new Error('That code is incomplete.'); return b[i++]; };
  const varint = () => { let n = 0, m = 1, x; do { x = next(); n += (x & 127) * m; m *= 128; } while (x & 128); return n; };
  const version = next();
  if (version < 1 || version > 8) throw new Error('That code is from a newer version of the game.');
  const len = next(), name = new TextDecoder().decode(Uint8Array.from(Array.from({ length: len }, next)));
  const p = { cash: varint(), races: varint(), wins: varint(), podiums: varint(), driver: { name: cleanName(name) || 'Driver' }, skills: { owned: [], equipped: [] }, cars: {} };
  if (version >= 2) { p.fame = varint(); p.seasons = varint(); p.titles = varint(); }
  if (version >= 3) {
    p.style = STYLES[next()] || 'balanced';
    const nl = next(); if (nl) { p.look = {}; for (let k = 0; k < nl; k++) { const v = next(); const lk = LOOK_KEYS[k]; if (lk) p.look[lk[0]] = lk[1][v] ?? lk[1][0]; } }
  }
  let x = next(); p.driver.rc = x >> 4; p.driver.ctl = x & 15;
  x = next(); p.driver.nrv = x >> 4; p.driver.dft = x & 15;
  const owned = next(), equipped = next();
  SKILL_IDS.forEach((s, k) => { if (owned & 1 << k) p.skills.owned.push(s); if (equipped & 1 << k) p.skills.equipped.push(s); });
  let cars = next(); p.current = CAR_IDS[next()] || CAR_IDS[0];
  if (version >= 6) cars |= next() << 8;
  CAR_IDS.forEach((id, k) => {
    if (!(cars & 1 << k)) return;
    const a = next(), c2 = next(), c3 = next(), paint = next(), damage = next();
    const num = version >= 3 ? next() : 0, dec = version >= 3 ? next() : 0, su = version >= 5 ? next() : 0, ex = version >= 4 ? next() : 0, rm = version >= 7 ? next() : 0, d23 = version >= 8 ? next() : 0, fs = version >= 8 ? next() : 0;
    p.cars[id] = {
      eng: a >> 4, grip: a & 15, arm: c2 >> 4, turbo: (c2 >> 2) & 3, aero: (c2 >> 1) & 1, glow: c2 & 1,
      carbonHood: c3 >> 7 & 1, carbonRoof: c3 >> 6 & 1, compound: COMPOUNDS[(c3 >> 4) & 3] || 'medium', glowColor: GLOWS[(c3 >> 2) & 3],
      paint: PAINTS[paint] || 'stock', damage, number: num, decal: DECALS[dec >> 4] || null, decalColor: DECAL_COLORS[dec & 15] || DECAL_COLORS[0],
      gearing: GEAR_IDS[su >> 2] || 'mid', susp: SUSP_IDS[su & 3] || 'mid', finish: FINISH_IDS[ex >> 6] || 'gloss', tint: (ex >> 5) & 1, spoilerType: (ex >> 4) & 1 ? 'b' : 'a', flame: FLAME_IDS[ex & 15] || FLAME_IDS[0], rims: RIM_IDS[rm] || null, numFont: FONT_IDS[fs >> 4] || 'italic', sticker: STICKER_IDS[fs & 15] || null, decals: [DECALS[dec >> 4], DECALS[d23 >> 4], DECALS[d23 & 15]].filter(Boolean),
    };
  });
  if (version >= 8) { const sm = next() << 1; p.stickers = STICKER_IDS.filter((id, i) => id && sm >> i & 1); }
  if (!p.cars[p.current]) p.current = Object.keys(p.cars)[0];
  if (!p.current) throw new Error("That code doesn't contain a car.");
  return p;
}
