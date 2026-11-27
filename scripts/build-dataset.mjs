// Step 2 of training (your PC):  node scripts/build-dataset.mjs
// Replays every cached match in date order through the same feature engine the website uses,
// writing training tables to data/ and the engine snapshot the website starts from to docs/model/.
// Final step (after train.py):  node scripts/build-dataset.mjs --trend
// replays again with the trained model and records, week by week, what the season forecast
// would have been at that time (docs/model/trend.json).
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Engine, FEATURES, toVector } from '../docs/assets/js/features.js';
import { TRAIN_LEAGUES, CUPS } from './collect.mjs';
import { predictGoals } from '../docs/assets/js/ml.js';
import { simulateSeason } from '../docs/assets/js/model.js';
import { LEAGUES } from '../docs/assets/js/api.js';

const TREND = process.argv.includes('--trend');
const TREND_LEAGUES = ['bra.1', 'bra.2'];
const DAY = 864e5;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'data', 'raw');
const SITE_LEAGUES = new Set([...Object.keys(TRAIN_LEAGUES)]);

const ml2p = ml => (ml == null ? null : ml > 0 ? 100 / (ml + 100) : -ml / (-ml + 100));
function oddsProbs(o) {
  if (!o || o.h == null || o.a == null || o.d == null) return null;
  const p = [ml2p(o.h), ml2p(o.d), ml2p(o.a)], s = p[0] + p[1] + p[2];
  return p.map(v => v / s); // remove the bookmaker margin
}

