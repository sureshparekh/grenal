// Professional match analysis (EN / PT), written from the model's own numbers.
// Previews: scenario-led verdict, the reasons behind it (each factor with evidence), context
// (form, game state, goal timing, head-to-head) and the graphics. Reports: result vs expectation,
// chance quality, decisive moments and standout players.
import { getLang, pct, num, fmtDate } from './i18n.js';
import { esc, rawName } from './ui.js';
import { scenarios, scoreGrid, marginChart, goalsButterfly, scenarioCards, goalBands, tugOfWar, compareBars, formStrip, timingChart, marketDots, margins } from './viz.js';

const PT = () => getLang() === 'pt';
const B = s => `<b>${esc(s)}</b>`;
const size = g => (g < 0.08 ? 0 : g < 0.2 ? 1 : 2);
const SIZE_EN = ['a slight', 'a clear', 'a strong'], SIZE_PT = ['uma leve', 'uma clara', 'uma forte'];
const XG_SOT = 0.28, XG_OFF = 0.045;
const FEM = /Chapecoense|Ponte Preta|Portuguesa/i;
const de = n => (FEM.test(n) ? `da ${B(n)}` : `do ${B(n)}`);
const o = n => (FEM.test(n) ? `a ${B(n)}` : `o ${B(n)}`);
const O = n => (FEM.test(n) ? `A ${B(n)}` : `O ${B(n)}`);
const sc = c => `${c.x === 5 ? '5+' : c.x}-${c.y === 5 ? '5+' : c.y}`;

export const FACTOR_NAMES = () => (PT()
  ? { strength: 'Força de base', chances: 'Criação de chances', form: 'Momento', venue: 'Mando e viagem', schedule: 'Calendário e desgaste', stakes: 'Pressão da tabela', lineup: 'Escalações e jogadores' }
  : { strength: 'Underlying strength', chances: 'Chance creation', form: 'Form', venue: 'Venue and travel', schedule: 'Schedule and fatigue', stakes: 'Table pressure', lineup: 'Line-ups and players' });

// ---------- preview ----------
// ctx: { recentH, recentA (form strips), h2h: [{ date, hn, an, hg, ag }] }
export function matchPreview(m, pred, teams, ctx = {}) {
  if (!pred?.grid) return null;
  const H = rawName(teams, m.h), A = rawName(teams, m.a);
  const { pH, pD, pA } = pred;
  const favH = pH >= pA, fav = favH ? H : A, dog = favH ? A : H, pf = Math.max(pH, pA), pu = Math.min(pH, pA);
  const scn = scenarios(pred.grid, H, A);
  const mg = margins(pred.grid);
  const best = pred.grid.flatMap((r, x) => r.map((p, y) => ({ x, y, p }))).sort((a, b) => b.p - a.p)[0];

  let headline;
  if (pf - pu < 0.07) headline = PT() ? `${H} x ${A}: confronto parelho, com o empate bem vivo` : `${H} v ${A}: too close to call, with the draw firmly in play`;
  else if (pf >= 0.55) headline = PT() ? `${fav} entra como favorito claro contra ${dog}` : `${fav} go in as clear favourites against ${dog}`;
  else headline = PT() ? `${fav} leva ligeira vantagem sobre ${dog}` : `${fav} hold a slight edge over ${dog}`;

  // Scenario-led verdict.
  const favOne = favH ? mg[4] : mg[2], favTwo = favH ? mg[5] + mg[6] : mg[0] + mg[1];
  const dogWin = favH ? pA : pH, dogOne = favH ? mg[2] : mg[4];
  const drawLow = scn.find(s => s.key === 'd0');
  const verdict = PT()
    ? `${O(fav)} vence em ${B(pct(pf))} das nossas simulações, ${favTwo > favOne ? `na maioria das vezes por dois gols ou mais (${pct(favTwo)}); vitórias por um gol aparecem em ${pct(favOne)}` : `na maioria das vezes por apenas um gol (${pct(favOne)}); vitórias por dois ou mais aparecem em ${pct(favTwo)}`}. O empate sai em ${B(pct(pD))} das vezes, quase sempre com poucos gols (${pct(drawLow?.p ?? 0)} para 0-0 ou 1-1). ${O(dog)} vence em ${B(pct(dogWin))}, e o caminho mais provável é uma vitória magra (${pct(dogOne)}). O placar isolado mais provável é ${sc(best)} (${pct(best.p)}): no futebol, nenhum placar costuma passar de uma chance em oito, por isso pensamos em cenários, não em um único resultado.`
    : `${B(fav)} win in ${B(pct(pf))} of our simulations, ${favTwo > favOne ? `most often by two goals or more (${pct(favTwo)}), with one-goal wins at ${pct(favOne)}` : `most often by a single goal (${pct(favOne)}), with wins by two or more at ${pct(favTwo)}`}. A draw happens in ${B(pct(pD))}, usually a low-scoring one (${pct(drawLow?.p ?? 0)} for 0-0 or 1-1). ${B(dog)} win in ${B(pct(dogWin))}, most likely by the odd goal (${pct(dogOne)}). The single most likely score is ${sc(best)} (${pct(best.p)}): in football no individual score is usually more likely than about one in eight, which is why we think in scenarios rather than one result.`;

  const factors = keyFactors(pred, H, A);
  return { H, A, headline, verdict, scn, factors, source: sourceLine(pred), market: marketView(pred, H, A), context: contextBlock(pred, H, A, ctx), pred, ctx };
}

