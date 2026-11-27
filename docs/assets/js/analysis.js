// Professional match analysis (EN / PT), written from the model's own numbers:
// previews (verdict, key factors with evidence, team news, numbers, market view, scorelines)
// and post-match reports (result vs expectation, chance quality, decisive moments, standout players).
import { getLang, pct, num, fmtDate } from './i18n.js';
import { esc, rawName } from './ui.js';

const PT = () => getLang() === 'pt';
const B = s => `<b>${esc(s)}</b>`;
const size = g => (g < 0.08 ? 0 : g < 0.2 ? 1 : 2);
const SIZE_EN = ['a small', 'a clear', 'a major'], SIZE_PT = ['um pequeno', 'um claro', 'um grande'];
const XG_SOT = 0.28, XG_OFF = 0.045;

// ---------- preview ----------
export function matchPreview(m, pred, teams) {
  if (!pred) return null;
  const H = rawName(teams, m.h), A = rawName(teams, m.a);
  const { pH, pD, pA } = pred;
  const favH = pH >= pA, fav = favH ? H : A, dog = favH ? A : H, pf = Math.max(pH, pA), pu = Math.min(pH, pA);
  // Headline.
  let headline;
  if (pf - pu < 0.07) headline = PT() ? `${H} x ${A}: confronto parelho, com o empate bem vivo` : `${H} v ${A}: too close to call, with the draw firmly in play`;
  else if (pf >= 0.55) headline = PT() ? `${fav} é favorito claro contra ${dog}` : `${fav} are clear favourites against ${dog}`;
  else headline = PT() ? `${fav} leva ligeira vantagem sobre ${dog}` : `${fav} hold a slight edge over ${dog}`;

  const top = pred.top?.[0];
  const verdict = PT()
    ? `Nossa previsão: vitória ${de(H)} ${B(pct(pH))}, empate ${B(pct(pD))}, vitória ${de(A)} ${B(pct(pA))}. Esperamos ${num(pred.lh + pred.la, 1)} gols no total (${num(pred.lh, 2)} x ${num(pred.la, 2)}); o placar mais provável é ${top ? `${top.h}–${top.a} (${pct(top.p)})` : '–'}. ${sourceLine(pred)}`
    : `Our forecast: ${B(H)} win ${B(pct(pH))}, draw ${B(pct(pD))}, ${B(A)} win ${B(pct(pA))}. We expect ${num(pred.lh + pred.la, 1)} goals in total (${num(pred.lh, 2)} v ${num(pred.la, 2)}); the most likely score is ${top ? `${top.h}–${top.a} (${pct(top.p)})` : '–'}. ${sourceLine(pred)}`;

  return { headline, verdict, factors: keyFactors(m, pred, H, A), news: teamNews(pred, H, A), numbers: numbersTable(pred, H, A), market: marketView(pred, H, A), goals: goalsView(pred, H, A) };
}

function de(name) { return /Chapecoense|Ponte Preta|Portuguesa/i.test(name) ? `da ${B(name)}` : `do ${B(name)}`; }

function sourceLine(pred) {
  if (pred.source === 'market' && pred.market) {
    const m = pred.model;
    return PT()
      ? `Esta previsão combina o nosso modelo com as cotações da DraftKings, que no último ano acertaram um pouco mais que o modelo sozinho; o modelo, isoladamente, daria ${pct(m.pH)} / ${pct(m.pD)} / ${pct(m.pA)}.`
      : `This forecast leans on DraftKings prices, which over the past year have been slightly sharper than the model alone; on its own the model makes it ${pct(m.pH)} / ${pct(m.pD)} / ${pct(m.pA)}.`;
  }
  return PT() ? 'Ainda não há cotações de mercado para este jogo: a previsão é 100% do nosso modelo.' : 'No market prices are available yet for this match, so this is the model’s own forecast.';
}

