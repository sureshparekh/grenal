// Match centre: live score, forecast timeline, key moments, stats, line-ups and commentary.
import { t, tf, pct, num, fmtDateTime } from './i18n.js';
import { league } from './api.js';
import { liveDistribution } from './ml.js';
import { lineChart, probBar } from './charts.js';
import { esc, crest, rawName, card, loading, legend } from './ui.js';
import { matchInsight, statsInsight, insightCard } from './insights.js';
import { matchPreview, matchReport, renderPreview, renderReport } from './analysis.js';
import { previewCtx } from './views-club.js';

const STAT_KEYS = ['possessionPct', 'totalShots', 'shotsOnTarget', 'wonCorners', 'saves', 'foulsCommitted', 'offsides', 'yellowCards', 'redCards', 'passPct'];
const ICON = { goal: '⚽', yellow: '🟨', red: '🟥', sub: '⇄' };

// The model run that has a forecast for this match (its own league first, then the Brasileirão run).
export function modelFor(S, lg, id) {
  const cands = [lg === 'bra.1' ? S.braRes : S.leagues[lg]?.res, S.braRes].filter(Boolean);
  return cands.find(r => r.preds?.[id] || r.prior?.[id]) || cands[0] || null;
}

// Rebuild the live forecast at every minute from goal and red-card times (learned in-play model).
function timeline(ip, lh, la, m, events, endMin) {
  const pts = { H: [], D: [], A: [] };
  const upTo = (k, kind, team) => events.filter(e => e.kind === kind && e.minute != null && e.minute < k + 1 && e.team === team).length;
  for (let k = 0; k <= endMin; k += 1) {
    const p = liveDistribution(ip, lh, la, { minute: k, hg: upTo(k, 'goal', m.h), ag: upTo(k, 'goal', m.a), redH: upTo(k, 'red', m.h), redA: upTo(k, 'red', m.a) });
    pts.H.push({ t: k, v: p.pH }); pts.D.push({ t: k, v: p.pD }); pts.A.push({ t: k, v: p.pA });
  }
  return pts;
}

function statRows(sum, teams) {
  const H = sum.home, A = sum.away, s = sum.stats;
  const rows = STAT_KEYS.map(k => {
    const hv = parseFloat(s[H]?.[k]), av = parseFloat(s[A]?.[k]);
    if (isNaN(hv) || isNaN(av)) return '';
    const fmt = v => (k === 'passPct' ? pct(v) : k === 'possessionPct' ? `${num(v)}%` : num(v));
    const tot = hv + av, share = tot > 0 ? hv / tot : 0.5;
    return `<div class="stat"><b>${fmt(hv)}</b><span>${esc(t('st_' + k))}</span><b>${fmt(av)}</b>
      <div class="sbar" role="img" aria-label="${esc(t('st_' + k))}: ${esc(rawName(teams, H))} ${fmt(hv)}, ${esc(rawName(teams, A))} ${fmt(av)}"><i style="flex:${share};background:var(--home)"></i><i style="flex:${1 - share};background:var(--away)"></i></div></div>`;
  }).join('');
  return rows ? legend([{ color: 'var(--home)', label: rawName(teams, H) }, { color: 'var(--away)', label: rawName(teams, A) }]) + `<div class="stats">${rows}</div>` : '';
}

function eventsList(sum, teams) {
  const evs = sum.events.filter(e => e.kind !== 'phase');
  if (!evs.length) return `<p class="muted">${esc(t('noData'))}</p>`;
  const label = e => (e.kind === 'goal' ? (e.ownGoal ? t('ownGoal') : e.penalty ? `${t('goal')} (${t('penalty').toLowerCase()})` : t('goal')) : t(e.kind));
  return `<ol class="events">${evs.map(e => {
    const side = e.team === sum.home ? 'h' : e.team === sum.away ? 'a' : 'n';
    const who = e.kind === 'sub' && e.players.length > 1 ? `${esc(e.players[0])} <span class="muted">↔ ${esc(e.players[1])}</span>`
      : e.kind === 'goal' && e.players.length > 1 ? `${esc(e.players[0])} <span class="muted">(${esc(e.players[1])})</span>` : esc(e.players[0] || '');
    return `<li class="ev ${side} k-${e.kind}"><span class="ev-min">${esc(e.clock)}</span><span class="ev-ico" aria-hidden="true">${ICON[e.kind] || '•'}</span><span class="ev-body"><b>${esc(label(e))}</b> · ${esc(rawName(teams, e.team))}<br>${who}</span></li>`;
  }).join('')}</ol>`;
}