function sourceLine(pred) {
  if (pred.source === 'market' && pred.market) {
    const md = pred.model;
    return PT()
      ? `As probabilidades combinam o nosso modelo com as cotações da DraftKings, que no último ano acertaram um pouco mais que o modelo sozinho. O modelo, isoladamente, daria ${pct(md.pH)} / ${pct(md.pD)} / ${pct(md.pA)}; os motivos abaixo são os do modelo.`
      : `These probabilities combine our model with DraftKings prices, which over the past year have been slightly sharper than the model alone. On its own the model makes it ${pct(md.pH)} / ${pct(md.pD)} / ${pct(md.pA)}; the reasons below are the model's.`;
  }
  return PT() ? 'Ainda não há cotações de mercado para este jogo, então esta é a previsão do nosso modelo.' : 'No market prices are available for this match yet, so this is our model’s own forecast.';
}

// ---------- the reasons ----------
function keyFactors(pred, H, A) {
  const ex = pred.explain, F = pred.features;
  if (!ex || !F) return [];
  const lh = pred.model?.lh ?? pred.lh, la = pred.model?.la ?? pred.la;
  const out = [];
  for (const [g, v] of Object.entries(ex)) {
    const gh = lh * (1 - Math.exp(-v.home)), ga = la * (1 - Math.exp(-v.away));
    const tilt = gh - ga;
    const text = factorText(g, tilt, pred, H, A);
    if (text) out.push({ g, tilt, text });
  }
  out.sort((a, b) => Math.abs(b.tilt) - Math.abs(a.tilt));
  return out;
}