// Rank the groups of factors by how much they tilt the expected goal balance, and explain each with evidence.
function keyFactors(m, pred, H, A) {
  const ex = pred.explain, F = pred.features, Pf = pred.profile;
  if (!ex || !F) return [];
  const lh = pred.model?.lh ?? pred.lh, la = pred.model?.la ?? pred.la;
  const out = [];
  for (const [g, v] of Object.entries(ex)) {
    // Goals added to each side by this group of factors (vs a typical value) → net tilt toward home.
    const gh = lh * (1 - Math.exp(-v.home)), ga = la * (1 - Math.exp(-v.away));
    const tilt = gh - ga;
    const text = factorText(g, tilt, F, Pf, H, A, pred);
    if (text) out.push({ g, tilt, text });
  }
  out.sort((a, b) => Math.abs(b.tilt) - Math.abs(a.tilt));
  return out.slice(0, 5).map(f => ({ ...f, favours: Math.abs(f.tilt) < 0.03 ? null : f.tilt > 0 ? H : A, size: size(Math.abs(f.tilt)) }));
}

function factorText(g, tilt, F, Pf, H, A, pred) {
  const h = F.home, a = F.away, ph = Pf?.home || {}, pa = Pf?.away || {};
  const who = tilt >= 0 ? H : A, s = size(Math.abs(tilt));
  const lead = PT() ? `${SIZE_PT[s]} ponto a favor ${de(who)}` : `${SIZE_EN[s]} edge to ${B(who)}`;
  switch (g) {
    case 'strength': {
      // Goal-based ratings (incl. home advantage) vs the result-based Elo: say when they disagree.
      const elo = Math.round(h.t_elo - h.o_elo), eloFav = elo >= 0 ? H : A;
      const agree = (elo >= 0) === (tilt >= 0) || Math.abs(elo) < 15;
      const eloTxt = Math.abs(elo) < 15
        ? (PT() ? 'O Elo, baseado só em resultados, vê os dois praticamente iguais.' : 'Result-based Elo sees the two as near-equal.')
        : agree ? (PT() ? `O Elo, baseado só em resultados, concorda (${Math.abs(elo)} pontos a favor ${de(eloFav)}).` : `Result-based Elo agrees (${Math.abs(elo)} points in ${B(eloFav)}’s favour).`)
          : (PT() ? `Já o Elo, que olha só resultados, favorece ${de(eloFav).replace(/^d[oa] /, '')} por ${Math.abs(elo)} pontos — sinal de que os resultados ${de(eloFav)} foram melhores que o seu futebol.` : `Result-based Elo, by contrast, favours ${B(eloFav)} by ${Math.abs(elo)} points — a sign ${B(eloFav)}’s results have run ahead of their underlying play.`);
      return PT()
        ? `<b>Força de base</b> — ${lead}. Pelas notas de ataque e defesa (ajustadas ao adversário e ao mando), ${B(H)} deveria marcar ${num(h.rating_lambda, 2)} gols e ${B(A)} ${num(a.rating_lambda, 2)}. ${eloTxt}`
        : `<b>Underlying strength</b> — ${lead}. On opponent-adjusted attack and defence ratings (including venue), ${B(H)} would expect ${num(h.rating_lambda, 2)} goals here and ${B(A)} ${num(a.rating_lambda, 2)}. ${eloTxt}`;
    }
    case 'chances':
      if (ph.xg == null || pa.xg == null) return null;
      return PT()
        ? `<b>Criação de chances</b> — ${lead}. ${B(H)} cria ${num(ph.xg, 2)} gols esperados por jogo (${num(ph.sh, 1)} finalizações, ${num(ph.sot, 1)} no alvo) e cede ${num(ph.xga, 2)}; ${B(A)} cria ${num(pa.xg, 2)} e cede ${num(pa.xga, 2)}.${finishing(ph, pa, H, A)}`
        : `<b>Chance creation</b> — ${lead}. ${B(H)} generate ${num(ph.xg, 2)} expected goals a game (${num(ph.sh, 1)} shots, ${num(ph.sot, 1)} on target) and allow ${num(ph.xga, 2)}; ${B(A)} generate ${num(pa.xg, 2)} and allow ${num(pa.xga, 2)}.${finishing(ph, pa, H, A)}`;
    case 'form':
      return PT()
        ? `<b>Momento</b> — ${lead}. Pontos por jogo recentes (peso maior para os últimos jogos): ${B(H)} ${num(h.t_ppg5, 2)}${h.t_ppg_venue != null ? ` (${num(h.t_ppg_venue, 2)} em casa)` : ''}, ${B(A)} ${num(a.t_ppg5, 2)}${a.t_ppg_venue != null ? ` (${num(a.t_ppg_venue, 2)} fora)` : ''}.`
        : `<b>Form</b> — ${lead}. Recent points per game (recent matches weighted most): ${B(H)} ${num(h.t_ppg5, 2)}${h.t_ppg_venue != null ? ` (${num(h.t_ppg_venue, 2)} at home)` : ''}, ${B(A)} ${num(a.t_ppg5, 2)}${a.t_ppg_venue != null ? ` (${num(a.t_ppg_venue, 2)} away)` : ''}.`;
    case 'venue': {
      const km = a.t_travel;
      return PT()
        ? `<b>Mando e viagem</b> — ${lead}. O fator casa vale gols reais no Brasil${km > 0 ? `, e ${B(A)} viaja cerca de ${num(km)} km` : ''}${km > 1500 ? ' — uma das viagens mais longas do campeonato' : ''}.`
        : `<b>Venue and travel</b> — ${lead}. Home advantage is worth real goals in Brazil${km > 0 ? `, and ${B(A)} travel about ${num(km)} km` : ''}${km > 1500 ? ' — one of the longest trips in the league' : ''}.`;
    }
    case 'schedule':
      return PT()
        ? `<b>Calendário e desgaste</b> — ${lead}. Descanso: ${B(H)} ${num(h.t_rest, 0)} dias, ${B(A)} ${num(a.t_rest, 0)} dias; jogos nos últimos 14 dias (todas as competições): ${h.t_g14} x ${a.t_g14}.`
        : `<b>Schedule and fatigue</b> — ${lead}. Rest: ${B(H)} ${num(h.t_rest, 0)} days, ${B(A)} ${num(a.t_rest, 0)} days; matches in the last 14 days (all competitions): ${h.t_g14} v ${a.t_g14}.`;
    case 'stakes':
      if (h.t_gap_rel == null || Number.isNaN(h.t_gap_rel)) return null;
      return PT()
        ? `<b>O que está em jogo</b> — ${lead}. ${B(H)} está ${gapTxt(h.t_gap_rel)} da zona de rebaixamento; ${B(A)} está ${gapTxt(a.t_gap_rel)}. A temporada está ${pct(h.progress)} concluída.`
        : `<b>Stakes</b> — ${lead}. ${B(H)} are ${gapTxt(h.t_gap_rel)} the relegation zone; ${B(A)} are ${gapTxt(a.t_gap_rel)}. The season is ${pct(h.progress)} complete.`;
    case 'lineup': {
      const nh = pred.news?.home, na = pred.news?.away;
      if (!nh && !na) return null;
      const miss = (n, name) => (n?.missing?.length ? `${B(name)}: ${n.missing.slice(0, 4).map(p => esc(p.name) + (p.susp ? (PT() ? ' (suspenso)' : ' (suspended)') : '')).join(', ')}` : '');
      const parts = [miss(nh, H), miss(na, A)].filter(Boolean).join('; ');
      const conf = pred.lineupsConfirmed ? (PT() ? 'com as escalações oficiais' : 'using the official line-ups') : (PT() ? 'com as escalações prováveis (as oficiais saem cerca de 1 hora antes)' : 'using predicted line-ups (official ones arrive about an hour before kick-off)');
      const q = h.t_xi_ga90 != null && a.t_xi_ga90 != null && !Number.isNaN(h.t_xi_ga90)
        ? (PT() ? ` Os titulares ${de(H)} somam em média ${num(h.t_xi_ga90, 2)} participações em gols por 90 minutos, contra ${num(a.t_xi_ga90, 2)} ${de(A)}; nas notas de jogador (plus-minus), o ataque provável ${de(H)} está ${h.t_xi_off >= a.t_xi_off ? 'acima' : 'abaixo'} do ${de(A).replace(/^d[oa] /, '')}.`
          : ` ${B(H)}’s starters average ${num(h.t_xi_ga90, 2)} goal involvements per 90 minutes against ${num(a.t_xi_ga90, 2)} for ${B(A)}, and on player plus-minus ratings ${B(H)}’s likely attack rates ${h.t_xi_off >= a.t_xi_off ? 'higher' : 'lower'}.`)
        : '';
      return PT()
        ? `<b>Escalações e jogadores</b> — ${lead}, ${conf}. ${parts ? `Titulares habituais fora: ${parts}.` : 'Nenhum titular habitual fora.'}${q}`
        : `<b>Line-ups and players</b> — ${lead}, ${conf}. ${parts ? `Regular starters missing: ${parts}.` : 'No regular starters missing.'}${q}`;
    }
    default: return null;
  }
}

