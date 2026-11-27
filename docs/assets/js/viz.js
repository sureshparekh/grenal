// Match-prediction graphics: scoreline grid, winning margins, goal distributions, scenarios,
// factor tug-of-war, team comparison, form strip, goal timing and model-vs-market dots.
// Home side = var(--home) (blue), away side = var(--away) (orange), draw = var(--draw) (grey).
import { getLang, pct, num } from './i18n.js';
import { esc } from './ui.js';

const PT = () => getLang() === 'pt';
const tip = s => `data-tip="${esc(s)}"`;

// ---------- derived numbers ----------
export function margins(grid) {
  // index 0..6: away by 3+, away by 2, away by 1, draw, home by 1, home by 2, home by 3+
  const m = new Array(7).fill(0);
  grid.forEach((row, x) => row.forEach((p, y) => { const d = Math.max(-3, Math.min(3, x - y)); m[d + 3] += p; }));
  return m;
}
const topScores = (grid, pred) => grid.flatMap((r, x) => r.map((p, y) => ({ x, y, p }))).filter(c => pred(c.x, c.y)).sort((a, b) => b.p - a.p);
const sc = c => `${c.x === 5 ? '5+' : c.x}-${c.y === 5 ? '5+' : c.y}`;

// Named scenarios, from the full scoreline distribution.
export function scenarios(grid, H, A) {
  const S = [
    { key: 'h1', f: (x, y) => x - y === 1, side: 'home', en: `${H} win by one goal`, pt: `Vitória do ${H} por um gol`, den: 'A tight home win, often decided by a single moment.', dpt: 'Vitória apertada do mandante, muitas vezes decidida em um lance.' },
    { key: 'h2', f: (x, y) => x - y >= 2, side: 'home', en: `${H} win by two or more`, pt: `Vitória do ${H} por dois ou mais`, den: 'The home side imposes itself and pulls clear.', dpt: 'O mandante se impõe e abre vantagem.' },
    { key: 'd0', f: (x, y) => x === y && x <= 1, side: 'draw', en: 'Low-scoring draw', pt: 'Empate com poucos gols', den: 'Few chances on either side; 0-0 or 1-1.', dpt: 'Poucas chances para os dois lados; 0-0 ou 1-1.' },
    { key: 'd2', f: (x, y) => x === y && x >= 2, side: 'draw', en: 'Score draw (2-2 or higher)', pt: 'Empate com gols (2-2 ou mais)', den: 'An open game that ends level.', dpt: 'Jogo aberto que termina empatado.' },
    { key: 'a1', f: (x, y) => y - x === 1, side: 'away', en: `${A} win by one goal`, pt: `Vitória do ${A} por um gol`, den: 'The visitors edge it.', dpt: 'O visitante vence no detalhe.' },
    { key: 'a2', f: (x, y) => y - x >= 2, side: 'away', en: `${A} win by two or more`, pt: `Vitória do ${A} por dois ou mais`, den: 'A clear away win, the biggest upset scenario.', dpt: 'Vitória clara do visitante, o cenário de maior zebra.' },
  ];
  return S.map(s => {
    const cells = topScores(grid, s.f);
    return { ...s, p: cells.reduce((a, c) => a + c.p, 0), scores: cells.slice(0, 3) };
  }).sort((a, b) => b.p - a.p);
}

