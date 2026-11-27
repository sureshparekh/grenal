// ESPN public API client: fetch, normalize to a compact shape, cache in localStorage.
// All requests go straight from the visitor's browser (ESPN serves CORS *); no server needed.

import { shotsFromCommentary } from './shots.js';

const SITE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const STAND = 'https://site.api.espn.com/apis/v2/sports/soccer';
const PREFIX = 'placar.v2.';

export const GREMIO = '6273';
export const INTER = '1936';
export const CLUBS = [GREMIO, INTER];

// zones: [from, to, key]; `cross` = season spans two calendar years; `cup` = no league model.
export const LEAGUES = [
  { id: 'bra.1', name: 'Brasileirão Série A', flag: '🇧🇷', years: 1, zones: [[1, 6, 'libertadores'], [7, 12, 'sudamericana'], [17, 20, 'relegation']] },
  { id: 'bra.2', name: 'Brasileirão Série B', flag: '🇧🇷', zones: [[1, 4, 'promotion'], [17, 20, 'relegation']] },
  { id: 'bra.copa_do_brazil', name: 'Copa do Brasil', flag: '🇧🇷', cup: true },
  { id: 'conmebol.libertadores', name: 'Copa Libertadores', flag: '🌎', cup: true },
  { id: 'conmebol.sudamericana', name: 'Copa Sul-Americana', flag: '🌎', cup: true },
  { id: 'eng.1', name: 'Premier League', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', cross: true, zones: [[1, 4, 'champions'], [5, 5, 'europa'], [18, 20, 'relegation']] },
  { id: 'esp.1', name: 'LaLiga', flag: '🇪🇸', cross: true, zones: [[1, 4, 'champions'], [5, 6, 'europa'], [18, 20, 'relegation']] },
  { id: 'ita.1', name: 'Serie A', flag: '🇮🇹', cross: true, zones: [[1, 4, 'champions'], [5, 6, 'europa'], [18, 20, 'relegation']] },
  { id: 'ger.1', name: 'Bundesliga', flag: '🇩🇪', cross: true, zones: [[1, 4, 'champions'], [5, 6, 'europa'], [16, 16, 'playoff'], [17, 18, 'relegation']] },
  { id: 'fra.1', name: 'Ligue 1', flag: '🇫🇷', cross: true, zones: [[1, 3, 'champions'], [4, 5, 'europa'], [16, 16, 'playoff'], [17, 18, 'relegation']] },
  { id: 'por.1', name: 'Liga Portugal', flag: '🇵🇹', cross: true, zones: [[1, 2, 'champions'], [3, 4, 'europa'], [16, 16, 'playoff'], [17, 18, 'relegation']] },
  { id: 'ned.1', name: 'Eredivisie', flag: '🇳🇱', cross: true, zones: [[1, 2, 'champions'], [3, 4, 'europa'], [16, 16, 'playoff'], [17, 18, 'relegation']] },
  { id: 'arg.1', name: 'Liga Profesional', flag: '🇦🇷' },
  { id: 'usa.1', name: 'MLS', flag: '🇺🇸' },
  { id: 'mex.1', name: 'Liga MX', flag: '🇲🇽' },
  { id: 'uefa.champions', name: 'UEFA Champions League', flag: '🇪🇺', cup: true },
];
export const league = id => LEAGUES.find(l => l.id === id) || LEAGUES[0];

// ---------- cache ----------
function cacheGet(key, ttlMs) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (!raw) return null;
    const { t, v } = JSON.parse(raw);
    return Date.now() - t < ttlMs ? v : null;
  } catch { return null; }
}
function cacheSet(key, v) {
  const s = JSON.stringify({ t: Date.now(), v });
  try { localStorage.setItem(PREFIX + key, s); }
  catch {
    // Quota exceeded: drop our oldest entries and retry once.
    try {
      const keys = Object.keys(localStorage).filter(k => k.startsWith(PREFIX))
        .map(k => { try { return [k, JSON.parse(localStorage.getItem(k)).t]; } catch { return [k, 0]; } })
        .sort((a, b) => a[1] - b[1]);
      keys.slice(0, Math.ceil(keys.length / 2)).forEach(([k]) => localStorage.removeItem(k));
      localStorage.setItem(PREFIX + key, s);
    } catch { /* storage unavailable, run uncached */ }
  }
}

