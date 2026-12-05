// Seeded random numbers so a course can be regenerated from its seed.
let seed = 1;
export function setSeed(s) { seed = Math.max(1, Math.floor(s)) % 2147483646 || 1; }
export function getSeed() { return seed; }
export function rng() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
