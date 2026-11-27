// Feature engine — the single source of truth for every model input.
// Used by scripts/build-dataset.mjs on your PC (to create training data) and in the browser (live),
// so training and live predictions can never disagree about how a feature is computed.
//
// It walks matches in date order: before each match it reports what was knowable at kick-off
// (features), then learns from the result (update). Its full state serialises to JSON, so the
// site ships a snapshot and the browser only replays what happened since.

import { cityKm } from './geo.js';
import { shotXg } from './shots.js';

const DAY = 864e5;
const HL = { team: 8, form: 5, player: 6, league: 200 };       // half-lives in matches
const alpha = h => 1 - Math.pow(0.5, 1 / h);
const ew = (old, x, h) => (old == null || isNaN(old) ? x : old + alpha(h) * (x - old));
const XG_SOT = 0.28, XG_OFF = 0.045;                             // goals per shot on / off target (league-typical)
const NaN_ = Number.NaN;

// ---------- small helpers ----------
const mean = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN_);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const psi = e => 3 * Math.log10(1 + Math.abs(e)) * Math.sign(e);   // pi-ratings diminishing error

function newTeam(id, lg) {
  return {
    id, lg, elo: null, piH: 0, piA: 0, att: 0, def: 0,
    gf: null, ga: null, sh: null, sha: null, sot: null, sota: null, xg: null, xga: null, cor: null, cora: null, pos: null,
    fin: null, finA: null, ppg5: null, ppg10: null, ppgH: null, ppgA: null,
    apps: [], homeCities: {}, nLg: 0, lastLg: null, xi: [], gk: null,
  };
}
function newPlayer(id, team, name, pos) {
  return { id, team, name, pos, o: 0, d: 0, min: null, ga90: null, sh90: null, xg90: null, apps: [], yc: 0, ycSeason: null, susp: 0, starts: 0 };
}

export const FEATURES = [
  'is_home', 'neutral',
  't_elo', 'o_elo', 'elo_diff', 'pi_gd', 't_att', 'o_def', 'rating_lambda',
  't_gf', 't_ga', 'o_gf', 'o_ga', 't_xg', 't_xga', 'o_xg', 'o_xga', 't_sot', 'o_sota', 't_sh', 'o_sha', 't_cor', 'o_cora', 't_pos',
  't_fin', 'o_fin_a', 't_ppg5', 't_ppg10', 'o_ppg5', 'o_ppg10', 't_ppg_venue', 'o_ppg_venue',
  't_rest', 'o_rest', 't_g14', 'o_g14', 't_g30', 'o_g30', 't_travel', 'o_travel',
  't_rank', 'o_rank', 't_gap_rel', 'o_gap_rel', 't_gap_top', 'o_gap_top', 'progress', 't_new', 'o_new',
  'h2h_gd', 'h2h_n', 'lg_goals', 'lg_home',
  't_xi_off', 'o_xi_def', 't_xi_vs_usual', 'o_xi_vs_usual', 't_missing', 'o_missing', 't_xi_changes', 'o_xi_changes',
  't_xi_ga90', 'o_xi_ga90', 't_xi_sh90', 't_gk_change', 'o_gk_change', 't_fatigue', 'o_fatigue', 't_susp', 'o_susp',
  't_xi_xg90', 'o_xi_xg90', 't_xg_real', 'o_xga_real',
];

// Feature groups, used to explain predictions ("what moved the forecast").
export const GROUPS = {
  strength: ['t_elo', 'o_elo', 'elo_diff', 'pi_gd', 't_att', 'o_def', 'rating_lambda', 'lg_goals', 'lg_home'],
  chances: ['t_gf', 't_ga', 'o_gf', 'o_ga', 't_xg', 't_xga', 'o_xg', 'o_xga', 't_sot', 'o_sota', 't_sh', 'o_sha', 't_cor', 'o_cora', 't_pos', 't_fin', 'o_fin_a', 't_xg_real', 'o_xga_real'],
  form: ['t_ppg5', 't_ppg10', 'o_ppg5', 'o_ppg10', 't_ppg_venue', 'o_ppg_venue', 'h2h_gd', 'h2h_n'],
  venue: ['is_home', 'neutral', 't_travel', 'o_travel'],
  schedule: ['t_rest', 'o_rest', 't_g14', 'o_g14', 't_g30', 'o_g30', 't_fatigue', 'o_fatigue'],
  stakes: ['t_rank', 'o_rank', 't_gap_rel', 'o_gap_rel', 't_gap_top', 'o_gap_top', 'progress', 't_new', 'o_new'],
  lineup: ['t_xi_off', 'o_xi_def', 't_xi_vs_usual', 'o_xi_vs_usual', 't_missing', 'o_missing', 't_xi_changes', 'o_xi_changes',
    't_xi_ga90', 'o_xi_ga90', 't_xi_sh90', 't_gk_change', 'o_gk_change', 't_susp', 'o_susp', 't_xi_xg90', 'o_xi_xg90'],
};