function finishing(ph, pa, H, A) {
  const notes = [];
  if (ph.fin != null && Math.abs(ph.fin) > 0.25) notes.push(PT() ? `${B(H)} vem ${ph.fin > 0 ? 'convertendo acima' : 'convertendo abaixo'} do esperado (${ph.fin > 0 ? '+' : ''}${num(ph.fin, 2)} gol/jogo) — o modelo espera que isso se normalize.` : `${B(H)} have been finishing ${ph.fin > 0 ? 'above' : 'below'} expectation (${ph.fin > 0 ? '+' : ''}${num(ph.fin, 2)} goals a game) — the model expects that to even out.`);
  if (pa.fin != null && Math.abs(pa.fin) > 0.25) notes.push(PT() ? `${B(A)} também (${pa.fin > 0 ? '+' : ''}${num(pa.fin, 2)}).` : `So have ${B(A)} (${pa.fin > 0 ? '+' : ''}${num(pa.fin, 2)}).`);
  return notes.length ? ' ' + notes.join(' ') : '';
}

function gapTxt(g) {
  if (g == null || Number.isNaN(g)) return '–';
  if (g > 0) return PT() ? `${g} ponto${g === 1 ? '' : 's'} acima` : `${g} point${g === 1 ? '' : 's'} above`;
  if (g < 0) return PT() ? `${-g} ponto${g === -1 ? '' : 's'} dentro` : `${-g} point${g === -1 ? '' : 's'} inside`;
  return PT() ? 'empatado com o limite' : 'level with the cut-off of';
}

