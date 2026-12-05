// The player's garage: cash, driver, owned cars and their upgrades. Saved in the browser
// (localStorage) so it survives closing the page. No rendering or DOM here.

const KEY = 'autolite.profile.v1';
export const MAX_STAT = 10;

// Cars you can own. Base stats before upgrades; price 0 is the starter car.
export const CARS = {
  'hatchback-sports': { kit: 'car', label: 'Hot hatch', price: 0, eng: 4, grip: 6, arm: 5, blurb: 'Nimble and forgiving. Weak on long straights.' },
  'sedan-sports': { kit: 'car', label: 'Sports sedan', price: 700, eng: 6, grip: 5, arm: 6, blurb: 'Solid all-rounder that can take a hit.' },
  'race': { kit: 'car', label: 'Race car', price: 1400, eng: 7, grip: 7, arm: 3, blurb: 'Fast and sharp, but fragile.' },
  'race-future': { kit: 'car', label: 'Prototype', price: 2400, eng: 9, grip: 6, arm: 3, blurb: 'Huge top speed. Handle with care.' },
};
export const CAR_PARTS = [
  { key: 'eng', label: 'Engine', what: 'Top speed and acceleration; overtakes on straights' },
  { key: 'grip', label: 'Tires', what: 'Speed through bends; overtakes in bends' },
  { key: 'arm', label: 'Armour', what: 'Less damage from failed overtakes' },
];
export const DRIVER_SKILLS = [
  { key: 'rc', label: 'Racecraft', what: 'The biggest factor in every overtake' },
  { key: 'ctl', label: 'Control', what: 'Speed through bends; overtakes in bends' },
  { key: 'nrv', label: 'Nerve', what: 'Makes the Risk boost stronger' },
];
export const PRIZE = [300, 220, 160, 120, 90, 70, 50, 40, 30, 20];

function fresh() {
  return {
    cash: 400, races: 0, wins: 0, podiums: 0,
    driver: { name: 'You', rc: 4, ctl: 4, nrv: 4 },
    current: 'hatchback-sports',
    cars: { 'hatchback-sports': { eng: 0, grip: 0, arm: 0, damage: 0 } }, // upgrade levels and damage %
  };
}
export function loadProfile() {
  try { const p = JSON.parse(localStorage.getItem(KEY)); if (p && p.driver && p.cars) return p; } catch { /* private mode or bad data */ }
  return fresh();
}
export function saveProfile(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage unavailable */ } }
export function resetProfile() { const p = fresh(); saveProfile(p); return p; }

// The stats the race uses for the player: car base + upgrades, plus the driver's skills.
export function carStats(p, id = p.current) {
  const base = CARS[id], up = p.cars[id] || { eng: 0, grip: 0, arm: 0 };
  return { eng: Math.min(MAX_STAT, base.eng + up.eng), grip: Math.min(MAX_STAT, base.grip + up.grip), arm: Math.min(MAX_STAT, base.arm + up.arm) };
}
export function playerEntrant(p) {
  return { name: p.driver.name, isPlayer: true, model: [CARS[p.current].kit, p.current], ...p.driver, ...carStats(p), damage: p.cars[p.current].damage };
}

// ---- prices ----
// Each level costs more than the last; better stats cost more to improve further.
export const upgradeCost = (p, part) => { const s = carStats(p)[part]; return s >= MAX_STAT ? null : 40 + 30 * s; };
export const trainCost = (p, skill) => { const s = p.driver[skill]; return s >= MAX_STAT ? null : 30 + 30 * s; };
export const repairCost = (p) => Math.ceil(p.cars[p.current].damage * 2.5);

// ---- actions: each returns true if it happened ----
function spend(p, cost) { if (cost === null || cost > p.cash) return false; p.cash -= cost; return true; }
export function upgrade(p, part) { if (!spend(p, upgradeCost(p, part))) return false; p.cars[p.current][part]++; saveProfile(p); return true; }
export function train(p, skill) { if (!spend(p, trainCost(p, skill))) return false; p.driver[skill]++; saveProfile(p); return true; }
export function repair(p) { const c = repairCost(p); if (!c || !spend(p, c)) return false; p.cars[p.current].damage = 0; saveProfile(p); return true; }
export function buyCar(p, id) {
  if (p.cars[id] || !spend(p, CARS[id].price)) return false;
  p.cars[id] = { eng: 0, grip: 0, arm: 0, damage: 0 }; p.current = id; saveProfile(p); return true;
}
export function selectCar(p, id) { if (!p.cars[id]) return false; p.current = id; saveProfile(p); return true; }

// After a race: prize money, record, and the damage the car comes back with.
export function recordRace(p, place, damage, wrecked) {
  const prize = wrecked ? 0 : PRIZE[place - 1] || 0;
  p.cash += prize; p.races++;
  if (!wrecked && place === 1) p.wins++;
  if (!wrecked && place <= 3) p.podiums++;
  p.cars[p.current].damage = Math.min(100, Math.round(wrecked ? Math.max(damage, 60) : damage));
  saveProfile(p);
  return prize;
}
// Rivals get tougher as you race more: their stats are rolled from this range.
export function rivalRange(p) { const tier = Math.min(4, Math.floor(p.races / 3)); return [3 + Math.floor(tier * 0.75), Math.min(9, 5 + tier)]; } // first races: 3–5