export class Engine {
  constructor() {
    this.teams = {}; this.players = {}; this.leagues = {}; this.h2h = {}; this.asOf = 0; this.seen = {};
  }
  static fromJSON(o) { return Object.assign(new Engine(), o); }
  toJSON() { return { teams: this.teams, players: this.players, leagues: this.leagues, h2h: this.h2h, asOf: this.asOf, seen: this.seen }; }
  // Shot-quality model (docs/model/xg.json); set by the caller, not part of the saved state.
  setXg(model) { Object.defineProperty(this, 'xgModel', { value: model, enumerable: false, writable: true }); }
  // Real expected goals of one match from its parsed shots: { [teamId]: xG } or null.
  matchXg(detail) {
    if (!this.xgModel || !detail?.shots?.length) return null;
    const out = {};
    for (const s of detail.shots) if (s.teamId) out[s.teamId] = (out[s.teamId] || 0) + shotXg(this.xgModel, s);
    return out;
  }

  team(id, lg) {
    let t = this.teams[id];
    if (!t) t = this.teams[id] = newTeam(id, lg);
    return t;
  }
  league(lg) {
    return this.leagues[lg] || (this.leagues[lg] = { goals: 2.6, home: 0.35, elos: {}, tables: {}, n: 0 });
  }

  // Any competition: remember appearance dates (rest days, congestion).
  appearance(teamId, date) {
    const t = this.teams[teamId];
    if (!t) return;
    const ts = Date.parse(date);
    if (t.apps.includes(ts)) return;
    t.apps.push(ts); t.apps.sort((a, b) => a - b);
    if (t.apps.length > 12) t.apps.shift();
  }

  // Elo is kept per league; a club entering a new league starts near that league's lower end.
  eloOf(t, lg) {
    const L = this.league(lg);
    if (t.elo == null || t.lastLg !== lg) {
      const vals = Object.values(L.elos);
      const base = vals.length ? mean(vals) : 1500;
      const promoted = t.lastLg && t.lastLg !== lg;
      t.elo = promoted ? base - 90 : vals.length ? base - 40 : 1500;
      if (promoted) { t.att -= 0.12; t.def -= 0.12; }
      t.lastLg = lg; t.nLg = 0;
    }
    return t.elo;
  }