function factorText(g, tilt, pred, H, A) {
  const F = pred.features, h = F.home, a = F.away, ph = pred.profile?.home || {}, pa = pred.profile?.away || {};
  const who = tilt >= 0 ? H : A, s = size(Math.abs(tilt));
  const lead = Math.abs(tilt) < 0.03 ? (PT() ? 'Neutro' : 'Neutral') : PT() ? `${SIZE_PT[s][0].toUpperCase() + SIZE_PT[s].slice(1)} vantagem para ${o(who)}` : `${SIZE_EN[s][0].toUpperCase() + SIZE_EN[s].slice(1)} edge to ${B(who)}`;
  const swing = Math.abs(tilt) < 0.03 ? '' : PT() ? `, cerca de ${num(Math.abs(tilt), 2)} gol de saldo esperado` : `, worth about ${num(Math.abs(tilt), 2)} goals of expected goal difference`;
  switch (g) {
    case 'strength': {
      const elo = Math.round(h.t_elo - h.o_elo), eloFav = elo >= 0 ? H : A;
      const agree = (elo >= 0) === (tilt >= 0) || Math.abs(elo) < 15;
      const eloTxt = Math.abs(elo) < 15
        ? (PT() ? 'O Elo, que olha apenas resultados, vê os dois praticamente iguais.' : 'Elo, which looks only at results, sees the two as near-equal.')
        : agree ? (PT() ? `O Elo, que olha apenas resultados, concorda: ${Math.abs(elo)} pontos a favor ${de(eloFav)}.` : `Elo, which looks only at results, agrees: ${Math.abs(elo)} points in ${B(eloFav)}’s favour.`)
          : (PT() ? `Já o Elo, que olha apenas resultados, favorece ${o(eloFav)} por ${Math.abs(elo)} pontos, sinal de que os resultados ${de(eloFav)} andaram à frente do futebol apresentado.` : `Elo, which looks only at results, favours ${B(eloFav)} by ${Math.abs(elo)} points instead, a sign that ${B(eloFav)}’s results have run ahead of their underlying play.`);
      return PT()
        ? `${lead}${swing}. Pelas notas de ataque e defesa, ajustadas à força de cada adversário enfrentado e ao mando, ${o(H)} deveria marcar ${num(h.rating_lambda, 2)} gols nesta partida e ${o(A)} ${num(a.rating_lambda, 2)}. ${eloTxt}`
        : `${lead}${swing}. On attack and defence ratings, adjusted for the strength of every opponent faced and for venue, ${B(H)} would expect ${num(h.rating_lambda, 2)} goals in this fixture and ${B(A)} ${num(a.rating_lambda, 2)}. ${eloTxt}`;
    }
    case 'chances': {
      if (ph.xg == null || pa.xg == null) return null;
      const fin = (p, n) => (p.fin != null && Math.abs(p.fin) > 0.2
        ? (PT() ? ` ${O(n)} vem marcando ${p.fin > 0 ? 'mais' : 'menos'} do que as chances indicam (${p.fin > 0 ? '+' : ''}${num(p.fin, 2)} por jogo), algo que costuma se normalizar.` : ` ${B(n)} have scored ${p.fin > 0 ? 'more' : 'fewer'} goals than their chances suggest (${p.fin > 0 ? '+' : ''}${num(p.fin, 2)} a game), which usually evens out.`)
        : '');
      return PT()
        ? `${lead}${swing}. ${O(H)} cria ${num(ph.xg, 2)} gols esperados por jogo (${num(ph.sh, 1)} finalizações, ${num(ph.sot, 1)} no alvo) e cede ${num(ph.xga, 2)}; ${o(A)} cria ${num(pa.xg, 2)} e cede ${num(pa.xga, 2)}. Os duelos: ataque ${de(H)} contra a defesa ${de(A)} (${num(ph.xg, 2)} x ${num(pa.xga, 2)}) e ataque ${de(A)} contra a defesa ${de(H)} (${num(pa.xg, 2)} x ${num(ph.xga, 2)}).${fin(ph, H)}${fin(pa, A)}`
        : `${lead}${swing}. ${B(H)} create ${num(ph.xg, 2)} expected goals a game (${num(ph.sh, 1)} shots, ${num(ph.sot, 1)} on target) and allow ${num(ph.xga, 2)}; ${B(A)} create ${num(pa.xg, 2)} and allow ${num(pa.xga, 2)}. The matchups: ${B(H)}’s attack against ${B(A)}’s defence (${num(ph.xg, 2)} v ${num(pa.xga, 2)}) and ${B(A)}’s attack against ${B(H)}’s defence (${num(pa.xg, 2)} v ${num(ph.xga, 2)}).${fin(ph, H)}${fin(pa, A)}`;
    }
    case 'form':
      return PT()
        ? `${lead}${swing}. Pontos por jogo recentes, com mais peso para os últimos jogos: ${o(H)} ${num(h.t_ppg5, 2)}, sendo ${num(h.t_ppg_venue, 2)} em casa; ${o(A)} ${num(a.t_ppg5, 2)}, sendo ${num(a.t_ppg_venue, 2)} fora.${h.h2h_n ? ` Nos últimos ${h.h2h_n} confrontos diretos, o saldo médio foi de ${h.h2h_gd > 0 ? '+' : ''}${num(h.h2h_gd, 1)} para ${o(H)}.` : ''}`
        : `${lead}${swing}. Recent points per game, weighted towards the latest matches: ${B(H)} ${num(h.t_ppg5, 2)}, with ${num(h.t_ppg_venue, 2)} at home; ${B(A)} ${num(a.t_ppg5, 2)}, with ${num(a.t_ppg_venue, 2)} away.${h.h2h_n ? ` In the last ${h.h2h_n} meetings the average goal difference was ${h.h2h_gd > 0 ? '+' : ''}${num(h.h2h_gd, 1)} for ${B(H)}.` : ''}`;
    case 'venue': {
      const km = a.t_travel;
      return PT()
        ? `${lead}${swing}. No Brasileirão os mandantes vencem quase metade dos jogos, e as viagens longas pesam${km > 0 ? `: ${o(A)} percorre cerca de ${num(km)} km até o estádio` : ''}${km > 1500 ? ', uma das viagens mais longas do campeonato' : ''}.`
        : `${lead}${swing}. Home sides win almost half of Brasileirão matches, and long trips take a toll${km > 0 ? `: ${B(A)} travel about ${num(km)} km to get here` : ''}${km > 1500 ? ', one of the longest journeys in the league' : ''}.`;
    }
    case 'schedule':
      return PT()
        ? `${lead}${swing}. Descanso desde o último jogo: ${o(H)} ${num(h.t_rest, 0)} dias, ${o(A)} ${num(a.t_rest, 0)} dias. Jogos nos últimos 14 dias, em todas as competições: ${h.t_g14} contra ${a.t_g14}.`
        : `${lead}${swing}. Rest since the last match: ${B(H)} ${num(h.t_rest, 0)} days, ${B(A)} ${num(a.t_rest, 0)} days. Matches in the last 14 days across all competitions: ${h.t_g14} against ${a.t_g14}.`;
    case 'stakes':
      if (h.t_gap_rel == null || Number.isNaN(h.t_gap_rel)) return null;
      return PT()
        ? `${lead}${swing}. ${O(H)} está ${gapTxt(h.t_gap_rel)} e ${o(A)} ${gapTxt(a.t_gap_rel)}, com ${pct(h.progress)} da temporada disputada. Times sob pressão costumam jogar diferente na reta final.`
        : `${lead}${swing}. ${B(H)} are ${gapTxt(h.t_gap_rel)} and ${B(A)} ${gapTxt(a.t_gap_rel)}, with ${pct(h.progress)} of the season played. Teams under pressure tend to play differently in the run-in.`;
    case 'lineup': {
      const nh = pred.news?.home, na = pred.news?.away;
      if (!nh && !na) return null;
      const miss = (n, name) => (n?.missing?.length ? `${B(name)}: ${n.missing.slice(0, 4).map(p => esc(p.name) + (p.susp ? (PT() ? ' (suspenso)' : ' (suspended)') : '')).join(', ')}` : '');
      const parts = [miss(nh, H), miss(na, A)].filter(Boolean).join('; ');
      const conf = pred.lineupsConfirmed ? (PT() ? 'Com as escalações oficiais.' : 'Based on the official line-ups.') : (PT() ? 'Com as escalações prováveis; as oficiais saem cerca de uma hora antes do jogo.' : 'Based on predicted line-ups; the official ones arrive about an hour before kick-off.');
      const q = h.t_xi_ga90 != null && !Number.isNaN(h.t_xi_ga90)
        ? (PT() ? ` Os titulares ${de(H)} somam em média ${num(h.t_xi_ga90, 2)} participações em gols por 90 minutos, contra ${num(a.t_xi_ga90, 2)} ${de(A)}.` : ` ${B(H)}’s starters average ${num(h.t_xi_ga90, 2)} goal involvements per 90 minutes, against ${num(a.t_xi_ga90, 2)} for ${B(A)}.`)
        : '';
      return PT()
        ? `${lead}${swing}. ${conf} ${parts ? `Titulares habituais fora: ${parts}.` : 'Nenhum titular habitual fora.'}${q}`
        : `${lead}${swing}. ${conf} ${parts ? `Regular starters missing: ${parts}.` : 'No regular starters missing.'}${q}`;
    }
    default: return null;
  }
}

