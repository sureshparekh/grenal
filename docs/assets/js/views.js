// Today, Leagues and Model pages.
import { t, tf, pct, num, fmtDate, ordinal, getLang } from './i18n.js';
import { GREMIO, INTER, LEAGUES, teamForm } from './api.js';
import { strengthScatter, calibrationChart, probBar } from './charts.js';
import { GROUPS } from './features.js';
import { esc, crest, teamName, rawName, formChips, tiles, matchCard, standingsTable, projectionsTable, card, loading } from './ui.js';
import { matchInsight, stakesInsight, raceInsight, insightCard } from './insights.js';
import { matchSection } from './views-club.js';

const L2 = (en, pt) => (getLang() === 'pt' ? pt : en);
const isToday = iso => new Date(iso).toDateString() === new Date().toDateString();
const byDate = (a, b) => Date.parse(a.date) - Date.parse(b.date);
const clubColor = id => (id === GREMIO ? 'var(--gre)' : id === INTER ? 'var(--int)' : null);

function clubTile(S, id) {
  const teams = { ...(S.clubs[id]?.teams || {}), ...S.bra.teams };
  const r = S.bra.standings.groups[0]?.rows.find(x => x.id === id);
  const sim = S.braRes?.sim?.teams?.[id];
  const ev = (S.clubs[id]?.events || []).find(m => !m.done) || S.bra.matches.find(m => !m.done && (m.h === id || m.a === id));
  const m = ev && (S.bra.matches.find(x => x.id === ev.id) || ev);
  const p = m && S.braRes?.preds?.[m.id];
  const shown = m?.state === 'in' && p?.live ? p.live : p;
  const head = m ? (m.state === 'in'
    ? `<span class="live-tag"><span class="pulse live"></span>${esc(tf('liveForecast', { min: m.clock, score: `${m.hg}–${m.ag}` }))}</span>`
    : `<span>${esc(t('preForecast'))} · ${fmtDate(m.date)}</span>`) : '';
  const name = x => rawName(teams, x);
  const next = m ? `<div style="margin-top:14px">
      <div class="match-meta" style="margin-bottom:6px">${head}<span>${esc(name(m.h))} ${esc(t('vs'))} ${esc(name(m.a))}</span></div>
      ${shown ? probBar(shown, { names: [tf('winOf', { team: name(m.h) }), t('draw'), tf('winOf', { team: name(m.a) })] }) +
        `<div class="plegend" style="margin-top:6px"><span class="oc l"><span class="oc-l">${esc(tf('winOf', { team: name(m.h) }))}</span> <b>${pct(shown.pH)}</b></span><span class="oc c"><span class="oc-l">${esc(t('draw'))}</span> <b>${pct(shown.pD)}</b></span><span class="oc r"><span class="oc-l">${esc(tf('winOf', { team: name(m.a) }))}</span> <b>${pct(shown.pA)}</b></span></div>` : ''}
    </div>` : '';
  return `<a class="card glass link club-tile fade-in" href="#clubs/${id === GREMIO ? 'gremio' : 'inter'}">
    <div class="club-card">${crest(teams, id, 'lg')}<div>
      <div class="club-name">${teamName(teams, id, false)}</div>
      <div class="rank-line"><span class="hero-num">${r ? ordinal(r.rank) : '–'}</span><span class="muted">${r ? `${r.pts} ${t('pts')} · ${r.gp} ${t('played')}` : ''}</span></div>
      <div class="kv">
        <div title="${esc(t('tileRel'))}"><span>${esc(t('chanceRel'))}</span><b>${sim ? pct(sim.zones.relegation) : '…'}</b></div>
        <div title="${esc(t('expPts'))}"><span>${esc(t('expPts'))}</span><b>${sim ? num(sim.xPts) : '…'}</b></div>
        <div><span>${esc(t('form'))}</span><b>${formChips(teamForm(S.bra.matches, id, 5))}</b></div>
      </div>
    </div></div>${next}</a>`;
}

