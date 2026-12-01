// Web Worker: the self-updating model.
// 1. loads the trained snapshot (docs/model/*.json, produced on the trainer's PC)
// 2. replays every match played since then through the feature engine (team + player state catch up)
// 3. recalibrates against those results, and checks whether retraining is due (model health)
// 4. forecasts every pending fixture (line-ups and live state when available)
// 5. simulates the rest of the season
import { Engine } from './features.js';
import { predictGoals, explainGoals, scoreMatrix, summarise, liveDistribution } from './ml.js';
import { simulateSeason } from './model.js';
import { tiebreakData } from './rules.js';

const DAY = 864e5;
let assets = null;

async function loadAssets() {
  if (assets) return assets;
  const get = async (f, optional = false) => {
    try {
      const r = await fetch(new URL(`../../model/${f}`, import.meta.url));
      if (!r.ok) throw new Error(f);
      return await r.text();
    } catch (e) { if (optional) return null; throw e; }
  };
  const [state, model, inplay, priors, trend, report, xg] = await Promise.all([
    get('state.json'), get('model.json'), get('inplay.json'), get('priors.json', true), get('trend.json', true), get('report.json', true), get('xg.json', true)]);
  assets = { state, model: JSON.parse(model), inplay: JSON.parse(inplay), priors: JSON.parse(priors || '{}'),
    trend: JSON.parse(trend || '{}'), report: JSON.parse(report || '{}'), xg: xg ? JSON.parse(xg) : null };
  return assets;
}

function zoneProbs(pos, zones) {
  const out = {};
  for (const [from, to, key] of zones || []) {
    let p = 0;
    for (let i = from - 1; i < to && i < pos.length; i++) p += pos[i];
    out[key] = (out[key] || 0) + p;
  }
  out.title = pos[0];
  return out;
}

const rpsOf = (p, o) => { const c1 = p[0] - (o === 0), c2 = p[0] + p[1] - (o <= 1); return (c1 * c1 + c2 * c2) / 2; };

// Team news for the narrative: who usually plays, who is out, who is suspended.
function teamNews(eng, teamId, xi, confirmed) {
  const name = id => eng.players[id]?.name || '';
  const usual = eng.usualXI(teamId);
  const missing = usual.filter(id => !xi.includes(id)).map(id => ({ id, name: name(id), susp: !!eng.players[id]?.susp, pos: eng.players[id]?.pos }));
  const inForm = xi.map(id => eng.players[id]).filter(Boolean).sort((a, b) => (b.ga90 || 0) - (a.ga90 || 0)).slice(0, 3)
    .filter(p => (p.ga90 || 0) > 0.25).map(p => ({ name: p.name, ga90: p.ga90 }));
  const top = xi.map(id => eng.players[id]).filter(Boolean).sort((a, b) => (b.o + b.d) - (a.o + a.d)).slice(0, 3).map(p => p.name);
  return { confirmed, xi: xi.map(name).filter(Boolean), missing, inForm, top };
}

// Facts for the written analysis: where each club played last (any competition) and the cities involved.
function story(eng, m, p) {
  const t0 = Date.parse(m.date);
  const all = [...p.matches, ...(p.cups || []), ...(p.extras || [])];
  const prev = id => {
    let best = null;
    for (const x of all) {
      if ((x.h !== id && x.a !== id) || !(x.done || x.state === 'post')) continue;
      const t = Date.parse(x.date);
      if (t < t0 - 3600e3 && (!best || t > Date.parse(best.date))) best = x;
    }
    return best && { date: best.date, lg: best.lg, lgName: best.lgName || null, home: best.h === id, opp: best.h === id ? best.a : best.h, city: best.city || null };
  };
  const homeCity = id => Object.entries(eng.teams[id]?.homeCities || {}).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  return { venueCity: m.city || homeCity(m.h), homeCity: homeCity(m.h), awayCity: homeCity(m.a), prevH: prev(m.h), prevA: prev(m.a) };
}

function teamProfile(eng, id) {
  const t = eng.teams[id];
  if (!t) return null;
  const keys = ['gf', 'ga', 'xg', 'xga', 'sh', 'sha', 'sot', 'sota', 'pos', 'ppg5', 'ppg10', 'ppgH', 'ppgA', 'fin', 'finA', 'elo', 'att', 'def'];
  const out = Object.fromEntries(keys.map(k => [k, t[k]]));
  out.lastApp = t.apps[t.apps.length - 1] || null;
  out.gs = t.gs || null;
  return out;
}