function teamNews(pred, H, A) {
  const n = pred.news;
  if (!n) return null;
  const side = (x, name) => {
    if (!x) return '';
    const status = x.confirmed ? (PT() ? 'Escalação confirmada' : 'Confirmed XI') : (PT() ? 'Escalação provável' : 'Predicted XI');
    const out = x.missing?.length ? `${PT() ? 'Fora' : 'Out'}: ${x.missing.map(p => esc(p.name) + (p.susp ? (PT() ? ' (suspenso)' : ' (suspended)') : '')).join(', ')}.` : (PT() ? 'Sem desfalques entre os titulares habituais.' : 'No regular starters missing.');
    const form = x.inForm?.length ? ` ${PT() ? 'Em boa fase' : 'In form'}: ${x.inForm.map(p => `${esc(p.name)} (${num(p.ga90, 2)} ${PT() ? 'part. em gols/90' : 'goal involvements/90'})`).join(', ')}.` : '';
    return `<p><b>${esc(name)}</b> · ${status}${x.xi?.length ? `: <span class="muted">${x.xi.map(esc).join(', ')}</span>` : ''}<br>${out}${form}</p>`;
  };
  return side(n.home, H) + side(n.away, A);
}

function numbersTable(pred, H, A) {
  const p = pred.profile;
  if (!p?.home || !p?.away) return null;
  const F = pred.features;
  const rows = [
    [PT() ? 'Gols esperados criados / jogo' : 'Expected goals created / game', p.home.xg, p.away.xg, 2],
    [PT() ? 'Gols esperados cedidos / jogo' : 'Expected goals allowed / game', p.home.xga, p.away.xga, 2],
    [PT() ? 'Finalizações / jogo' : 'Shots / game', p.home.sh, p.away.sh, 1],
    [PT() ? 'No alvo / jogo' : 'On target / game', p.home.sot, p.away.sot, 1],
    [PT() ? 'Posse de bola (%)' : 'Possession (%)', p.home.pos, p.away.pos, 0],
    [PT() ? 'Pontos por jogo (recente)' : 'Points per game (recent)', p.home.ppg5, p.away.ppg5, 2],
    [PT() ? 'Dias de descanso' : 'Days of rest', F?.home?.t_rest, F?.away?.t_rest, 0],
    [PT() ? 'Jogos nos últimos 14 dias' : 'Matches in the last 14 days', F?.home?.t_g14, F?.away?.t_g14, 0],
  ].filter(r => r[1] != null && r[2] != null && !Number.isNaN(r[1]) && !Number.isNaN(r[2]));
  return `<div class="table-wrap"><table class="num-table"><tr><th class="l"></th><th>${esc(H)}</th><th>${esc(A)}</th></tr>${rows.map(r => `<tr><td class="l">${esc(r[0])}</td><td>${num(r[1], r[3])}</td><td>${num(r[2], r[3])}</td></tr>`).join('')}</table></div>`;
}