export function homeView(S) {
  const d = new Date();
  const head = `<div class="page-head"><div><h1>${esc(t('navHome'))}</h1><p class="sub">${fmtDate(d.toISOString(), { weekday: 'long', day: 'numeric', month: 'long' })} · Brasileirão ${S.bra?.standings?.season ?? ''}</p></div></div>`;
  if (!S.bra) return head + loading();
  const teams = S.bra.teams, P = S.braRes?.preds || {}, PR = S.braRes?.prior || {};
  const today = S.bra.matches.filter(m => isToday(m.date) || m.state === 'in').sort(byDate);
  const live = today.filter(m => m.state === 'in');
  const club = m => [m.h, m.a].some(x => x === GREMIO || x === INTER);
  const items = [];
  for (const m of today.filter(m => m.state === 'in' || club(m) || m.done).sort((a, b) => club(b) - club(a) || (b.state === 'in') - (a.state === 'in')).slice(0, 3))
    items.push(...matchInsight(m, teams, P[m.id], PR[m.id]).slice(0, club(m) ? 3 : 2));
  for (const id of [GREMIO, INTER]) if (S.braRes?.sim?.conditional?.[id]) items.push(...stakesInsight(id, teams, S.braRes.sim.conditional[id]));
  items.push(...raceInsight(teams, S.braRes?.sim, S.bra.standings.groups[0]?.rows));
  const group = S.bra.standings.groups[0];
  return `${head}
    <div class="grid g2" style="margin-bottom:16px">${clubTile(S, GREMIO)}${clubTile(S, INTER)}</div>
    ${items.length ? `<div style="margin-bottom:16px">${insightCard(t('insights'), items)}</div>` : ''}
    <div class="grid g2" style="margin-bottom:16px">${matchSection(S, 'upcoming', [GREMIO, INTER])}${matchSection(S, 'previous', [GREMIO, INTER])}</div>
    ${card(`${live.length ? '<span class="pulse live" style="display:inline-block;margin-right:8px"></span>' : ''}${esc(t('todayMatches'))}`, `Brasileirão · ${esc(t('todayMatchesSub'))}`,
      today.length ? `<div class="matches">${today.map(m => matchCard(m, teams, { pred: P[m.id], prior: PR[m.id] })).join('')}</div>` : `<p class="muted">${esc(t('noMatchesToday'))}</p>`)}
    <div style="margin-top:16px">${card(esc(t('standings')), esc(t('standingsSub')), group ? standingsTable(group, teams, { zones: S.bra.league.zones, sim: S.braRes?.sim }) : loading())}</div>`;
}

export function leaguesView(S, id) {
  const Lg = LEAGUES.find(l => l.id === id) || LEAGUES[0];
  const chips = `<div class="chips" role="group" aria-label="${esc(t('selectLeague'))}">${LEAGUES.map(l => `<button class="chip" data-route="leagues/${l.id}" aria-pressed="${l.id === Lg.id}">${l.flag} ${esc(l.name)}</button>`).join('')}</div>`;
  const head = `<div class="page-head"><div><h1>${esc(Lg.name)}</h1><p class="sub">${esc(t('sourceNote'))}</p></div></div>`;
  const entry = Lg.id === 'bra.1' ? { data: S.bra, res: S.braRes } : S.leagues[Lg.id];
  if (!entry?.data) return head + chips + (entry?.error ? `<div class="banner">${esc(t('error'))}</div>` : loading());
  const { data, res } = entry;
  const teams = data.teams, P = res?.preds || {}, PR = res?.prior || {};
  const season = data.standings.season;
  const cur = data.matches.filter(m => season == null || m.season === season || !m.done);
  const live = cur.filter(m => m.state === 'in' || (isToday(m.date) && !m.done)).sort(byDate);
  const upcoming = cur.filter(m => !m.done && m.state !== 'in' && !isToday(m.date) && !m.postponed).sort(byDate).slice(0, 12);
  const recent = cur.filter(m => m.done).slice(-12).reverse();
  const grid = list => `<div class="matches">${list.map(m => matchCard(m, teams, { pred: P[m.id], prior: PR[m.id] })).join('')}</div>`;
  const items = live.filter(m => P[m.id]).slice(0, 3).flatMap(m => matchInsight(m, teams, P[m.id], PR[m.id]).slice(0, 2));
  const single = data.standings.groups.length === 1;
  return `${head}${chips}
    ${Lg.cup ? `<div class="banner">${esc(t('cupNote'))}</div>` : ''}
    ${items.length ? `<div style="margin-bottom:16px">${insightCard(t('insights'), items)}</div>` : ''}
    ${live.length ? card(esc(t('todayMatches')), esc(t('todayMatchesSub')), grid(live)) : ''}
    <div class="grid g2" style="margin-top:16px">
      ${card(esc(t('nextMatches')), Lg.cup ? '' : esc(t('nextMatchesSub')), upcoming.length ? grid(upcoming) : `<p class="muted">${esc(t('noData'))}</p>`)}
      ${card(esc(t('recentResults')), Lg.cup ? '' : esc(t('recentResultsSub')), recent.length ? grid(recent) : `<p class="muted">${esc(t('noData'))}</p>`)}
    </div>
    <div style="margin-top:16px">${card(esc(t('standings')), res?.sim ? esc(t('standingsSub')) : '', data.standings.groups.length ? data.standings.groups.map(g => standingsTable(g, teams, { zones: single ? Lg.zones : null, sim: single ? res?.sim : null })).join('<div style="height:16px"></div>') : `<p class="muted">${esc(t('noData'))}</p>`)}</div>
    ${res?.sim && single ? `<div style="margin-top:16px">${card(esc(t('projections')), esc(tf('projectionsNote', { n: num(res.sim.sims) })), projectionsTable(data.standings.groups[0], teams, res.sim, Lg.zones))}</div>` : ''}
    ${!Lg.cup && !res && !entry.error ? loading(t('computing')) : ''}`;
}

