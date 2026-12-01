// Brasileirão Série A league rules (CBF specific regulation, art. 15).
// Points: 3 for a win, 1 for a draw, 0 for a defeat. Clubs level on points are separated by:
//   1. more wins, 2. better goal difference, 3. more goals scored,
//   4. head-to-head (only when exactly two clubs are still level),
//   5. fewer red cards, 6. fewer yellow cards, 7. draw of lots.

// Season data the later criteria need: points won in head-to-head games, and cards, from finished matches.
export function tiebreakData(matches, season, ids) {
  const h2h = {}, red = {}, yel = {};
  for (const m of matches || []) {
    if (!m.done || m.hg == null || (season != null && m.season !== season) || !ids.has(m.h) || !ids.has(m.a)) continue;
    addH2h(h2h, m.h, m.a, m.hg, m.ag);
    red[m.h] = (red[m.h] || 0) + (m.redH || 0); red[m.a] = (red[m.a] || 0) + (m.redA || 0);
    yel[m.h] = (yel[m.h] || 0) + (m.yelH || 0); yel[m.a] = (yel[m.a] || 0) + (m.yelA || 0);
  }
  return { h2h, red, yel };
}

const pairKey = (a, b) => (String(a) < String(b) ? `${a}|${b}` : `${b}|${a}`);

// Adds one result to a head-to-head record: points each club took from games between the two.
export function addH2h(h2h, h, a, hg, ag) {
  const k = pairKey(h, a), x = h2h[k] || (h2h[k] = {});
  x[h] = (x[h] || 0) + (hg > ag ? 3 : hg === ag ? 1 : 0);
  x[a] = (x[a] || 0) + (ag > hg ? 3 : hg === ag ? 1 : 0);
}
export const h2hPts = (h2h, a, b) => { const x = h2h?.[pairKey(a, b)]; return [x?.[a] || 0, x?.[b] || 0]; };

// Orders table rows { id, pts, w, gd, gf } by the rules above.
// extra: head-to-head points from results not yet in `tb` (a scenario or a simulation), same shape as tb.h2h.
// lots: the last resort (a draw of lots); defaults to keeping the incoming order.
export function orderTable(rows, tb, { extra = null, lots = null } = {}) {
  const level = (x, y) => y.pts - x.pts || y.w - x.w || y.gd - x.gd || y.gf - x.gf;
  const cards = (x, y) => (tb?.red?.[x.id] || 0) - (tb?.red?.[y.id] || 0) || (tb?.yel?.[x.id] || 0) - (tb?.yel?.[y.id] || 0);
  const pos = new Map(rows.map((r, i) => [r.id, i]));
  const out = [...rows].sort((x, y) => level(x, y) || cards(x, y) || (lots ? lots(x, y) : pos.get(x.id) - pos.get(y.id)));
  for (let i = 0; i < out.length;) {
    let j = i + 1;
    while (j < out.length && level(out[i], out[j]) === 0) j++;
    if (j - i === 2) {
      const a = out[i], b = out[i + 1];
      const [pa, pb] = h2hPts(tb?.h2h, a.id, b.id), [ea, eb] = h2hPts(extra, a.id, b.id);
      // Equal head-to-head: cards, then lots, as already applied by the sort.
      if (pb + eb > pa + ea) { out[i] = b; out[i + 1] = a; }
    }
    i = j;
  }
  return out;
}
