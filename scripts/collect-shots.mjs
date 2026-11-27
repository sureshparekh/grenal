// Training step (your PC): node scripts/collect-shots.mjs
// Downloads ESPN play-by-play for every detailed Série A / Série B match and keeps the parsed shots
// (location, body part, assist type, outcome) in data/raw/shots — the input of the xG model.
import { mkdir, readdir, readFile, writeFile, access } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { shotsFromCommentary } from '../docs/assets/js/shots.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'data', 'raw');
const SITE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const exists = p => access(p).then(() => true, () => false);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJSON(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'grenal-lab-trainer' } });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { if (i === tries - 1) throw e; await sleep(1000 * 2 ** i); }
  }
}

async function main() {
  await mkdir(join(RAW, 'shots'), { recursive: true });
  const ids = (await readdir(join(RAW, 'summary'))).map(f => f.replace('.json', ''));
  const todo = [];
  for (const id of ids) if (!(await exists(join(RAW, 'shots', `${id}.json`)))) todo.push(id);
  console.log(`Play-by-play to fetch: ${todo.length} of ${ids.length}`);
  let i = 0, done = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < todo.length) {
      const id = todo[i++];
      try {
        const sm = JSON.parse(await readFile(join(RAW, 'summary', `${id}.json`), 'utf8'));
        const d = await getJSON(`${SITE}/${sm.lg}/summary?event=${id}`);
        const names = Object.fromEntries((d?.boxscore?.teams || []).map(t => [t.team.id, t.team.displayName]));
        const shots = shotsFromCommentary(d?.commentary, names);
        await writeFile(join(RAW, 'shots', `${id}.json`), JSON.stringify({ id, lg: sm.lg, date: sm.date, h: sm.h, a: sm.a, hg: sm.hg, ag: sm.ag, shots }));
      } catch (e) { console.warn('  skip', id, e.message); }
      if (++done % 200 === 0) console.log(`  ${done}/${todo.length}`);
      await sleep(100);
    }
  }));
  console.log('Done. Next: python scripts/train_xg.py');
}

main().catch(e => { console.error(e); process.exit(1); });
