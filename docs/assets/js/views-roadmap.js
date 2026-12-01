// Roadmap section for the Grêmio and Internacional pages. For every target still open
// (stay up, Sul-Americana, Libertadores, title):
//   1. the ideal scenario: match cards with the result the club needs highlighted
//   2. what the model predicts: each match's result chances and what each result means for the club
//   3. how the model sees it ending: overall chance, most likely final-day picture, projected table
// Built from the season simulation's recorded results (worker.js → scenarios()).
import { getLang, pct, fmtDate, fmtTime, num, ordinal } from './i18n.js';
import { GREMIO, INTER } from './api.js';
import { esc, crest, rawName } from './ui.js';

const PT = () => getLang() === 'pt';
const B = s => `<b>${esc(s)}</b>`;
const FEM = /Chapecoense|Ponte Preta|Portuguesa/i;
const O = n => (FEM.test(n) ? `A ${B(n)}` : `O ${B(n)}`);
const o = n => (FEM.test(n) ? `a ${B(n)}` : `o ${B(n)}`);
const day = iso => fmtDate(iso, { weekday: 'long', day: 'numeric', month: 'long' });

const GOAL = {
  stay: { en: 'stay up', pt: 'escapar do rebaixamento', titleEn: 'Staying up', titlePt: 'Fugir do rebaixamento', doneEn: 'safe', donePt: 'salvo' },
  top12: { en: 'reach the Sul-Americana (top 12)', pt: 'chegar à Sul-Americana (top 12)', titleEn: 'Sul-Americana place', titlePt: 'Vaga na Sul-Americana', doneEn: 'qualified', donePt: 'classificado' },
  top6: { en: 'reach the Libertadores (top 6)', pt: 'chegar à Libertadores (top 6)', titleEn: 'Libertadores place', titlePt: 'Vaga na Libertadores', doneEn: 'qualified', donePt: 'classificado' },
  title: { en: 'win the title', pt: 'ser campeão', titleEn: 'The title', titlePt: 'O título', doneEn: 'champions', donePt: 'campeão' },
};
const chance = z => (z == null ? '–' : z >= 0.995 ? '100%' : z <= 0.005 ? '0%' : pct(z));
const tone = z => (z == null ? '' : z >= 0.8 ? 'good' : z <= 0.2 ? 'bad' : 'mid');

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

// Publisher-style match card. chips: [{ label, p, z, ideal }] for home win / draw / away win.
function matchCard(S, f, { needText, chips, highlight }) {
  const T = id => rawName(S.bra.teams, id);
  const side = id => `<div class="rm-side${highlight?.includes(id) ? ' hl' : ''}">${crest(S.bra.teams, id, 'md')}<b>${esc(T(id))}</b></div>`;
  return `<article class="rm-card">
    <div class="rm-meta"><span>${esc(fmtDate(f.date, { weekday: 'short', day: 'numeric', month: 'short' }))} · ${esc(fmtTime(f.date))}</span></div>
    <div class="rm-teams">${side(f.h)}<span class="rm-vs">${PT() ? 'x' : 'v'}</span>${side(f.a)}</div>
    ${needText ? `<div class="rm-need">${needText}</div>` : ''}
    ${chips ? `<div class="rm-chips">${chips.map(c => `<div class="rm-chip ${tone(c.z)}${c.ideal ? ' ideal' : ''}">
        <span class="rm-cl">${esc(c.label)}</span>${c.p != null ? `<b class="rm-cp">${pct(c.p)}</b>` : ''}
        ${c.z !== undefined ? `<span class="rm-cz">→ ${chance(c.z)}</span>` : ''}${c.ideal ? `<span class="rm-tag">${PT() ? 'ideal' : 'ideal'}</span>` : ''}</div>`).join('')}</div>` : ''}
  </article>`;
}

