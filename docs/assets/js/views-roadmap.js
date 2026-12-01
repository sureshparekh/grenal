// Roadmap section for the Grêmio and Internacional pages: every remaining published match of the league,
// in kick-off order, grouped by round. For each match, two results side by side:
//   Ideal: the result that lifts the club highest (a clear favourite, 75%+, still wins).
//   Model: the most likely result.
// and after each one, where the club would stand in the table. The final positions close the timeline.
import { getLang, pct, fmtDate, fmtTime, ordinal, t } from './i18n.js';
import { GREMIO, INTER, LEAGUES } from './api.js';
import { esc, crest, rawName } from './ui.js';

const PT = () => getLang() === 'pt';
const B = s => `<b>${esc(s)}</b>`;
const FEM = /Chapecoense|Ponte Preta|Portuguesa/i;
const o = n => (FEM.test(n) ? `a ${B(n)}` : `o ${B(n)}`);
const ZONES = LEAGUES.find(l => l.id === 'bra.1').zones;
const zoneOf = r => ZONES.find(([a, b]) => r >= a && r <= b)?.[2] || null;
const FAV = 0.75; // a side this likely to win keeps the win even in the ideal scenario
const OPEN_ROUNDS = 2; // rounds shown expanded; later rounds start collapsed

// ---------- table arithmetic ----------
function rankAfter(rows, results, club) {
  const tb = new Map(rows.map(r => [r.id, { id: r.id, pts: r.pts, w: r.w, gd: r.gd, gf: r.gf, r0: r.rank }]));
  for (const { f, hg, ag } of results) {
    const H = tb.get(f.h), A = tb.get(f.a);
    if (!H || !A) continue;
    H.gf += hg; A.gf += ag; H.gd += hg - ag; A.gd += ag - hg;
    if (hg > ag) { H.pts += 3; H.w++; } else if (hg < ag) { A.pts += 3; A.w++; } else { H.pts++; A.pts++; }
  }
  // Brasileirão order: points, wins, goal difference, goals scored.
  const order = [...tb.values()].sort((x, y) => y.pts - x.pts || y.w - x.w || y.gd - x.gd || y.gf - x.gf || x.r0 - y.r0);
  return order.findIndex(x => x.id === club) + 1;
}
const probs = pr => (pr ? [pr.pH, pr.pD, pr.pA] : [1 / 3, 1 / 3, 1 / 3]);
const argmax = v => v.indexOf(Math.max(...v));
// Most likely scoreline for a result (0 home win, 1 draw, 2 away win) from the model's score grid.
function scoreFor(pr, k) {
  let best = null;
  (pr?.grid || []).forEach((row, h) => row.forEach((p, a) => {
    if ((k === 0 && h > a) || (k === 1 && h === a) || (k === 2 && h < a)) if (!best || p > best.p) best = { p, h, a };
  }));
  return best ? [best.h, best.a] : [[1, 0], [1, 1], [0, 1]][k];
}

// ---------- scenarios ----------
// A table that results are applied to one at a time, giving the club's position after each.
function ranksAlong(rows, seq, club) {
  const tb = new Map(rows.map(r => [r.id, { id: r.id, pts: r.pts, w: r.w, gd: r.gd, gf: r.gf, r0: r.rank }]));
  const out = [];
  for (const { f, hg, ag } of seq) {
    const H = tb.get(f.h), A = tb.get(f.a);
    if (H && A) {
      H.gf += hg; A.gf += ag; H.gd += hg - ag; A.gd += ag - hg;
      if (hg > ag) { H.pts += 3; H.w++; } else if (hg < ag) { A.pts += 3; A.w++; } else { H.pts++; A.pts++; }
    }
    const order = [...tb.values()].sort((x, y) => y.pts - x.pts || y.w - x.w || y.gd - x.gd || y.gf - x.gf || x.r0 - y.r0);
    out.push(order.findIndex(x => x.id === club) + 1);
  }
  return out;
}

