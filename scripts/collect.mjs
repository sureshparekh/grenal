// Step 1 of training (runs on your PC, never on GitHub):
//   node scripts/collect.mjs            → downloads results, cup fixtures, line-ups and minute-level events
// Everything is cached in data/raw (git-ignored), so re-runs only fetch what is new.
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normEvent, compactSummary } from '../docs/assets/js/api.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'data', 'raw');
const SITE = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const NOW = new Date();
const Y = NOW.getUTCFullYear();

// Leagues the model learns from. Pooling many leagues gives ~20k matches; features are league-relative.
export const TRAIN_LEAGUES = {
  'bra.1': Y - 5, 'bra.2': Y - 4, 'arg.1': Y - 4,
  'eng.1': Y - 4, 'esp.1': Y - 4, 'ita.1': Y - 4, 'ger.1': Y - 4, 'fra.1': Y - 4,
  'por.1': Y - 4, 'ned.1': Y - 4, 'mex.1': Y - 4, 'usa.1': Y - 4,
};
// Other competitions: only used to count fixture congestion and rest days.
export const CUPS = ['bra.copa_do_brazil', 'conmebol.libertadores', 'conmebol.sudamericana', 'bra.copa_do_nordeste',
  'bra.camp.paulista', 'bra.camp.carioca', 'bra.camp.mineiro', 'bra.camp.gaucho', 'uefa.champions', 'uefa.europa'];
// Line-ups + minute-level events are fetched per match (one request each) for these leagues.
export const DETAIL_LEAGUES = ['bra.1', 'bra.2'];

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

// Run tasks with limited concurrency (polite to ESPN).
async function pool(items, n, fn) {
  let i = 0, done = 0;
  const workers = Array.from({ length: n }, async () => {
    while (i < items.length) {
      const k = i++;
      await fn(items[k], k);
      if (++done % 100 === 0) process.stdout.write(`  ${done}/${items.length}\n`);
    }
  });
  await Promise.all(workers);
}

async function scoreboard(lg, yr) {
  const file = join(RAW, 'scoreboard', `${lg}-${yr}.json`);
  // Past years never change; the current and next year are refreshed on every run.
  if (yr < Y && await exists(file)) return JSON.parse(await readFile(file, 'utf8'));
  const d = await getJSON(`${SITE}/${lg}/scoreboard?dates=${yr}&limit=1000`);
  const teams = {};
  const events = (d?.events || []).map(e => {
    return normEvent(e, teams, lg);
  }).filter(Boolean);
  const out = { lg, yr, events, teams };
  await writeFile(file, JSON.stringify(out));
  return out;
}

async function summary(lg, id) {
  const file = join(RAW, 'summary', `${id}.json`);
  if (await exists(file)) return;
  const d = await getJSON(`${SITE}/${lg}/summary?event=${id}`);
  if (!d) return;
  const c = compactSummary(d, lg);
  if (c) await writeFile(file, JSON.stringify(c));
  await sleep(120);
}

async function main() {
  await mkdir(join(RAW, 'scoreboard'), { recursive: true });
  await mkdir(join(RAW, 'summary'), { recursive: true });
  const jobs = [];
  for (const [lg, from] of Object.entries(TRAIN_LEAGUES)) for (let y = from; y <= Y + 1; y++) jobs.push([lg, y]);
  for (const lg of CUPS) for (let y = Y - 5; y <= Y; y++) jobs.push([lg, y]);
  console.log(`Fetching ${jobs.length} season files…`);
  const boards = [];
  await pool(jobs, 4, async ([lg, y]) => { try { boards.push(await scoreboard(lg, y)); } catch (e) { console.warn('  skip', lg, y, e.message); } });
  const n = boards.reduce((a, b) => a + b.events.length, 0);
  console.log(`Matches indexed: ${n}`);

  const detail = boards.filter(b => DETAIL_LEAGUES.includes(b.lg)).flatMap(b => b.events.filter(e => e.done).map(e => [b.lg, e.id]));
  console.log(`Fetching line-ups and minute-level events for ${detail.length} matches (cached after the first run)…`);
  await pool(detail, 6, async ([lg, id]) => { try { await summary(lg, id); } catch (e) { console.warn('  skip summary', id, e.message); } });
  console.log('Done. Next: node scripts/build-dataset.mjs');
}

// Only download when run directly (build-dataset.mjs imports the league lists above).
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(e => { console.error(e); process.exit(1); });