function goalSection(S, club, g, scn) {
  const T = id => rawName(S.bra.teams, id), C = T(club), G = GOAL[g.key], P = S.braRes.preds || {};
  const done = PT() ? G.donePt : G.doneEn, aim = PT() ? G.pt : G.en;
  const own = g.path, single = own.length === 1;
  const labels = f => [PT() ? `Vitória ${T(f.h)}` : `${T(f.h)} win`, PT() ? 'Empate' : 'Draw', PT() ? `Vitória ${T(f.a)}` : `${T(f.a)} win`];
  // Ideal results of the rival matches (judged after the club's own win).
  // Only rival matches whose result really changes the picture (at least 5 points between best and worst case).
  const rivals = g.others.slice(0, single ? 3 : 4).map(f => {
    const v = (single ? f.by[0] : f.all).map(x => (x == null ? -1 : x)), best = Math.max(...v);
    const set = [0, 1, 2].filter(k => v[k] >= best - 0.05);
    return { f, v, set, spread: best - Math.min(...v.filter(x => x >= 0)) };
  }).filter(x => x.spread >= 0.05);
  const usefulRivals = rivals.filter(x => x.set.length < 3);

  // ---------- 1. ideal scenario ----------
  let bestZ = null;
  if (g.joint && usefulRivals.length >= 2 && single) {
    let n = 0, h = 0;
    for (const a of usefulRivals[0].set) for (const b of usefulRivals[1].set) { const c = g.joint[0][a][b]; n += c.n; h += (c.z || 0) * c.n; }
    bestZ = n >= 30 ? h / n : null;
  }
  // Qualification path: own match(es) → helpful rival results → outcome, each step with a side branch.
  const P0 = S.braRes.preds || {};
  const steps = [];
  for (const pth of own) {
    const [w, d, l] = pth.r, pr = P0[pth.id], pw = pr ? (pth.home ? pr.pH : pr.pA) : w.p;
    const mustWin = d.z <= 0.005 && l.z <= 0.005;
    const elseZ = (d.p + l.p) ? ((d.z || 0) * d.p + (l.z || 0) * l.p) / (d.p + l.p) : null;
    steps.push({ f: pth, hl: club, label: PT() ? `${C} vence` : `${C} win`, p: pw,
      branch: mustWin ? (PT() ? 'Empate ou derrota: fim das chances' : 'Draw or defeat: chances over') : `${PT() ? 'Sem vitória' : 'No win'}: ${chance(elseZ)}`, bad: mustWin });
  }
  for (const x of usefulRivals.slice(0, 2)) {
    const pr = P0[x.f.id], probs = pr ? [pr.pH, pr.pD, pr.pA] : [1 / 3, 1 / 3, 1 / 3];
    const pGood = x.set.reduce((t, k) => t + probs[k], 0), badSet = [0, 1, 2].filter(k => !x.set.includes(k));
    const pBad = badSet.reduce((t, k) => t + probs[k], 0);
    const zBad = pBad ? badSet.reduce((t, k) => t + (x.v[k] < 0 ? 0 : x.v[k]) * probs[k], 0) / pBad : null;
    const hlId = x.set.length === 1 ? (x.set[0] === 0 ? x.f.h : x.set[0] === 2 ? x.f.a : null) : !x.set.includes(2) ? x.f.h : !x.set.includes(0) ? x.f.a : null;
    steps.push({ f: x.f, hl: hlId, label: eventText(x.f, x.set, T, true).replace(/<[^>]+>/g, ''), p: pGood,
      branch: `${PT() ? 'Se não' : 'If not'}: ${chance(zBad)}`, bad: zBad != null && zBad <= 0.2 });
  }
  let pathP = null;
  if (single && g.joint && usefulRivals.length >= 2) {
    const tot = g.joint.flat(2).reduce((t, c) => t + c.n, 0);
    let n = 0;
    for (const a2 of usefulRivals[0].set) for (const b2 of usefulRivals[1].set) n += g.joint[0][a2][b2].n;
    pathP = n / tot;
  }
  const pathHtml = `<div class="qpath" role="img" aria-label="${esc(PT() ? 'Caminho para o objetivo' : 'Path to the target')}">
    ${steps.map((st, i) => `<div class="qstep">
        <div class="qnode">
          <span class="qnum">${i + 1}</span>
          <div class="qteams">${crest(S.bra.teams, st.f.h, 'sm')}<span>${esc(T(st.f.h))} ${PT() ? 'x' : 'v'} ${esc(T(st.f.a))}</span>${crest(S.bra.teams, st.f.a, 'sm')}</div>
          <div class="qneed">${st.hl ? crest(S.bra.teams, st.hl, 'sm') : ''}<b>${esc(st.label)}</b><span class="qp">${st.p != null ? pct(st.p) : ''}</span></div>
          <div class="qbranch ${st.bad ? 'bad' : 'mid'}">↳ ${esc(st.branch)}</div>
        </div>
        <span class="qarrow" aria-hidden="true">→</span>
      </div>`).join('')}
    <div class="qend ${bestZ != null && bestZ >= 0.95 ? 'good' : 'mid'}">
      <span class="qend-t">${esc(done.toUpperCase())}</span>
      <b>${chance(bestZ ?? (single ? own[0].r[0].z : g.p))}</b>
      ${pathP != null ? `<span class="qend-p">${PT() ? 'chance deste caminho' : 'chance of this path'}: ${pct(pathP)}</span>` : ''}
    </div>
  </div>`;
  const story = [];
  if (single) {
    const [w, d, l] = own[0].r;
    if (d.z <= 0.005 && l.z <= 0.005) story.push(PT() ? `${O(C)} chega à última rodada dependendo de uma vitória: só os três pontos mantêm viva a chance de ${aim}.` : `${B(C)} go into the final round needing a win: only three points keep their hopes to ${aim} alive.`);
    if (usefulRivals.length) story.push(PT() ? `Mesmo vencendo, ${o(C)} depende de outros resultados, porque os rivais diretos ainda podem passar na pontuação ou nos critérios de desempate (vitórias, saldo de gols e gols marcados).` : `Even with a win, ${B(C)} depend on other results, because direct rivals can still pass them on points or on the tie-breakers (wins, then goal difference, then goals scored).`);
  } else {
    story.push(PT() ? `${O(C)} tem ${own.length} jogos pela frente.` : `${B(C)} have ${own.length} games left.`);
  }
  if (g.safe != null || g.likely != null) story.push(PT() ? `Hoje com ${g.now} pontos, ${o(C)} precisa chegar a ${g.likely} pontos para ficar ${done} na maioria das simulações${g.safe != null && g.safe !== g.likely ? `, e ${g.safe} para ter quase certeza` : ''}.` : `On ${g.now} points now, ${B(C)} need to reach ${g.likely} points to be ${done} in most simulations${g.safe != null && g.safe !== g.likely ? `, and ${g.safe} to be almost certain` : ''}.`);
  const ideal = `<section class="card glass analysis fade-in">
      <div class="card-head"><div><p class="kicker">${esc(PT() ? G.titlePt : G.titleEn)} · ${PT() ? 'cenário ideal' : 'ideal scenario'}</p><h2>${PT() ? `O que precisa acontecer para ${o(C)} ${aim}` : `What has to happen for ${esc(C)} to ${aim}`}</h2></div></div>
      ${story.map(s => `<p>${s}</p>`).join('')}
      ${pathHtml}
      ${bestZ != null ? `<p class="road-out">${PT() ? `Com todos esses resultados, ${o(C)} fica ${done} em ${chance(bestZ)} das simulações.` : `With all of these results, ${B(C)} are ${done} in ${chance(bestZ)} of simulations.`}</p>` : ''}
      <p class="muted">${PT() ? `Tudo se decide até ${day(own[own.length - 1].date)}.` : `It will all be decided by ${day(own[own.length - 1].date)}.`}</p>
    </section>`;

  // ---------- 2. what the model predicts ----------
  const ownPred = own.map(pth => {
    const pr = P[pth.id], L = labels(pth), clubSide = pth.home ? [0, 1, 2] : [2, 1, 0];
    const chips = [0, 1, 2].map(k => ({ label: L[k], p: pr ? [pr.pH, pr.pD, pr.pA][k] : null, z: pth.r[clubSide.indexOf(k)]?.z, ideal: k === (pth.home ? 0 : 2) }));
    return matchCard(S, pth, { chips, highlight: [club] });
  }).join('');
  const rivalPred = rivals.map(x => {
    const pr = P[x.f.id], L = labels(x.f);
    const chips = [0, 1, 2].map(k => ({ label: L[k], p: pr ? [pr.pH, pr.pD, pr.pA][k] : null, z: x.v[k] < 0 ? null : x.v[k], ideal: x.set.length < 3 && x.set.includes(k) }));
    return matchCard(S, x.f, { chips });
  }).join('');
  let combos = '';
  if (single && g.joint && usefulRivals.length >= 2) {
    const [x1, x2] = usefulRivals, rows = [];
    const comp = s => [0, 1, 2].filter(k => !s.includes(k));
    const tot = g.joint.flat(2).reduce((s, c) => s + c.n, 0);
    const cell = (rs, s1, s2) => { let n = 0, h = 0; for (const r of rs) for (const a of s1) for (const b of s2) { const c = g.joint[r][a][b]; n += c.n; h += (c.z || 0) * c.n; } return { n, z: n ? h / n : null }; };
    const W = PT() ? `${O(C)} vence` : `${B(C)} win`;
    const ev = (x, s) => eventText(x.f, s, T);
    const add = (label, c) => { if (c.n) rows.push({ label, p: c.n / tot, z: c.z }); };
    add(`${W}, ${ev(x1, x1.set)} ${PT() ? 'e' : 'and'} ${ev(x2, x2.set)}`, cell([0], x1.set, x2.set));
    add(`${W}, ${PT() ? 'mas' : 'but'} ${ev(x1, comp(x1.set))}`, cell([0], comp(x1.set), x2.set));
    add(`${W}, ${PT() ? 'mas' : 'but'} ${ev(x2, comp(x2.set))}`, cell([0], x1.set, comp(x2.set)));
    add(`${W}, ${PT() ? 'mas' : 'but'} ${ev(x1, comp(x1.set))} ${PT() ? 'e' : 'and'} ${ev(x2, comp(x2.set))}`, cell([0], comp(x1.set), comp(x2.set)));
    add(PT() ? `${O(C)} não vence` : `${B(C)} don't win`, cell([1, 2], [0, 1, 2], [0, 1, 2]));
    const max = Math.max(...rows.map(r => r.p));
    combos = `<h3 class="an-h">${PT() ? 'Combinações possíveis e chance de cada uma' : 'Possible combinations and how likely each is'}</h3>
      <div class="combo-list">${rows.map(r => `<div class="combo ${tone(r.z)}"><span class="combo-l">${r.label}</span>
        <span class="combo-bar"><i style="width:${(r.p / max) * 100}%"></i></span><b class="combo-p">${pct(r.p)}</b><span class="combo-z">→ ${chance(r.z)} ${esc(done)}</span></div>`).join('')}</div>`;
  }
  const pred = `<section class="card glass analysis">
      <div class="card-head"><div><p class="kicker">${PT() ? 'Previsão do modelo' : 'Model forecast'}</p><h2>${PT() ? 'Os resultados mais prováveis' : 'How those matches are likely to go'}</h2><p>${PT() ? `Em cada jogo: a chance de cada resultado e, depois da seta, a chance ${FEM.test(C) ? 'da' : 'do'} ${esc(C)} ${aim} se ele acontecer.` : `For each match: how likely each result is, and after the arrow, ${esc(C)}'s chance to ${aim} if it happens.`}</p></div></div>
      <div class="rm-grid">${ownPred}${rivalPred}</div>
      ${combos}
    </section>`;

  // ---------- 3. how the model sees it ending ----------
  const sim = S.braRes.sim, rows = S.bra.standings.groups[0]?.rows || [];
  const relevant = rows.filter(r => {
    const t = sim?.teams?.[r.id]; if (!t) return false;
    const z = g.key === 'stay' ? t.zones.relegation : g.key === 'top12' ? t.pos.slice(0, 12).reduce((a, b) => a + b, 0) : g.key === 'top6' ? t.pos.slice(0, 6).reduce((a, b) => a + b, 0) : t.pos[0];
    return r.id === club || (z > 0.01 && z < 0.99);
  });
  const tableRows = relevant.map(r => {
    const t = sim.teams[r.id];
    const z = g.key === 'stay' ? 1 - t.zones.relegation : g.key === 'top12' ? t.pos.slice(0, 12).reduce((a, b) => a + b, 0) : g.key === 'top6' ? t.pos.slice(0, 6).reduce((a, b) => a + b, 0) : t.pos[0];
    return `<tr class="${r.id === club ? 'hl' : ''}" style="${r.id === club ? `--hlc:${club === GREMIO ? 'var(--gre)' : 'var(--int)'}` : ''}"><td class="l">${ordinal(r.rank)}</td><td class="team l">${crest(S.bra.teams, r.id)}<span>${esc(T(r.id))}</span></td><td>${r.pts}</td><td>${num(t.xPts, 1)}</td>
      <td class="l"><span class="zbar"><i style="width:${z * 100}%" class="${tone(z)}"></i></span></td><td><b>${chance(z)}</b></td></tr>`;
  }).join('');
  // Single most likely final-day picture: the club's most likely result and each rival match's most likely result.
  let likely = '';
  if (single) {
    const pr0 = P[own[0].id], pth = own[0];
    const k0 = pr0 ? [pr0.pH, pr0.pD, pr0.pA].indexOf(Math.max(pr0.pH, pr0.pD, pr0.pA)) : 0;
    const res = (f, k) => (k === 0 ? (PT() ? `vitória ${FEM.test(T(f.h)) ? 'da' : 'do'} ${esc(T(f.h))}` : `${esc(T(f.h))} win`) : k === 1 ? (PT() ? 'empate' : 'a draw') : (PT() ? `vitória ${FEM.test(T(f.a)) ? 'da' : 'do'} ${esc(T(f.a))}` : `${esc(T(f.a))} win`));
    const ownR = pth.home ? k0 : 2 - k0;
    const parts = [`${esc(T(pth.h))} ${PT() ? 'x' : 'v'} ${esc(T(pth.a))}: ${res(pth, k0)}`].concat(rivals.slice(0, 2).map(x => { const pr = P[x.f.id]; const k = pr ? [pr.pH, pr.pD, pr.pA].indexOf(Math.max(pr.pH, pr.pD, pr.pA)) : 0; return `${esc(T(x.f.h))} ${PT() ? 'x' : 'v'} ${esc(T(x.f.a))}: ${res(x.f, k)}`; }));
    // Chance in that exact picture: use the joint table when the two rival matches shown are the two it covers.
    let zl = pth.r[ownR].z;
    if (g.joint && rivals.length >= 2 && rivals[0].f.id === g.others[0].id && rivals[1].f.id === g.others[1].id) {
      const ks = rivals.slice(0, 2).map(x => { const pr = P[x.f.id]; return pr ? [pr.pH, pr.pD, pr.pA].indexOf(Math.max(pr.pH, pr.pD, pr.pA)) : 0; });
      const c = g.joint[ownR][ks[0]][ks[1]];
      if (c.n >= 30) zl = c.z;
    }
    likely = `<p>${PT() ? 'O cenário isolado mais provável' : 'The single most likely picture'}: ${parts.join('; ')}. ${PT() ? `Nesse caso, a chance ${FEM.test(C) ? 'da' : 'do'} ${esc(C)} seria de ${chance(zl)}.` : `In that case ${esc(C)}'s chance would be ${chance(zl)}.`}</p>`;
  }
  const end = `<section class="card glass analysis">
      <div class="card-head"><div><p class="kicker">${PT() ? 'Como o modelo vê o final' : 'How the model sees it ending'}</p><h2>${PT() ? `Chance ${FEM.test(C) ? 'da' : 'do'} ${esc(C)} ${aim}` : `${esc(C)}'s chance to ${aim}`}: ${pct(g.p)}</h2></div></div>
      ${likely}
      <div class="table-wrap"><table class="rm-table"><tr><th class="l">#</th><th class="l">${PT() ? 'Clube' : 'Club'}</th><th>Pts</th><th>${PT() ? 'Pts finais (média)' : 'Final pts (avg)'}</th><th class="l" colspan="2">${PT() ? `Chance de ${aim}` : `Chance to ${aim}`}</th></tr>${tableRows}</table></div>
      <p class="muted">${PT() ? 'Baseado em 10.000 simulações dos jogos restantes.' : 'Based on 10,000 simulations of the remaining matches.'}</p>
    </section>`;
  return `<div class="rm-block">${ideal}${pred}${end}</div>`;
}

// The roadmap section for one club's page.
export function roadmapSection(S, club) {
  const sc = S.braRes?.scenarios?.[club];
  if (!sc || !sc.goals.length) return '';
  const C = rawName(S.bra.teams, club);
  return `<div class="rm-head"><h2>${PT() ? `Caminho ${FEM.test(C) ? 'da' : 'do'} ${esc(C)}` : `${esc(C)}'s roadmap`}</h2><p class="sub">${PT() ? 'O que precisa acontecer, o que o modelo prevê e como a temporada deve terminar.' : 'What has to happen, what the model predicts, and how the season is likely to end.'}</p></div>`
    + sc.goals.map(g => goalSection(S, club, g, sc)).join('');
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
