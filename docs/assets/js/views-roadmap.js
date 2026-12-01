// Roadmap section for the Grêmio and Internacional pages. For every target still open
// (stay up, Sul-Americana, Libertadores, title), two grids of the deciding matches:
//   1. the ideal scenario: the result the club needs in each match, and where that leads
//   2. what the model predicts: the most likely result of the same matches, and where that leads
// Built from the season simulation's recorded results (worker.js → scenarios()).
import { getLang, pct, fmtDate } from './i18n.js';
import { GREMIO, INTER } from './api.js';
import { esc, crest, rawName } from './ui.js';

const PT = () => getLang() === 'pt';
const B = s => `<b>${esc(s)}</b>`;
const FEM = /Chapecoense|Ponte Preta|Portuguesa/i;
const O = n => (FEM.test(n) ? `A ${B(n)}` : `O ${B(n)}`);
const o = n => (FEM.test(n) ? `a ${B(n)}` : `o ${B(n)}`);
const day = iso => fmtDate(iso, { weekday: 'long', day: 'numeric', month: 'long' });

const GOAL = {
  stay: { en: 'stay up', pt: 'escapar do rebaixamento', titleEn: 'Staying up', titlePt: 'Fugir do rebaixamento', doneEn: 'safe', donePt: 'salvo', failEn: 'relegated', failPt: 'rebaixado' },
  top12: { en: 'reach the Sul-Americana (top 12)', pt: 'chegar à Sul-Americana (top 12)', titleEn: 'Sul-Americana place', titlePt: 'Vaga na Sul-Americana', doneEn: 'qualified', donePt: 'classificado', failEn: 'misses out', failPt: 'fica fora' },
  top6: { en: 'reach the Libertadores (top 6)', pt: 'chegar à Libertadores (top 6)', titleEn: 'Libertadores place', titlePt: 'Vaga na Libertadores', doneEn: 'qualified', donePt: 'classificado', failEn: 'misses out', failPt: 'fica fora' },
  title: { en: 'win the title', pt: 'ser campeão', titleEn: 'The title', titlePt: 'O título', doneEn: 'champions', donePt: 'campeão', failEn: 'not champions', failPt: 'não é campeão' },
};
const chance = z => (z == null ? '–' : z >= 0.995 ? '100%' : z <= 0.005 ? '0%' : pct(z));

// A set of results of one match, in words: 0 home win, 1 draw, 2 away win.
// Portuguese uses the subjunctive after "Ajuda se…" (sub = true) and the indicative in combinations.
function eventText(f, set, T, sub = false) {
  const H = T(f.h), A = T(f.a), k = [...set].sort().join('');
  const v = sub ? { win: 'vencer', draw: 'empatarem' } : { win: 'vence', draw: 'empatam' };
  return ({
    0: PT() ? `${o(H)} ${v.win} ${o(A)}` : `${B(H)} beat ${B(A)}`,
    2: PT() ? `${o(A)} ${v.win} fora` : `${B(A)} win away`,
    1: PT() ? `${o(H)} e ${o(A)} ${v.draw}` : `${B(H)} and ${B(A)} draw`,
    '01': PT() ? `${o(A)} não ${v.win}` : `${B(A)} don't win`,
    '12': PT() ? `${o(H)} não ${v.win}` : `${B(H)} don't win`,
    '02': PT() ? (sub ? 'não houver empate' : 'não há empate') : 'no draw',
  })[k] || (PT() ? 'qualquer resultado' : 'any result');
}

// One grid: numbered match nodes joined by arrows, ending in the outcome node.
// steps: [{ f, hl, label, note, cls }], end: { word, cls, sub }
function pathGrid(S, steps, end, aria) {
  const T = id => rawName(S.bra.teams, id);
  return `<div class="qpath" role="img" aria-label="${esc(aria)}">
    ${steps.map((st, i) => `<div class="qstep">
        <div class="qnode ${st.cls || ''}">
          <span class="qnum">${i + 1}</span>
          <div class="qdate">${esc(fmtDate(st.f.date, { weekday: 'short', day: 'numeric', month: 'short' }))}</div>
          <div class="qteams">${crest(S.bra.teams, st.f.h, 'sm')}<span>${esc(T(st.f.h))} ${PT() ? 'x' : 'v'} ${esc(T(st.f.a))}</span>${crest(S.bra.teams, st.f.a, 'sm')}</div>
          <div class="qneed">${st.hl ? crest(S.bra.teams, st.hl, 'sm') : '<span class="qdraw">=</span>'}<b>${esc(st.label)}</b></div>
          ${st.note ? `<div class="qbranch ${st.noteCls || ''}">${esc(st.note)}</div>` : ''}
        </div>
        <span class="qarrow" aria-hidden="true">→</span>
      </div>`).join('')}
    <div class="qend ${end.cls}">
      <span class="qend-t">${esc(PT() ? 'Final' : 'Ends')}</span>
      <b>${esc(end.word)}</b>
      ${end.sub ? `<span class="qend-p">${esc(end.sub)}</span>` : ''}
    </div>
  </div>`;
}