// ---------- 1. scoreline grid ----------
export function scoreGrid(grid, H, A) {
  const max = Math.max(...grid.flat());
  const best = topScores(grid, () => true)[0];
  const head = `<div class="sg-corner">${esc(H)} ↓ · ${esc(A)} →</div>` + [0, 1, 2, 3, 4, 5].map(y => `<div class="sg-h">${y === 5 ? '5+' : y}</div>`).join('');
  const rows = grid.map((row, x) => `<div class="sg-h">${x === 5 ? '5+' : x}</div>` + row.map((p, y) => {
    const col = x > y ? 'var(--home)' : x === y ? 'var(--draw)' : 'var(--away)';
    const a = p <= 0 ? 0 : Math.min(1, Math.pow(p / max, 0.75));
    const ink = a > 0.62 ? '#fff' : 'var(--ink-2)';
    const isBest = best && best.x === x && best.y === y;
    return `<div class="sg-c${isBest ? ' best' : ''}" style="--c:${col};--a:${a.toFixed(3)};color:${ink}" ${tip(`${esc(H)} ${x === 5 ? '5+' : x} - ${y === 5 ? '5+' : y} ${esc(A)}: <b>${pct(p, 1)}</b>`)}>${p >= 0.015 ? Math.round(p * 100) : ''}</div>`;
  }).join('')).join('');
  return `<div class="sgrid" role="img" aria-label="${esc(PT() ? 'Probabilidade de cada placar' : 'Probability of each scoreline')}">${head}${rows}</div>
    <div class="legend"><span><i class="band" style="background:var(--home);opacity:.7"></i>${esc(PT() ? `Vitória do ${H}` : `${H} win`)}</span><span><i class="band" style="background:var(--draw)"></i>${esc(PT() ? 'Empate' : 'Draw')}</span><span><i class="band" style="background:var(--away);opacity:.7"></i>${esc(PT() ? `Vitória do ${A}` : `${A} win`)}</span><span class="muted">${esc(PT() ? 'Números = % de chance. Contorno = placar mais provável.' : 'Numbers = % chance. Outlined = single most likely score.')}</span></div>`;
}

// ---------- 2. winning margins ----------
export function marginChart(grid, H, A) {
  const m = margins(grid), max = Math.max(...m);
  const labels = PT()
    ? [`${A} por 3+`, `${A} por 2`, `${A} por 1`, 'Empate', `${H} por 1`, `${H} por 2`, `${H} por 3+`]
    : [`${A} by 3+`, `${A} by 2`, `${A} by 1`, 'Draw', `${H} by 1`, `${H} by 2`, `${H} by 3+`];
  const cols = m.map((p, i) => {
    const c = i < 3 ? 'var(--away)' : i === 3 ? 'var(--draw)' : 'var(--home)';
    return `<div class="mg-col" ${tip(`${esc(labels[i])}: <b>${pct(p, 1)}</b>`)}><span class="mg-v">${pct(p)}</span><span class="mg-bar" style="height:${(p / max) * 100}%;background:${c}"></span><span class="mg-l">${esc(labels[i])}</span></div>`;
  }).join('');
  return `<div class="margins" role="img" aria-label="${esc(PT() ? 'Probabilidade por margem de vitória' : 'Probability by winning margin')}">${cols}</div>`;
}

// ---------- 3. goals each side scores ----------
export function goalsButterfly(gH, gA, H, A) {
  const max = Math.max(...gH, ...gA);
  const lab = k => (k === 4 ? '4+' : String(k));
  const rows = [0, 1, 2, 3, 4].map(k => `<div class="bf-row">
      <span class="bf-v">${pct(gH[k])}</span><span class="bf-l"><i style="width:${(gH[k] / max) * 100}%;background:var(--home)" ${tip(`${esc(H)} ${PT() ? 'marca' : 'score'} ${lab(k)}: <b>${pct(gH[k], 1)}</b>`)}></i></span>
      <span class="bf-k">${lab(k)}</span>
      <span class="bf-r"><i style="width:${(gA[k] / max) * 100}%;background:var(--away)" ${tip(`${esc(A)} ${PT() ? 'marca' : 'score'} ${lab(k)}: <b>${pct(gA[k], 1)}</b>`)}></i></span><span class="bf-v">${pct(gA[k])}</span></div>`).join('');
  return `<div class="butterfly"><div class="bf-row bf-head"><span></span><span class="bf-l"><b>${esc(H)}</b></span><span class="bf-k">${esc(PT() ? 'gols' : 'goals')}</span><span class="bf-r"><b>${esc(A)}</b></span><span></span></div>${rows}</div>`;
}