// Full phrase for a club's distance from the relegation zone.
function gapTxt(g) {
  if (g == null || Number.isNaN(g)) return '–';
  if (g > 0) return PT() ? `${g} ponto${g === 1 ? '' : 's'} acima da zona de rebaixamento` : `${g} point${g === 1 ? '' : 's'} above the relegation zone`;
  if (g < 0) return PT() ? `${-g} ponto${g === -1 ? '' : 's'} dentro da zona de rebaixamento` : `${-g} point${g === -1 ? '' : 's'} inside the relegation zone`;
  return PT() ? 'empatado em pontos com a zona de rebaixamento' : 'level on points with the relegation zone';
}

// ---------- context: game state, timing, recent results ----------
function gameStateText(gs, name) {
  if (!gs?.n) return '';
  const sfN = gs.sf[0] + gs.sf[1] + gs.sf[2], cfN = gs.cf[0] + gs.cf[1] + gs.cf[2];
  const late = gs.ga[5], totA = gs.ga.reduce((a, b) => a + b, 0), lateF = gs.gf[5], totF = gs.gf.reduce((a, b) => a + b, 0);
  const bits = [];
  if (sfN) bits.push(PT() ? `abriu o placar em ${sfN} de ${gs.n} jogos e venceu ${gs.sf[0]} deles` : `scored first in ${sfN} of ${gs.n} games and won ${gs.sf[0]} of those`);
  if (cfN) bits.push(PT() ? `quando sofreu o primeiro gol (${cfN} vezes), somou ${gs.cf[0] * 3 + gs.cf[1]} pontos` : `when conceding first (${cfN} times) took ${gs.cf[0] * 3 + gs.cf[1]} points`);
  if (gs.leadLost) bits.push(PT() ? `deixou escapar a vantagem ${gs.leadLost} ${gs.leadLost === 1 ? 'vez' : 'vezes'}` : `let a lead slip ${gs.leadLost} time${gs.leadLost === 1 ? '' : 's'}`);
  const timing = [];
  if (totA >= 6 && late / totA >= 0.25) timing.push(PT() ? `${pct(late / totA)} dos gols sofridos saíram depois dos 75 minutos` : `${pct(late / totA)} of the goals they concede come after the 75th minute`);
  if (totF >= 6 && lateF / totF >= 0.25) timing.push(PT() ? `${pct(lateF / totF)} dos gols marcados saíram depois dos 75 minutos` : `${pct(lateF / totF)} of their goals come after the 75th minute`);
  const sheets = PT() ? `São ${gs.cs} jogos sem sofrer gols e ${gs.fts} sem marcar.` : `They have kept ${gs.cs} clean sheets and failed to score ${gs.fts} times.`;
  const tim = timing.length ? ` ${timing.join('; ')[0].toUpperCase() + timing.join('; ').slice(1)}.` : '';
  return PT()
    ? `<p>Nesta temporada, ${o(name)} ${bits.join('; ')}. ${sheets}${tim}</p>`
    : `<p>This season ${B(name)} have ${bits.join('; ')}. ${sheets}${tim}</p>`;
}