function marketView(pred, H, A) {
  const mk = pred.market, md = pred.model;
  if (!mk || !md) return null;
  const diff = md.pH - mk.pH, diffA = md.pA - mk.pA;
  const big = Math.max(Math.abs(diff), Math.abs(diffA));
  const lean = Math.abs(diff) >= Math.abs(diffA) ? (diff > 0 ? H : null) : (diffA > 0 ? A : null);
  const line = `${PT() ? 'Mercado' : 'Market'}: ${pct(mk.pH)} / ${pct(mk.pD)} / ${pct(mk.pA)} · ${PT() ? 'Modelo' : 'Model'}: ${pct(md.pH)} / ${pct(md.pD)} / ${pct(md.pA)}.`;
  if (big < 0.04) return `${line} ${PT() ? 'Modelo e mercado concordam — um sinal de que a leitura é sólida.' : 'Model and market agree — a sign the read is solid.'}`;
  const other = lean === H ? A : H;
  return `${line} ${PT()
    ? `O modelo é mais otimista ${lean ? de(lean) : 'com o empate'} (${Math.round(big * 100)} p.p.). Essas divergências costumam vir de informações que o mercado tem e o modelo não (lesões, escalação, motivação) — trate como alerta, não como certeza.`
    : `The model is more optimistic about ${lean ? B(lean) : 'the draw'} than the market (${Math.round(big * 100)} points). Gaps like this often come from information the market has and the model doesn’t (injuries, team selection, motivation) — treat it as a flag, not a certainty${lean ? `; the market rates ${B(other)} higher` : ''}.`}`;
}

function goalsView(pred, H, A) {
  const t = pred.top || [];
  return PT()
    ? `Placares mais prováveis: ${t.slice(0, 4).map(s => `${s.h}–${s.a} (${pct(s.p)})`).join(', ')}. Mais de 2,5 gols: ${pct(pred.over25)}; ambos marcam: ${pct(pred.btts)}.`
    : `Most likely scores: ${t.slice(0, 4).map(s => `${s.h}–${s.a} (${pct(s.p)})`).join(', ')}. Over 2.5 goals: ${pct(pred.over25)}; both teams to score: ${pct(pred.btts)}.`;
}