// ---------- 4. scenarios ----------
export function scenarioCards(list) {
  const max = Math.max(...list.map(s => s.p));
  return `<div class="scenarios">${list.map((s, i) => `<div class="scn${i === 0 ? ' lead' : ''}">
      <div class="scn-top"><span class="scn-dot" style="background:var(--${s.side === 'home' ? 'home' : s.side === 'away' ? 'away' : 'draw'})"></span><b>${esc(PT() ? s.pt : s.en)}</b><span class="scn-p">${pct(s.p)}</span></div>
      <div class="scn-bar"><i style="width:${(s.p / max) * 100}%;background:var(--${s.side === 'home' ? 'home' : s.side === 'away' ? 'away' : 'draw'})"></i></div>
      <div class="scn-d">${esc(PT() ? s.dpt : s.den)} ${s.scores.length ? `${PT() ? 'Placares típicos' : 'Typical scores'}: ${s.scores.map(c => `${sc(c)} (${pct(c.p)})`).join(', ')}.` : ''}</div>
    </div>`).join('')}</div>`;
}

export function goalBands(grid) {
  let lo = 0, mid = 0, hi = 0;
  grid.forEach((r, x) => r.forEach((p, y) => { const t = x + y; if (t <= 2) lo += p; else if (t <= 4) mid += p; else hi += p; }));
  const seg = (p, label, c) => `<span style="flex:${Math.max(p, 0.001)};background:${c}" ${tip(`${esc(label)}: <b>${pct(p, 1)}</b>`)}></span>`;
  const L = PT() ? ['0 a 2 gols', '3 ou 4 gols', '5 ou mais'] : ['0 to 2 goals', '3 or 4 goals', '5 or more'];
  return `<div class="pbar tall">${seg(lo, L[0], 'var(--seq-1)')}${seg(mid, L[1], 'var(--seq-2)')}${seg(hi, L[2], 'var(--seq-3)')}</div>
    <div class="plegend three"><span><i style="background:var(--seq-1)"></i>${esc(L[0])} <b>${pct(lo)}</b></span><span><i style="background:var(--seq-2)"></i>${esc(L[1])} <b>${pct(mid)}</b></span><span><i style="background:var(--seq-3)"></i>${esc(L[2])} <b>${pct(hi)}</b></span></div>`;
}

// ---------- 5. tug of war: factors pulling toward each side ----------
export function tugOfWar(factors, H, A, names) {
  if (!factors?.length) return '';
  const max = Math.max(0.2, ...factors.map(f => Math.abs(f.tilt)));
  const rows = factors.map(f => {
    const w = (Math.abs(f.tilt) / max) * 50, home = f.tilt >= 0;
    const val = `${f.tilt >= 0 ? '+' : '−'}${num(Math.abs(f.tilt), 2)}`;
    return `<div class="tug-row" ${tip(`${esc(names[f.g] || f.g)}: ${home ? esc(H) : esc(A)} ${val} ${PT() ? 'gols de saldo esperado' : 'expected goal difference'}`)}>
      <span class="tug-l">${esc(names[f.g] || f.g)}</span>
      <span class="tug-track"><span class="tug-mid"></span><i style="${home ? `left:50%;width:${w}%;background:var(--home)` : `left:${50 - w}%;width:${w}%;background:var(--away)`}"></i></span>
      <span class="tug-v">${esc(home ? H : A)} ${val}</span></div>`;
  }).join('');
  return `<div class="tug"><div class="tug-head"><span></span><span class="tug-sides"><b>← ${esc(A)}</b><b>${esc(H)} →</b></span><span></span></div>${rows}</div>
    <p class="note">${esc(PT() ? 'Quanto cada grupo de fatores desloca o saldo de gols esperado, em gols, em relação a um jogo típico. Barras para a direita favorecem o mandante; para a esquerda, o visitante.' : 'How far each group of factors shifts the expected goal difference, in goals, compared with a typical match. Bars to the right favour the home side; to the left, the away side.')}</p>`;
}