function contextBlock(pred, H, A, ctx) {
  const ph = pred.profile?.home || {}, pa = pred.profile?.away || {};
  const F = pred.features;
  const cmp = compareBars([
    { label: PT() ? 'Gols esperados criados por jogo' : 'Expected goals created per game', h: ph.xg, a: pa.xg, d: 2, lo: 0.6, hi: 2.2 },
    { label: PT() ? 'Gols esperados cedidos por jogo' : 'Expected goals allowed per game', h: ph.xga, a: pa.xga, d: 2, lowerBetter: true, lo: 0.6, hi: 2.2 },
    { label: PT() ? 'Finalizações por jogo' : 'Shots per game', h: ph.sh, a: pa.sh, d: 1, lo: 6, hi: 20 },
    { label: PT() ? 'No alvo por jogo' : 'On target per game', h: ph.sot, a: pa.sot, d: 1, lo: 2, hi: 7 },
    { label: PT() ? 'Posse de bola (%)' : 'Possession (%)', h: ph.pos, a: pa.pos, d: 0, lo: 35, hi: 65 },
    { label: PT() ? 'Pontos por jogo, recente' : 'Recent points per game', h: ph.ppg5, a: pa.ppg5, d: 2, lo: 0, hi: 3 },
    { label: PT() ? 'Pontos por jogo em casa / fora' : 'Points per game home / away', h: F?.home?.t_ppg_venue, a: F?.away?.t_ppg_venue, d: 2, lo: 0, hi: 3 },
    { label: PT() ? 'Dias de descanso' : 'Days of rest', h: F?.home?.t_rest, a: F?.away?.t_rest, d: 0, lo: 0, hi: 10 },
  ], H, A);
  const gsText = gameStateText(ph.gs, H) + gameStateText(pa.gs, A);
  const timing = (ph.gs?.n || pa.gs?.n) ? `<div class="grid g2">${timingChart(ph.gs, H)}${timingChart(pa.gs, A)}</div><p class="note">${esc(PT() ? 'Gols marcados (acima da linha) e sofridos (abaixo) por período de 15 minutos, no campeonato desta temporada.' : 'Goals scored (above the line) and conceded (below) by 15-minute period, league matches this season.')}</p>` : '';
  const h2h = ctx.h2h?.length ? `<div class="h2h">${ctx.h2h.slice(0, 6).map(x => `<span class="h2h-i"><small>${fmtDate(x.date, { day: 'numeric', month: 'short', year: '2-digit' })}</small><b>${esc(x.hn)} ${x.hg}-${x.ag} ${esc(x.an)}</b></span>`).join('')}</div>` : '';
  return { cmp, gsText, timing, h2h, recentH: ctx.recentH, recentA: ctx.recentA };
}

