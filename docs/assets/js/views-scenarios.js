// Scenarios section for the Grêmio and Internacional pages (shown when the club has two games or fewer left).
// 1. Finds the matches that can change where the club finishes (its own, and those of clubs within reach).
// 2. Tries every combination of their results, under the full league rules (rules.js), and checks whether the
//    exact scores can change the outcome (goal difference, goals scored).
// 3. Groups the combinations into a few plain sentences ("If Grêmio draw and Botafogo don't win: stay up").
import { getLang, ordinal } from './i18n.js';
import { esc, crest, rawName } from './ui.js';
import { tiebreakData } from './rules.js';
import { ranksAlong, probs, argmax, scoreFor, zoneOf } from './views-roadmap.js';

const PT = () => getLang() === 'pt';
const B = s => `<b>${esc(s)}</b>`;
const FEM = /Chapecoense|Ponte Preta|Portuguesa/i;
const art = n => (FEM.test(n) ? 'a' : 'o');
const MAX_CANDS = 7; // matches of nearby clubs tested for whether they matter
const ZONE_ORDER = ['title', 'libertadores', 'sudamericana', 'safe', 'relegation'];
const zoneKey = r => (r === 1 ? 'title' : zoneOf(r) || 'safe');
// Subsets of results a condition can name: 0 home win, 1 draw, 2 away win (club's view for its own games).
const SUBS = [[0], [1], [2], [0, 1], [1, 2], [0, 2], [0, 1, 2]];
// Scores tried for each result, to see whether goals matter.
const OWN_VAR = { 0: [[1, 0], [2, 0], [3, 0], [2, 1], [3, 1]], 1: [[0, 0], [1, 1], [2, 2]] };
const RIV_VAR = { 0: [[1, 0], [3, 0]], 1: [[0, 0], [2, 2]] };
const flip = ([h, a]) => [a, h];
const variants = (table, k) => (k === 2 ? table[0].map(flip) : table[k]);

const memo = new WeakMap();
function build(S, club) {
  const key = String(club);
  const cache = memo.get(S.braRes) || new Map();
  if (cache.has(key)) return cache.get(key);
  const d = compute(S, club);
  if (S.braRes) { cache.set(key, d); memo.set(S.braRes, cache); }
  return d;
}

