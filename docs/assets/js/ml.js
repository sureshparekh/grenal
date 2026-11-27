// Browser inference for the trained models (docs/model/*.json):
//  • gradient-boosted trees → each team's expected goals
//  • explanations: how much each group of factors moved the forecast
//  • in-play engine: minute-by-minute score distribution with learned score-state and red-card effects
import { FEATURES, GROUPS, toVector } from './features.js';

const MAXG = 10;

function treeValue(nodes, x) {
  let i = 0;
  for (;;) {
    const n = nodes[i];
    if (n[5]) return n[6];
    const v = x[n[0]];
    i = Number.isNaN(v) ? (n[2] ? n[3] : n[4]) : v <= n[1] ? n[3] : n[4];
  }
}

// Expected goals for the team described by `row` (one perspective of a match).
export function predictGoals(model, row) {
  const x = toVector(row);
  let s = 0;
  for (const m of model.ensemble) {
    let raw = m.base;
    for (const t of m.trees) raw += treeValue(t, x);
    s += Math.exp(raw);
  }
  return s / model.ensemble.length;
}

// Replace one group of inputs with typical values and see how far the expected goals move.
// Positive = this group of factors raised the team's expected goals.
export function explainGoals(model, row) {
  const base = predictGoals(model, row), out = {};
  for (const [g, feats] of Object.entries(GROUPS)) {
    const alt = { ...row };
    for (const f of feats) if (f in alt && !['is_home', 'neutral'].includes(f)) alt[f] = model.medians[f] ?? Number.NaN;
    if (g === 'venue') { alt.is_home = 0.5; alt.t_travel = model.medians.t_travel ?? 0; alt.o_travel = model.medians.o_travel ?? 0; }
    out[g] = Math.log(base) - Math.log(predictGoals(model, alt));
  }
  return { base, groups: out };
}

export function scoreMatrix(lh, la, rho) {
  const pois = l => { const p = [Math.exp(-l)]; for (let k = 1; k <= MAXG; k++) p.push(p[k - 1] * l / k); return p; };
  const ph = pois(lh), pa = pois(la);
  const tau = (x, y) => (x === 0 && y === 0 ? 1 - lh * la * rho : x === 0 && y === 1 ? 1 + lh * rho : x === 1 && y === 0 ? 1 + la * rho : x === 1 && y === 1 ? 1 - rho : 1);
  const M = []; let s = 0;
  for (let x = 0; x <= MAXG; x++) { M.push([]); for (let y = 0; y <= MAXG; y++) { const v = ph[x] * pa[y] * tau(x, y); M[x].push(v); s += v; } }
  for (const r of M) for (let y = 0; y <= MAXG; y++) r[y] /= s;
  return M;
}

export function summarise(M) {
  let pH = 0, pD = 0, pA = 0, over25 = 0, btts = 0;
  const top = [];
  for (let x = 0; x <= MAXG; x++) for (let y = 0; y <= MAXG; y++) {
    const p = M[x][y];
    if (x > y) pH += p; else if (x === y) pD += p; else pA += p;
    if (x + y > 2) over25 += p;
    if (x && y) btts += p;
    if (x <= 5 && y <= 5) top.push({ h: x, a: y, p });
  }
  top.sort((a, b) => b.p - a.p);
  return { pH, pD, pA, over25, btts, top: top.slice(0, 6) };
}

// Bookmaker moneylines → probabilities with the margin removed.
export function marketProbs(odds) {
  if (!odds || odds.h == null || odds.a == null || odds.d == null) return null;
  const p = [odds.h, odds.d, odds.a].map(ml => (ml > 0 ? 100 / (ml + 100) : -ml / (-ml + 100)));
  const s = p[0] + p[1] + p[2];
  return { pH: p[0] / s, pD: p[1] / s, pA: p[2] / s };
}

// ---------- in-play ----------
// Learned multipliers: minute bucket (15-min), score state (team view), red-card difference.
function rateMult(ip, minute, sd, rd) {
  const c = ip.coef, b = Math.min(Math.floor(minute / 15), 6);
  let eta = c.intercept || 0;
  if (b >= 1) eta += c[`min_${b}`] || 0;
  const s = Math.max(-2, Math.min(2, sd));
  if (s) eta += c[`score_${s}`] || 0;
  const r = Math.max(-1, Math.min(1, rd));
  if (r) eta += c[`red_${r}`] || 0;
  return Math.exp(eta);
}

// Normaliser: at 0–0 with no red cards, the minute-by-minute rates must add up to the
// pre-match expected goals over a full match (the learned effects only reshape them in time).
function normaliser(ip, end) {
  const key = `z${end}`;
  if (ip[key]) return ip[key];
  let z = 0;
  for (let t = 0; t < end; t++) z += rateMult(ip, t, 0, 0) / 90;
  return (ip[key] = z);
}

// Exact score distribution for the rest of the match, minute by minute.
// lh, la: pre-match expected goals; state: { minute, hg, ag, redH, redA }.
export function liveDistribution(ip, lh, la, state, stoppage = 6) {
  const end = Math.max(90 + stoppage, (state.minute ?? 0) + 1);
  const Z = normaliser(ip, 90 + stoppage);
  let P = new Map([[`${state.hg}|${state.ag}`, 1]]);
  const red = (state.redH || 0) - (state.redA || 0);
  let expLeft = { h: 0, a: 0 };
  for (let t = Math.max(0, state.minute ?? 0); t < end; t++) {
    const next = new Map();
    for (const [k, p] of P) {
      const [x, y] = k.split('|').map(Number);
      const rh = (lh / 90) * rateMult(ip, t, x - y, red) / Z, ra = (la / 90) * rateMult(ip, t, y - x, -red) / Z;
      const ph = 1 - Math.exp(-rh), pa = 1 - Math.exp(-ra);
      expLeft.h += p * rh; expLeft.a += p * ra;
      const add = (kk, v) => next.set(kk, (next.get(kk) || 0) + v);
      add(`${x}|${y}`, p * (1 - ph) * (1 - pa));
      if (x < MAXG) add(`${x + 1}|${y}`, p * ph * (1 - pa));
      if (y < MAXG) add(`${x}|${y + 1}`, p * (1 - ph) * pa);
      if (x < MAXG && y < MAXG) add(`${x + 1}|${y + 1}`, p * ph * pa);
    }
    P = next;
  }
  let pH = 0, pD = 0, pA = 0;
  for (const [k, p] of P) { const [x, y] = k.split('|').map(Number); if (x > y) pH += p; else if (x === y) pD += p; else pA += p; }
  return { pH, pD, pA, lhLeft: expLeft.h, laLeft: expLeft.a, dist: P };
}

export { FEATURES, GROUPS };