// ---------- post-match report ----------
export function matchReport(m, prior, sum, detail, teams) {
  const H = rawName(teams, m.h), A = rawName(teams, m.a);
  const k = m.hg > m.ag ? 'pH' : m.hg === m.ag ? 'pD' : 'pA';
  const out = {};
  const res = m.hg === m.ag ? (PT() ? 'empate' : 'draw') : PT() ? `vitória ${de(m.hg > m.ag ? H : A)}` : `${B(m.hg > m.ag ? H : A)} win`;
  out.headline = prior
    ? (PT() ? `${H} ${m.hg}–${m.ag} ${A}: ${prior[k] < 0.25 ? 'zebra' : prior[k] >= 0.45 ? 'o resultado esperado' : 'um resultado possível'} (${pct(prior[k])} antes do jogo)` : `${H} ${m.hg}–${m.ag} ${A}: ${prior[k] < 0.25 ? 'an upset' : prior[k] >= 0.45 ? 'the expected result' : 'a plausible result'} (${pct(prior[k])} before kick-off)`)
    : `${H} ${m.hg}–${m.ag} ${A}`;
  const st = sum?.stats || {};
  const xg = id => { const s = st[id]; return s && s.shotsOnTarget != null ? XG_SOT * +s.shotsOnTarget + XG_OFF * Math.max(0, +s.totalShots - +s.shotsOnTarget) : null; };
  const xh = xg(m.h), xa = xg(m.a);
  const paras = [];
  if (prior) paras.push(PT()
    ? `Antes do jogo, o modelo dava ${pct(prior.pH)} para ${B(H)}, ${pct(prior.pD)} para o empate e ${pct(prior.pA)} para ${B(A)}; o resultado foi ${res}.`
    : `Before kick-off the model had ${B(H)} ${pct(prior.pH)}, the draw ${pct(prior.pD)} and ${B(A)} ${pct(prior.pA)}; the result was a ${res}.`);
  if (xh != null && xa != null) {
    const even = Math.abs(xh - xa) < 0.35;
    const verdict = even ? (PT() ? 'foi um jogo equilibrado' : 'it was an even game')
      : PT() ? `${B(xh > xa ? H : A)} criou as melhores chances` : `${B(xh > xa ? H : A)} created the better chances`;
    const luck = (m.hg - m.ag) - (xh - xa);
    paras.push(PT()
      ? `Pela qualidade das finalizações, ${verdict}: ${num(xh, 1)} x ${num(xa, 1)} em gols esperados (finalizações ${st[m.h]?.totalShots ?? '–'} x ${st[m.a]?.totalShots ?? '–'}, no alvo ${st[m.h]?.shotsOnTarget ?? '–'} x ${st[m.a]?.shotsOnTarget ?? '–'}, posse ${st[m.h]?.possessionPct ?? '–'}%).${Math.abs(luck) > 1 ? ` O placar ${luck > 0 ? `favoreceu ${de(H)}` : `favoreceu ${de(A)}`} além do que as chances indicavam.` : ' O placar refletiu bem o jogo.'}`
      : `On chance quality, ${verdict}: ${num(xh, 1)} v ${num(xa, 1)} expected goals (shots ${st[m.h]?.totalShots ?? '–'}–${st[m.a]?.totalShots ?? '–'}, on target ${st[m.h]?.shotsOnTarget ?? '–'}–${st[m.a]?.shotsOnTarget ?? '–'}, possession ${st[m.h]?.possessionPct ?? '–'}%).${Math.abs(luck) > 1 ? ` The scoreline flattered ${B(luck > 0 ? H : A)} relative to the chances.` : ' The scoreline was a fair reflection.'}`);
  }
  const goals = (sum?.events || []).filter(e => e.kind === 'goal');
  const reds = (sum?.events || []).filter(e => e.kind === 'red');
  if (goals.length || reds.length) {
    const g = goals.map(e => `${esc(e.players[0] || '?')} (${esc(rawName(teams, e.team))}, ${esc(e.clock)}${e.ownGoal ? (PT() ? ', contra' : ', o.g.') : e.penalty ? (PT() ? ', pênalti' : ', pen') : ''})`).join('; ');
    const r = reds.map(e => `${esc(e.players[0] || '?')} (${esc(rawName(teams, e.team))}, ${esc(e.clock)})`).join('; ');
    paras.push(`${PT() ? 'Gols' : 'Goals'}: ${g || '–'}.${r ? ` ${PT() ? 'Expulsões' : 'Red cards'}: ${r}.` : ''}`);
  }
  const ps = detail?.players || [];
  if (ps.length) {
    const score = p => p.g * 3 + p.a * 2 + p.sot * 0.6 + p.sh * 0.2 + p.sv * 0.5 - p.rc * 3 - p.og * 2;
    const best = [...ps].sort((a, b) => score(b) - score(a)).filter(p => score(p) >= 1.5).slice(0, 3);
    if (best.length) paras.push(`${PT() ? 'Destaques' : 'Standouts'}: ${best.map(p => {
      const bits = [p.g && `${p.g} ${PT() ? 'gol' : 'goal'}${p.g > 1 ? 's' : ''}`, p.a && `${p.a} ${PT() ? 'assist.' : 'assist'}${p.a > 1 && !PT() ? 's' : ''}`, p.sot && `${p.sot} ${PT() ? 'no alvo' : 'on target'}`, p.sv && `${p.sv} ${PT() ? 'defesas' : 'saves'}`].filter(Boolean).join(', ');
      return `${B(p.n)} (${esc(rawName(teams, p.t))}: ${bits})`;
    }).join('; ')}.`);
  }
  out.paras = paras;
  return out;
}

