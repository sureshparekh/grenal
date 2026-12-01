// Match analysis (EN / PT): short and plain. A preview is a headline, the three probabilities,
// two or three sentences on what is likely, and a few one-line reasons in football terms.
// Reports cover the result against expectation, chance quality, the goals and standout players.
import { getLang, pct, fmtDate } from './i18n.js';
import { esc, rawName } from './ui.js';
import { LEAGUES } from './api.js';

const PT = () => getLang() === 'pt';
const B = s => `<b>${esc(s)}</b>`;
const XG_SOT = 0.28, XG_OFF = 0.045;
const FEM = /Chapecoense|Ponte Preta|Portuguesa/i;
const de = n => (FEM.test(n) ? `da ${B(n)}` : `do ${B(n)}`);
const o = n => (FEM.test(n) ? `a ${B(n)}` : `o ${B(n)}`);
const O = n => (FEM.test(n) ? `A ${B(n)}` : `O ${B(n)}`);
const NUM_PT = ['nenhum', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete'], NUM_EN = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'];
const word = n => ((PT() ? NUM_PT : NUM_EN)[n] ?? String(n));
const joinList = xs => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${PT() ? 'e' : 'and'} ${xs[xs.length - 1]}`);
// City names as Brazilians write them (ESPN sometimes drops the accents).
const ACCENTS = { 'Sao Paulo': 'São Paulo', 'Goiãnia': 'Goiânia', 'Maceio': 'Maceió', 'Sao Luis': 'São Luís', 'Cuiaba': 'Cuiabá', 'Belem': 'Belém', 'Florianopolis': 'Florianópolis', 'Chapeco': 'Chapecó', 'Criciuma': 'Criciúma', 'Uberlandia': 'Uberlândia', 'Ribeirao Preto': 'Ribeirão Preto', 'Joao Pessoa': 'João Pessoa', 'Brasilia': 'Brasília' };
const city = c => { const n = String(c || '').split(',')[0].trim(); return esc(ACCENTS[n] || n); };
const sc = c => `${c.x}-${c.y}`;
const an = n => (/^[aeiou]/i.test(n) ? 'an' : 'a');

// Most likely scores for one outcome, from the scoreline grid.
function likely(grid, f, n = 2) {
  return grid.flatMap((r, x) => r.map((p, y) => ({ x, y, p }))).filter(c => c.x < 5 && c.y < 5 && f(c.x, c.y)).sort((a, b) => b.p - a.p).slice(0, n).map(sc);
}
const compName = (lg, lgName) => {
  const n = LEAGUES.find(l => l.id === lg)?.name || lgName || '';
  if (/serie a|série a|brasileir/i.test(n)) return PT() ? 'pelo Brasileirão' : 'in the league';
  return n ? (PT() ? `pela ${n}` : `in the ${n}`) : '';
};

// ---------- preview ----------
export function matchPreview(m, pred, teams, ctx = {}) {
  if (!pred?.grid) return null;
  const H = rawName(teams, m.h), A = rawName(teams, m.a);
  const { pH, pD, pA } = pred;
  const favH = pH >= pA, fav = favH ? H : A, dog = favH ? A : H, pf = Math.max(pH, pA), pu = Math.min(pH, pA);
  const close = pf - pu < 0.07;
  const headline = close ? (PT() ? `${H} x ${A}: jogo parelho` : `${H} v ${A}: too close to call`)
    : pf >= 0.55 ? (PT() ? `${fav} é favorito contra ${dog}` : `${fav} are favourites against ${dog}`)
      : (PT() ? `${fav} leva ligeira vantagem sobre ${dog}` : `${fav} have a slight edge over ${dog}`);
  const favScores = likely(pred.grid, favH ? (x, y) => x > y : (x, y) => y > x);
  const drawScores = likely(pred.grid, (x, y) => x === y, 1);
  const dogScores = likely(pred.grid, favH ? (x, y) => y > x : (x, y) => x > y, 1);
  const or = PT() ? ' ou ' : ' or ';
  const verdict = close
    ? (PT() ? `Nenhum lado tem vantagem clara: vitória ${de(H)} ${B(pct(pH))}, empate ${B(pct(pD))}, vitória ${de(A)} ${B(pct(pA))}. O placar mais provável é ${drawScores[0]}.`
      : `Neither side has a clear edge: ${B(H)} ${B(pct(pH))}, draw ${B(pct(pD))}, ${B(A)} ${B(pct(pA))}. The most likely score is ${drawScores[0]}.`)
    : (PT() ? `O resultado mais provável é vitória ${de(fav)} (${B(pct(pf))}), normalmente por ${favScores.join(or)}. O empate (${pct(pD)}, mais provável ${drawScores[0]}) é a segunda opção, e ${o(dog)} vence em ${pct(pu)} das vezes, em geral por ${dogScores[0]}.`
      : `The most likely result is ${an(fav)} ${B(fav)} win (${B(pct(pf))}), usually ${favScores.join(or)}. A draw (${pct(pD)}, most likely ${drawScores[0]}) is next, and ${B(dog)} win ${pct(pu)} of the time, typically ${dogScores[0]}.`);
  return { H, A, headline, verdict, reasons: reasons(pred, H, A, teams, m, ctx), stakes: ctx.stakes || [], news: teamNews(pred, H, A), pred };
}

// ---------- the reasons: one plain sentence each, most important first ----------
function reasons(pred, H, A, teams, m, ctx) {
  const ex = pred.explain, F = pred.features;
  if (!ex || !F) return [];
  const lh = pred.model?.lh ?? pred.lh, la = pred.model?.la ?? pred.la;
  const groups = Object.entries(ex).map(([g, v]) => ({ g, tilt: lh * (1 - Math.exp(-v.home)) - la * (1 - Math.exp(-v.away)) }))
    .filter(x => Math.abs(x.tilt) >= 0.03).sort((a, b) => Math.abs(b.tilt) - Math.abs(a.tilt));
  const out = [];
  for (const { g, tilt } of groups) {
    const text = reasonText(g, tilt, pred, H, A, teams, m, ctx);
    if (text) out.push({ g, side: tilt >= 0 ? 'home' : 'away', text });
  }
  // Player news always gets a line when there is any.
  if (!out.some(r => r.g === 'lineup')) {
    const p = playerLine(pred, H, A);
    if (p) out.push({ g: 'lineup', side: 'neutral', text: p });
  }
  return out.slice(0, 5);
}

function reasonText(g, tilt, pred, H, A, teams, m, ctx) {
  const F = pred.features, h = F.home, a = F.away, ph = pred.profile?.home || {}, pa = pred.profile?.away || {}, st = pred.story || {};
  const fav = tilt >= 0 ? H : A, other = tilt >= 0 ? A : H;
  const nm = id => esc(teams?.[id]?.short || teams?.[id]?.name || '');
  switch (g) {
    case 'strength':
      return PT() ? `${O(fav)} tem sido o time mais forte na temporada, criando mais e sofrendo menos contra adversários parecidos.`
        : `${B(fav)} have been the stronger side this season, creating more and conceding less against similar opponents.`;
    case 'chances': {
      const wasteful = [[ph, H], [pa, A]].find(([p]) => p.fin != null && p.fin < -0.25);
      const lucky = [[ph, H], [pa, A]].find(([p]) => p.fin != null && p.fin > 0.25);
      const extra = wasteful ? (PT() ? ` ${O(wasteful[1])} vem desperdiçando chances, e isso tende a melhorar.` : ` ${B(wasteful[1])} have been wasteful in front of goal, which tends to improve.`)
        : lucky ? (PT() ? ` ${O(lucky[1])} vem marcando mais do que as chances indicam, o que raramente dura.` : ` ${B(lucky[1])} have been scoring more than their chances deserve, which rarely lasts.`) : '';
      return PT() ? `${O(fav)} cria chances melhores do que ${o(other)}.${extra}` : `${B(fav)} create better chances than ${B(other)}.${extra}`;
    }
    case 'form': {
      const wins = list => (list || []).filter(r => r.res === 'W').length, n = list => (list || []).length;
      const rf = tilt >= 0 ? ctx.recentH : ctx.recentA, ro = tilt >= 0 ? ctx.recentA : ctx.recentH;
      if (!n(rf)) return PT() ? `${O(fav)} chega em melhor momento.` : `${B(fav)} come in with better form.`;
      return PT() ? `${O(fav)} venceu ${word(wins(rf))} dos últimos ${word(n(rf))} jogos; ${o(other)} venceu ${word(wins(ro))}.`
        : `${B(fav)} have won ${word(wins(rf))} of their last ${word(n(rf))} games; ${B(other)} have won ${word(wins(ro))}.`;
    }
    case 'venue': {
      const trip = a.t_travel > 300 && st.awayCity && st.venueCity && city(st.awayCity) !== city(st.venueCity);
      if (tilt < 0) return PT() ? `${O(A)} costuma se dar bem fora de casa.` : `${B(A)} are comfortable away from home.`;
      return trip ? (PT() ? `${O(H)} joga em casa, e ${o(A)} precisa viajar de ${city(st.awayCity)} até ${city(st.venueCity)}.` : `${B(H)} are at home, and ${B(A)} have to travel from ${city(st.awayCity)} to ${city(st.venueCity)}.`)
        : (PT() ? `${O(H)} joga em casa, com a torcida a favor.` : `${B(H)} are at home, with the crowd behind them.`);
    }
    case 'schedule': {
      const tiredName = tilt >= 0 ? A : H, pv = tilt >= 0 ? st.prevA : st.prevH;
      if (!pv) return PT() ? `${O(tiredName)} chega mais desgastado pela sequência de jogos.` : `${B(tiredName)} come in more tired from a busy run of games.`;
      const days = Math.round((Date.parse(m.date) - Date.parse(pv.date)) / 864e5);
      if (days > 5) return PT() ? `${O(fav)} chega mais descansado.` : `${B(fav)} come in fresher.`;
      const opp = nm(pv.opp), comp = compName(pv.lg, pv.lgName);
      const travel = !pv.home && pv.city && st.venueCity && city(pv.city) !== city(st.venueCity) ? (PT() ? ` e ainda precisa ir de ${city(pv.city)} para ${city(st.venueCity)}` : ` and then travel from ${city(pv.city)} to ${city(st.venueCity)}`) : '';
      return PT() ? `${O(tiredName)} jogou ${fmtDate(pv.date, { weekday: 'long' })} ${comp}${opp ? ` contra ${opp}` : ''}, então tem só ${word(days)} dias para se recuperar${travel}.`
        : `${B(tiredName)} played on ${fmtDate(pv.date, { weekday: 'long' })} ${comp}${opp ? ` against ${opp}` : ''}, so they have only ${word(days)} days to recover${travel}.`;
    }
    case 'stakes': {
      const fight = g2 => g2 != null && !Number.isNaN(g2) && g2 <= 3;
      if (fight(h.t_gap_rel) && fight(a.t_gap_rel)) return PT() ? 'Os dois lutam contra o rebaixamento: espere um jogo tenso e travado.' : 'Both clubs are fighting relegation, so expect a tense, tight game.';
      const one = fight(h.t_gap_rel) ? H : fight(a.t_gap_rel) ? A : null;
      return one ? (PT() ? `${O(one)} luta contra o rebaixamento e precisa muito dos pontos.` : `${B(one)} are fighting relegation and badly need the points.`) : null;
    }
    case 'lineup': return playerLine(pred, H, A);
    default: return null;
  }
}

function playerLine(pred, H, A) {
  const n = pred.news;
  if (!n) return null;
  const outs = (x, name) => (x?.missing?.length ? (PT() ? `${O(name)} não terá ${joinList(x.missing.slice(0, 2).map(p => esc(p.name) + (p.susp ? ' (suspenso)' : '')))}` : `${B(name)} are without ${joinList(x.missing.slice(0, 2).map(p => esc(p.name) + (p.susp ? ' (suspended)' : '')))}`) : '');
  const form = (x, name) => (x?.inForm?.length ? (PT() ? `${esc(x.inForm[0].name)} vive boa fase no ${esc(name)}` : `${esc(x.inForm[0].name)} is in good form for ${esc(name)}`) : '');
  const bits = [outs(n.home, H), outs(n.away, A), form(n.home, H), form(n.away, A)].filter(Boolean).slice(0, 3);
  if (!bits.length) return null;
  const s = bits.join('; ');
  return s[0].toUpperCase() + s.slice(1) + '.';
}

function teamNews(pred, H, A) {
  const n = pred.news;
  if (!n) return '';
  const side = (x, name) => {
    if (!x?.xi?.length) return '';
    const label = x.confirmed ? (PT() ? 'Escalação confirmada' : 'Confirmed XI') : (PT() ? 'Escalação provável' : 'Expected XI');
    return `<p><b>${esc(name)}</b> · ${label}: <span class="muted">${x.xi.map(esc).join(', ')}</span></p>`;
  };
  return side(n.home, H) + side(n.away, A);
}

// ---------- rendering ----------
const PROB = (pred, H, A) => {
  const cell = (label, p, c) => `<div class="pt"><span class="pt-l"><i style="background:${c}"></i>${esc(label)}</span><span class="pt-v">${pct(p)}</span></div>`;
  return `<div class="ptrio">${cell(PT() ? `Vitória do ${H}` : `${H} win`, pred.pH, 'var(--home)')}${cell(PT() ? 'Empate' : 'Draw', pred.pD, 'var(--draw)')}${cell(PT() ? `Vitória do ${A}` : `${A} win`, pred.pA, 'var(--away)')}</div>`;
};
const STAKES = pv => (pv.stakes?.length ? `<h3 class="an-h">${PT() ? 'O que está em jogo' : 'What is at stake'}</h3><ul class="why">${pv.stakes.map(t => `<li><i class="neutral"></i><span>${t}</span></li>`).join('')}</ul>` : '');
const REASONS = pv => (pv.reasons.length ? `<h3 class="an-h">${PT() ? 'Por quê' : 'Why'}</h3><ul class="why">${pv.reasons.map(r => `<li><i class="${r.side}"></i><span>${r.text}</span></li>`).join('')}</ul>` : '');

export function renderPreviewSummary(pv, { title, sub, href } = {}) {
  if (!pv) return '';
  return `<section class="card glass analysis fade-in">
    <div class="card-head"><div><p class="kicker">${esc(title || (PT() ? 'Prévia do jogo' : 'Match preview'))}${sub ? ` · ${esc(sub)}` : ''}</p><h2>${esc(pv.headline)}</h2></div></div>
    ${PROB(pv.pred, pv.H, pv.A)}
    <p class="lede">${pv.verdict}</p>
    ${REASONS(pv)}
    ${STAKES(pv)}
    ${href ? `<a class="see-all" href="${href}">${PT() ? 'Abrir o jogo' : 'Open match'} ›</a>` : ''}
  </section>`;
}

export function renderPreview(pv) {
  if (!pv) return '';
  return `<section class="card glass analysis fade-in">
    <div class="card-head"><div><p class="kicker">${PT() ? 'Prévia do jogo' : 'Match preview'}</p><h2>${esc(pv.headline)}</h2></div></div>
    ${PROB(pv.pred, pv.H, pv.A)}
    <p class="lede">${pv.verdict}</p>
    ${REASONS(pv)}
    ${STAKES(pv)}
    ${pv.news ? `<h3 class="an-h">${PT() ? 'Escalações' : 'Line-ups'}</h3>${pv.news}` : ''}
  </section>`;
}

// ---------- post-match report ----------
export function matchReport(m, prior, sum, detail, teams) {
  const H = rawName(teams, m.h), A = rawName(teams, m.a);
  const k = m.hg > m.ag ? 'pH' : m.hg === m.ag ? 'pD' : 'pA';
  const out = {};
  const res = m.hg === m.ag ? (PT() ? 'o empate' : 'a draw') : PT() ? `a vitória ${de(m.hg > m.ag ? H : A)}` : `${an(m.hg > m.ag ? H : A)} ${B(m.hg > m.ag ? H : A)} win`;
  out.headline = prior
    ? (PT() ? `${H} ${m.hg}-${m.ag} ${A}: ${prior[k] < 0.25 ? 'zebra' : prior[k] >= 0.45 ? 'o resultado esperado' : 'um resultado possível'}` : `${H} ${m.hg}-${m.ag} ${A}: ${prior[k] < 0.25 ? 'an upset' : prior[k] >= 0.45 ? 'the expected result' : 'a plausible result'}`)
    : `${H} ${m.hg}-${m.ag} ${A}`;
  const st = sum?.stats || {};
  const xg = id => { const s = st[id]; return s && s.shotsOnTarget != null ? XG_SOT * +s.shotsOnTarget + XG_OFF * Math.max(0, +s.totalShots - +s.shotsOnTarget) : null; };
  const xh = xg(m.h), xa = xg(m.a);
  const paras = [];
  if (prior) paras.push(PT() ? `Antes do jogo, o modelo dava ${pct(prior[k])} de chance para ${res}.` : `Before kick-off the model gave ${res} a ${pct(prior[k])} chance.`);
  if (xh != null && xa != null) {
    const better = xh > xa ? H : A, luck = (m.hg - m.ag) - (xh - xa);
    paras.push(Math.abs(xh - xa) < 0.35
      ? (PT() ? 'Foi um jogo equilibrado em chances.' : 'It was an even game on chances.')
      : (PT() ? `${O(better)} criou as melhores chances${Math.abs(luck) > 1 ? `, mas o placar favoreceu ${o(luck > 0 ? H : A)}` : ''}.` : `${B(better)} created the better chances${Math.abs(luck) > 1 ? `, but the scoreline favoured ${B(luck > 0 ? H : A)}` : ''}.`));
  }
  const goals = (sum?.events || []).filter(e => e.kind === 'goal');
  const reds = (sum?.events || []).filter(e => e.kind === 'red');
  if (goals.length || reds.length) {
    const g = goals.map(e => `${esc(e.players[0] || '?')} (${esc(rawName(teams, e.team))}, ${esc(e.clock)}${e.ownGoal ? (PT() ? ', contra' : ', own goal') : e.penalty ? (PT() ? ', pênalti' : ', penalty') : ''})`).join('; ');
    const r = reds.map(e => `${esc(e.players[0] || '?')} (${esc(rawName(teams, e.team))}, ${esc(e.clock)})`).join('; ');
    paras.push(`${PT() ? 'Gols' : 'Goals'}: ${g || '–'}.${r ? ` ${PT() ? 'Expulsões' : 'Red cards'}: ${r}.` : ''}`);
  }
  const ps = detail?.players || [];
  if (ps.length) {
    const score = p => p.g * 3 + p.a * 2 + p.sot * 0.6 + p.sh * 0.2 + p.sv * 0.5 - p.rc * 3 - p.og * 2;
    const best = [...ps].sort((a, b) => score(b) - score(a)).filter(p => score(p) >= 1.5).slice(0, 2);
    if (best.length) paras.push(`${PT() ? 'Destaques' : 'Standouts'}: ${best.map(p => `${B(p.n)} (${esc(rawName(teams, p.t))})`).join(PT() ? ' e ' : ' and ')}.`);
  }
  out.paras = paras;
  return out;
}

export function renderReport(rp, { title } = {}) {
  if (!rp) return '';
  return `<section class="card glass analysis fade-in">
    <div class="card-head"><div><p class="kicker">${esc(title || (PT() ? 'Análise pós-jogo' : 'Match report'))}</p><h2>${esc(rp.headline)}</h2></div></div>
    ${rp.paras.map(p => `<p>${p}</p>`).join('')}
  </section>`;
}

export const fmtWhen = m => fmtDate(m.date, { weekday: 'long', day: 'numeric', month: 'long' });

// Recent league results of a club (used for the form reason).
export function recentResults(matches, teams, id, n = 5) {
  return matches.filter(m => m.done && (m.h === id || m.a === id)).slice(-n).map(m => {
    const home = m.h === id, gf = home ? m.hg : m.ag, ga = home ? m.ag : m.hg, opp = home ? m.a : m.h;
    return { res: gf > ga ? 'W' : gf === ga ? 'D' : 'L', score: `${gf}-${ga}`, opp: rawName(teams, opp), oppAbbr: teams[opp]?.abbr, home };
  });
}