export async function run(p) {
  const A = await loadAssets();
  const { model, inplay } = A;
  const eng = Engine.fromJSON(JSON.parse(A.state));
  if (A.xg) eng.setXg(A.xg);
  const snapshotAsOf = eng.asOf;
  const details = p.details || {};
  const rho = model.rho;

  // ---- 1. catch up: replay everything since the snapshot ----
  const since = snapshotAsOf - 2 * DAY;
  const timeline = [
    ...p.matches.filter(m => m.done && Date.parse(m.date) > since).map(m => ({ m, k: 'L' })),
    ...(p.cups || []).filter(m => (m.done || m.state === 'post') && Date.parse(m.date) > since).map(m => ({ m, k: 'C' })),
  ].sort((a, b) => Date.parse(a.m.date) - Date.parse(b.m.date));
  const replayed = [];
  for (const { m, k } of timeline) {
    if (k === 'C') { eng.appearance(m.h, m.date); eng.appearance(m.a, m.date); continue; }
    if (eng.seen[m.id] || m.hg == null) continue;
    const det = details[m.id]?.players?.length ? details[m.id] : null;
    const f = eng.features(m, det);
    replayed.push({ m, lh: predictGoals(model, f.home), la: predictGoals(model, f.away) });
    eng.update(m, det);
  }

  // ---- 2. self-correction: are we running high or low on goals since training? ----
  const tau = 40;
  const sumG = replayed.reduce((s, r) => s + r.m.hg + r.m.ag, 0), sumL = replayed.reduce((s, r) => s + r.lh + r.la, 0);
  const k = Math.min(1.15, Math.max(0.87, (sumG + tau) / (sumL + tau)));
  const recentRps = replayed.length ? replayed.reduce((s, r) => {
    const q = summarise(scoreMatrix(r.lh * k, r.la * k, rho)), o = r.m.hg > r.m.ag ? 0 : r.m.hg === r.m.ag ? 1 : 2;
    return s + rpsOf([q.pH, q.pD, q.pA], o);
  }, 0) / replayed.length : null;

  // Pre-match forecasts of finished matches: out-of-sample history from training + replayed ones.
  const prior = {};
  for (const [id, v] of Object.entries(A.priors)) prior[id] = { pH: v[0], pD: v[1], pA: v[2], lh: v[3], la: v[4] };
  for (const r of replayed) { const q = summarise(scoreMatrix(r.lh * k, r.la * k, rho)); prior[r.m.id] = { pH: q.pH, pD: q.pD, pA: q.pA, lh: r.lh * k, la: r.la * k }; }

  // ---- 3. forecasts for every pending fixture (+ other-competition fixtures of tracked clubs) ----
  const preds = {}, lambdas = new Map();
  const focus = new Set(p.focus || []);
  const pending = [...p.matches.filter(m => !m.done), ...(p.extras || [])].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const hadNext = new Set(); // a suspension only applies to the club's next match
  for (const m of pending) {
    if (!eng.teams[m.h] || !eng.teams[m.a]) continue;
    const det = details[m.id]?.players?.filter(x => x.s).length >= 18 ? details[m.id] : null;
    const f = eng.features(m, det, { servedSusp: new Set([m.h, m.a].filter(t => hadNext.has(t))) });
    hadNext.add(m.h); hadNext.add(m.a);
    const lh = predictGoals(model, f.home) * k, la = predictGoals(model, f.away) * k;
    const mdl = summarise(scoreMatrix(lh, la, rho));
    const fin = { pH: mdl.pH, pD: mdl.pD, pA: mdl.pA };
    const M = scoreMatrix(lh, la, rho), grid = summarise(M);
    // 6×6 scoreline grid (5 = five or more) and each side's goal distribution (4 = four or more).
    const g6 = Array.from({ length: 6 }, () => new Array(6).fill(0)), gH = new Array(5).fill(0), gA = new Array(5).fill(0);
    M.forEach((row, x) => row.forEach((p, y) => { g6[Math.min(x, 5)][Math.min(y, 5)] += p; gH[Math.min(x, 4)] += p; gA[Math.min(y, 4)] += p; }));
    const pr = { ...fin, lh, la, over25: grid.over25, btts: grid.btts, top: grid.top, grid: g6.map(r => r.map(v => +v.toFixed(4))), gH, gA,
      model: { pH: mdl.pH, pD: mdl.pD, pA: mdl.pA, lh, la }, lineupsConfirmed: !!det };
    if (m.state === 'in' && m.hg != null) {
      const L = liveDistribution(inplay, lh, la, { minute: m.minute ?? 0, hg: m.hg, ag: m.ag, redH: m.redH || 0, redA: m.redA || 0 });
      const st = { minute: m.minute ?? 0, redH: m.redH || 0, redA: m.redA || 0 };
      const ifH = liveDistribution(inplay, lh, la, { ...st, hg: m.hg + 1, ag: m.ag }), ifA = liveDistribution(inplay, lh, la, { ...st, hg: m.hg, ag: m.ag + 1 });
      pr.live = { pH: L.pH, pD: L.pD, pA: L.pA, lhLeft: L.lhLeft, laLeft: L.laLeft, ifH: { pH: ifH.pH, pD: ifH.pD, pA: ifH.pA }, ifA: { pH: ifA.pH, pD: ifA.pD, pA: ifA.pA } };
      lambdas.set(m.id, { lh, la, dist: [...L.dist].map(([key, v]) => [...key.split('|').map(Number), v]).sort((a, b) => b[2] - a[2]) });
    } else lambdas.set(m.id, { lh, la });
    // Explanations for tracked clubs, live games and anything in the next two weeks (keeps messages small).
    if (focus.has(m.id) || m.state === 'in' || Date.parse(m.date) - Date.now() < 14 * DAY) {
      const eh = explainGoals(model, f.home), ea = explainGoals(model, f.away);
      pr.explain = Object.fromEntries(Object.keys(eh.groups).map(g => [g, { home: eh.groups[g], away: ea.groups[g] }]));
      pr.features = { home: f.home, away: f.away };
      pr.news = { home: teamNews(eng, m.h, f.lineups.home || [], !!det), away: teamNews(eng, m.a, f.lineups.away || [], !!det) };
      pr.profile = { home: teamProfile(eng, m.h), away: teamProfile(eng, m.a) };
      pr.story = story(eng, m, p);
    }
    preds[m.id] = pr;
  }

  // ---- 4. season simulation ----
  const res = { preds, prior, replayed: replayed.length, calib: k };
  const table = p.standings?.groups?.length === 1 ? p.standings.groups[0].rows : null;
  if (table?.length) {
    const ids = new Set(table.map(r => r.id));
    let fixtures = p.matches.filter(m => !m.done && m.season === p.season && ids.has(m.h) && ids.has(m.a) && lambdas.has(m.id));
    // ESPN keeps old "postponed" entries after the match is replayed under a new id: drop any that would give a
    // club more games than the season has left (a double round-robin is 2 × (clubs − 1) games each).
    const total = 2 * (table.length - 1), gp = Object.fromEntries(table.map(r => [r.id, r.gp]));
    const left = id => fixtures.filter(f => f.h === id || f.a === id).length;
    for (const f of [...fixtures].filter(x => x.postponed).sort((a, b) => Date.parse(a.date) - Date.parse(b.date))) {
      if (gp[f.h] + left(f.h) > total || gp[f.a] + left(f.a) > total) fixtures = fixtures.filter(x => x !== f);
    }
    if (fixtures.length) {
      // Record every remaining fixture, so the roadmap can say what each result means for the tracked clubs.
      const sorted = [...fixtures].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
      const recFx = new Set(sorted.map(f => f.id));
      const sim = simulateSeason({ rho }, table.map(r => ({ id: r.id, pts: r.pts, w: r.w, gd: r.gd, gf: r.gf })), fixtures,
        { sims: p.sims || 10000, track: p.track || [], safetyRank: p.zones?.find(z => z[2] === 'relegation')?.[0], lambdas,
          record: { fixtures: [...recFx], teams: p.track || [] },
          tiebreak: String(p.lg).startsWith('bra.') ? tiebreakData(p.matches, p.season, ids) : null });
      res.scenarios = scenarios(sim.records, sorted, p.track || [], p.zones || [], table.length, Object.fromEntries(table.map(r => [r.id, r.pts])));
      res.sim = { sims: sim.sims, teams: {}, trajectories: sim.trajectories, safety: sim.safety, conditional: {}, finishAbove: sim.finishAbove };
      for (const [id, v] of Object.entries(sim.teams)) res.sim.teams[id] = { ...v, zones: zoneProbs(v.pos, p.zones) };
      for (const [id, c] of Object.entries(sim.conditional || {})) {
        res.sim.conditional[id] = { matchId: c.matchId, h: c.h, a: c.a };
        for (const r of ['W', 'D', 'L']) res.sim.conditional[id][r] = { n: c[r].n, zones: zoneProbs(c[r].pos, p.zones) };
      }
      res.fixtures = sorted.map(f => ({ id: f.id, date: f.date, h: f.h, a: f.a }));
      res.remaining = Object.fromEntries(table.map(r => [r.id, fixtures.filter(f => f.h === r.id || f.a === r.id).length]));
    }
    // Season trend: weekly points computed at training time, plus today's point.
    const hist = A.trend?.[p.lg]?.[p.season] || [];
    res.trend = hist.map(pt => ({ t: pt.t, ...Object.fromEntries((p.track || []).filter(id => pt.teams[id]).map(id => [id, pt.teams[id]])) }));
    if (res.sim) {
      const now = { t: Date.now() };
      for (const id of p.track || []) if (res.sim.teams[id]) now[id] = { ...res.sim.teams[id].zones, xPts: res.sim.teams[id].xPts };
      res.trend.push(now);
    }
  }

  // ---- 5. ratings for charts (goals per match vs an average side), and model health ----
  const L = eng.leagues[p.lg];
  if (L) res.model = { mu: Math.log(L.goals / 2), home: L.home / 2, rho, teams: Object.fromEntries(Object.values(eng.teams).filter(t => t.lg === p.lg || p.matches.some(m => m.h === t.id)).map(t => [t.id, { att: t.att, def: t.def, ha: 0 }])) };
  res.health = health(A, p, replayed.length, recentRps, k);
  res.report = A.report;
  res.trainedAt = model.trainedAt;
  return res;
}