  tableRow(lg, season, id) {
    const L = this.league(lg), T = (L.tables[season] ||= {});
    return T[id] || (T[id] = { pts: 0, gp: 0, gd: 0, gf: 0 });
  }
  standing(lg, season, id) {
    const T = this.league(lg).tables[season] || {};
    const rows = Object.entries(T).map(([k, v]) => ({ id: k, ...v })).sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf);
    const n = Math.max(rows.length, 1), i = rows.findIndex(r => r.id === id);
    if (i < 0 || rows.length < 6) return { rank: NaN_, gapRel: NaN_, gapTop: NaN_, n };
    const relLine = rows[Math.max(0, n - 4)]?.pts ?? 0, top = rows[Math.min(5, n - 1)]?.pts ?? 0, me = rows[i].pts;
    return { rank: (i + 1) / n, gapRel: me - relLine, gapTop: top - me, n };
  }

  // Predicted starting XI when the real one is not known yet: most-used fit players, one goalkeeper.
  predictedXI(teamId, ignoreSusp = false) {
    const ps = Object.values(this.players).filter(p => p.team === teamId && (ignoreSusp || !p.susp) && (p.min || 0) > 5);
    ps.sort((a, b) => (b.min || 0) - (a.min || 0));
    const gk = ps.find(p => p.pos === 'G');
    const out = ps.filter(p => p.pos !== 'G').slice(0, 10);
    return (gk ? [gk, ...out] : ps.slice(0, 11)).map(p => p.id);
  }
  usualXI(teamId) {
    const ps = Object.values(this.players).filter(p => p.team === teamId && (p.min || 0) > 5);
    ps.sort((a, b) => (b.min || 0) - (a.min || 0));
    return ps.slice(0, 11).map(p => p.id);
  }

  lineupFeatures(teamId, xi, date) {
    if (!xi || xi.length < 9) return null;
    const P = id => this.players[id];
    const known = xi.map(P).filter(Boolean);
    if (known.length < 7) return null;
    const usual = this.usualXI(teamId);
    const val = p => (p ? p.o + p.d : 0);
    const usualMinTot = usual.reduce((s, id) => s + (P(id)?.min || 0), 0) || 1;
    const missingShare = usual.filter(id => !xi.includes(id)).reduce((s, id) => s + (P(id)?.min || 0), 0) / usualMinTot;
    const t = this.teams[teamId];
    const ts = Date.parse(date);
    const fatigue = mean(known.map(p => p.apps.filter(a => ts - a < 8 * DAY && a < ts).length));
    return {
      off: mean(xi.map(id => P(id)?.o ?? 0)), def: mean(xi.map(id => P(id)?.d ?? 0)),
      vsUsual: mean(xi.map(id => val(P(id)))) - mean(usual.map(id => val(P(id)))),
      missing: missingShare,
      changes: t?.xi?.length ? xi.filter(id => !t.xi.includes(id)).length : NaN_,
      ga90: mean(known.map(p => p.ga90 ?? 0)), sh90: mean(known.map(p => p.sh90 ?? 0)), xg90: mean(known.map(p => p.xg90 ?? 0)),
      gkChange: t?.gk && xi.length ? (xi.includes(t.gk) ? 0 : 1) : NaN_,
      fatigue, susp: usual.filter(id => P(id)?.susp).length,
    };
  }

  // ---- features for one match, from both clubs' perspective ----
  // m: { id, lg, date, h, a, season, neutral, city }, detail (optional): compact summary with players
  // opts.servedSusp: clubs whose current suspensions will already be served by this fixture.
  features(m, detail = null, opts = {}) {
    const L = this.league(m.lg);
    const H = this.team(m.h, m.lg), A = this.team(m.a, m.lg);
    const eH = this.eloOf(H, m.lg), eA = this.eloOf(A, m.lg);
    const ts = Date.parse(m.date);
    const sH = this.standing(m.lg, m.season, m.h), sA = this.standing(m.lg, m.season, m.a);
    const gpAll = Object.values(L.tables[m.season] || {}).map(r => r.gp);
    const progress = gpAll.length ? clamp(mean(gpAll) / Math.max(2 * (gpAll.length - 1), 1), 0, 1) : 0;
    const homeCity = t => Object.entries(t.homeCities).sort((a, b) => b[1] - a[1])[0]?.[0];
    const venueCity = m.city || homeCity(H);
    const travel = t => (m.neutral || t === H ? (m.neutral ? cityKm(homeCity(t), venueCity) : 0) : cityKm(homeCity(t), venueCity));
    const rest = t => { const prev = t.apps.filter(a => a < ts - 3600e3); return prev.length ? clamp((ts - prev[prev.length - 1]) / DAY, 0, 21) : NaN_; };
    const games = (t, d) => t.apps.filter(a => a < ts - 3600e3 && ts - a <= d * DAY).length;
    const hk = [m.h, m.a].sort().join('|'), hh = this.h2h[hk] || [];
    const h2hFor = id => (hh.length ? mean(hh.map(r => (r.h === id ? r.gd : -r.gd))) : NaN_);
    const xiOf = side => {
      const pl = detail?.players?.filter(p => p.t === side && p.s).map(p => p.id);
      return pl && pl.length >= 9 ? pl : this.predictedXI(side, !!opts.servedSusp?.has(side));
    };
    const luH = this.lineupFeatures(m.h, xiOf(m.h), m.date), luA = this.lineupFeatures(m.a, xiOf(m.a), m.date);
    const lam = (t, o, home) => Math.exp(Math.log(L.goals / 2) + t.att - o.def + (home && !m.neutral ? L.home / 2 : 0));
    const row = (T, O, eT, eO, sT, sO, luT, luO, home) => {
      const pi = home ? (T.piH - O.piA) : (T.piA - O.piH);
      return {
        is_home: home && !m.neutral ? 1 : 0, neutral: m.neutral ? 1 : 0,
        t_elo: eT - 1500, o_elo: eO - 1500, elo_diff: eT - eO + (home && !m.neutral ? 60 : m.neutral ? 0 : -60), pi_gd: pi,
        t_att: T.att, o_def: O.def, rating_lambda: lam(T, O, home),
        t_gf: T.gf ?? NaN_, t_ga: T.ga ?? NaN_, o_gf: O.gf ?? NaN_, o_ga: O.ga ?? NaN_,
        t_xg: T.xg ?? NaN_, t_xga: T.xga ?? NaN_, o_xg: O.xg ?? NaN_, o_xga: O.xga ?? NaN_,
        t_sot: T.sot ?? NaN_, o_sota: O.sota ?? NaN_, t_sh: T.sh ?? NaN_, o_sha: O.sha ?? NaN_, t_cor: T.cor ?? NaN_, o_cora: O.cora ?? NaN_, t_pos: T.pos ?? NaN_,
        t_fin: T.fin ?? NaN_, o_fin_a: O.finA ?? NaN_,
        t_ppg5: T.ppg5 ?? NaN_, t_ppg10: T.ppg10 ?? NaN_, o_ppg5: O.ppg5 ?? NaN_, o_ppg10: O.ppg10 ?? NaN_,
        t_ppg_venue: (home ? T.ppgH : T.ppgA) ?? NaN_, o_ppg_venue: (home ? O.ppgA : O.ppgH) ?? NaN_,
        t_rest: rest(T), o_rest: rest(O), t_g14: games(T, 14), o_g14: games(O, 14), t_g30: games(T, 30), o_g30: games(O, 30),
        t_travel: travel(T), o_travel: travel(O),
        t_rank: sT.rank, o_rank: sO.rank, t_gap_rel: sT.gapRel, o_gap_rel: sO.gapRel, t_gap_top: sT.gapTop, o_gap_top: sO.gapTop, progress,
        t_new: T.nLg < 8 ? 1 : 0, o_new: O.nLg < 8 ? 1 : 0,
        h2h_gd: h2hFor(T.id), h2h_n: hh.length, lg_goals: L.goals, lg_home: L.home,
        t_xi_off: luT?.off ?? NaN_, o_xi_def: luO?.def ?? NaN_, t_xi_vs_usual: luT?.vsUsual ?? NaN_, o_xi_vs_usual: luO?.vsUsual ?? NaN_,
        t_missing: luT?.missing ?? NaN_, o_missing: luO?.missing ?? NaN_, t_xi_changes: luT?.changes ?? NaN_, o_xi_changes: luO?.changes ?? NaN_,
        t_xi_ga90: luT?.ga90 ?? NaN_, o_xi_ga90: luO?.ga90 ?? NaN_, t_xi_sh90: luT?.sh90 ?? NaN_,
        t_gk_change: luT?.gkChange ?? NaN_, o_gk_change: luO?.gkChange ?? NaN_, t_fatigue: luT?.fatigue ?? NaN_, o_fatigue: luO?.fatigue ?? NaN_,
        t_susp: luT?.susp ?? NaN_, o_susp: luO?.susp ?? NaN_,
        t_xi_xg90: luT?.xg90 ?? NaN_, o_xi_xg90: luO?.xg90 ?? NaN_, t_xg_real: T.xgR ?? NaN_, o_xga_real: O.xgaR ?? NaN_,
      };
    };
    return {
      home: row(H, A, eH, eA, sH, sA, luH, luA, true),
      away: row(A, H, eA, eH, sA, sH, luA, luH, false),
      lineups: { home: luH ? xiOf(m.h) : null, away: luA ? xiOf(m.a) : null, confirmed: !!detail?.players?.length },
    };
  }

  // ---- learn from a finished league match ----
  update(m, detail = null) {
    if (this.seen[m.id]) return;
    this.seen[m.id] = Date.parse(m.date);
    const L = this.league(m.lg);
    const H = this.team(m.h, m.lg), A = this.team(m.a, m.lg);
    const eH = this.eloOf(H, m.lg), eA = this.eloOf(A, m.lg);
    const hg = m.hg, ag = m.ag, gd = hg - ag;
    const ts = Date.parse(m.date);
    this.asOf = Math.max(this.asOf, ts);
    // Elo with goal-difference multiplier.
    const exp = 1 / (1 + Math.pow(10, -((eH - eA + (m.neutral ? 0 : 60)) / 400)));
    const res = gd > 0 ? 1 : gd === 0 ? 0.5 : 0;
    const k = 22 * (gd === 0 ? 1 : Math.log(Math.abs(gd) + 1) + 1);
    H.elo = eH + k * (res - exp); A.elo = eA - k * (res - exp);
    L.elos[m.h] = H.elo; L.elos[m.a] = A.elo;
    // Pi-ratings (Constantinou & Fenton): separate home/away ratings, learning from goal-difference error.
    const predGd = H.piH - A.piA, err = gd - predGd, e = psi(err) * 0.035, g = 0.7;
    H.piH += e; H.piA += e * g; A.piA -= e; A.piH -= e * g;
    // Online Poisson attack/defence (a recursive Dixon–Coles).
    const lh = Math.exp(Math.log(L.goals / 2) + H.att - A.def + (m.neutral ? 0 : L.home / 2));
    const la = Math.exp(Math.log(L.goals / 2) + A.att - H.def - (m.neutral ? 0 : L.home / 2));
    const lr = 0.05;
    H.att += lr * (hg - lh); A.def -= lr * (hg - lh); A.att += lr * (ag - la); H.def -= lr * (ag - la);
    for (const t of [H, A]) { t.att *= 0.999; t.def *= 0.999; }
    // League environment.
    L.goals = ew(L.goals, hg + ag, HL.league); L.home = ew(L.home, hg - ag, HL.league); L.n++;
    // Team chance-creation profile (shots, shots on target, a simple expected-goals proxy).
    const st = m.ts || {}, sh_ = st[m.h] || {}, sa_ = st[m.a] || {};
    // Real shot-quality xG when play-by-play is available, else a shots / shots-on-target estimate.
    const real = this.matchXg(detail);
    const xg = (s, id) => (real && real[id] != null ? real[id] : s.shotsOnTarget != null && s.totalShots != null ? XG_SOT * s.shotsOnTarget + XG_OFF * Math.max(0, s.totalShots - s.shotsOnTarget) : NaN_);
    const side = (T, f, a, gf, ga, home, id, oid) => {
      T.gf = ew(T.gf, gf, HL.team); T.ga = ew(T.ga, ga, HL.team);
      const xf = xg(f, id), xa = xg(a, oid);
      if (!isNaN(xf)) { T.xg = ew(T.xg, xf, HL.team); T.fin = ew(T.fin, gf - xf, HL.team * 2); }
      if (!isNaN(xa)) { T.xga = ew(T.xga, xa, HL.team); T.finA = ew(T.finA, ga - xa, HL.team * 2); }
      if (real) { T.xgR = ew(T.xgR, real[id] || 0, HL.team); T.xgaR = ew(T.xgaR, real[oid] || 0, HL.team); }
      if (f.totalShots != null) T.sh = ew(T.sh, f.totalShots, HL.team);
      if (a.totalShots != null) T.sha = ew(T.sha, a.totalShots, HL.team);
      if (f.shotsOnTarget != null) T.sot = ew(T.sot, f.shotsOnTarget, HL.team);
      if (a.shotsOnTarget != null) T.sota = ew(T.sota, a.shotsOnTarget, HL.team);
      if (f.wonCorners != null) T.cor = ew(T.cor, f.wonCorners, HL.team);
      if (a.wonCorners != null) T.cora = ew(T.cora, a.wonCorners, HL.team);
      if (f.possessionPct != null) T.pos = ew(T.pos, f.possessionPct, HL.team);
      const pts = gf > ga ? 3 : gf === ga ? 1 : 0;
      T.ppg5 = ew(T.ppg5, pts, HL.form); T.ppg10 = ew(T.ppg10, pts, HL.form * 2);
      if (home) T.ppgH = ew(T.ppgH, pts, HL.form); else T.ppgA = ew(T.ppgA, pts, HL.form);
      T.nLg++;
    };
    side(H, sh_, sa_, hg, ag, true, m.h, m.a); side(A, sa_, sh_, ag, hg, false, m.a, m.h);
    if (m.city && !m.neutral) H.homeCities[m.city] = (H.homeCities[m.city] || 0) + 1;
    // League table for stakes.
    if (m.season != null) {
      const rh = this.tableRow(m.lg, m.season, m.h), ra = this.tableRow(m.lg, m.season, m.a);
      rh.gp++; ra.gp++; rh.gd += gd; ra.gd -= gd; rh.gf += hg; ra.gf += ag;
      if (gd > 0) rh.pts += 3; else if (gd < 0) ra.pts += 3; else { rh.pts++; ra.pts++; }
      // Keep only the last two seasons' tables.
      const seasons = Object.keys(L.tables).map(Number).sort((a, b) => b - a);
      for (const s of seasons.slice(2)) delete L.tables[s];
    }
    // Head to head (last 5 meetings).
    const hk = [m.h, m.a].sort().join('|');
    (this.h2h[hk] ||= []).push({ h: m.h, gd });
    if (this.h2h[hk].length > 5) this.h2h[hk].shift();
    this.appearance(m.h, m.date); this.appearance(m.a, m.date);
    if (detail?.players?.length) this.updatePlayers(m, detail, lh, la);
    if (detail?.events) this.updateGameState(m, detail);
  }

  // Season game-state record from minute-level events (for the written analysis, not a model input):
  // goals by 15-minute period, results after scoring / conceding first, leads lost, comebacks, clean sheets.
  updateGameState(m, d) {
    const season = m.season ?? new Date(m.date).getUTCFullYear();
    const goals = d.events.filter(e => e.k === 'goal' && e.min != null && e.team).sort((a, b) => a.min - b.min);
    for (const [side, opp] of [[m.h, m.a], [m.a, m.h]]) {
      const T = this.teams[side];
      if (!T) continue;
      if (!T.gs || T.gs.season !== season) T.gs = { season, n: 0, gf: [0, 0, 0, 0, 0, 0], ga: [0, 0, 0, 0, 0, 0], cs: 0, fts: 0, sf: [0, 0, 0], cf: [0, 0, 0], leadLost: 0, comeback: 0 };
      const g = T.gs, mine = side === m.h ? m.hg : m.ag, theirs = side === m.h ? m.ag : m.hg;
      g.n++;
      if (!theirs) g.cs++;
      if (!mine) g.fts++;
      let led = false, trailed = false, diff = 0;
      for (const e of goals) {
        const b = Math.min(5, Math.floor(Math.min(e.min, 90) / 15));
        if (e.team === side) { g.gf[b]++; diff++; } else if (e.team === opp) { g.ga[b]++; diff--; }
        if (diff > 0) led = true;
        if (diff < 0) trailed = true;
      }
      const res = mine > theirs ? 0 : mine === theirs ? 1 : 2;        // index: win / draw / loss
      if (goals.length) (goals[0].team === side ? g.sf : g.cf)[res]++;
      if (led && res !== 0) g.leadLost++;
      if (trailed && res !== 2) g.comeback++;
    }
  }

  // ---- player ratings: on-pitch goal contribution per stint (regularised plus-minus) ----
  updatePlayers(m, d, lh, la) {
    const ts = Date.parse(m.date), end = d.end || 90;
    // Player xG this match, matched by name from the play-by-play.
    let xgBy = null;
    if (this.xgModel && d.shots?.length) { xgBy = {}; for (const s of d.shots) if (s.player) xgBy[s.player] = (xgBy[s.player] || 0) + shotXg(this.xgModel, s); }
    const season = m.season ?? new Date(m.date).getUTCFullYear();
    for (const p of d.players) {
      let P = this.players[p.id];
      if (!P) P = this.players[p.id] = newPlayer(p.id, p.t, p.n, p.pos);
      P.team = p.t; P.name = p.n || P.name; P.pos = p.pos || P.pos;
      const mins = p.on != null && p.off != null ? clamp(p.off - p.on, 0, end) : 0;
      P.min = ew(P.min, mins, 3);
      if (mins > 0) {
        P.apps.push(ts); if (P.apps.length > 8) P.apps.shift();
        const per90 = 90 / Math.max(mins, 20);
        P.ga90 = ew(P.ga90, (p.g + p.a) * per90, HL.player);
        P.sh90 = ew(P.sh90, p.sh * per90, HL.player);
        if (xgBy) P.xg90 = ew(P.xg90, (xgBy[p.n] || 0) * per90, HL.player);
        if (p.s) P.starts++;
      }
      // Suspensions: red card → next match; Brazilian rule of 3 yellow cards → next match.
      if (P.ycSeason !== season) { P.ycSeason = season; P.yc = 0; }
      P.susp = 0;
      if (p.rc) P.susp = 1;
      if (p.yc) { P.yc += p.yc; if (P.yc % 3 === 0) P.susp = 1; }
    }
    // Squad members who were not in this match-day squad: their recent-minutes share fades
    // (injured, dropped or transferred), and a suspension is now served.
    const inSquad = new Set(d.players.map(p => p.id));
    for (const P of Object.values(this.players)) {
      if ((P.team === m.h || P.team === m.a) && !inSquad.has(P.id)) {
        P.min = ew(P.min, 0, 3);
        P.susp = 0;
      }
    }
    // Remember the XI and goalkeeper actually used.
    for (const side of [m.h, m.a]) {
      const xi = d.players.filter(p => p.t === side && p.s);
      if (xi.length >= 9) {
        this.teams[side].xi = xi.map(p => p.id);
        const gk = xi.find(p => p.pos === 'G');
        if (gk) this.teams[side].gk = gk.id;
      }
    }
    // Stints: split the match at substitutions, red cards and goals; on-pitch sets are constant inside.
    const marks = [...new Set([0, end, ...d.events.filter(e => e.min != null && ['sub', 'red', 'goal'].includes(e.k)).map(e => clamp(e.min, 0, end))])].sort((a, b) => a - b);
    const onAt = (side, t) => d.players.filter(p => p.t === side && p.on != null && p.on <= t && (p.off ?? end) > t).map(p => p.id);
    const goalsIn = (side, t0, t1) => d.events.filter(e => e.k === 'goal' && e.min != null && e.min > t0 && e.min <= t1 && e.team === side).length;
    const lr = 0.04, decay = 0.003;
    for (let i = 0; i < marks.length - 1; i++) {
      const t0 = marks[i], t1 = marks[i + 1], dur = t1 - t0;
      if (dur <= 0) continue;
      const mid = (t0 + t1) / 2, sH = onAt(m.h, mid), sA = onAt(m.a, mid);
      if (sH.length < 7 || sA.length < 7) continue;
      const o = ids => mean(ids.map(id => this.players[id]?.o ?? 0)), dd = ids => mean(ids.map(id => this.players[id]?.d ?? 0));
      const muH = lh * (dur / end) * Math.exp(o(sH) - dd(sA)), muA = la * (dur / end) * Math.exp(o(sA) - dd(sH));
      const rH = goalsIn(m.h, t0, t1) - muH, rA = goalsIn(m.a, t0, t1) - muA;
      for (const id of sH) { const P = this.players[id]; if (P) { P.o += lr * rH / sH.length * 11; P.d -= lr * rA / sH.length * 11; } }
      for (const id of sA) { const P = this.players[id]; if (P) { P.o += lr * rA / sA.length * 11; P.d -= lr * rH / sA.length * 11; } }
    }
    for (const p of d.players) { const P = this.players[p.id]; if (P) { P.o *= 1 - decay; P.d *= 1 - decay; } }
  }

  // Drop players not seen for a long time (keeps the browser snapshot small).
  prune(maxAgeDays = 400) {
    const cut = this.asOf - maxAgeDays * DAY;
    for (const [id, p] of Object.entries(this.players)) if (!p.apps.length || p.apps[p.apps.length - 1] < cut) delete this.players[id];
    // Remember recent match ids so a live replay never counts the same match twice.
    for (const [id, t] of Object.entries(this.seen)) if (t < this.asOf - 60 * DAY) delete this.seen[id];
  }
}

export const toVector = row => FEATURES.map(f => (row[f] == null ? NaN_ : row[f]));