function lineups(sum, teams) {
  if (!sum.rosters.length) return `<p class="muted">${esc(t('notStarted'))}</p>`;
  const col = r => {
    const st = r.players.filter(p => p.starter), bench = r.players.filter(p => !p.starter);
    const li = p => `<li><span class="jn">${esc(p.jersey)}</span>${esc(p.name)} <span class="muted">${esc(p.pos)}</span>${p.subOut ? ' <span class="muted">↓</span>' : ''}${p.subIn ? ' <span class="muted">↑</span>' : ''}</li>`;
    return `<div><h3>${crest(teams, r.team)} ${esc(rawName(teams, r.team))} <span class="muted">${esc(r.formation)}</span></h3>
      <p class="muted small">${esc(t('starters'))}</p><ul class="lu">${st.map(li).join('')}</ul>
      <p class="muted small">${esc(t('subs'))}</p><ul class="lu">${bench.map(li).join('')}</ul></div>`;
  };
  const order = [...sum.rosters].sort((a, b) => (a.team === sum.home ? -1 : 0) - (b.team === sum.home ? -1 : 0));
  return `<div class="grid g2">${order.map(col).join('')}</div>`;
}

export function matchView(S, lg, id) {
  const back = `<a class="back" href="#home" data-back>‹ ${esc(t('back'))}</a>`;
  const entry = S.match;
  if (!entry || entry.key !== `${lg}/${id}` || (!entry.data && !entry.error)) return `${back}<div class="page-head"><div><h1>${esc(t('matchCentre'))}</h1></div></div>${loading()}`;
  if (entry.error) return `${back}<div class="banner">${esc(t('error'))}</div>`;
  const sum = entry.data, m = sum.match;
  const teams = { ...sum.teams, ...(S.bra?.teams || {}) };
  const res = modelFor(S, lg, m.id);
  let pred = res?.preds?.[m.id];
  const prior = res?.prior?.[m.id];
  // Live state from the (fresher) match feed, using the learned in-play model.
  if (pred && m.state === 'in' && S.ip) {
    const reds = team => sum.events.filter(e => e.kind === 'red' && e.team === team).length;
    const L = liveDistribution(S.ip, pred.lh, pred.la, { minute: m.minute ?? 0, hg: m.hg, ag: m.ag, redH: reds(m.h), redA: reds(m.a) });
    pred = { ...pred, live: { ...(pred.live || {}), pH: L.pH, pD: L.pD, pA: L.pA, lhLeft: L.lhLeft, laLeft: L.laLeft } };
  }
  const live = m.state === 'in';
  const status = live ? `<span class="live-tag"><span class="pulse live"></span>${esc(t('live'))} · ${esc(m.clock)}</span>` : m.done ? esc(t('ft')) : esc(fmtDateTime(m.date));
  const hero = `<section class="card glass mc-hero fade-in">
    <div class="mc-meta"><span>${esc(league(lg).name || m.lgName || '')}</span><span>${esc(m.venue || '')}</span></div>
    <div class="mc-teams">
      <div class="mc-side">${crest(teams, m.h, 'lg')}<b>${esc(rawName(teams, m.h, false))}</b></div>
      <div class="mc-score">${live || m.done ? `${m.hg}–${m.ag}` : esc(t('vs'))}<small>${status}</small></div>
      <div class="mc-side">${crest(teams, m.a, 'lg')}<b>${esc(rawName(teams, m.a, false))}</b></div>
    </div></section>`;
  // Forecast card: exactly which forecast is shown, with all three outcomes named.
  const shown = live && pred?.live ? pred.live : m.done ? prior : pred;
  const fHead = live && pred?.live ? tf('liveForecast', { min: m.clock, score: `${m.hg}–${m.ag}` }) : m.done ? (prior ? tf('finalNote', { p: pct(prior[m.hg > m.ag ? 'pH' : m.hg === m.ag ? 'pD' : 'pA']) }) : '') : t('preForecast');
  const names = [tf('winOf', { team: rawName(teams, m.h) }), t('draw'), tf('winOf', { team: rawName(teams, m.a) })];
  const forecast = shown ? card(esc(t('prediction')), esc(fHead), `${probBar(shown, { names })}
    <div class="plegend big"><span class="oc l"><i style="background:var(--home)"></i><span class="oc-l">${esc(names[0])}</span> <b>${pct(shown.pH)}</b></span><span class="oc c"><i style="background:var(--draw)"></i><span class="oc-l">${esc(names[1])}</span> <b>${pct(shown.pD)}</b></span><span class="oc r"><span class="oc-l">${esc(names[2])}</span> <b>${pct(shown.pA)}</b><i style="background:var(--away);margin:0 0 0 5px"></i></span></div>
    ${live && pred ? `<p class="note">${esc(t('preForecast'))}: ${esc(names[0])} ${pct(pred.pH)} · ${esc(names[1])} ${pct(pred.pD)} · ${esc(names[2])} ${pct(pred.pA)}</p>` : ''}
    ${!m.done && pred?.top ? `<p class="note">${esc(t('xg'))}: ${num(pred.lh, 2)} – ${num(pred.la, 2)} · ${esc(t('likelyScores'))}: ${pred.top.slice(0, 4).map(s => `${s.h}–${s.a} (${pct(s.p)})`).join(', ')}</p>` : ''}`) : '';
  // Forecast timeline.
  let tl = '';
  const base = pred || prior;
  if (S.ip && base?.lh && (live || m.done)) {
    const goals = sum.events.filter(e => e.kind === 'goal');
    const end = m.done ? Math.max(96, ...goals.map(g => g.minute || 0)) : Math.max(1, m.minute || 0);
    const pts = timeline(S.ip, base.lh, base.la, m, sum.events, end);
    const series = [
      { name: names[0], color: 'var(--home)', points: pts.H },
      { name: names[1], color: 'var(--ink-3)', points: pts.D },
      { name: names[2], color: 'var(--away)', points: pts.A },
    ];
    tl = card(esc(t('winProbTimeline')), esc(t('winProbNote')), legend(series.map(s => ({ color: s.color, label: s.name }))) + lineChart({
      series, fmtX: v => `${Math.round(v)}'`, fmtY: v => pct(v), xDomain: [0, Math.max(90, end)], ticksAt: [0, 15, 30, 45, 60, 75, 90],
      marks: goals.map(g => ({ t: Math.min(g.minute ?? 0, end), label: `⚽ ${g.clock}` })),
      labels: { aria: t('winProbTimeline'), xTitle: t('axisMinute'), yTitle: t('axisProb') },
    }));
  }
  const items = live ? [...matchInsight(m, teams, pred, prior), ...statsInsight(sum, teams)] : [];
  const analysis = m.done ? renderReport(matchReport(m, prior, sum, S.match.detail, teams))
    : !live && pred ? renderPreview(matchPreview(m, pred, teams, previewCtx(S, m, teams))) : '';
  const comm = sum.commentary.slice(-25).reverse();
  // Before kick-off: just the preview and (once published) the line-ups.
  if (!live && !m.done) {
    return `${back}
    <div class="grid" style="gap:16px">
      ${hero}
      ${analysis || (pred ? '' : `<p class="muted">${esc(t('noData'))}</p>`)}
      ${sum.rosters.some(r => r.players.length) ? card(esc(t('lineups')), '', lineups(sum, teams)) : ''}
    </div>`;
  }
  return `${back}
    <div class="grid" style="gap:16px">
      ${hero}
      ${analysis}
      ${insightCard(t('insights'), items)}
      <div class="grid g2">${forecast}${tl || card(esc(t('keyEvents')), '', eventsList(sum, teams))}</div>
      ${tl ? `<div class="grid g2">${card(esc(t('keyEvents')), '', eventsList(sum, teams))}${card(esc(t('matchStats')), '', statRows(sum, teams) || `<p class="muted">${esc(t('notStarted'))}</p>`)}</div>` : card(esc(t('matchStats')), '', statRows(sum, teams) || `<p class="muted">${esc(t('notStarted'))}</p>`)}
      ${card(esc(t('lineups')), '', lineups(sum, teams))}
      ${comm.length ? card(esc(t('commentary')), esc(t('commentaryNote')), `<ol class="comm">${comm.map(c => `<li><span class="ev-min">${esc(c.time)}</span><span>${esc(c.text)}</span></li>`).join('')}</ol>`) : ''}
    </div>`;
}