async function getJSON(url, tries = 3) {
  let err;
  for (let i = 0; i < tries; i++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    try {
      const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { err = e; await new Promise(res => setTimeout(res, 600 * (i + 1))); }
    finally { clearTimeout(timer); }
  }
  throw err;
}

// ---------- normalization ----------
const scoreOf = s => (s == null ? null : typeof s === 'object' ? (s.value ?? +s.displayValue) : +s);

function normTeam(t, teams) {
  if (!t || !t.id) return;
  const logo = t.logo || t.logos?.[0]?.href || `https://a.espncdn.com/i/teamlogos/soccer/500/${t.id}.png`;
  const prev = teams[t.id] || {};
  teams[t.id] = {
    id: t.id,
    name: t.displayName || t.name || prev.name,
    short: t.shortDisplayName || t.displayName || prev.short,
    abbr: t.abbreviation || prev.abbr || (t.displayName || '').slice(0, 3).toUpperCase(),
    logo, color: t.color || prev.color,
  };
}

export function normEvent(e, teams, leagueId) {
  const c = e.competitions?.[0];
  if (!c) return null;
  const st = c.status || e.status || {};
  const h = c.competitors.find(x => x.homeAway === 'home'), a = c.competitors.find(x => x.homeAway === 'away');
  if (!h || !a) return null;
  normTeam(h.team, teams); normTeam(a.team, teams);
  const state = st.type?.state || 'pre';
  const name = st.type?.name || '';
  const sot = x => { const s = (x.statistics || []).find(s => s.name === 'shotsOnTarget'); return s ? +s.displayValue : null; };
  // Bookmaker moneylines (closing if available, else opening).
  const ml = c.odds?.[0]?.moneyline;
  const line = side => { const v = ml?.[side]?.close?.odds ?? ml?.[side]?.open?.odds; return v == null || v === 'OFF' ? null : +String(v).replace('+', ''); };
  const odds = ml && line('home') != null && line('away') != null && line('draw') != null ? { h: line('home'), d: line('draw'), a: line('away'), ou: c.odds?.[0]?.overUnder ?? null } : null;
  const reds = id => (c.details || []).filter(x => x.redCard && x.team?.id === id).length;
  return {
    id: e.id, date: e.date, lg: e.league?.slug || leagueId,
    lgName: e.league?.abbreviation || e.league?.name || null,
    season: e.season?.year ?? null,
    state, status: name, detail: st.type?.shortDetail || '',
    done: state === 'post' && !!st.type?.completed && !/POSTPONED|CANCELED|ABANDONED/.test(name),
    postponed: /POSTPONED|CANCELED|SUSPENDED/.test(name),
    clock: st.displayClock || '', minute: st.clock != null ? Math.floor(st.clock / 60) : null, period: st.period || 0,
    h: h.team.id, a: a.team.id, hg: scoreOf(h.score), ag: scoreOf(a.score),
    hst: sot(h), ast: sot(a),
    neutral: !!c.neutralSite, venue: c.venue?.fullName || '', city: c.venue?.address?.city || '',
    round: e.week?.number ?? null, odds, redH: reds(h.team.id), redA: reds(a.team.id),
    // Team match stats (shots, possession, corners…) used by the feature engine.
    ts: Object.fromEntries(c.competitors.map(x => [x.team.id, Object.fromEntries((x.statistics || []).map(s => [s.name, +s.displayValue]))])),
  };
}

function normStandings(d, teams) {
  const groups = (d.children || []).map(ch => {
    const s = ch.standings || {};
    const rows = (s.entries || []).map(en => {
      normTeam(en.team, teams);
      const v = Object.fromEntries((en.stats || []).map(x => [x.name, x.value]));
      return { id: en.team.id, rank: v.rank, gp: v.gamesPlayed || 0, w: v.wins || 0, d: v.ties || 0, l: v.losses || 0,
        gf: v.pointsFor || 0, ga: v.pointsAgainst || 0, gd: v.pointDifferential || 0, pts: v.points || 0, ded: v.deductions || 0 };
    }).sort((p, q) => (p.rank || 99) - (q.rank || 99));
    return { name: ch.name, season: s.season, rows };
  });
  return { season: groups[0]?.season ?? null, groups };
}

// ---------- public loaders ----------
async function seasonEvents(lg, year, teams, ttl) {
  const key = `ev.${lg}.${year}`;
  const cached = cacheGet(key, ttl);
  if (cached) { Object.assign(teams, { ...cached.teams, ...teams }); return cached.events; }
  const d = await getJSON(`${SITE}/${lg}/scoreboard?dates=${year}&limit=1000`);
  const local = {};
  const events = (d.events || []).map(e => normEvent(e, local, lg)).filter(Boolean);
  Object.assign(teams, { ...local, ...teams });
  cacheSet(key, { events, teams: local });
  return events;
}

// Full dataset for a league: teams, every match in the modelling window, current standings.
export async function loadLeague(lgId, { force = false } = {}) {
  const L = league(lgId);
  const now = new Date(), Y = now.getUTCFullYear();
  const back = L.years || 2;
  const years = [];
  for (let y = Y - back; y <= Y + (L.cross ? 1 : 0); y++) years.push(y);
  const teams = {};
  const lists = await Promise.all(years.map(y => {
    // Finished calendar years never change: cache for a week. Current/next: 10 minutes.
    const ttl = force && y >= Y ? 0 : y < Y ? 7 * 864e5 : 10 * 6e4;
    return seasonEvents(lgId, y, teams, ttl).catch(() => []);
  }));
  const byId = new Map();
  for (const ev of lists.flat()) byId.set(ev.id, ev);
  let standings = cacheGet(`st.${lgId}`, force ? 0 : 5 * 6e4);
  if (!standings) {
    try {
      const local = {};
      standings = normStandings(await getJSON(`${STAND}/${lgId}/standings`), local);
      standings.teams = local;
      cacheSet(`st.${lgId}`, standings);
    } catch { standings = { season: null, groups: [], teams: {} }; }
  }
  Object.assign(teams, standings.teams || {});
  const matches = [...byId.values()].sort((p, q) => Date.parse(p.date) - Date.parse(q.date));
  return { league: L, teams, matches, standings, fetchedAt: Date.now() };
}

// Today's scoreboard only (small) — used for the fast live loop.
export async function loadToday(lgId) {
  const d = await getJSON(`${SITE}/${lgId}/scoreboard`);
  const teams = {};
  const events = (d.events || []).map(e => normEvent(e, teams, lgId)).filter(Boolean);
  return { events, teams };
}

export async function loadStandings(lgId) {
  const teams = {};
  const s = normStandings(await getJSON(`${STAND}/${lgId}/standings`), teams);
  s.teams = teams;
  cacheSet(`st.${lgId}`, s);
  return s;
}

// A club's fixtures and results across every competition.
export async function loadClubSchedule(teamId) {
  const key = `club.${teamId}`;
  const cached = cacheGet(key, 5 * 6e4);
  if (cached) return cached;
  const teams = {};
  const [fx, res] = await Promise.all([
    getJSON(`${SITE}/all/teams/${teamId}/schedule?fixture=true`).catch(() => ({ events: [] })),
    getJSON(`${SITE}/all/teams/${teamId}/schedule?season=${new Date().getUTCFullYear()}`).catch(() => ({ events: [] })),
  ]);
  const byId = new Map();
  for (const e of [...(res.events || []), ...(fx.events || [])]) {
    const n = normEvent(e, teams, e.league?.slug);
    if (n) byId.set(n.id, n);
  }
  const out = { teams, events: [...byId.values()].sort((p, q) => Date.parse(p.date) - Date.parse(q.date)) };
  cacheSet(key, out);
  return out;
}

// Compact one match summary: line-ups with minutes played, per-player stats, timed events, odds.
export function compactSummary(d, lg) {
  const comp = d.header?.competitions?.[0];
  if (!comp) return null;
  const home = comp.competitors.find(c => c.homeAway === 'home'), away = comp.competitors.find(c => c.homeAway === 'away');
  const minuteOf = cl => { const m = /(\d+)'(?:\+(\d+))?/.exec(cl?.displayValue || ''); return m ? +m[1] + (m[2] ? +m[2] : 0) : (cl?.value != null ? Math.ceil(cl.value / 60) : null); };
  const events = [];
  let end = 90;
  for (const e of d.keyEvents || []) {
    const tx = (e.type?.text || '').toLowerCase(), min = minuteOf(e.clock);
    if (min != null) end = Math.max(end, min);
    const ids = (e.participants || []).map(p => p.athlete?.id).filter(Boolean);
    let k = null;
    if (e.scoringPlay || tx === 'goal' || tx.includes('goal -') || tx.includes('penalty - scored') || tx.includes('own goal')) k = 'goal';
    else if (tx.includes('red') || tx.includes('second yellow')) k = 'red';
    else if (tx.includes('yellow')) k = 'yellow';
    else if (tx.includes('substitution')) k = 'sub';
    if (!k) continue;
    events.push({ k, min, team: e.team?.id || null, ids, og: /own goal/i.test(e.text || e.type?.text || ''), pen: /penalty/i.test(e.type?.text || e.text || '') });
  }
  const players = [];
  for (const r of d.rosters || []) {
    for (const p of r.roster || []) {
      const st = Object.fromEntries((p.stats || []).map(s => [s.name, s.value]));
      const id = p.athlete?.id;
      if (!id) continue;
      const subOut = events.find(e => e.k === 'sub' && e.team === r.team?.id && e.ids[1] === id);
      const subIn = events.find(e => e.k === 'sub' && e.team === r.team?.id && e.ids[0] === id);
      const red = events.find(e => e.k === 'red' && e.ids[0] === id);
      const on = p.starter ? 0 : subIn ? subIn.min : null;
      const off = (subOut && subOut.min) ?? (red && red.min) ?? (on != null ? end : null);
      players.push({
        t: r.team?.id, id, n: p.athlete?.displayName || '', pos: p.position?.abbreviation || '', s: p.starter ? 1 : 0,
        on, off, g: st.totalGoals || 0, a: st.goalAssists || 0, sh: st.totalShots || 0, sot: st.shotsOnTarget || 0,
        yc: st.yellowCards || 0, rc: st.redCards || 0, sv: st.saves || 0, gc: st.goalsConceded || 0, fc: st.foulsCommitted || 0, fs: st.foulsSuffered || 0, og: st.ownGoals || 0,
      });
    }
  }
  const stats = Object.fromEntries((d.boxscore?.teams || []).map(t => [t.team.id, Object.fromEntries((t.statistics || []).map(s => [s.name, +s.displayValue]))]));
  const pc = (d.pickcenter || [])[0];
  const odds = pc && pc.homeTeamOdds?.moneyLine != null ? {
    h: pc.homeTeamOdds.moneyLine, a: pc.awayTeamOdds?.moneyLine, d: pc.drawOdds?.moneyLine ?? null,
    ou: pc.overUnder ?? null, over: pc.overOdds ?? null, under: pc.underOdds ?? null,
  } : null;
  return {
    id: d.header?.id, lg, date: comp.date, h: home?.team?.id, a: away?.team?.id, state: comp.status?.type?.state || 'pre',
    hg: home?.score != null ? +home.score : null, ag: away?.score != null ? +away.score : null,
    end, events, players, stats, odds, formation: Object.fromEntries((d.rosters || []).map(r => [r.team?.id, r.formation || ''])),
    // Parsed shots (location, body part, assist, outcome) for the xG model; only the fields it needs.
    shots: shotsFromCommentary(d.commentary, Object.fromEntries((d.boxscore?.teams || []).map(t => [t.team.id, t.team.displayName])))
      .map(s => ({ teamId: s.teamId, player: s.player, minute: s.minute, outcome: s.outcome, loc: s.loc, header: s.header, weak_other: s.weak_other, assisted: s.assisted,
        fast_break: s.fast_break, set_piece: s.set_piece, corner: s.corner, free_kick: s.free_kick, cross: s.cross, through_ball: s.through_ball, second_half: s.second_half, goal: s.goal })),
  };
}

// Compact line-ups / minute-level events for the feature engine (browser side), cached locally.
export async function loadDetail(lgId, eventId, { maxAgeMs = 30 * 864e5 } = {}) {
  const key = `det.${eventId}`;
  const cached = cacheGet(key, maxAgeMs);
  // Finished matches never change; anything else (line-ups pending, in play) is refreshed every 10 minutes.
  if (cached && (cached.state === 'post' || cacheGet(key, 10 * 6e4))) return cached;
  const d = await getJSON(`${SITE}/${encodeURIComponent(lgId)}/summary?event=${encodeURIComponent(eventId)}`);
  const c = compactSummary(d, lgId);
  if (c) cacheSet(key, c);
  return c;
}

// Cup / state-championship fixtures for rest-day and congestion features.
export const CUPS_FOR = {
  'bra.1': ['bra.copa_do_brazil', 'conmebol.libertadores', 'conmebol.sudamericana', 'bra.copa_do_nordeste', 'bra.camp.paulista', 'bra.camp.carioca', 'bra.camp.mineiro', 'bra.camp.gaucho'],
  'bra.2': ['bra.copa_do_brazil', 'bra.copa_do_nordeste', 'bra.camp.paulista', 'bra.camp.carioca', 'bra.camp.mineiro', 'bra.camp.gaucho'],
  'arg.1': ['conmebol.libertadores', 'conmebol.sudamericana'],
  'eng.1': ['uefa.champions', 'uefa.europa'], 'esp.1': ['uefa.champions', 'uefa.europa'], 'ita.1': ['uefa.champions', 'uefa.europa'],
  'ger.1': ['uefa.champions', 'uefa.europa'], 'fra.1': ['uefa.champions', 'uefa.europa'], 'por.1': ['uefa.champions', 'uefa.europa'], 'ned.1': ['uefa.champions', 'uefa.europa'],
};
export async function loadCups(lgId) {
  const Y = new Date().getUTCFullYear();
  // The trained snapshot already knows older fixtures; early in the year last year's cups still matter for rest days.
  const years = new Date().getUTCMonth() < 2 ? [Y - 1, Y] : [Y];
  const lists = await Promise.all((CUPS_FOR[lgId] || []).flatMap(c => years.map(y => seasonEvents(c, y, {}, y < Y ? 7 * 864e5 : 60 * 6e4).catch(() => []))));
  return lists.flat().map(e => ({ id: e.id, date: e.date, h: e.h, a: e.a, done: e.done, state: e.state }));
}

// Match centre: key events, team stats, line-ups and commentary for one match.
export async function loadSummary(lgId, eventId) {
  const d = await getJSON(`${SITE}/${encodeURIComponent(lgId)}/summary?event=${encodeURIComponent(eventId)}`);
  const teams = {};
  const comp = d.header?.competitions?.[0];
  const match = comp ? normEvent({ id: eventId, date: comp.date, competitions: [comp], season: d.header?.season, league: { slug: lgId } }, teams, lgId) : null;
  if (match) match.venue = d.gameInfo?.venue?.fullName || match.venue;
  const kindOf = e => {
    const tx = (e.type?.text || '').toLowerCase();
    if (e.scoringPlay || tx.includes('goal')) return 'goal';
    if (tx.includes('red') || tx.includes('second yellow')) return 'red';
    if (tx.includes('yellow')) return 'yellow';
    if (tx.includes('substitution')) return 'sub';
    if (/kickoff|halftime|half ends|start 2nd|end regular|full ?time/.test(tx)) return 'phase';
    return null;
  };
  const events = (d.keyEvents || []).map(e => {
    const kind = kindOf(e);
    if (!kind) return null;
    // "33'" → 33; first-half stoppage "45'+7'" stays at 45 so it doesn't overlap the second half; "90'+3'" → 93.
    const dm = /(\d+)'(?:\+(\d+))?/.exec(e.clock?.displayValue || '');
    const minute = dm ? +dm[1] + (+dm[1] >= 90 ? +(dm[2] || 0) : 0) : e.clock?.value != null ? Math.ceil(e.clock.value / 60) : null;
    return {
      kind, clock: e.clock?.displayValue || '', minute,
      team: e.team?.id || null, text: e.text || e.type?.text || '',
      players: (e.participants || []).map(p => p.athlete?.displayName).filter(Boolean),
      ownGoal: !!e.ownGoal || /own goal/i.test(e.text || ''), penalty: !!e.penaltyKick || /penalty/i.test(e.type?.text || ''),
      label: e.type?.text || '',
    };
  }).filter(Boolean);
  const stats = {};
  for (const tm of d.boxscore?.teams || []) {
    stats[tm.team.id] = Object.fromEntries((tm.statistics || []).map(s => [s.name, s.displayValue]));
  }
  const rosters = (d.rosters || []).map(r => ({
    team: r.team?.id, formation: r.formation || '',
    players: (r.roster || []).map(p => ({
      name: p.athlete?.displayName || '', jersey: p.jersey || '', pos: p.position?.abbreviation || '',
      starter: !!p.starter, subIn: !!p.subbedIn, subOut: !!p.subbedOut,
    })),
  }));
  const commentary = (d.commentary || []).map(c => ({ time: c.time?.displayValue || '', text: c.text || '' })).filter(c => c.text);
  return { match, teams, events, stats, rosters, commentary, home: match?.h, away: match?.a, fetchedAt: Date.now() };
}

// Merge live events into a dataset in place; returns true when a match finished (model refit needed).
export function mergeEvents(data, events, teams) {
  let finished = false;
  const idx = new Map(data.matches.map((m, i) => [m.id, i]));
  for (const ev of events) {
    const i = idx.get(ev.id);
    if (i == null) { data.matches.push(ev); if (ev.done) finished = true; continue; }
    if (ev.done && !data.matches[i].done) finished = true;
    data.matches[i] = { ...data.matches[i], ...ev };
  }
  Object.assign(data.teams, teams);
  return finished;
}

export function teamForm(matches, id, n = 5, before = Infinity) {
  return matches.filter(m => m.done && (m.h === id || m.a === id) && Date.parse(m.date) < before)
    .slice(-n).map(m => {
      const gf = m.h === id ? m.hg : m.ag, ga = m.h === id ? m.ag : m.hg;
      return gf > ga ? 'W' : gf === ga ? 'D' : 'L';
    });
}
