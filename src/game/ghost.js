// Ghosts: your best lap on a time-trial course, recorded as distance along the road every 0.1 s,
// and packed into a short code a friend can paste to race it.
export const GHOST_DT = 0.1;
const COURSE_IDS = ['mountain', 'touge', 'forest', 'lake', 'island', 'seaside', 'cliff', 'harbour', 'circuit', 'snow', 'desert', 'city'];
const SIZE_IDS = ['s', 'm', 'l', 'xl'];

// The time-trial road for a course and length is always the same one, so ghosts line up.
export function trialSeed(course, size) { let h = 5381; for (const ch of course + '/' + size) h = (h * 33 + ch.charCodeAt(0)) >>> 0; return h % 900000 + 1000; }

// Recorder: feed it (clock, lap, d) during the run; it cuts out the best lap afterwards.
export function recorder() {
  const pts = [];
  return {
    add(t, lap, d) { pts.push([t, lap, d]); },
    // samples of distance into the lap, every GHOST_DT, for the lap that started at t0 and ended at t1
    lap(t0, t1, L) {
      const seg = pts.filter((p) => p[0] >= t0 - 0.2 && p[0] <= t1 + 0.2);
      if (seg.length < 4) return null;
      const lapNo = seg.find((p) => p[0] >= t0)?.[1];
      const lin = seg.map(([t, lap, d]) => [t, (lap - lapNo) * L + d]); // unwrapped distance
      const out = [];
      for (let t = t0, k = 0; t <= t1 + 1e-6; t += GHOST_DT) {
        while (k < lin.length - 2 && lin[k + 1][0] < t) k++;
        const [ta, da] = lin[k], [tb, db] = lin[k + 1], u = tb > ta ? Math.min(1, Math.max(0, (t - ta) / (tb - ta))) : 0;
        out.push(Math.max(0, Math.min(L, da + (db - da) * u)));
      }
      return out;
    },
  };
}
// Where the ghost is (distance into the lap) t seconds after the lap started; null once its lap is over.
export function ghostAt(g, t) {
  const f = t / GHOST_DT, i = Math.floor(f);
  if (i < 0) return 0; if (i >= g.d.length - 1) return null;
  return g.d[i] + (g.d[i + 1] - g.d[i]) * (f - i);
}
// When the ghost reached distance d (for the time gap readout)
export function ghostTimeAt(g, d) {
  let lo = 0, hi = g.d.length - 1; if (d <= g.d[0]) return 0; if (d >= g.d[hi]) return g.t;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (g.d[m] < d) lo = m; else hi = m; }
  return (lo + (d - g.d[lo]) / Math.max(1e-6, g.d[hi] - g.d[lo])) * GHOST_DT;
}

// ---- codes: GH1-<base64url> ----
const b64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export function encodeGhost(g) {
  const name = new TextEncoder().encode((g.name || '').slice(0, 16)), cs = Math.round(g.t * 100);
  const b = [COURSE_IDS.indexOf(g.course), SIZE_IDS.indexOf(g.size), cs >> 16 & 255, cs >> 8 & 255, cs & 255, name.length, ...name];
  let prev = 0;
  for (const d of g.d) { const q = Math.round(d * 10), dd = Math.max(0, Math.min(255, q - prev)); b.push(dd); prev += dd; } // 0.1 m steps, at most 25.5 m per sample
  return 'GH1-' + b64(b);
}
export function decodeGhost(code) {
  try {
    const m = /GH1-([A-Za-z0-9_-]+)/.exec(String(code).trim()); if (!m) return null;
    const b = unb64(m[1]), course = COURSE_IDS[b[0]], size = SIZE_IDS[b[1]];
    if (!course || !size) return null;
    const t = ((b[2] << 16) | (b[3] << 8) | b[4]) / 100, nl = b[5], name = new TextDecoder().decode(b.slice(6, 6 + nl));
    const d = []; let acc = 0; for (let k = 6 + nl; k < b.length; k++) { acc += b[k]; d.push(acc / 10); }
    return d.length > 4 ? { course, size, t, name, d } : null;
  } catch { return null; }
}