// ---------- model health (shown in the header and on the Model page) ----------
export function healthInfo(h) {
  if (!h) return null;
  const label = [L2('Model up to date', 'Modelo atualizado'), L2('Retraining recommended soon', 'Retreino recomendado em breve'), L2('Retraining needed', 'Retreino necessário')][h.level];
  const why = h.reasons.map(r => ({
    newSeason: L2('A new season has started since the model was trained: it should re-learn from last season’s complete data.', 'Uma nova temporada começou desde o treino: o modelo deve reaprender com os dados completos da temporada anterior.'),
    old: L2(`The model was trained ${r.days} days ago.`, `O modelo foi treinado há ${r.days} dias.`),
    drift: L2(`Recent forecasts are less accurate than in testing (RPS ${num(r.recent, 3)} vs ${num(r.tested, 3)}).`, `As previsões recentes estão menos precisas que nos testes (RPS ${num(r.recent, 3)} x ${num(r.tested, 3)}).`),
    calibration: L2(`Goal levels have shifted: the self-correction is adjusting expected goals by ${pct(Math.abs(r.k - 1))}.`, `O nível de gols mudou: a autocorreção está ajustando os gols esperados em ${pct(Math.abs(r.k - 1))}.`),
    catchup: L2(`${r.n} matches have been replayed since training; a fresh snapshot would make the site faster.`, `${r.n} jogos foram reprocessados desde o treino; um novo snapshot deixaria o site mais rápido.`),
  }[r.key]));
  return { level: h.level, label, why };
}