function goalSection(S, club, g) {
  const T = id => rawName(S.bra.teams, id), C = T(club), G = GOAL[g.key], P = S.braRes.preds || {};
  const done = PT() ? G.donePt : G.doneEn, fail = PT() ? G.failPt : G.failEn, aim = PT() ? G.pt : G.en;
  const own = g.path, single = own.length === 1;
  // Outcome in words: decided either way, or still hanging on other results.
  const open = PT() ? 'depende de outros jogos' : 'depends on other results';
  const word = z => (z == null ? open : z >= 0.9 ? done : z <= 0.1 ? fail : open);
  const cls = z => (z == null ? 'mid' : z >= 0.9 ? 'good' : z <= 0.1 ? 'bad' : 'mid');
  const resLabel = (f, k) => (k === 1 ? (PT() ? 'Empate' : 'Draw') : PT() ? `Vitória ${FEM.test(T(k === 0 ? f.h : f.a)) ? 'da' : 'do'} ${T(k === 0 ? f.h : f.a)}` : `${T(k === 0 ? f.h : f.a)} win`);
  const argmax = id => { const pr = P[id]; if (!pr) return 0; const v = [pr.pH, pr.pD, pr.pA]; return v.indexOf(Math.max(...v)); };

  // Rival matches whose result really changes the picture, and the results that help.
  const rivals = g.others.slice(0, single ? 3 : 4).map(f => {
    const v = (single ? f.by[0] : f.all).map(x => (x == null ? -1 : x)), best = Math.max(...v);
    const set = [0, 1, 2].filter(k => v[k] >= best - 0.05);
    return { f, v, set, spread: best - Math.min(...v.filter(x => x >= 0)) };
  }).filter(x => x.spread >= 0.05 && x.set.length < 3).slice(0, 2);

  // Chance of the target given the club's result(s) and results of the two rival matches (joint table).
  const jointZ = (rs, s1, s2) => {
    if (!single || !g.joint || rivals.length < 2 || g.others.length < 2) return null;
    const [x1, x2] = rivals;
    let swap;
    if (x1.f.id === g.others[0].id && x2.f.id === g.others[1].id) swap = false;
    else if (x1.f.id === g.others[1].id && x2.f.id === g.others[0].id) swap = true;
    else return null;
    let n = 0, h = 0;
    for (const r of rs) for (const a of s1) for (const b of s2) { const c = swap ? g.joint[r][b][a] : g.joint[r][a][b]; n += c.n; h += (c.z || 0) * c.n; }
    return n >= 30 ? h / n : null;
  };
  const otherwise = PT() ? 'Se não' : 'If not';

  // ---------- ideal path ----------
  const ideal = [];
  for (const pth of own) {
    const [, d, l] = pth.r;
    const elseZ = (d.p + l.p) ? ((d.z || 0) * d.p + (l.z || 0) * l.p) / (d.p + l.p) : null;
    ideal.push({ f: pth, hl: club, label: PT() ? `${FEM.test(C) ? "A" : "O"} ${C} vence` : `${C} win`,
      note: `${otherwise}: ${word(elseZ)}`, noteCls: cls(elseZ) });
  }
  for (const x of rivals) {
    const badSet = [0, 1, 2].filter(k => !x.set.includes(k));
    const pr = P[x.f.id], probs = pr ? [pr.pH, pr.pD, pr.pA] : [1 / 3, 1 / 3, 1 / 3];
    const pBad = badSet.reduce((t, k) => t + probs[k], 0);
    const zBad = pBad ? badSet.reduce((t, k) => t + (x.v[k] < 0 ? 0 : x.v[k]) * probs[k], 0) / pBad : null;
    const hl = x.set.length === 1 ? (x.set[0] === 0 ? x.f.h : x.set[0] === 2 ? x.f.a : null) : !x.set.includes(2) ? x.f.h : !x.set.includes(0) ? x.f.a : null;
    ideal.push({ f: x.f, hl, label: eventText(x.f, x.set, T).replace(/<[^>]+>/g, '').replace(/^./, c => c.toUpperCase()),
      note: `${otherwise}: ${word(zBad)}`, noteCls: cls(zBad) });
  }
  let idealZ = jointZ([0], rivals[0]?.set || [], rivals[1]?.set || []);
  if (idealZ == null) idealZ = single ? (rivals.length === 1 ? Math.max(...rivals[0].v) : own[0].r[0].z) : own[own.length - 1].r[0].z;

  // ---------- model's predicted path ----------
  const model = [];
  const ownKs = own.map(pth => argmax(pth.id));
  own.forEach((pth, i) => {
    const k = ownKs[i], ok = k === (pth.home ? 0 : 2);
    model.push({ f: pth, hl: k === 1 ? null : k === 0 ? pth.h : pth.a, label: resLabel(pth, k), cls: ok ? 'ok' : 'miss',
      note: ok ? (PT() ? '✓ Como precisa' : '✓ As needed') : (PT() ? `✗ Não é o que ${FEM.test(C) ? 'a' : 'o'} ${C} precisa` : `✗ Not what ${C} need`), noteCls: ok ? 'good' : 'bad' });
  });
  const rivKs = rivals.map(x => argmax(x.f.id));
  rivals.forEach((x, i) => {
    const k = rivKs[i], ok = x.set.includes(k);
    model.push({ f: x.f, hl: k === 1 ? null : k === 0 ? x.f.h : x.f.a, label: resLabel(x.f, k), cls: ok ? 'ok' : 'miss',
      note: ok ? (PT() ? '✓ Ajuda' : '✓ Helps') : (PT() ? '✗ Atrapalha' : '✗ Hurts'), noteCls: ok ? 'good' : 'bad' });
  });
  let modelZ = null;
  if (single) {
    const ownR = own[0].home ? ownKs[0] : 2 - ownKs[0];
    modelZ = jointZ([ownR], [rivKs[0]], [rivKs[1]]);
    if (modelZ == null) modelZ = rivals.length ? (rivals[0].f.by?.[ownR]?.[rivKs[0]] ?? own[0].r[ownR].z) : own[0].r[ownR].z;
  } else {
    modelZ = g.p;
  }

  // ---------- text ----------
  const story = [];
  if (single) {
    const [, d, l] = own[0].r;
    if (d.z <= 0.005 && l.z <= 0.005) story.push(PT() ? `${O(C)} chega à última rodada precisando vencer: só os três pontos mantêm viva a chance de ${aim}.` : `${B(C)} go into the final round needing a win: only three points keep their hopes to ${aim} alive.`);
    if (rivals.length) story.push(PT() ? `Mesmo vencendo, ${o(C)} depende de outros resultados, porque os rivais diretos ainda podem passar na pontuação ou nos critérios de desempate.` : `Even with a win, ${B(C)} depend on other results, because direct rivals can still pass them on points or on the tie-breakers.`);
  } else {
    story.push(PT() ? `${O(C)} tem ${own.length} jogos pela frente.` : `${B(C)} have ${own.length} games left.`);
    if (g.likely != null) story.push(PT() ? `Hoje com ${g.now} pontos, ${o(C)} deve precisar chegar a ${g.likely} pontos.` : `On ${g.now} points now, ${B(C)} should need to reach ${g.likely} points.`);
  }
  const verdict = modelZ != null && modelZ >= 0.9
    ? (PT() ? `Se tudo sair como o modelo prevê, ${o(C)} termina ${done}.` : `If everything goes the way the model expects, ${B(C)} finish ${done}.`)
    : modelZ != null && modelZ <= 0.1
      ? (PT() ? `Se tudo sair como o modelo prevê, ${o(C)} termina ${fail}.` : `If everything goes the way the model expects, ${B(C)} ${g.key === 'stay' ? 'are relegated' : fail}.`)
      : (PT() ? `Se tudo sair como o modelo prevê, o destino ${FEM.test(C) ? 'da' : 'do'} ${B(C)} ainda depende de outros jogos.` : `If everything goes the way the model expects, ${B(C)}'s fate still depends on the other results.`);

  return `<section class="card glass analysis fade-in">
      <div class="card-head"><div><p class="kicker">${esc(PT() ? G.titlePt : G.titleEn)}</p><h2>${PT() ? `O que precisa acontecer para ${o(C)} ${aim}` : `What has to happen for ${esc(C)} to ${aim}`}</h2></div></div>
      ${story.map(t => `<p>${t}</p>`).join('')}
      <h3 class="an-h">${PT() ? 'Cenário ideal' : 'Ideal scenario'}</h3>
      ${pathGrid(S, ideal, { word: word(idealZ), cls: cls(idealZ), sub: PT() ? 'se tudo isso acontecer' : 'if all of this happens' }, PT() ? 'Cenário ideal' : 'Ideal scenario')}
      <h3 class="an-h">${PT() ? 'O que o modelo prevê' : 'What the model predicts'}</h3>
      ${pathGrid(S, model, { word: word(modelZ), cls: cls(modelZ), sub: PT() ? 'previsão do modelo' : "model's forecast" }, PT() ? 'Previsão do modelo' : 'Model forecast')}
      <p class="road-out">${verdict}</p>
      <p class="muted">${PT() ? `Tudo se decide até ${day(own[own.length - 1].date)}.` : `It will all be decided by ${day(own[own.length - 1].date)}.`}</p>
    </section>`;
}

// The roadmap section for one club's page.
export function roadmapSection(S, club) {
  const sc = S.braRes?.scenarios?.[club];
  if (!sc || !sc.goals.length) return '';
  const C = rawName(S.bra.teams, club);
  return `<div class="rm-head"><h2>${PT() ? `Caminho ${FEM.test(C) ? 'da' : 'do'} ${esc(C)}` : `${esc(C)}'s roadmap`}</h2><p class="sub">${PT() ? 'O cenário ideal e o que o modelo prevê, jogo a jogo.' : 'The ideal scenario and what the model predicts, match by match.'}</p></div>`
    + sc.goals.map(g => goalSection(S, club, g)).join('');
}

// Lines for a match preview: what each result of this match means for Grêmio / Internacional.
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
