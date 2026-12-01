// Roadmap section for the Grêmio and Internacional pages: every remaining published match of the league,
// in kick-off order, grouped by round. For each match, two results side by side:
//   Ideal: the exact score that lifts the club highest (a clear favourite, 75%+, still wins).
//   Model: the most likely score.
// and after each one, where the club would stand in the table under the full league rules (rules.js).
// A plain sentence says what the club needs (goals included); the final positions close the timeline.
import { getLang, pct, fmtDate, fmtTime, ordinal, t } from './i18n.js';
import { GREMIO, INTER, LEAGUES } from './api.js';
import { esc, crest, rawName } from './ui.js';
import { orderTable, tiebreakData, addH2h } from './rules.js';

const PT = () => getLang() === 'pt';
const B = s => `<b>${esc(s)}</b>`;
const FEM = /Chapecoense|Ponte Preta|Portuguesa/i;
const o = n => (FEM.test(n) ? `a ${B(n)}` : `o ${B(n)}`);
const ZONES = LEAGUES.find(l => l.id === 'bra.1').zones;
export const zoneOf = r => ZONES.find(([a, b]) => r >= a && r <= b)?.[2] || null;
const FAV = 0.75; // a side this likely to win keeps the win even in the ideal scenario
const OPEN_ROUNDS = 2; // rounds shown expanded; later rounds start collapsed

// ---------- table arithmetic ----------
// Applies results one at a time to the table and returns the club's position after each (or only the last).
export function ranksAlong(rows, tb, results, club, lastOnly = false) {
  const tab = new Map(rows.map(r => [r.id, { id: r.id, pts: r.pts, w: r.w, gd: r.gd, gf: r.gf }]));
  const extra = {}, out = [];
  const rank = () => orderTable([...tab.values()], tb, { extra }).findIndex(x => x.id === club) + 1;
  results.forEach(({ f, hg, ag }, n) => {
    const H = tab.get(f.h), A = tab.get(f.a);
    if (H && A) {
      H.gf += hg; A.gf += ag; H.gd += hg - ag; A.gd += ag - hg;
      if (hg > ag) { H.pts += 3; H.w++; } else if (hg < ag) { A.pts += 3; A.w++; } else { H.pts++; A.pts++; }
      addH2h(extra, f.h, f.a, hg, ag);
    }
    if (!lastOnly || n === results.length - 1) out.push(rank());
  });
  return lastOnly ? out[0] ?? rank() : out;
}
export const probs = pr => (pr ? [pr.pH, pr.pD, pr.pA] : [1 / 3, 1 / 3, 1 / 3]);
export const argmax = v => v.indexOf(Math.max(...v));
export const kOf = ([h, a]) => (h > a ? 0 : h === a ? 1 : 2);
// Most likely scoreline for a result (0 home win, 1 draw, 2 away win) from the model's score grid.
export function scoreFor(pr, k) {
  let best = null;
  (pr?.grid || []).forEach((row, h) => row.forEach((p, a) => {
    if ((k === 0 && h > a) || (k === 1 && h === a) || (k === 2 && h < a)) if (!best || p > best.p) best = { p, h, a };
  }));
  return best ? [best.h, best.a] : [[1, 0], [1, 1], [0, 1]][k];
}
// Every score from 0-0 to 4-4 with its model probability.
const SCORES = Array.from({ length: 25 }, (_, n) => [Math.floor(n / 5), n % 5]);
const scoreP = (pr, [h, a]) => pr?.grid?.[h]?.[a] ?? 1 / 25;

// ---------- scenarios ----------
const memo = new WeakMap();
function buildScenarios(S, club) {
  const key = `${club}|${getLang()}`;
  const cache = memo.get(S.braRes) || new Map();
  if (cache.has(key)) return cache.get(key);
  const d = computeScenarios(S, club);
  if (S.braRes) { cache.set(key, d); memo.set(S.braRes, cache); }
  return d;
}