// Roadmap for each tracked club and each target still open (stay up, top 12, top 6, title):
//  path    : every remaining fixture of the club, and the chance of the target after a win / draw / defeat
//  points  : final points → chance of the target (the points target), and current points
//  others  : rival matches that change the target most (after the club's next result, and overall)
//  joint   : the two most important rival matches together, for the club's next match (final-day combinations)
function scenarios(rec, fixtures, track, zones, nTeams, curPts) {
  if (!rec || !rec.fixtures.length) return null;
  const relFrom = zones.find(z => z[2] === 'relegation')?.[0] ?? nTeams - 3;
  const GOALS = [
    { key: 'stay', test: r => r < relFrom }, { key: 'top12', test: r => r <= 12 },
    { key: 'top6', test: r => r <= 6 }, { key: 'title', test: r => r === 1 },
  ];
  const kF = rec.fixtures.length, kT = rec.teams.length, S = rec.rank.length / Math.max(1, kT);
  const slot = new Map(rec.fixtures.map((id, k) => [id, k]));
  const fxById = new Map(fixtures.map(f => [f.id, f]));
  const out = {};
  rec.teams.forEach((club, ti) => {
    const clubFx = fixtures.filter(f => f.h === club || f.a === club);
    if (!clubFx.length) return;
    const res = (s, f) => { const o = rec.out[s * kF + slot.get(f.id)]; return f.h === club ? o : 2 - o; }; // 0 win, 1 draw, 2 loss
    const next = clubFx[0];
    const goals = [];
    for (const g of GOALS) {
      const hit = new Uint8Array(S);
      let tot = 0;
      for (let s = 0; s < S; s++) { hit[s] = g.test(rec.rank[s * kT + ti]) ? 1 : 0; tot += hit[s]; }
      const base = tot / S;
      if (base < 0.005 || base > 0.995) continue; // already decided either way
      // Match-by-match path.
      const path = clubFx.map(f => {
        const c = [[0, 0], [0, 0], [0, 0]];
        for (let s = 0; s < S; s++) { const x = c[res(s, f)]; x[0]++; x[1] += hit[s]; }
        return { id: f.id, date: f.date, h: f.h, a: f.a, home: f.h === club, r: c.map(([n, h]) => ({ p: +(n / S).toFixed(3), z: n ? +(h / n).toFixed(3) : null })) };
      });
      // Final points → chance of the target.
      const byPts = new Map();
      for (let s = 0; s < S; s++) { const v = rec.pts[s * kT + ti]; const x = byPts.get(v) || [0, 0]; x[0]++; x[1] += hit[s]; byPts.set(v, x); }
      const points = [...byPts.entries()].sort((a, b) => a[0] - b[0]).map(([pts, [n, h]]) => ({ pts, p: +(n / S).toFixed(3), z: +(h / n).toFixed(3), n }));
      const target = (lvl, up) => points.find(x => x.n >= 30 && (up ? x.z >= lvl : x.z > 1 - lvl))?.pts ?? null;
      // Rival matches: overall effect, and effect after the club's next result.
      const others = [];
      for (const f of fixtures) {
        if (f.h === club || f.a === club) continue;
        const k = slot.get(f.id);
        const cu = [[0, 0], [0, 0], [0, 0]], cc = Array.from({ length: 3 }, () => [[0, 0], [0, 0], [0, 0]]);
        for (let s = 0; s < S; s++) { const o = rec.out[s * kF + k]; cu[o][0]++; cu[o][1] += hit[s]; const x = cc[res(s, next)][o]; x[0]++; x[1] += hit[s]; }
        let infl = 0;
        const all = cu.map(([n, h]) => { const z = n ? h / n : base; infl += (n / S) * Math.abs(z - base); return n ? +z.toFixed(3) : null; });
        const by = cc.map(row => row.map(([n, h]) => (n ? +(h / n).toFixed(3) : null)));
        if (infl >= 0.008) others.push({ id: f.id, date: f.date, h: f.h, a: f.a, all, by, infl: +infl.toFixed(3) });
      }
      others.sort((a, b) => b.infl - a.infl);
      const top = others.slice(0, 5);
      let joint = null;
      if (top.length >= 2) {
        const k1 = slot.get(top[0].id), k2 = slot.get(top[1].id);
        const c = Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => [0, 0])));
        for (let s = 0; s < S; s++) { const x = c[res(s, next)][rec.out[s * kF + k1]][rec.out[s * kF + k2]]; x[0]++; x[1] += hit[s]; }
        joint = c.map(a => a.map(b => b.map(([n, h]) => ({ n, z: n ? +(h / n).toFixed(3) : null }))));
      }
      goals.push({ key: g.key, p: +base.toFixed(4), path, points, now: curPts?.[club] ?? null, likely: target(0.5, true), safe: target(0.95, true), others: top, joint });
    }
    out[club] = { next: next.id, left: clubFx.length, goals };
  });
  return out;
}