async function main() {
  const files = await readdir(join(RAW, 'scoreboard'));
  const league = [], cups = [];
  for (const f of files) {
    const d = JSON.parse(await readFile(join(RAW, 'scoreboard', f), 'utf8'));
    for (const e of d.events) (SITE_LEAGUES.has(d.lg) && TRAIN_LEAGUES[d.lg] != null ? league : cups).push({ ...e, lg: d.lg });
  }
  const sumFiles = new Set(await readdir(join(RAW, 'summary')));
  const shotFiles = new Set(await readdir(join(RAW, 'shots')).catch(() => []));
  const detailOf = async id => {
    if (!sumFiles.has(`${id}.json`)) return null;
    const d = JSON.parse(await readFile(join(RAW, 'summary', `${id}.json`), 'utf8'));
    if (shotFiles.has(`${id}.json`)) d.shots = JSON.parse(await readFile(join(RAW, 'shots', `${id}.json`), 'utf8')).shots;
    return d;
  };

  // One timeline: league matches (features + learning) and cup matches (rest/congestion only).
  const seen = new Set();
  const timeline = [...league.map(e => ({ e, kind: 'L' })), ...cups.map(e => ({ e, kind: 'C' }))]
    .filter(x => { if (seen.has(x.e.id)) return false; seen.add(x.e.id); return true; })
    .sort((p, q) => Date.parse(p.e.date) - Date.parse(q.e.date));

  const eng = new Engine();
  try { eng.setXg(JSON.parse(await readFile(join(ROOT, 'docs', 'model', 'xg.json'), 'utf8'))); } catch { console.warn('No xG model yet: using the shots-based estimate.'); }
  const head = ['id', 'date', 'lg', 'season', 'team', 'opp', 'goals', 'opp_goals', 'has_detail', 'p_home', 'p_draw', 'p_away', ...FEATURES];
  const rows = [head.join(',')];
  const inplay = ['id,lg,team,is_home,minute,goals,score_diff,red_diff,base_lambda'];
  let nL = 0, nD = 0;
  const model = TREND ? JSON.parse(await readFile(join(ROOT, 'docs', 'model', 'model.json'), 'utf8')) : null;
  const trend = {}, nextWeek = {};
  const Y = new Date().getUTCFullYear();
  // Week-by-week season forecast for the current Série A / Série B seasons.
  const weekly = at => {
    for (const lg of TREND_LEAGUES) {
      const season = league.find(x => x.lg === lg && x.season === Y)?.season;
      if (season == null) continue;
      const fx = league.filter(x => x.lg === lg && x.season === season);
      const start = Math.min(...fx.map(x => Date.parse(x.date)));
      if (nextWeek[lg] == null) nextWeek[lg] = start + 14 * DAY;
      while (nextWeek[lg] <= at && nextWeek[lg] < Date.now()) {
        const t = nextWeek[lg];
        nextWeek[lg] += 7 * DAY;
        const tab = eng.league(lg).tables[season] || {};
        const rows = Object.entries(tab).map(([id, r]) => ({ id, pts: r.pts, w: 0, gd: r.gd, gf: r.gf }));
        const rest = fx.filter(x => Date.parse(x.date) >= t);
        if (rows.length < 10 || !rest.length) continue;
        const lambdas = new Map();
        for (const x of rest) { const f = eng.features(x, null); lambdas.set(x.id, { lh: predictGoals(model, f.home), la: predictGoals(model, f.away) }); }
        const zones = LEAGUES.find(l => l.id === lg)?.zones || [];
        const sim = simulateSeason({ rho: model.rho }, rows, rest, { sims: 1000, seed: 11, lambdas });
        const teams = {};
        for (const [id, v] of Object.entries(sim.teams)) {
          const z = {};
          for (const [a, b, key] of zones) z[key] = (z[key] || 0) + v.pos.slice(a - 1, b).reduce((s, q) => s + q, 0);
          teams[id] = { ...Object.fromEntries(Object.entries(z).map(([k2, v2]) => [k2, +v2.toFixed(3)])), xPts: +v.xPts.toFixed(1) };
        }
        ((trend[lg] ||= {})[season] ||= []).push({ t, teams });
      }
    }
  };
  for (const { e, kind } of timeline) {
    if (TREND) weekly(Date.parse(e.date));
    if (kind === 'C') { if (e.state === 'post' || e.done) { eng.appearance(e.h, e.date); eng.appearance(e.a, e.date); } continue; }
    if (!e.done || e.hg == null || e.ag == null) continue;
    const det = await detailOf(e.id);
    const f = eng.features(e, det);
    const op = oddsProbs(det?.odds);
    const meta = (team, opp, g, og) => [e.id, e.date, e.lg, e.season ?? '', team, opp, g, og, det ? 1 : 0, op?.[0] ?? '', op?.[1] ?? '', op?.[2] ?? ''];
    const fmt = v => (v == null || Number.isNaN(v) ? '' : Number.isInteger(v) ? v : +v.toFixed(5));
    rows.push([...meta(e.h, e.a, e.hg, e.ag), ...toVector(f.home).map(fmt)].join(','));
    rows.push([...meta(e.a, e.h, e.ag, e.hg), ...toVector(f.away).map(fmt)].join(','));
    if (det) { nD++; inplayRows(det, e, f, inplay); }
    eng.update(e, det);
    nL++;
  }
  if (TREND) {
    await writeFile(join(ROOT, 'docs', 'model', 'trend.json'), JSON.stringify(trend));
    console.log('Trend weeks:', Object.entries(trend).map(([lg, s]) => `${lg} ${Object.values(s)[0]?.length || 0}`).join(', '));
    return;
  }
  await mkdir(join(ROOT, 'data'), { recursive: true });
  await writeFile(join(ROOT, 'data', 'dataset.csv'), rows.join('\n'));
  await writeFile(join(ROOT, 'data', 'inplay.csv'), inplay.join('\n'));
  eng.prune();
  await mkdir(join(ROOT, 'docs', 'model'), { recursive: true });
  await writeFile(join(ROOT, 'docs', 'model', 'state.json'), JSON.stringify(eng.toJSON()));
  console.log(`League matches: ${nL} (with line-ups/events: ${nD}). Rows: ${rows.length - 1}. Snapshot as of ${new Date(eng.asOf).toISOString()}`);
  console.log('Next: python scripts/train.py');
}

// 5-minute slices of each detailed match: who scored, with what score and red-card state.
function inplayRows(det, e, f, out) {
  const end = Math.max(90, det.end || 90);
  for (const [team, opp, row] of [[e.h, e.a, f.home], [e.a, e.h, f.away]]) {
    const base = row.rating_lambda;
    for (let t0 = 0; t0 < end; t0 += 5) {
      const t1 = Math.min(end, t0 + 5);
      const before = ev => ev.min != null && ev.min <= t0;
      const goals = det.events.filter(ev => ev.k === 'goal' && ev.min != null && ev.min > t0 && ev.min <= t1 && ev.team === team).length;
      const gf = det.events.filter(ev => ev.k === 'goal' && before(ev) && ev.team === team).length;
      const ga = det.events.filter(ev => ev.k === 'goal' && before(ev) && ev.team === opp).length;
      const rf = det.events.filter(ev => ev.k === 'red' && before(ev) && ev.team === team).length;
      const ra = det.events.filter(ev => ev.k === 'red' && before(ev) && ev.team === opp).length;
      out.push([e.id, e.lg, team, team === e.h ? 1 : 0, t0, goals, gf - ga, rf - ra, base.toFixed(4)].join(','));
    }
  }
}

main().catch(e => { console.error(e); process.exit(1); });