function computeScenarios(S, club) {
  const rows = S.bra?.standings?.groups?.[0]?.rows || [], P = S.braRes?.preds || {};
  const me = rows.find(r => r.id === club);
  const seq = (S.braRes?.fixtures || []).slice()
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || ((b.h === club || b.a === club) - (a.h === club || a.a === club)) || String(a.id).localeCompare(String(b.id)));
  if (!me || !seq.some(f => f.h === club || f.a === club)) return null;
  const ids = new Set(rows.map(r => r.id));
  const tb = tiebreakData(S.bra.matches, S.bra.standings.season, ids);
  const results = picks => seq.map(f => ({ f, hg: picks[f.id][0], ag: picks[f.id][1] }));
  const finalRank = picks => ranksAlong(rows, tb, results(picks), club, true);

  // Model: most likely result, with its most likely score.
  const model = Object.fromEntries(seq.map(f => [f.id, scoreFor(P[f.id], argmax(probs(P[f.id])))]));
  // Ideal: for each match, the score that leaves the club highest at the end; ties go to the score that keeps
  // it higher right after that match, then to the model's score. A clear favourite still wins.
  const ideal = { ...model }, locked = new Set(), cands = {};
  for (const f of seq) {
    const pr = P[f.id], p = probs(pr);
    const fav = p[0] >= FAV ? 0 : p[2] >= FAV ? 2 : null;
    if (fav != null) locked.add(f.id);
    cands[f.id] = SCORES.filter(sc => fav == null || kOf(sc) === fav);
  }
  for (let pass = 0; pass < 2; pass++) {
    seq.forEach((f, i) => {
      let best = null;
      for (const sc of cands[f.id]) {
        const pk = { ...ideal, [f.id]: sc };
        // Among equally good scores, the model's own prediction first, then the likeliest.
        const same = sc[0] === model[f.id][0] && sc[1] === model[f.id][1];
        const fin = finalRank(pk), now = ranksAlong(rows, tb, results(pk).slice(0, i + 1), club, true), pp = same ? 2 : scoreP(P[f.id], sc);
        if (!best || fin < best.fin || (fin === best.fin && (now < best.now || (now === best.now && pp > best.pp)))) best = { sc, fin, now, pp };
      }
      ideal[f.id] = best.sc;
    });
  }
  const idealFinal = finalRank(ideal);
  // What the club needs: the target is the best zone the ideal scenario reaches. For each match, the scores
  // that still reach it with every other match as in the ideal scenario.
  const bound = idealFinal === 1 ? 1 : idealFinal <= 6 ? 6 : idealFinal <= 12 ? 12 : idealFinal <= 16 ? 16 : null;
  const needs = [];
  if (bound != null) {
    for (const f of seq) {
      const ok = cands[f.id].filter(sc => finalRank({ ...ideal, [f.id]: sc }) <= bound);
      if (ok.length < cands[f.id].length) needs.push({ f, ok, model: model[f.id] });
    }
  }
  // Rounds: a new round starts when a club would play twice.
  const rounds = [];
  let cur = null;
  for (const f of seq) {
    if (!cur || cur.teams.has(f.h) || cur.teams.has(f.a)) { cur = { fx: [], teams: new Set() }; rounds.push(cur); }
    cur.fx.push(f); cur.teams.add(f.h); cur.teams.add(f.a);
  }
  const gp = rows.map(r => r.gp), sameGp = Math.min(...gp) === Math.max(...gp);
  const scen = picks => ({ picks, ranks: ranksAlong(rows, tb, results(picks), club), res: f => ({ f, hg: picks[f.id][0], ag: picks[f.id][1], k: kOf(picks[f.id]) }) });
  return { me, seq, rounds, locked, bound, needs, firstRound: sameGp ? gp[0] + 1 : null, ideal: scen(ideal), model: scen(model) };
}