function marketView(pred, H, A) {
  const mk = pred.market, md = pred.model;
  if (!mk || !md) return null;
  const diff = md.pH - mk.pH, diffA = md.pA - mk.pA;
  const big = Math.max(Math.abs(diff), Math.abs(diffA));
  const lean = Math.abs(diff) >= Math.abs(diffA) ? (diff > 0 ? H : null) : (diffA > 0 ? A : null);
  if (big < 0.04) return PT() ? 'Modelo e mercado praticamente concordam, um sinal de que a leitura é sólida.' : 'The model and the market broadly agree, a sign the read is solid.';
  return PT()
    ? `O modelo é ${Math.round(big * 100)} pontos percentuais mais otimista ${lean ? `com ${o(lean)}` : 'com o empate'} do que o mercado. Divergências assim costumam vir de informações que o mercado tem e o modelo não, como lesões, escalação ou motivação: trate como um alerta, não como certeza.`
    : `The model is ${Math.round(big * 100)} percentage points more optimistic about ${lean ? B(lean) : 'the draw'} than the market. Gaps like this often come from information the market has and the model does not, such as injuries, team selection or motivation: treat it as a flag, not a certainty.`;
}

// ---------- rendering ----------
const PROB = (pred, H, A) => {
  const cell = (label, p, c) => `<div class="pt"><span class="pt-l"><i style="background:${c}"></i>${esc(label)}</span><span class="pt-v">${pct(p)}</span></div>`;
  return `<div class="ptrio">${cell(PT() ? `Vitória do ${H}` : `${H} win`, pred.pH, 'var(--home)')}${cell(PT() ? 'Empate' : 'Draw', pred.pD, 'var(--draw)')}${cell(PT() ? `Vitória do ${A}` : `${A} win`, pred.pA, 'var(--away)')}</div>`;
};

// Compact version for club pages: headline, probabilities, verdict, top scenarios and the reasons chart.
export function renderPreviewSummary(pv, { title, sub, href } = {}) {
  if (!pv) return '';
  return `<section class="card glass analysis fade-in">
    <div class="card-head"><div><p class="kicker">${esc(title || (PT() ? 'Prévia do jogo' : 'Match preview'))}${sub ? ` · ${esc(sub)}` : ''}</p><h2>${esc(pv.headline)}</h2></div></div>
    ${PROB(pv.pred, pv.H, pv.A)}
    <p class="lede">${pv.verdict}</p>
    <h3 class="an-h">${PT() ? 'Cenários mais prováveis' : 'Most likely scenarios'}</h3>
    ${scenarioCards(pv.scn.slice(0, 4))}
    ${pv.factors.length ? `<h3 class="an-h">${PT() ? 'Por que vemos assim' : 'Why we see it this way'}</h3>${tugOfWar(pv.factors.slice(0, 5), pv.H, pv.A, FACTOR_NAMES())}` : ''}
    ${href ? `<a class="see-all" href="${href}">${PT() ? 'Ler a prévia completa, com todos os gráficos' : 'Read the full preview, with every chart'} ›</a>` : ''}
  </section>`;
}