// ---------- 6. team comparison (mirrored bars) ----------
// items: [{ label, h, a, d (decimals), lowerBetter, lo, hi }]: bars are scaled to a typical league range [lo, hi].
export function compareBars(items, H, A) {
  const w = (v, i) => Math.max(4, Math.min(100, ((v - (i.lo ?? 0)) / ((i.hi ?? Math.max(i.h, i.a)) - (i.lo ?? 0))) * 100));
  const rows = items.filter(i => i.h != null && i.a != null && !Number.isNaN(i.h) && !Number.isNaN(i.a)).map(i => {
    const hb = i.lowerBetter ? i.h < i.a : i.h > i.a, ab = i.lowerBetter ? i.a < i.h : i.a > i.h;
    return `<div class="cmp-row">
      <b class="cmp-v${hb ? ' win' : ''}">${num(i.h, i.d)}</b>
      <span class="cmp-l"><i style="width:${w(i.h, i)}%;background:var(--home);opacity:${hb ? 1 : 0.45}"></i></span>
      <span class="cmp-k">${esc(i.label)}${i.lowerBetter ? ` <span class="muted">(${PT() ? 'menor é melhor' : 'lower is better'})</span>` : ''}</span>
      <span class="cmp-r"><i style="width:${w(i.a, i)}%;background:var(--away);opacity:${ab ? 1 : 0.45}"></i></span>
      <b class="cmp-v${ab ? ' win' : ''}">${num(i.a, i.d)}</b></div>`;
  }).join('');
  return `<div class="cmp"><div class="cmp-row cmp-head"><b class="cmp-v">${esc(H)}</b><span></span><span class="cmp-k"></span><span></span><b class="cmp-v">${esc(A)}</b></div>${rows}</div>`;
}

// ---------- 7. form strip ----------
// results: [{ res: 'W'|'D'|'L', score: '2-1', opp, home }]
export function formStrip(results) {
  if (!results?.length) return '<span class="muted">–</span>';
  return `<div class="fstrip">${results.map(r => `<span class="fchip ${r.res}" ${tip(`${r.home ? (PT() ? 'Casa' : 'Home') : (PT() ? 'Fora' : 'Away')} ${PT() ? 'x' : 'v'} ${esc(r.opp)}: <b>${esc(r.score)}</b>`)}><b>${esc(r.score)}</b><small>${esc(r.oppAbbr || r.opp.slice(0, 3).toUpperCase())}${r.home ? '' : ' ✈'}</small></span>`).join('')}</div>`;
}

// ---------- 8. goal timing ----------
export function timingChart(gs, name) {
  if (!gs?.n) return '';
  const lab = ['0-15', '15-30', '30-45', '45-60', '60-75', '75-90'];
  const max = Math.max(1, ...gs.gf, ...gs.ga);
  const cols = lab.map((l, i) => `<div class="tm-col" ${tip(`${l}': ${PT() ? 'marcou' : 'scored'} <b>${gs.gf[i]}</b>, ${PT() ? 'sofreu' : 'conceded'} <b>${gs.ga[i]}</b>`)}>
      <span class="tm-up"><i style="height:${(gs.gf[i] / max) * 100}%"></i><em>${gs.gf[i] || ''}</em></span>
      <span class="tm-dn"><i style="height:${(gs.ga[i] / max) * 100}%"></i><em>${gs.ga[i] || ''}</em></span>
      <span class="tm-l">${l}'</span></div>`).join('');
  return `<div class="timing"><div class="tm-name"><b>${esc(name)}</b></div><div class="tm-cols">${cols}</div></div>`;
}

// ---------- 9. model vs market ----------
export function marketDots(model, market, H, A) {
  const rows = [['pH', PT() ? `Vitória do ${H}` : `${H} win`], ['pD', PT() ? 'Empate' : 'Draw'], ['pA', PT() ? `Vitória do ${A}` : `${A} win`]];
  return `<div class="dots">${rows.map(([k, l]) => {
    const a = model[k] * 100, b = market[k] * 100, lo = Math.min(a, b), hi = Math.max(a, b);
    return `<div class="dot-row"><span class="dot-l">${esc(l)}</span><span class="dot-track"><span class="dot-gap" style="left:${lo}%;width:${hi - lo}%"></span>
      <i class="dm" style="left:${a}%" ${tip(`${PT() ? 'Modelo' : 'Model'}: <b>${pct(model[k])}</b>`)}></i><i class="dk" style="left:${b}%" ${tip(`${PT() ? 'Mercado' : 'Market'}: <b>${pct(market[k])}</b>`)}></i></span>
      <span class="dot-v">${pct(model[k])} · ${pct(market[k])}</span></div>`;
  }).join('')}<div class="legend"><span><i class="ring"></i>${esc(PT() ? 'Nosso modelo' : 'Our model')}</span><span><i class="solid"></i>${esc(PT() ? 'Mercado (DraftKings, sem margem)' : 'Market (DraftKings, margin removed)')}</span></div></div>`;
}