// ---------- what the club needs, in words ----------
// One requirement: the set of acceptable scores of one match.
function needText(S, club, n, sub) {
  const T = id => rawName(S.bra.teams, id), f = n.f, H = T(f.h), A = T(f.a);
  const own = f.h === club || f.a === club, side = f.h === club ? 0 : 2;
  const ks = [0, 1, 2].filter(k => n.ok.some(sc => kOf(sc) === k));
  // Margin needed for a win (when not every winning score works).
  const margin = k => {
    const all = SCORES.filter(sc => kOf(sc) === k), ok = n.ok.filter(sc => kOf(sc) === k);
    if (ok.length === all.length) return null;
    const m = Math.min(...ok.map(([h, a]) => Math.abs(h - a)));
    const atM = ok.filter(([h, a]) => Math.abs(h - a) === m), g = Math.min(...atM.map(([h, a]) => Math.max(h, a)));
    return { m, g: atM.length < all.filter(([h, a]) => Math.abs(h - a) === m).length ? g : null };
  };
  const goals = mg => {
    if (!mg) return '';
    const by = mg.m > 1 ? (PT() ? ` por ${mg.m} gols de diferença ou mais` : ` by ${mg.m} or more goals`) : (PT() ? ' por 1 gol de diferença ou mais' : ' by 1 goal or more');
    const sc = mg.g ? (PT() ? `${by ? ',' : ''} marcando pelo menos ${mg.g} gols` : `${by ? ',' : ''} scoring at least ${mg.g}`) : '';
    return by + sc;
  };
  const art = n2 => (FEM.test(n2) ? 'a' : 'o');
  if (own) {
    const opp = side === 0 ? A : H, away = side === 2;
    if (ks.length === 1 && ks[0] === side) {
      const mg = margin(side);
      const by = mg ? goals(mg) : (PT() ? ' por qualquer placar (1 gol de diferença basta)' : ' by any score (a 1-goal win is enough)');
      return PT() ? `vencer ${art(opp)} ${B(opp)}${away ? ' fora de casa' : ''}${by}` : `beat ${B(opp)}${away ? ' away' : ''}${by}`;
    }
    if (!ks.includes(2 - side)) return PT() ? `não perder para ${art(opp)} ${B(opp)}` : `avoid defeat against ${B(opp)}`;
    return PT() ? `um resultado contra ${art(opp)} ${B(opp)}` : `a result against ${B(opp)}`;
  }
  const v = sub ? { win: 'vença', draw: 'empatem' } : { win: 'vence', draw: 'empatam' };
  const key = ks.join('');
  const txt = {
    0: PT() ? `que ${art(H)} ${B(H)} ${v.win} ${art(A)} ${B(A)}${goals(margin(0))}` : `${B(H)} to beat ${B(A)}${goals(margin(0))}`,
    2: PT() ? `que ${art(A)} ${B(A)} ${v.win} ${art(H)} ${B(H)} fora de casa${goals(margin(2))}` : `${B(A)} to win at ${B(H)}${goals(margin(2))}`,
    1: PT() ? `que ${B(H)} e ${B(A)} ${v.draw}` : `${B(H)} and ${B(A)} to draw`,
    '01': PT() ? `que ${art(A)} ${B(A)} não ${v.win} ${art(H)} ${B(H)}` : `${B(A)} not to win at ${B(H)}`,
    '12': PT() ? `que ${art(H)} ${B(H)} não ${v.win} ${art(A)} ${B(A)}` : `${B(H)} not to beat ${B(A)}`,
    '02': PT() ? `que ${B(H)} x ${B(A)} não termine empatado` : `no draw in ${B(H)} v ${B(A)}`,
  }[key];
  return txt || '';
}