// Full article for the match centre.
export function renderPreview(pv) {
  if (!pv) return '';
  const { pred, H, A } = pv, names = FACTOR_NAMES(), c = pv.context;
  const reasons = pv.factors.length ? `<ol class="reasons">${pv.factors.map(f => `<li><h4>${esc(names[f.g])}</h4><p>${f.text}</p></li>`).join('')}</ol>` : '';
  const sec = (title, sub, body, cls = '') => `<section class="card glass ${cls}"><div class="card-head"><div><h2>${title}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div></div>${body}</section>`;
  return `<section class="card glass analysis fade-in">
      <div class="card-head"><div><p class="kicker">${PT() ? 'Prévia do jogo' : 'Match preview'}</p><h2>${esc(pv.headline)}</h2></div></div>
      ${PROB(pred, H, A)}
      <p class="lede">${pv.verdict}</p>
      <p class="note">${pv.source}</p>
    </section>
    <div class="grid g2">
      ${sec(PT() ? 'Cenários possíveis' : 'Possible scenarios', PT() ? 'Como o jogo pode terminar, do mais ao menos provável.' : 'How the match could end, from most to least likely.', scenarioCards(pv.scn))}
      ${sec(PT() ? 'Probabilidade de cada placar' : 'Every scoreline', PT() ? 'Chance de cada placar exato. A cor indica quem vence; a intensidade, a probabilidade.' : 'Chance of each exact score. Colour shows who wins; intensity shows how likely.', scoreGrid(pred.grid, H, A))}
    </div>
    <div class="grid g2">
      ${sec(PT() ? 'Margem de vitória' : 'Winning margin', PT() ? 'Probabilidade de cada diferença de gols no apito final.' : 'Probability of each goal difference at full time.', marginChart(pred.grid, H, A))}
      ${sec(PT() ? 'Gols de cada time' : 'Goals for each side', PT() ? 'Chance de cada time marcar 0, 1, 2, 3 ou 4+ gols, e quantos gols o jogo deve ter no total.' : 'Chance of each side scoring 0, 1, 2, 3 or 4+ goals, and how many goals the match is likely to have in total.', `${goalsButterfly(pred.gH, pred.gA, H, A)}<h3 class="an-h">${PT() ? 'Total de gols' : 'Total goals'}</h3>${goalBands(pred.grid)}`)}
    </div>
    <section class="card glass analysis"><div class="card-head"><div><p class="kicker">${PT() ? 'A análise' : 'The analysis'}</p><h2>${PT() ? 'Por que vemos o jogo assim' : 'Why we see it this way'}</h2></div></div>
      ${tugOfWar(pv.factors, H, A, names)}
      ${reasons}
    </section>
    <div class="grid g2">
      ${sec(PT() ? 'Frente a frente em números' : 'Head to head in numbers', PT() ? 'Médias recentes de cada time no campeonato. A barra mais forte indica o melhor número.' : 'Each side’s recent league averages. The stronger bar marks the better number.', c.cmp)}
      ${sec(PT() ? 'Momento e comportamento em jogo' : 'Form and game state', '', `${c.recentH ? `<h3 class="an-h">${esc(H)}</h3>${formStrip(c.recentH)}` : ''}${c.recentA ? `<h3 class="an-h">${esc(A)}</h3>${formStrip(c.recentA)}` : ''}${c.gsText}${c.h2h ? `<h3 class="an-h">${PT() ? 'Últimos confrontos' : 'Recent meetings'}</h3>${c.h2h}` : ''}`, 'analysis')}
    </div>
    ${c.timing ? sec(PT() ? 'Quando saem os gols' : 'When the goals come', '', c.timing) : ''}
    ${pred.news ? sec(PT() ? 'Notícias dos times' : 'Team news', '', teamNews(pred, H, A), 'analysis') : ''}
    ${pv.market ? sec(PT() ? 'Nosso modelo x mercado' : 'Our model v the market', '', `${marketDots(pred.model, pred.market, H, A)}<p>${pv.market}</p>`, 'analysis') : ''}`;
}

function teamNews(pred, H, A) {
  const n = pred.news;
  const side = (x, name) => {
    if (!x) return '';
    const status = x.confirmed ? (PT() ? 'Escalação confirmada' : 'Confirmed XI') : (PT() ? 'Escalação provável' : 'Predicted XI');
    const out = x.missing?.length ? `${PT() ? 'Fora' : 'Out'}: ${x.missing.map(p => esc(p.name) + (p.susp ? (PT() ? ' (suspenso)' : ' (suspended)') : '')).join(', ')}.` : (PT() ? 'Sem desfalques entre os titulares habituais.' : 'No regular starters missing.');
    const form = x.inForm?.length ? ` ${PT() ? 'Em boa fase' : 'In form'}: ${x.inForm.map(p => `${esc(p.name)} (${num(p.ga90, 2)} ${PT() ? 'participações em gols por 90 min' : 'goal involvements per 90'})`).join(', ')}.` : '';
    return `<p><b>${esc(name)}</b> · ${status}${x.xi?.length ? `: <span class="muted">${x.xi.map(esc).join(', ')}</span>` : ''}<br>${out}${form}</p>`;
  };
  return side(n.home, H) + side(n.away, A);
}