function compute(S, club) {
  const rows = S.bra?.standings?.groups?.[0]?.rows || [], P = S.braRes?.preds || {};
  const seq = (S.braRes?.fixtures || []).slice().sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const me = rows.find(r => r.id === club), own = seq.filter(f => f.h === club || f.a === club);
  if (!me || !own.length || own.length > 2) return null;
  const tb = tiebreakData(S.bra.matches, S.bra.standings.season, new Set(rows.map(r => r.id)));
  const base = Object.fromEntries(seq.map(f => [f.id, scoreFor(P[f.id], argmax(probs(P[f.id])))]));
  const rankOf = picks => ranksAlong(rows, tb, seq.map(f => ({ f, hg: picks[f.id][0], ag: picks[f.id][1] })), club, true);
  const isOwn = f => f.h === club || f.a === club;
  const toK = (f, v) => (isOwn(f) && f.a === club ? 2 - v : v); // own games use the club's view: 0 win, 1 draw, 2 defeat

  // Matches of clubs within reach on points.
  const reach = 3 * own.length, ptsOf = id => rows.find(r => r.id === id)?.pts ?? -99;
  const near = new Set(rows.filter(r => r.id !== club && Math.abs(r.pts - me.pts) <= reach).map(r => r.id));
  const cands = seq.filter(f => !isOwn(f) && (near.has(f.h) || near.has(f.a)))
    .sort((a, b) => Math.min(Math.abs(ptsOf(a.h) - me.pts), Math.abs(ptsOf(a.a) - me.pts)) - Math.min(Math.abs(ptsOf(b.h) - me.pts), Math.abs(ptsOf(b.a) - me.pts)))
    .slice(0, MAX_CANDS);

  // Every combination with typical scores; a match matters if changing only its result changes the outcome.
  const all = [...own, ...cands], n = all.length, tot = 3 ** n;
  const zoneAt = new Int8Array(tot);
  const digits = (idx, len) => { const d = []; for (let j = 0; j < len; j++) { d.push(idx % 3); idx = Math.floor(idx / 3); } return d; };
  for (let idx = 0; idx < tot; idx++) {
    const dg = digits(idx, n), pk = { ...base };
    all.forEach((f, j) => { pk[f.id] = scoreFor(P[f.id], toK(f, dg[j])); });
    zoneAt[idx] = ZONE_ORDER.indexOf(zoneKey(rankOf(pk)));
  }
  const matters = cands.filter((f, c) => {
    const j = own.length + c, step = 3 ** j;
    for (let idx = 0; idx < tot; idx++) {
      const v = Math.floor(idx / step) % 3;
      for (let w = v + 1; w < 3; w++) if (zoneAt[idx] !== zoneAt[idx + (w - v) * step]) return true;
    }
    return false;
  }).slice(0, 4); // at most four other matches, so the grouping below stays quick

  // Final variables: own games + the matches that matter. For each combination: outcome, positions, and
  // whether the exact scores can change it.
  const V = [...own, ...matters], m = V.length, T = 3 ** m;
  const combos = [];
  const zoneOfPicks = pk => ZONE_ORDER.indexOf(zoneKey(rankOf(pk)));
  // When the exact scores change the outcome of a combination: which margin the club's win needs,
  // possibly depending on the winning margin of one other match (the "partner").
  const goalDetail = (dg, pk, best, worst) => {
    const f0 = V[0];
    if (dg[0] !== 0) return { kind: 'scores', best, worst };
    const ownSc = mg => (f0.h === club ? [mg, 0] : [0, mg]);
    const out = (mg, j, n) => {
      const q = { ...pk, [f0.id]: ownSc(mg) };
      if (j != null) { const k = toK(V[j], dg[j]); q[V[j].id] = k === 0 ? [n, 0] : [0, n]; }
      return zoneOfPicks(q);
    };
    const winners = V.map((f, j) => ({ f, j })).filter(x => x.j > 0 && !isOwn(x.f) && toK(x.f, dg[x.j]) !== 1);
    const partner = winners.find(x => [1, 2, 3, 4, 5].some(mg => new Set([1, 2, 3].map(n => out(mg, x.j, n))).size > 1));
    if (partner) {
      const k = toK(partner.f, dg[partner.j]);
      const needs = [1, 2, 3].map(n => ({ n, m: [1, 2, 3, 4, 5, 6].find(mg => out(mg, partner.j, n) === best) ?? null }));
      return { kind: 'partner', partner: partner.f, winner: k === 0 ? partner.f.h : partner.f.a, needs, best, worst };
    }
    const outs = [1, 2, 3, 4, 5].map(mg => out(mg));
    const need = outs.findIndex(z => z === best);
    if (need >= 0 && outs.slice(need).every(z => z === best)) return { kind: 'margin', need: need + 1, best, worst };
    return { kind: 'scores', best, worst };
  };
  const lightRivals = T * 5 ** own.length * 2 ** matters.length > 60000;
  for (let idx = 0; idx < T; idx++) {
    const dg = digits(idx, m), pk = { ...base };
    V.forEach((f, j) => { pk[f.id] = scoreFor(P[f.id], toK(f, dg[j])); });
    const rank = rankOf(pk), zone = zoneKey(rank);
    // Score variants: own games in full, other games at two scores each.
    const lists = V.map((f, j) => {
      const k = toK(f, dg[j]);
      return isOwn(f) ? variants(OWN_VAR, k) : lightRivals ? [pk[f.id]] : variants(RIV_VAR, k);
    });
    const zones = new Set();
    const walk = (j, cur) => {
      if (j === m) {
        const z = ZONE_ORDER.indexOf(zoneKey(rankOf(cur)));
        zones.add(z);
        return;
      }
      for (const sc of lists[j]) walk(j + 1, { ...cur, [V[j].id]: sc });
    };
    walk(0, pk);
    let label = `z:${zone}`, goal = null;
    if (zones.size > 1) {
      goal = goalDetail(dg, pk, Math.min(...zones), Math.max(...zones));
      label = `g:${goal.kind}:${goal.need ?? ''}:${goal.partner?.id ?? ''}:${(goal.needs || []).map(x => x.m).join(',')}:${goal.best}:${goal.worst}`;
    }
    combos.push({ dg, rank, zone, label, goal });
  }

  // Group combinations with the same outcome into as few conditions as possible (greedy cover by cubes).
  const inCube = (cube, dg) => cube.every((s, j) => SUBS[s].includes(dg[j]));
  const cubes = [];
  const cubeList = [];
  for (let c = 0; c < 7 ** m; c++) cubeList.push(digits7(c, m));
  const groups = new Map();
  combos.forEach((c, i) => { if (!groups.has(c.label)) groups.set(c.label, []); groups.get(c.label).push(i); });
  for (const [label, idxs] of groups) {
    const inG = new Set(idxs), left = new Set(idxs);
    const valid = cubeList.filter(cube => combos.every((c, i) => !inCube(cube, c.dg) || inG.has(i)));
    while (left.size) {
      let best = null;
      // Scenarios never overlap: a cube may only take combinations no other scenario has taken.
      for (const cube of valid) {
        let cover = 0, taken = false;
        for (const i of idxs) if (inCube(cube, combos[i].dg)) { if (left.has(i)) cover++; else { taken = true; break; } }
        if (taken) continue;
        const free = cube.filter(s => s === 6).length;
        if (cover && (!best || cover > best.cover || (cover === best.cover && free > best.free))) best = { cube, cover, free };
      }
      const members = idxs.filter(i => inCube(best.cube, combos[i].dg));
      members.forEach(i => left.delete(i));
      const ranks = members.map(i => combos[i].rank);
      cubes.push({ cube: best.cube, label, goal: combos[members[0]].goal, zone: combos[members[0]].zone, lo: Math.min(...ranks), hi: Math.max(...ranks), members });
    }
  }
  // Model's prediction: the combination of the most likely results.
  const modelDg = V.map(f => { const k = argmax(probs(P[f.id])); return isOwn(f) && f.a === club ? 2 - k : k; });
  const modelIdx = combos.findIndex(c => c.dg.every((v, j) => v === modelDg[j]));
  cubes.forEach(c => { c.model = c.members.includes(modelIdx); });
  const modelCombo = combos[modelIdx] || null;
  cubes.sort((x, y) => Math.min(...SUBS[x.cube[0]]) - Math.min(...SUBS[y.cube[0]]) || SUBS[x.cube[0]].length - SUBS[y.cube[0]].length
    || ZONE_ORDER.indexOf(x.zone) - ZONE_ORDER.indexOf(y.zone));
  const involved = [...new Set([club, ...V.flatMap(f => [f.h, f.a]).filter(id => near.has(id))])];
  return { me, V, cubes, involved, rows, modelCombo };
}
function digits7(c, len) { const d = []; for (let j = 0; j < len; j++) { d.push(c % 7); c = Math.floor(c / 7); } return d; }