function needsParagraph(S, club, d) {
  const C = rawName(S.bra.teams, club);
  const goalTxt = {
    1: PT() ? 'ser campeão' : 'win the title', 6: PT() ? 'chegar à Libertadores' : 'reach the Libertadores',
    12: PT() ? 'chegar à Sul-Americana' : 'reach the Sul-Americana', 16: PT() ? 'escapar do rebaixamento' : 'stay up',
  }[d.bound];
  if (d.bound == null) return PT() ? `Nem com os melhores resultados ${o(C)} sai da zona de rebaixamento.` : `Even with the best results, ${B(C)} cannot get out of the relegation zone.`;
  if (!d.needs.length) return PT() ? `${o(C).replace(/^o/, 'O').replace(/^a/, 'A')} já garantiu: ${goalTxt}.` : `${B(C)} have already made sure to ${goalTxt}.`;
  const own = d.needs.filter(n => n.f.h === club || n.f.a === club), other = d.needs.filter(n => !own.includes(n));
  const list = xs => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${PT() ? 'e' : 'and'} ${xs[xs.length - 1]}`);
  const shown = other.slice(0, 6).map(n => needText(S, club, n, true));
  const more = other.length > 6 ? (PT() ? ', entre outros resultados' : ', among other results') : '';
  const ownTxt = list(own.map(n => needText(S, club, n, true)));
  let txt;
  if (PT()) {
    txt = `Para ${goalTxt}, ${o(C)} precisa ${ownTxt || 'contar com outros resultados'}${shown.length ? `${ownTxt ? ', e precisa' : ':'} ${list(shown)}${more}` : ''}.`;
    txt = txt.charAt(0).toUpperCase() + txt.slice(1);
  } else {
    txt = `To ${goalTxt}, ${B(C)} need ${ownTxt ? `to ${ownTxt}` : 'other results to go their way'}${shown.length ? `${ownTxt ? ', and need' : ':'} ${list(shown)}${more}` : ''}.`;
  }
  // Where the model's prediction falls short.
  const T = id => rawName(S.bra.teams, id);
  const miss = d.needs.filter(n => !n.ok.some(sc => sc[0] === n.model[0] && sc[1] === n.model[1]));
  const fin = d.model.ranks[d.model.ranks.length - 1];
  const tail = miss.length
    ? (PT() ? ` O modelo prevê ${list(miss.map(n => `${B(T(n.f.h))} ${n.model[0]} x ${n.model[1]} ${B(T(n.f.a))}`))}, e com isso ${o(C)} termina em ${ordinal(fin)}.`
      : ` The model predicts ${list(miss.map(n => `${B(T(n.f.h))} ${n.model[0]}-${n.model[1]} ${B(T(n.f.a))}`))}, which would leave ${B(C)} ${ordinal(fin)}.`)
    : (PT() ? ` O modelo prevê ${list(d.needs.filter(n => n.f.h === club || n.f.a === club).map(n => `${B(T(n.f.h))} ${n.model[0]} x ${n.model[1]} ${B(T(n.f.a))}`)) || 'esses resultados'}, o que cumpre tudo isso: ${o(C)} termina em ${ordinal(fin)}.`
      : ` The model predicts ${list(d.needs.filter(n => n.f.h === club || n.f.a === club).map(n => `${B(T(n.f.h))} ${n.model[0]}-${n.model[1]} ${B(T(n.f.a))}`)) || 'those results'}, which meets all of this: ${B(C)} finish ${ordinal(fin)}.`);
  return txt + tail;
}

// ---------- rendering ----------
export function zoneLabel(rank) {
  if (rank === 1) return PT() ? 'Campeão' : 'Champions';
  const z = zoneOf(rank);
  return z ? t(z) : PT() ? 'Salvo' : 'Safe';
}

function posDot(rank, prev) {
  const z = zoneOf(rank), mv = prev == null || rank === prev ? '' : rank < prev ? '<i class="mv up">▲</i>' : '<i class="mv down">▼</i>';
  return `<span class="bk-pos${z ? ` z-${z}` : ''}" title="${esc(`${ordinal(rank)} · ${zoneLabel(rank)}`)}">${mv}${ordinal(rank)}</span>`;
}

function resultCell(r, rank, prev, fav) {
  return `<div class="tl-r"><span class="tl-s${fav ? ' fav' : ''}"${fav ? ` title="${esc(PT() ? 'Favorito claro' : 'Clear favourite')}"` : ''}>${r.hg}-${r.ag}${fav ? ' ★' : ''}</span>${posDot(rank, prev)}</div>`;
}

function timeline(S, club, d) {
  const T = id => rawName(S.bra.teams, id);
  const idx = new Map(d.seq.map((f, i) => [f.id, i]));
  const rank = (sc, i) => (i < 0 ? d.me.rank : sc.ranks[i]);
  const team = (id, win) => `<span class="tl-tm${win ? ' w' : ''}${id === club ? ' me' : ''}">${crest(S.bra.teams, id, 'sm')}<span>${esc(T(id))}</span></span>`;
  const row = f => {
    const i = idx.get(f.id), ri = d.ideal.res(f), rm = d.model.res(f), mine = f.h === club || f.a === club;
    // Winner in bold when both scenarios agree on the result.
    const same = ri.k === rm.k;
    // Each row opens the match page with the model's full prediction.
    return `<a class="tl-row link${mine ? ' mine' : ''}" href="#match/bra.1/${encodeURIComponent(f.id)}" aria-label="${esc(`${T(f.h)} ${PT() ? 'x' : 'v'} ${T(f.a)}: ${PT() ? 'ver a previsão' : 'see the prediction'}`)}">
        <div class="tl-m"><span class="tl-time">${esc(fmtTime(f.date))}</span>${team(f.h, same && rm.k === 0)}<span class="tl-v">${PT() ? 'x' : 'v'}</span>${team(f.a, same && rm.k === 2)}<span class="tl-go" aria-hidden="true">›</span></div>
        ${resultCell(ri, rank(d.ideal, i), rank(d.ideal, i - 1), d.locked.has(f.id))}
        ${resultCell(rm, rank(d.model, i), rank(d.model, i - 1), false)}
      </a>`;
  };
  const rounds = d.rounds.map((r, n) => {
    const last = idx.get(r.fx[r.fx.length - 1].id), first = idx.get(r.fx[0].id);
    const own = r.fx.find(f => f.h === club || f.a === club);
    const label = d.firstRound ? `${PT() ? 'Rodada' : 'Round'} ${d.firstRound + n}` : `${PT() ? 'Rodada' : 'Round'} ${n + 1}`;
    const days = [...new Set(r.fx.map(f => fmtDate(f.date, { weekday: 'short', day: 'numeric', month: 'short' })))];
    return `<details class="tl-round"${n < OPEN_ROUNDS ? ' open' : ''}>
        <summary class="tl-sum">
          <div class="tl-m"><b>${esc(label)}</b><span class="tl-days">${esc(days.length > 2 ? `${days[0]} - ${days[days.length - 1]}` : days.join(', '))}</span>${own ? `<span class="tl-own">${crest(S.bra.teams, own.h, 'sm')}${crest(S.bra.teams, own.a, 'sm')}</span>` : ''}</div>
          <div class="tl-r"><span class="tl-after">${PT() ? 'após a rodada' : 'after round'}</span>${posDot(rank(d.ideal, last), rank(d.ideal, first - 1))}</div>
          <div class="tl-r"><span class="tl-after">${PT() ? 'após a rodada' : 'after round'}</span>${posDot(rank(d.model, last), rank(d.model, first - 1))}</div>
        </summary>
        ${r.fx.map(row).join('')}
      </details>`;
  }).join('');
  const endBox = (sc, kind) => {
    const fin = sc.ranks[sc.ranks.length - 1], z = zoneOf(fin);
    return `<div class="bk-final${z ? ` z-${z}` : ''}">
        <span class="bk-ft">${kind}</span>
        ${crest(S.bra.teams, club, 'md')}
        <b>${ordinal(fin)}</b>
        <span class="bk-fz">${esc(zoneLabel(fin))}</span>
        <span class="bk-fn">${PT() ? `hoje ${ordinal(d.me.rank)}` : `now ${ordinal(d.me.rank)}`}</span>
      </div>`;
  };
  return `<div class="tl">
      <div class="tl-head"><span>${PT() ? 'Jogo' : 'Match'}</span><span>${PT() ? 'Ideal' : 'Ideal'}</span><span>${PT() ? 'Modelo' : 'Model'}</span></div>
      <div class="tl-row tl-start"><div class="tl-m"><b>${PT() ? 'Hoje' : 'Now'}</b></div><div class="tl-r">${posDot(d.me.rank)}</div><div class="tl-r">${posDot(d.me.rank)}</div></div>
      ${rounds}
      <div class="tl-end">${endBox(d.ideal, PT() ? 'Final ideal' : 'Ideal finish')}${endBox(d.model, PT() ? 'Final pelo modelo' : 'Model finish')}</div>
    </div>`;
}

// The roadmap section for one club's page.
export function roadmapSection(S, club, extra = '') {
  const d = buildScenarios(S, club);
  if (!d) return '';
  const C = rawName(S.bra.teams, club);
  return `<section class="card glass analysis fade-in">
      <div class="card-head"><div><p class="kicker">${PT() ? 'Previsões até o fim do campeonato' : 'Predictions to the end of the season'}</p>
        <h2>${PT() ? `Onde ${o(C)} pode terminar` : `Where ${esc(C)} can finish`}</h2>
        <p>${PT()
          ? `Todos os jogos que faltam, na ordem. Depois de cada um, a posição ${FEM.test(C) ? 'da' : 'do'} ${esc(C)} na tabela: no cenário ideal (os resultados que mais ${FEM.test(C) ? 'a' : 'o'} ajudam) e na previsão do modelo (o resultado mais provável).`
          : `Every remaining match, in order. After each one, where ${esc(C)} would stand in the table: in the ideal scenario (the results that help them most) and on the model's prediction (the most likely result).`}</p></div></div>
      ${timeline(S, club, d)}
      <p class="road-out">${needsParagraph(S, club, d)}</p>
      <p class="muted">${PT() ? '★ favorito claro: mantém a vitória também no cenário ideal. Empates em pontos são decididos pelas regras da CBF: vitórias, saldo de gols, gols marcados, confronto direto e cartões.' : '★ clear favourite: keeps the win in the ideal scenario too. Clubs level on points are separated by the CBF rules: wins, goal difference, goals scored, head-to-head, then cards.'}</p>
      ${extra}
    </section>`;
}

// Lines for a match preview: what each result of this match means for Grêmio / Internacional.
const GOAL = {
  stay: { en: 'stay up', pt: 'escapar do rebaixamento' },
  top12: { en: 'reach the Sul-Americana (top 12)', pt: 'chegar à Sul-Americana (top 12)' },
  top6: { en: 'reach the Libertadores (top 6)', pt: 'chegar à Libertadores (top 6)' },
  title: { en: 'win the title', pt: 'ser campeão' },
};
const chance = z => (z == null ? '–' : z >= 0.995 ? '100%' : z <= 0.005 ? '0%' : pct(z));
export function stakesLines(S, m) {
  const out = [];
  for (const id of [GREMIO, INTER]) {
    const sc = S.braRes?.scenarios?.[id];
    if (!sc || sc.next !== m.id) continue;
    const C = rawName(S.bra.teams, id);
    for (const g of sc.goals) {
      const G = GOAL[g.key], [w, d, l] = g.path[0].r;
      out.push(PT()
        ? `Para ${o(C)} ${G.pt}: vencendo, ${chance(w.z)}; empatando, ${chance(d.z)}; perdendo, ${chance(l.z)}.`
        : `For ${B(C)} to ${G.en}: a win gives ${chance(w.z)}, a draw ${chance(d.z)}, a defeat ${chance(l.z)}.`);
    }
  }
  return out;
}