// ---------- post-match report ----------
export function matchReport(m, prior, sum, detail, teams) {
  const H = rawName(teams, m.h), A = rawName(teams, m.a);
  const k = m.hg > m.ag ? 'pH' : m.hg === m.ag ? 'pD' : 'pA';
  const out = {};
  const res = m.hg === m.ag ? (PT() ? 'empate' : 'draw') : PT() ? `vitória ${de(m.hg > m.ag ? H : A)}` : `${B(m.hg > m.ag ? H : A)} win`;
  out.headline = prior
    ? (PT() ? `${H} ${m.hg}-${m.ag} ${A}: ${prior[k] < 0.25 ? 'zebra' : prior[k] >= 0.45 ? 'o resultado esperado' : 'um resultado possível'} (${pct(prior[k])} antes do jogo)` : `${H} ${m.hg}-${m.ag} ${A}: ${prior[k] < 0.25 ? 'an upset' : prior[k] >= 0.45 ? 'the expected result' : 'a plausible result'} (${pct(prior[k])} before kick-off)`)
    : `${H} ${m.hg}-${m.ag} ${A}`;
  const st = sum?.stats || {};
  const xg = id => { const s = st[id]; return s && s.shotsOnTarget != null ? XG_SOT * +s.shotsOnTarget + XG_OFF * Math.max(0, +s.totalShots - +s.shotsOnTarget) : null; };
  const xh = sum?.xg?.[m.h] ?? xg(m.h), xa = sum?.xg?.[m.a] ?? xg(m.a);
  const paras = [];
  if (prior) paras.push(PT()
    ? `Antes do jogo, o modelo dava ${pct(prior.pH)} para ${o(H)}, ${pct(prior.pD)} para o empate e ${pct(prior.pA)} para ${o(A)}. O resultado foi ${res}.`
    : `Before kick-off the model had ${B(H)} at ${pct(prior.pH)}, the draw at ${pct(prior.pD)} and ${B(A)} at ${pct(prior.pA)}. The result was a ${res}.`);
  if (xh != null && xa != null) {
    const even = Math.abs(xh - xa) < 0.35;
    const verdict = even ? (PT() ? 'foi um jogo equilibrado' : 'it was an even game') : PT() ? `${o(xh > xa ? H : A)} criou as melhores chances` : `${B(xh > xa ? H : A)} created the better chances`;
    const luck = (m.hg - m.ag) - (xh - xa);
    paras.push(PT()
      ? `Pela qualidade das finalizações, ${verdict}: ${num(xh, 1)} x ${num(xa, 1)} em gols esperados (finalizações ${st[m.h]?.totalShots ?? '–'} x ${st[m.a]?.totalShots ?? '–'}, no alvo ${st[m.h]?.shotsOnTarget ?? '–'} x ${st[m.a]?.shotsOnTarget ?? '–'}, posse ${st[m.h]?.possessionPct ?? '–'}%).${Math.abs(luck) > 1 ? ` O placar favoreceu ${o(luck > 0 ? H : A)} além do que as chances indicavam.` : ' O placar refletiu bem o jogo.'}`
      : `On chance quality, ${verdict}: ${num(xh, 1)} v ${num(xa, 1)} expected goals (shots ${st[m.h]?.totalShots ?? '–'}-${st[m.a]?.totalShots ?? '–'}, on target ${st[m.h]?.shotsOnTarget ?? '–'}-${st[m.a]?.shotsOnTarget ?? '–'}, possession ${st[m.h]?.possessionPct ?? '–'}%).${Math.abs(luck) > 1 ? ` The scoreline flattered ${B(luck > 0 ? H : A)} relative to the chances.` : ' The scoreline was a fair reflection.'}`);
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
    const best = [...ps].sort((a, b) => score(b) - score(a)).filter(p => score(p) >= 1.5).slice(0, 3);
    if (best.length) paras.push(`${PT() ? 'Destaques' : 'Standouts'}: ${best.map(p => {
      const bits = [p.g && `${p.g} ${PT() ? 'gol' : 'goal'}${p.g > 1 ? 's' : ''}`, p.a && `${p.a} ${PT() ? 'assistência' : 'assist'}${p.a > 1 ? 's' : ''}`, p.sot && `${p.sot} ${PT() ? 'no alvo' : 'on target'}`, p.sv && `${p.sv} ${PT() ? 'defesas' : 'saves'}`].filter(Boolean).join(', ');
      return `${B(p.n)} (${esc(rawName(teams, p.t))}: ${bits})`;
    }).join('; ')}.`);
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

// Recent league results of a club, for the form strip.
export function recentResults(matches, teams, id, n = 6) {
  return matches.filter(m => m.done && (m.h === id || m.a === id)).slice(-n).map(m => {
    const home = m.h === id, gf = home ? m.hg : m.ag, ga = home ? m.ag : m.hg, opp = home ? m.a : m.h;
    return { res: gf > ga ? 'W' : gf === ga ? 'D' : 'L', score: `${gf}-${ga}`, opp: rawName(teams, opp), oppAbbr: teams[opp]?.abbr, home };
  });
}