// ---------- words ----------
function ownCond(S, club, f, s) {
  const T = id => rawName(S.bra.teams, id), C = T(club), opp = T(f.h === club ? f.a : f.h), key = SUBS[s].join('');
  return PT() ? ({
    0: `${art(C)} ${B(C)} vencer ${art(opp)} ${B(opp)}`, 1: `${art(C)} ${B(C)} empatar com ${art(opp)} ${B(opp)}`, 2: `${art(C)} ${B(C)} perder para ${art(opp)} ${B(opp)}`,
    '01': `${art(C)} ${B(C)} não perder para ${art(opp)} ${B(opp)}`, '12': `${art(C)} ${B(C)} não vencer ${art(opp)} ${B(opp)}`, '02': `${B(C)} x ${B(opp)} não terminar empatado`,
  })[key] : ({
    0: `${B(C)} beat ${B(opp)}`, 1: `${B(C)} draw with ${B(opp)}`, 2: `${B(C)} lose to ${B(opp)}`,
    '01': `${B(C)} avoid defeat against ${B(opp)}`, '12': `${B(C)} don't beat ${B(opp)}`, '02': `${B(C)} v ${B(opp)} has a winner`,
  })[key];
}
function rivalCond(S, f, s) {
  const T = id => rawName(S.bra.teams, id), H = T(f.h), A = T(f.a), key = SUBS[s].join('');
  return PT() ? ({
    0: `${art(H)} ${B(H)} vencer ${art(A)} ${B(A)}`, 2: `${art(A)} ${B(A)} vencer ${art(H)} ${B(H)} fora de casa`, 1: `${B(H)} e ${B(A)} empatarem`,
    '01': `${art(A)} ${B(A)} não vencer ${art(H)} ${B(H)}`, '12': `${art(H)} ${B(H)} não vencer ${art(A)} ${B(A)}`, '02': `${B(H)} x ${B(A)} não terminar empatado`,
  })[key] : ({
    0: `${B(H)} beat ${B(A)}`, 2: `${B(A)} win at ${B(H)}`, 1: `${B(H)} and ${B(A)} draw`,
    '01': `${B(A)} don't win at ${B(H)}`, '12': `${B(H)} don't beat ${B(A)}`, '02': `${B(H)} v ${B(A)} has a winner`,
  })[key];
}
const OUT = {
  title: ['Champions', 'Campeão'], libertadores: ['Libertadores', 'Libertadores'], sudamericana: ['Sul-Americana', 'Sul-Americana'],
  safe: ['Stay up', 'Escapa'], relegation: ['Relegated', 'Rebaixado'],
};
const outWord = z => OUT[ZONE_ORDER[z] ?? z][PT() ? 1 : 0];
const list = xs => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${PT() ? 'e' : 'and'} ${xs[xs.length - 1]}`);

const goalsWord = n => (PT() ? `${n} ${n === 1 ? 'gol' : 'gols'}` : `${n} ${n === 1 ? 'goal' : 'goals'}`);
const outWithPos = (zone, lo, hi) => `${outWord(zone)}${lo ? ` (${lo === hi ? ordinal(lo) : `${ordinal(lo)}-${ordinal(hi)}`})` : ''}`;

// One grouped combination → one or more numbered scenarios, each spelling out the goals needed.
function scenarioLines(S, club, d, c) {
  const T = id => rawName(S.bra.teams, id), C = T(club);
  const own0 = d.V[0];
  const conds = (ownExtra = '') => c.cube.map((s, j) => {
    if (s === 6) {
      const f = d.V[j];
      if (j === 0 && (f.h === club || f.a === club) && c.cube.some(x => x !== 6)) return PT() ? `seja qual for o resultado ${FEM.test(C) ? 'da' : 'do'} ${B(C)}` : `whatever ${B(C)} do`;
      return null;
    }
    const f = d.V[j];
    if (f.h === club || f.a === club) return ownCond(S, club, f, s) + (j === 0 ? ownExtra : '');
    return rivalCond(S, f, s);
  }).filter(Boolean);
  const lead = xs => (xs.length ? `${PT() ? 'Se' : 'If'} ${list(xs)}` : (PT() ? 'Aconteça o que acontecer' : 'Whatever happens'));
  // "By any score" only where the win really is enough; a win that still ends in relegation is just a win.
  const ownWinOnly = c.cube[0] === 0 && c.zone !== 'relegation';
  const anyScore = ownWinOnly ? (PT() ? ' por qualquer placar (1 gol de diferença basta)' : ' by any score (a 1-goal win is enough)') : '';
  if (!c.goal) return [{ text: `${lead(conds(anyScore))}`, out: outWithPos(c.zone, c.lo, c.hi), cls: `z-${c.zone}`, model: c.model }];
  const g = c.goal, best = outWord(g.best), worst = outWord(g.worst);
  if (g.kind === 'margin') {
    const by = PT() ? ` por ${goalsWord(g.need)} de diferença ou mais` : ` by ${goalsWord(g.need)} or more`;
    const less = g.need === 2 ? (PT() ? ' por apenas 1 gol de diferença' : ' by only 1 goal') : (PT() ? ` por menos de ${goalsWord(g.need)} de diferença` : ` by fewer than ${goalsWord(g.need)}`);
    return [
      { text: lead(conds(by)), out: best, cls: `z-${ZONE_ORDER[g.best]}`, model: false },
      { text: lead(conds(less)), out: worst, cls: `z-${ZONE_ORDER[g.worst]}`, model: false },
    ];
  }
  if (g.kind === 'partner') {
    const W = T(g.winner);
    const rows = g.needs.map(x => (x.m == null
      ? (PT() ? `${art(W)} ${B(W)} vence por ${goalsWord(x.n)}: ${art(C)} ${B(C)} não escapa com nenhuma vitória` : `${B(W)} win by ${goalsWord(x.n)}: no win is enough for ${B(C)}`)
      : (PT() ? `${art(W)} ${B(W)} vence por ${goalsWord(x.n)}: ${art(C)} ${B(C)} precisa vencer por ${goalsWord(x.m)} ou mais` : `${B(W)} win by ${goalsWord(x.n)}: ${B(C)} need to win by ${goalsWord(x.m)} or more`)));
    const head = PT() ? `${lead(conds())}, o saldo de gols decide. ${best} se:` : `${lead(conds())}, goal difference decides. ${best} if:`;
    return [{ text: head, sub: rows, out: PT() ? `${best} ou ${worst.toLowerCase()}` : `${best} or ${worst.toLowerCase()}`, cls: 'z-goals', model: false }];
  }
  return [{ text: `${lead(conds())}, ${PT() ? 'o placar exato decide (saldo e gols marcados)' : 'the exact scores decide it (goal difference and goals scored)'}`, out: PT() ? `${best} ou ${worst.toLowerCase()}` : `${best} or ${worst.toLowerCase()}`, cls: 'z-goals', model: false }];
}

// Model's predicted score of a match.
const modelScore = (S, f) => scoreFor(S.braRes?.preds?.[f.id], argmax(probs(S.braRes?.preds?.[f.id])));

export function scenariosSection(S, club) {
  const d = build(S, club);
  if (!d || !d.cubes.length) return '';
  const T = id => rawName(S.bra.teams, id), C = T(club);
  const matchLinks = d.V.map(f => { const [h, a] = modelScore(S, f); return `<a class="scn-m" href="#match/bra.1/${encodeURIComponent(f.id)}">${crest(S.bra.teams, f.h, 'sm')}${esc(T(f.h))} <b>${h}-${a}</b> ${esc(T(f.a))}${crest(S.bra.teams, f.a, 'sm')}</a>`; }).join('');
  const lines = d.cubes.flatMap(c => scenarioLines(S, club, d, c));
  let tagged = false;
  for (const l of lines) { if (l.model && !tagged) tagged = true; else l.model = false; }
  const model = d.modelCombo ? { zone: d.modelCombo.zone, lo: d.modelCombo.rank, hi: d.modelCombo.rank } : null;
  const modelTxt = model ? (PT()
    ? `O modelo prevê ${list(d.V.map(f => { const [h, a] = modelScore(S, f); return `${B(T(f.h))} ${h} x ${a} ${B(T(f.a))}`; }))}. Com esses placares, ${art(C)} ${B(C)}: ${outWithPos(model.zone, model.lo, model.hi).toLowerCase()}.`
    : `The model predicts ${list(d.V.map(f => { const [h, a] = modelScore(S, f); return `${B(T(f.h))} ${h}-${a} ${B(T(f.a))}`; }))}. With those scores, ${B(C)}: ${outWithPos(model.zone, model.lo, model.hi).toLowerCase()}.`) : '';
  return `<section class="card glass analysis fade-in">
      <div class="card-head"><div><p class="kicker">${PT() ? 'Todos os cenários' : 'All scenarios'}</p>
        <h2>${PT() ? `Todos os cenários possíveis ${FEM.test(C) ? 'da' : 'do'} ${esc(C)}` : `Every possible scenario for ${esc(C)}`}</h2>
        <p>${PT() ? `Só estes jogos podem mudar a posição final ${FEM.test(C) ? 'da' : 'do'} ${esc(C)}; os outros não fazem diferença. O placar em cada um é a previsão do modelo.` : `Only these matches can change where ${esc(C)} finish; the other games make no difference. The score on each is the model's prediction.`}</p></div></div>
      <div class="scn-ms">${matchLinks}</div>
      <ol class="scn">${lines.map((l, n) => `<li class="scn-i${l.model ? ' model' : ''}">
          <span class="scn-n">${PT() ? 'Cenário' : 'Scenario'} ${n + 1}</span>
          <span class="scn-c">${l.text}${l.sub ? `<ul class="scn-sub">${l.sub.map(x => `<li>${x}</li>`).join('')}</ul>` : ':'}</span>
          <span class="scn-o ${l.cls}">${l.out}</span>
          ${l.model ? `<span class="scn-tag">${PT() ? 'previsão do modelo' : "model's prediction"}</span>` : ''}
        </li>`).join('')}</ol>
      ${modelTxt ? `<p class="road-out">${modelTxt}</p>` : ''}
    </section>`;
}

// "How the table is decided": the points rule, the tie-breaks, and where the clubs involved stand now.
export function rulesBlock(S, club) {
  const d = build(S, club);
  const T = id => rawName(S.bra.teams, id);
  const rows = (S.bra?.standings?.groups?.[0]?.rows || []).filter(r => (d ? d.involved.includes(r.id) : r.id === club));
  const table = `<table class="scn-t"><tr><th class="l">#</th><th class="l">${PT() ? 'Clube' : 'Club'}</th><th>Pts</th><th>${PT() ? 'V' : 'W'}</th><th>${PT() ? 'SG' : 'GD'}</th><th>${PT() ? 'GP' : 'GF'}</th></tr>
    ${rows.map(r => `<tr class="${r.id === club ? 'me' : ''}"><td class="l">${r.rank}</td><td class="l team">${crest(S.bra.teams, r.id, 'sm')}<span>${esc(T(r.id))}</span></td><td><b>${r.pts}</b></td><td>${r.w}</td><td>${r.gd > 0 ? '+' : ''}${r.gd}</td><td>${r.gf}</td></tr>`).join('')}</table>`;
  return `<div class="scn-rules">
      <h3 class="an-h">${PT() ? 'Como a tabela é decidida' : 'How the table is decided'}</h3>
      <p>${PT() ? 'Vitória vale 3 pontos, empate 1 e derrota 0. Em caso de empate em pontos, o desempate é: 1) mais vitórias, 2) melhor saldo de gols, 3) mais gols marcados, 4) confronto direto (só entre dois clubes), 5) menos cartões vermelhos, 6) menos cartões amarelos, 7) sorteio.' : 'A win is worth 3 points, a draw 1 and a defeat 0. Clubs level on points are separated by: 1) more wins, 2) better goal difference, 3) more goals scored, 4) head-to-head (two clubs only), 5) fewer red cards, 6) fewer yellow cards, 7) a draw of lots.'}</p>
      ${rows.length > 1 ? `<p class="muted">${PT() ? 'Como estão os clubes envolvidos:' : 'Where the clubs involved stand now:'}</p><div class="table-wrap">${table}</div>` : ''}
    </div>`;
}