// When should the model be retrained? Reasons, in order of importance.
function health(A, p, nReplayed, recentRps, k) {
  const trained = Date.parse(A.model.trainedAt), ageDays = (Date.now() - trained) / DAY;
  const reasons = [];
  const trainedSeason = new Date(trained).getUTCFullYear();
  if (p.season && p.season > trainedSeason && p.matches.some(m => m.done && m.season === p.season)) reasons.push({ level: 2, key: 'newSeason' });
  if (ageDays > 180) reasons.push({ level: 2, key: 'old', days: Math.round(ageDays) });
  else if (ageDays > 120) reasons.push({ level: 1, key: 'old', days: Math.round(ageDays) });
  const tested = A.report?.folds?.at(-1)?.brasileirao?.rps;
  if (recentRps != null && nReplayed >= 40 && tested && recentRps > tested + 0.012) reasons.push({ level: 1, key: 'drift', recent: recentRps, tested });
  if (Math.abs(k - 1) > 0.1) reasons.push({ level: 1, key: 'calibration', k });
  if (nReplayed > 250) reasons.push({ level: 1, key: 'catchup', n: nReplayed });
  const level = reasons.reduce((m, r) => Math.max(m, r.level), 0);
  return { level, reasons, ageDays: Math.round(ageDays), replayed: nReplayed, recentRps, tested, calib: k };
}

if (typeof self !== 'undefined' && typeof window === 'undefined') self.onmessage = async e => {
  const { id, payload } = e.data;
  try { self.postMessage({ id, ok: true, result: await run(payload) }); }
  catch (err) { self.postMessage({ id, ok: false, error: String(err?.stack || err) }); }
};