// ---------- rendering ----------
export function renderPreview(pv, { title, sub, href } = {}) {
  if (!pv) return '';
  const factors = pv.factors?.length ? `<h3 class="an-h">${PT() ? 'Fatores decisivos' : 'Key factors'}</h3><ol class="factors">${pv.factors.map(f => `<li><span class="fbar ${f.favours ? '' : 'neutral'}" style="--w:${Math.min(100, 20 + Math.abs(f.tilt) * 250)}%"></span><div>${f.text}</div></li>`).join('')}</ol>` : '';
  return `<section class="card glass analysis fade-in">
    <div class="card-head"><div><p class="kicker">${esc(title || (PT() ? 'Prévia do jogo' : 'Match preview'))}${sub ? ` · ${esc(sub)}` : ''}</p><h2>${esc(pv.headline)}</h2></div></div>
    <p class="lede">${pv.verdict}</p>
    ${factors}
    ${pv.news ? `<h3 class="an-h">${PT() ? 'Notícias dos times' : 'Team news'}</h3><div class="news">${pv.news}</div>` : ''}
    ${pv.numbers ? `<h3 class="an-h">${PT() ? 'Os números' : 'The numbers'}</h3>${pv.numbers}` : ''}
    ${pv.market ? `<h3 class="an-h">${PT() ? 'Modelo x mercado' : 'Model v market'}</h3><p>${pv.market}</p>` : ''}
    <h3 class="an-h">${PT() ? 'Placar e gols' : 'Scorelines and goals'}</h3><p>${pv.goals}</p>
    ${href ? `<a class="see-all" href="${href}">${PT() ? 'Abrir central do jogo' : 'Open match centre'} ›</a>` : ''}
  </section>`;
}

export function renderReport(rp, { title } = {}) {
  if (!rp) return '';
  return `<section class="card glass analysis fade-in">
    <div class="card-head"><div><p class="kicker">${esc(title || (PT() ? 'Análise pós-jogo' : 'Match report'))}</p><h2>${esc(rp.headline)}</h2></div></div>
    ${rp.paras.map(p => `<p>${p}</p>`).join('')}
  </section>`;
}

export const fmtWhen = m => fmtDate(m.date, { weekday: 'long', day: 'numeric', month: 'long' });