function buildScenarios(S, club) {
  const rows = S.bra?.standings?.groups?.[0]?.rows || [], P = S.braRes?.preds || {};
  const me = rows.find(r => r.id === club);
  const seq = (S.braRes?.fixtures || []).slice()
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || ((b.h === club || b.a === club) - (a.h === club || a.a === club)) || String(a.id).localeCompare(String(b.id)));
  if (!me || !seq.some(f => f.h === club || f.a === club)) return null;
  const res = (f, k) => { const [hg, ag] = scoreFor(P[f.id], k); return { f, k, hg, ag }; };
  const along = picks => ranksAlong(rows, seq.map(f => res(f, picks[f.id])), club);
  const finalRank = picks => rankAfter(rows, seq.map(f => res(f, picks[f.id])), club);

  const model = Object.fromEntries(seq.map(f => [f.id, argmax(probs(P[f.id]))]));
  // Ideal: for each match, the result that leaves the club highest at the end; ties go to the result that
  // keeps it higher right after that match, then to the likelier result. A clear favourite keeps its win.
  const ideal = { ...model }, locked = new Set();
  for (const f of seq) {
    const p = probs(P[f.id]);
    if (p[0] >= FAV) { ideal[f.id] = 0; locked.add(f.id); } else if (p[2] >= FAV) { ideal[f.id] = 2; locked.add(f.id); }
  }
  for (let pass = 0; pass < 2; pass++) {
    seq.forEach((f, i) => {
      if (locked.has(f.id)) return;
      const p = probs(P[f.id]);
      let best = null;
      for (const k of [0, 1, 2]) {
        const pk = { ...ideal, [f.id]: k };
        const fin = finalRank(pk), now = rankAfter(rows, seq.slice(0, i + 1).map(g => res(g, pk[g.id])), club);
        if (!best || fin < best.fin || (fin === best.fin && (now < best.now || (now === best.now && p[k] > p[best.k])))) best = { k, fin, now };
      }
      ideal[f.id] = best.k;
    });
  }
  // Rounds: a new round starts when a club would play twice.
  const rounds = [];
  let cur = null;
  for (const f of seq) {
    if (!cur || cur.teams.has(f.h) || cur.teams.has(f.a)) { cur = { fx: [], teams: new Set() }; rounds.push(cur); }
    cur.fx.push(f); cur.teams.add(f.h); cur.teams.add(f.a);
  }
  const gp = rows.map(r => r.gp), sameGp = Math.min(...gp) === Math.max(...gp);
  return {
    me, seq, rounds, locked, firstRound: sameGp ? gp[0] + 1 : null,
    ideal: { picks: ideal, ranks: along(ideal), res: f => res(f, ideal[f.id]) },
    model: { picks: model, ranks: along(model), res: f => res(f, model[f.id]) },
  };
}

// ---------- rendering ----------
function zoneLabel(rank) {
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
    return `<div class="tl-row${mine ? ' mine' : ''}">
        <div class="tl-m"><span class="tl-time">${esc(fmtTime(f.date))}</span>${team(f.h, same && rm.k === 0)}<span class="tl-v">${PT() ? 'x' : 'v'}</span>${team(f.a, same && rm.k === 2)}</div>
        ${resultCell(ri, rank(d.ideal, i), rank(d.ideal, i - 1), d.locked.has(f.id))}
        ${resultCell(rm, rank(d.model, i), rank(d.model, i - 1), false)}
      </div>`;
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
export function roadmapSection(S, club) {
  const d = buildScenarios(S, club);
  if (!d) return '';
  const C = rawName(S.bra.teams, club);
  const fi = d.ideal.ranks[d.ideal.ranks.length - 1], fm = d.model.ranks[d.model.ranks.length - 1];
  const word = r => `${ordinal(r)} (${zoneLabel(r).toLowerCase()})`;
  return `<section class="card glass analysis fade-in">
      <div class="card-head"><div><p class="kicker">${PT() ? 'Caminho até o fim do campeonato' : 'Road to the end of the season'}</p>
        <h2>${PT() ? `Onde ${o(C)} pode terminar` : `Where ${esc(C)} can finish`}</h2>
        <p>${PT()
          ? `Todos os jogos que faltam, na ordem. Depois de cada um, a posição ${FEM.test(C) ? 'da' : 'do'} ${esc(C)} na tabela: no cenário ideal (os resultados que mais ${FEM.test(C) ? 'a' : 'o'} ajudam) e na previsão do modelo (o resultado mais provável).`
          : `Every remaining match, in order. After each one, where ${esc(C)} would stand in the table: in the ideal scenario (the results that help them most) and on the model's prediction (the most likely result).`}</p></div></div>
      ${timeline(S, club, d)}
      <p class="muted">${PT() ? '★ favorito claro: mantém a vitória também no cenário ideal.' : '★ clear favourite: keeps the win in the ideal scenario too.'}</p>
      <p class="road-out">${PT()
        ? `No cenário ideal, ${o(C)} termina em ${word(fi)}. Pela previsão do modelo, termina em ${word(fm)}.`
        : `In the ideal scenario ${B(C)} finish ${word(fi)}. On the model's prediction they finish ${word(fm)}.`}</p>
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
