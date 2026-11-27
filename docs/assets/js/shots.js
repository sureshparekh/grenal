// Shot parser and expected-goals (xG) model.
// ESPN's play-by-play describes every shot in Opta style ("right footed shot from the centre of the box
// is saved… Assisted by X following a fast break"). We turn each description into shot attributes and
// score it with a logistic model trained in scripts/train_xg.py (docs/model/xg.json).

const LOC = [
  ['penalty', /\bpenalty\b(?! area)/i],
  ['very_close', /very close range/i],
  ['six_yard', /six yard box/i],
  ['difficult_angle', /difficult angle/i],
  ['centre_box', /centre of the box/i],
  ['side_box', /(left|right) side of the box/i],
  ['outside_box', /outside the box/i],
  ['long_range', /more than 35 yards|long range|from long distance/i],
];

export const XG_FEATURES = ['loc_penalty', 'loc_very_close', 'loc_six_yard', 'loc_difficult_angle', 'loc_centre_box', 'loc_side_box', 'loc_outside_box', 'loc_long_range',
  'header', 'weak_other', 'assisted', 'fast_break', 'set_piece', 'corner', 'free_kick', 'cross', 'through_ball', 'second_half'];

// Parse one commentary line. Returns null when it is not a shot.
export function parseShot(text, minute = null) {
  if (!text) return null;
  const t = text.trim();
  let outcome = null;
  if (/^Goal!/i.test(t)) outcome = 'goal';
  else if (/^Attempt saved/i.test(t)) outcome = 'saved';
  else if (/^Attempt missed/i.test(t)) outcome = 'missed';
  else if (/^Attempt blocked/i.test(t)) outcome = 'blocked';
  else if (/hits the (left |right )?(post|bar)|^Attempt.*woodwork/i.test(t)) outcome = 'woodwork';
  else if (/^Penalty missed|^Penalty saved/i.test(t)) outcome = 'pen_missed';
  if (!outcome) return null;
  if (/own goal/i.test(t)) return null;                       // not a shot by the scoring team
  const m = /\.\s*([^.(]+?)\s*\(([^)]+)\)\s*(right footed|left footed|header|shot)/i.exec(t) || /^Goal![^.]*\.\s*([^.(]+?)\s*\(([^)]+)\)/i.exec(t);
  const player = m ? m[1].trim() : null, team = m ? m[2].trim() : null;
  const s = { outcome, player, team, minute };
  let loc = null;
  for (const [k, re] of LOC) if (re.test(t)) { loc = k; break; }
  if (/penalty/i.test(t) && /(converts the penalty|penalty .* (saved|missed)|Penalty missed|Penalty saved)/i.test(t)) loc = 'penalty';
  s.loc = loc || 'centre_box';
  s.header = /\bheader\b/i.test(t) ? 1 : 0;
  s.weak_other = /\b(left footed|right footed)\b/i.test(t) ? 0 : (s.header ? 0 : 1);
  s.assisted = /assisted by/i.test(t) ? 1 : 0;
  s.fast_break = /fast break/i.test(t) ? 1 : 0;
  s.set_piece = /set piece/i.test(t) ? 1 : 0;
  s.corner = /corner/i.test(t) && /following a corner|from a corner/i.test(t) ? 1 : 0;
  s.free_kick = /free kick/i.test(t) ? 1 : 0;
  s.cross = /with a cross|cross/i.test(t) ? 1 : 0;
  s.through_ball = /through ball/i.test(t) ? 1 : 0;
  s.second_half = minute != null && minute > 45 ? 1 : 0;
  s.goal = outcome === 'goal' ? 1 : 0;
  return s;
}

export function shotVector(s) {
  return XG_FEATURES.map(f => (f.startsWith('loc_') ? (s.loc === f.slice(4) ? 1 : 0) : s[f] || 0));
}

// xG of one shot with the trained logistic model.
export function shotXg(model, s) {
  if (!model) return null;
  if (s.loc === 'penalty' && model.penalty != null) return model.penalty;
  const x = shotVector(s);
  let z = model.intercept;
  for (let i = 0; i < x.length; i++) z += model.coef[i] * x[i];
  return 1 / (1 + Math.exp(-z));
}

// Shots of a match from ESPN commentary entries: [{ text, time: { displayValue } , play: { team } }]
export function shotsFromCommentary(commentary, teamNames) {
  const out = [];
  for (const c of commentary || []) {
    const disp = c.time?.displayValue || '';
    const mm = /(\d+)'(?:\+(\d+))?/.exec(disp);
    const minute = mm ? +mm[1] + (+mm[1] >= 90 ? +(mm[2] || 0) : 0) : null;
    const s = parseShot(c.text, minute);
    if (!s) continue;
    // Resolve the team: prefer the play's team id, else match the name in brackets.
    s.teamId = c.play?.team?.id || (teamNames ? Object.entries(teamNames).find(([, n]) => n && s.team && n.toLowerCase() === s.team.toLowerCase())?.[0] : null) || null;
    out.push(s);
  }
  return out;
}
