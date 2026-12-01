// Roadmap section for the Grêmio and Internacional pages: two brackets of the matches that decide
// the club's final position, drawn like a tournament bracket.
//   1. Ideal scenario: the results that lift the club highest (a clear favourite, 75%+, still wins).
//   2. What the model predicts: the most likely result of every match.
// Each match feeds a dot with the club's table position after its own result plus that result; dots join
// pairwise, each join adding all results under it, and the centre shows the final position.
import { getLang, pct, fmtDate, ordinal, t } from './i18n.js';
import { GREMIO, INTER, LEAGUES } from './api.js';
import { esc, crest, rawName } from './ui.js';

const PT = () => getLang() === 'pt';
const B = s => `<b>${esc(s)}</b>`;
const FEM = /Chapecoense|Ponte Preta|Portuguesa/i;
const o = n => (FEM.test(n) ? `a ${B(n)}` : `o ${B(n)}`);
const ZONES = LEAGUES.find(l => l.id === 'bra.1').zones;
const zoneOf = r => ZONES.find(([a, b]) => r >= a && r <= b)?.[2] || null;
const FAV = 0.75; // a side this likely to win keeps the win even in the ideal scenario
const MAX_LEAVES = 8;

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
function buildScenarios(S, club) {
  const rows = S.bra?.standings?.groups?.[0]?.rows || [], fx = S.braRes?.fixtures || [], P = S.braRes?.preds || {};
  const own = fx.filter(f => f.h === club || f.a === club);
  const me = rows.find(r => r.id === club);
  if (!me || !own.length) return null;
  const res = (f, k) => { const [hg, ag] = scoreFor(P[f.id], k); return { f, k, hg, ag }; };
  const modelK = new Map(fx.map(f => [f.id, argmax(probs(P[f.id]))]));
  const finalRank = picks => rankAfter(rows, fx.map(f => res(f, picks.get(f.id))), club);

  // Matches that can move the club: its own, and those of clubs within reach on points.
  const reach = 3 * own.length;
  const near = new Set(rows.filter(r => r.id !== club && Math.abs(r.pts - me.pts) <= reach).map(r => r.id));
  const ownWin = new Map(modelK);
  for (const f of own) ownWin.set(f.id, f.h === club ? 0 : 2);
  const spread = f => {
    let s = 0;
    for (const base of [modelK, ownWin]) {
      const rk = [0, 1, 2].map(k => finalRank(new Map(base).set(f.id, k)));
      s = Math.max(s, Math.max(...rk) - Math.min(...rk));
    }
    return s;
  };
  const ptsOf = id => rows.find(r => r.id === id)?.pts ?? 0;
  const rivals = fx.filter(f => !own.includes(f) && (near.has(f.h) || near.has(f.a)))
    .map(f => ({ f, s: spread(f), gap: Math.min(...[f.h, f.a].filter(id => near.has(id)).map(id => Math.abs(ptsOf(id) - me.pts))) }))
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s || a.gap - b.gap)
    .slice(0, Math.max(0, MAX_LEAVES - own.length)).map(x => x.f);
  const shown = [...own.slice(0, MAX_LEAVES), ...rivals].slice(0, MAX_LEAVES)
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || (own.includes(b) - own.includes(a)));

  // Ideal: start from the model, then pick for each shown match the result that leaves the club highest
  // (ties go to the result that also keeps the club higher on its own, then to the likelier result).
  // A clear favourite keeps its win.
  const ownRes = picks => own.filter(f => shown.includes(f)).map(f => res(f, picks.get(f.id)));
  const alone = (f, k) => rankAfter(rows, [...ownRes(ideal).filter(r => r.f !== f), res(f, k)], club);
  const ideal = new Map(modelK), locked = new Set();
  for (const f of shown) {
    const p = probs(P[f.id]);
    if (p[0] >= FAV) { ideal.set(f.id, 0); locked.add(f.id); } else if (p[2] >= FAV) { ideal.set(f.id, 2); locked.add(f.id); }
  }
  for (let pass = 0; pass < 3; pass++) {
    for (const f of shown) {
      if (locked.has(f.id)) continue;
      const p = probs(P[f.id]);
      let best = null;
      for (const k of [0, 1, 2]) {
        const rk = finalRank(new Map(ideal).set(f.id, k)), a1 = alone(f, k);
        if (!best || rk < best.rk || (rk === best.rk && (a1 < best.a1 || (a1 === best.a1 && p[k] > p[best.k])))) best = { k, rk, a1 };
      }
      ideal.set(f.id, best.k);
    }
  }
  const scen = picks => ({
    final: finalRank(picks),
    // The club's own result(s) always count, so the positions build up towards the final one.
    at: ids => rankAfter(rows, shown.filter(f => ids.includes(f.id) || own.includes(f)).map(f => res(f, picks.get(f.id))), club),
    res: f => res(f, picks.get(f.id)),
  });
  return { me, shown, locked, ideal: scen(ideal), model: scen(modelK) };
}

// ---------- bracket rendering ----------
const tree = leaves => {
  if (leaves.length === 1) return { leaf: leaves[0], ids: [leaves[0].id] };
  const m = Math.ceil(leaves.length / 2), a = tree(leaves.slice(0, m)), b = tree(leaves.slice(m));
  return { kids: [a, b], ids: [...a.ids, ...b.ids] };
};