function healthCard(S) {
  const h = S.braRes?.health, info = healthInfo(h);
  if (!info) return '';
  const status = `<div class="health-status lvl-${info.level}"><span class="hdot"></span><b>${esc(info.label)}</b></div>`;
  const facts = L2(
    `Trained ${h.ageDays} days ago · ${h.replayed} matches learned in the browser since then · self-correction factor ×${num(h.calib, 3)}${h.recentRps != null ? ` · live RPS ${num(h.recentRps, 3)}` : ''}.`,
    `Treinado há ${h.ageDays} dias · ${h.replayed} jogos aprendidos no navegador desde então · fator de autocorreção ×${num(h.calib, 3)}${h.recentRps != null ? ` · RPS ao vivo ${num(h.recentRps, 3)}` : ''}.`);
  const rules = L2('Retraining is flagged when a new season starts, after 120 days, when live accuracy drifts clearly below the tested level, when goal levels shift by more than 10%, or after more than 250 replayed matches.',
    'O retreino é sinalizado quando começa uma nova temporada, após 120 dias, quando a precisão ao vivo cai claramente abaixo do nível testado, quando o nível de gols muda mais de 10% ou após mais de 250 jogos reprocessados.');
  return card(esc(L2('Model health', 'Saúde do modelo')), esc(facts), `${status}${info.why.length ? `<ul class="ins plain-list">${info.why.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : `<p class="muted">${esc(L2('Everything the model needs is current. The browser keeps it updated with every new result, line-up and player rating.', 'Tudo de que o modelo precisa está em dia. O navegador o mantém atualizado a cada novo resultado, escalação e nota de jogador.'))}</p>`}<p class="note">${esc(rules)}</p>`);
}

const METHOD = () => [
  [L2('What it predicts', 'O que ele prevê'), L2('For every match, a machine-learning model estimates how many goals each side will score. Those two numbers give the probability of every scoreline, and therefore of a home win, a draw or an away win. They also drive the season simulations and live forecasts.', 'Para cada jogo, um modelo de aprendizado de máquina estima quantos gols cada time vai marcar. Esses dois números dão a probabilidade de cada placar e, portanto, de vitória do mandante, empate ou vitória do visitante. Eles também alimentam as simulações da temporada e as previsões ao vivo.')],
  [L2('The model', 'O modelo'), L2('Gradient-boosted decision trees (the approach that won the international Soccer Prediction Challenge), trained on about 22,000 matches from 12 leagues, with Brazilian matches weighted double. Three independently trained models are averaged.', 'Árvores de decisão com gradient boosting (a abordagem vencedora do Soccer Prediction Challenge internacional), treinadas com cerca de 22.000 jogos de 12 ligas, com peso dobrado para jogos brasileiros. Três modelos treinados de forma independente são combinados.')],
  [L2('What it looks at', 'O que ele considera'), L2('74 inputs per team: Elo and pi-ratings, attack/defence ratings, shots, shots on target and an expected-goals estimate (for and against), finishing luck, form overall and home/away, rest days and fixture congestion across all competitions, travel distance between cities, league position and pressure, head-to-head, and, from line-ups, the strength of the actual starting XI, missing regulars, suspensions, goalkeeper changes, players’ goal involvement and fatigue.', '74 variáveis por time: ratings Elo e pi, notas de ataque/defesa, finalizações, finalizações no alvo e uma estimativa de gols esperados (pró e contra), sorte na finalização, momento geral e em casa/fora, dias de descanso e sequência de jogos em todas as competições, distância de viagem entre cidades, posição e pressão na tabela, confronto direto e, a partir das escalações, a força do time titular, desfalques, suspensões, troca de goleiro, participação dos jogadores em gols e desgaste.')],
  [L2('Shot quality (xG)', 'Qualidade das finalizações (xG)'), L2('A separate expected-goals model, trained on 112,944 shots from ESPN play-by-play, rates every shot by where it was taken, the body part, how it was created (counter-attack, through ball, cross, set piece) and whether it was assisted. On shots it never saw it ranks goals correctly 78.5% of the time (AUC 0.785). Team and player xG built from it are among the model’s most useful inputs.', 'Um modelo separado de gols esperados, treinado com 112.944 finalizações da narração lance a lance da ESPN, avalia cada chute pelo local, pela parte do corpo, pela origem da jogada (contra-ataque, enfiada, cruzamento, bola parada) e se houve assistência. Em finalizações que nunca viu, ele ordena corretamente os gols 78,5% das vezes (AUC 0,785). O xG de times e jogadores calculado a partir dele está entre as variáveis mais úteis do modelo.')],
  [L2('Player ratings', 'Notas dos jogadores'), L2('Every match is split into stints between substitutions, red cards and goals. Each player’s attacking and defensive rating moves with what happens while he is on the pitch, relative to what the teams were expected to do (a regularised plus-minus).', 'Cada jogo é dividido em trechos entre substituições, expulsões e gols. As notas de ataque e defesa de cada jogador mudam conforme o que acontece enquanto ele está em campo, em relação ao esperado para os times (um plus-minus regularizado).')],
  [L2('Live forecasts', 'Previsões ao vivo'), L2('A separate model learned from 4,275 Brazilian matches, minute by minute, how scoring rates change with the clock, the score (teams protect leads and chase deficits) and red cards. During a match it computes the exact distribution of final scores.', 'Um modelo separado aprendeu, minuto a minuto, com 4.275 jogos brasileiros como a taxa de gols muda com o relógio, o placar (times protegem vantagens e correm atrás do prejuízo) e as expulsões. Durante o jogo ele calcula a distribuição exata dos placares finais.')],
  [L2('Always up to date', 'Sempre atualizado'), L2('The model is trained once on a PC; on every visit your browser replays every match since then (results, line-ups, substitutions, cards, player and team ratings) and corrects itself against the latest results. Where bookmaker prices exist, they are blended in, because over the past year they have been slightly sharper than the model alone.', 'O modelo é treinado uma vez em um PC; a cada visita o seu navegador reprocessa todos os jogos desde então (resultados, escalações, substituições, cartões, notas de jogadores e times) e se autocorrige com os resultados mais recentes. Quando há cotações das casas de apostas, elas entram na previsão, porque no último ano foram um pouco mais precisas que o modelo sozinho.')],
  [L2('Limits', 'Limites'), L2('Football is noisy: even bookmakers pick the right result only about half the time. Injuries announced outside line-ups, coaching changes and motivation are only partly visible in the data. Treat every number as a probability, not a promise.', 'Futebol é imprevisível: mesmo as casas de apostas acertam o resultado só cerca de metade das vezes. Lesões fora das escalações, trocas de técnico e motivação aparecem só em parte nos dados. Trate cada número como probabilidade, não como promessa.')],
];

export function modelView(S) {
  const head = `<div class="page-head"><div><h1>${esc(t('modelTitle'))}</h1><p class="sub">${esc(t('modelSub'))}</p></div></div>`;
  if (!S.bra) return head + loading();
  const res = S.braRes, teams = S.bra.teams, rep = res?.report;
  // Track record (out of sample).
  let record = loading(t('computing'));
  if (rep?.folds?.length) {
    const rows = rep.folds.map(f => {
      const bk = f.byLeague?.['bra.1'];
      return `<tr><td class="l">${f.year}</td><td>${num(f.brasileirao?.rps, 4)}</td><td>${num(f.brasileiraoRatingsOnly?.rps, 4)}</td><td>${bk ? num(bk.bookmaker, 4) : '–'}</td><td>${pct(f.brasileirao?.accuracy, 1)}</td><td>${num(f.brasileirao?.n)}</td></tr>`;
    }).join('');
    record = `<div class="table-wrap"><table><tr><th class="l">${esc(L2('Season', 'Temporada'))}</th><th>${esc(L2('This model', 'Este modelo'))}</th><th>${esc(L2('Team ratings only', 'Só ratings dos times'))}</th><th>${esc(L2('Bookmakers', 'Casas de apostas'))}</th><th>${esc(t('hitRate'))}</th><th>${esc(t('matchesTested'))}</th></tr>${rows}</table></div>
      <p class="note">${esc(L2('Ranked probability score on Brasileirão Série A matches the model never saw while training (lower is better). “Team ratings only” is the previous version of this site; bookmaker prices (DraftKings, margin removed) are only available for 2026.', 'Ranked probability score em jogos da Série A que o modelo não viu no treino (menor é melhor). “Só ratings dos times” é a versão anterior deste site; as cotações (DraftKings, sem a margem) só existem para 2026.'))}</p>`;
  }
  const calib = rep?.calibration ? calibrationChart({ points: rep.calibration, labels: {
    x: t('axisPred'), y: t('axisObs'), aria: t('calibration'),
    tip: p => `${t('axisPred')}: <b>${pct(p.pred, 1)}</b><br>${t('axisObs')}: <b>${pct(p.obs, 1)}</b><br>n = ${p.n}`,
  } }) : loading(t('computing'));
  // What matters most: permutation importance, grouped.
  let imp = '';
  if (rep?.importance) {
    const names = { strength: L2('Team strength ratings', 'Força dos times'), chances: L2('Chance creation (shots, xG)', 'Criação de chances (finalizações, xG)'), form: L2('Form and head-to-head', 'Momento e confronto direto'), venue: L2('Home advantage and travel', 'Mando e viagem'), schedule: L2('Rest and fixture congestion', 'Descanso e sequência de jogos'), stakes: L2('Table position and pressure', 'Posição e pressão na tabela'), lineup: L2('Line-ups and player ratings', 'Escalações e notas dos jogadores') };
    const tot = {};
    for (const [g, fs] of Object.entries(GROUPS)) tot[g] = fs.reduce((s, f) => s + Math.max(0, rep.importance[f] || 0), 0);
    const max = Math.max(...Object.values(tot)) || 1, sum = Object.values(tot).reduce((a, b) => a + b, 0) || 1;
    imp = `<ol class="imp">${Object.entries(tot).sort((a, b) => b[1] - a[1]).map(([g, v]) => `<li><span>${esc(names[g])}</span><i style="--w:${(v / max) * 100}%"></i><b>${pct(v / sum)}</b></li>`).join('')}</ol>
      <p class="note">${esc(L2('Share of the model’s accuracy lost when each group of inputs is scrambled (measured on 2026 matches). Team strength dominates, but chance creation, travel, schedule, pressure and line-ups all add information.', 'Parcela da precisão perdida quando cada grupo de variáveis é embaralhado (medido em jogos de 2026). A força dos times domina, mas criação de chances, viagem, calendário, pressão e escalações também acrescentam informação.'))}</p>`;
  }
  // In-play effects.
  let ip = '';
  const c = S.ip?.coef;
  if (c) {
    const x = k => `×${num(Math.exp(c[k] || 0), 2)}`;
    ip = `<div class="table-wrap"><table><tr><th class="l">${esc(L2('Situation', 'Situação'))}</th><th>${esc(L2('Scoring rate', 'Taxa de gols'))}</th></tr>
      <tr><td class="l">${esc(L2('Leading by one goal', 'Vencendo por um gol'))}</td><td>${x('score_1')}</td></tr>
      <tr><td class="l">${esc(L2('Trailing by one goal', 'Perdendo por um gol'))}</td><td>${x('score_-1')}</td></tr>
      <tr><td class="l">${esc(L2('Opponent down to ten men', 'Adversário com um a menos'))}</td><td>${x('red_-1')}</td></tr>
      <tr><td class="l">${esc(L2('Own team down to ten men', 'Próprio time com um a menos'))}</td><td>${x('red_1')}</td></tr>
      <tr><td class="l">${esc(L2('Minutes 60–74 vs 0–14', 'Minutos 60–74 x 0–14'))}</td><td>${x('min_4')}</td></tr></table></div>
      <p class="note">${esc(L2(`Learned from ${num(S.ip.matches)} Brazilian matches, minute by minute.`, `Aprendido com ${num(S.ip.matches)} jogos brasileiros, minuto a minuto.`))}</p>`;
  }
  let scatter = '';
  const m = res?.model, group = S.bra.standings.groups[0];
  if (m && group) {
    const avg = Math.exp(m.mu);
    const points = group.rows.filter(r => m.teams[r.id]).map(r => {
      const tm = m.teams[r.id], att = Math.exp(m.mu + tm.att), conc = Math.exp(m.mu - tm.def);
      return { x: att, y: 2 * avg - conc, name: teams[r.id]?.abbr || r.id, color: clubColor(r.id), label: true,
        tip: `<b>${teamName(teams, r.id)}</b> (${ordinal(r.rank)})<br>${t('attackDesc')}: <b>${num(att, 2)}</b><br>${t('defenceDesc')}: <b>${num(conc, 2)}</b>` };
    });
    scatter = strengthScatter({ points, labels: { x: t('attackDesc'), y: L2('Defence (higher = concedes less)', 'Defesa (mais alto = sofre menos)'), aria: t('strength') } });
  }
  return `${head}
    <div class="grid g2">${healthCard(S)}${card(esc(L2('Track record', 'Histórico de acertos')), esc(L2('Out-of-sample accuracy on the Brasileirão.', 'Precisão fora da amostra no Brasileirão.')), record)}</div>
    <div style="margin-top:16px">${card(esc(L2('Methodology', 'Metodologia')), '', `<div class="prose">${METHOD().map(([h, p]) => `<p><b>${esc(h)}.</b> ${esc(p)}</p>`).join('')}</div>`)}</div>
    <div class="grid g2" style="margin-top:16px">
      ${card(esc(L2('What matters most', 'O que mais pesa')), '', imp || loading(t('computing')))}
      ${card(esc(t('calibration')), esc(t('calibrationNote')), calib)}
    </div>
    <div class="grid g2" style="margin-top:16px">
      ${card(esc(L2('How matches change in play', 'Como o jogo muda ao vivo')), esc(L2('Multipliers on a team’s scoring rate, relative to its pre-match expectation.', 'Multiplicadores da taxa de gols de um time, em relação à expectativa pré-jogo.')), ip || loading())}
      ${card(esc(t('strength')), esc(t('strengthNote')), scatter || loading(t('computing')))}
    </div>
    ${res?.sim && group ? `<div style="margin-top:16px">${card(esc(t('projections')), esc(tf('projectionsNote', { n: num(res.sim.sims) })), projectionsTable(group, teams, res.sim, S.bra.league.zones))}</div>` : ''}`;
}