function zoneLabel(rank) {
  if (rank === 1) return PT() ? 'Campeão' : 'Champions';
  const z = zoneOf(rank);
  return z ? t(z) : PT() ? 'Salvo' : 'Safe';
}

function posDot(rank, now) {
  const z = zoneOf(rank), mv = rank < now ? ' up' : rank > now ? ' down' : '';
  return `<span class="bk-pos${z ? ` z-${z}` : ''}${mv}" title="${esc(`${ordinal(rank)} · ${zoneLabel(rank)}`)}">${ordinal(rank)}</span>`;
}

function leafCard(S, f, r, club, tag) {
  const T = id => rawName(S.bra.teams, id);
  const row = (id, g, win) => `<div class="bk-t${win ? ' w' : ''}${id === club ? ' me' : ''}">${crest(S.bra.teams, id, 'sm')}<span>${esc(T(id))}</span><b>${g}</b></div>`;
  return `<div class="bk-m">
      <div class="bk-d">${esc(fmtDate(f.date, { weekday: 'short', day: 'numeric', month: 'short' }))}${tag ? ` · <em>${esc(tag)}</em>` : ''}</div>
      ${row(f.h, r.hg, r.hg > r.ag)}${row(f.a, r.ag, r.ag > r.hg)}
    </div>`;
}

function nodeHtml(S, node, sc, ctx) {
  if (node.leaf) {
    const f = node.leaf;
    return `<div class="bk-n leaf">${leafCard(S, f, sc.res(f), ctx.club, ctx.tag(f))}<i class="bk-l"></i>${posDot(sc.at(node.ids), ctx.now)}</div>`;
  }
  return `<div class="bk-n"><div class="bk-kids">${node.kids.map(k => nodeHtml(S, k, sc, ctx)).join('')}</div><i class="bk-l"></i>${posDot(sc.at(node.ids), ctx.now)}</div>`;
}

function bracket(S, club, d, sc, kind) {
  const leaves = d.shown, half = Math.ceil(leaves.length / 2);
  const ctx = { club, now: d.me.rank, tag: f => (kind === 'ideal' && d.locked.has(f.id) ? (PT() ? 'favorito' : 'favourite') : '') };
  const L = tree(leaves.slice(0, half)), R = leaves.length > 1 ? tree(leaves.slice(half)) : null;
  const z = zoneOf(sc.final);
  const aria = kind === 'ideal' ? (PT() ? 'Chave do cenário ideal' : 'Ideal scenario bracket') : (PT() ? 'Chave da previsão do modelo' : 'Model forecast bracket');
  return `<div class="bk-wrap"><div class="bk" role="img" aria-label="${esc(aria)}">
      <div class="bk-side l">${nodeHtml(S, L, sc, ctx)}</div>
      <i class="bk-to"></i>
      <div class="bk-final${z ? ` z-${z}` : ''}">
        <span class="bk-ft">${PT() ? 'Posição final' : 'Final position'}</span>
        ${crest(S.bra.teams, club, 'md')}
        <b>${ordinal(sc.final)}</b>
        <span class="bk-fz">${esc(zoneLabel(sc.final))}</span>
        <span class="bk-fn">${PT() ? `hoje ${ordinal(d.me.rank)}` : `now ${ordinal(d.me.rank)}`}</span>
      </div>
      ${R ? `<i class="bk-to"></i><div class="bk-side r">${nodeHtml(S, R, sc, ctx)}</div>` : ''}
    </div></div>`;
}

// The roadmap section for one club's page.
export function roadmapSection(S, club) {
  const d = buildScenarios(S, club);
  if (!d) return '';
  const C = rawName(S.bra.teams, club);
  const word = r => `${ordinal(r)} (${zoneLabel(r).toLowerCase()})`;
  return `<section class="card glass analysis fade-in">
      <div class="card-head"><div><p class="kicker">${PT() ? 'Caminho até o fim do campeonato' : 'Road to the end of the season'}</p>
        <h2>${PT() ? `Onde ${o(C)} pode terminar` : `Where ${esc(C)} can finish`}</h2>
        <p>${PT() ? `Cada círculo mostra a posição ${FEM.test(C) ? 'da' : 'do'} ${esc(C)} na tabela com o seu próprio resultado e os resultados ligados a ele. O quadro do meio mostra a posição final.` : `Each circle shows where ${esc(C)} would sit in the table after their own result and the results joined to it. The centre box is the final position.`}</p></div></div>
      <h3 class="an-h">${PT() ? 'Cenário ideal' : 'Ideal scenario'}</h3>
      <p class="muted">${PT() ? `Os resultados que levam ${o(C)} mais alto. Jogos com um favorito claro ficam com o favorito.` : `The results that lift ${B(C)} highest. Matches with a clear favourite go to the favourite.`}</p>
      ${bracket(S, club, d, d.ideal, 'ideal')}
      <h3 class="an-h">${PT() ? 'O que o modelo prevê' : 'What the model predicts'}</h3>
      <p class="muted">${PT() ? 'O resultado mais provável de cada jogo, segundo o modelo.' : 'The most likely result of every match, according to the model.'}</p>
      ${bracket(S, club, d, d.model, 'model')}
      <p class="road-out">${PT()
        ? `No cenário ideal, ${o(C)} termina em ${word(d.ideal.final)}. Pela previsão do modelo, termina em ${word(d.model.final)}.`
        : `In the ideal scenario ${B(C)} finish ${word(d.ideal.final)}. On the model's forecast they finish ${word(d.model.final)}.`}</p>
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
