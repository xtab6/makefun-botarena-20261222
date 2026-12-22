// BotArena UI — five screens driven by the real engine in engine.js.
import { BOTS, botById } from './bots.js';
import {
  runDuel, runLeaderboard, compareVersions,
  exportDuelLog, importDuelLog, CAPACITY_START,
} from './engine.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

function fillBotSelect(el, selected) {
  el.innerHTML = BOTS.map(
    (b) => `<option value="${b.id}"${b.id === selected ? ' selected' : ''}>${b.name} v${b.version}</option>`,
  ).join('');
}

// --- tabs ---------------------------------------------------------------------
let activeScreen = params.get('screen') || 'arena';
function showScreen(name) {
  activeScreen = name;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.screen === name));
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === `screen-${name}`));
}
document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showScreen(t.dataset.screen)));

// --- shared duel stage ----------------------------------------------------------
// A duel flattened to 60 steps: leg 1 orders 1..30, then leg 2 (seats swapped).
function flatten(log) {
  const steps = [];
  for (const leg of log.legs) {
    for (const round of leg.rounds) steps.push({ leg: leg.leg, seatA: leg.seatA, seatB: leg.seatB, round });
  }
  return steps;
}

function runningTotals(log, upto) {
  // Totals for botA/botB (the duel's named pair) after `upto` steps.
  let totalA = 0;
  let totalB = 0;
  const steps = flatten(log);
  for (let i = 0; i < upto; i++) {
    const { round, seatA } = steps[i];
    if (!round.winnerBot) continue;
    if (round.winnerBot === log.botA) totalA += round.profit;
    else totalB += round.profit;
    void seatA;
  }
  return { totalA, totalB };
}

function fighterCard(seat, botId, round, isWinner, revealed) {
  const bot = botById(botId);
  const bid = seat === 'A' ? round?.bidA : round?.bidB;
  const valid = seat === 'A' ? round?.validA : round?.validB;
  const cap = seat === 'A' ? round?.capacityA : round?.capacityB;
  const score = seat === 'A' ? round?.scoreA : round?.scoreB;
  const bidHtml = !revealed
    ? '<div class="bid pass">sealed</div><div class="verdict">waiting…</div>'
    : bid === null
      ? '<div class="bid pass">PASS</div><div class="verdict">no bid</div>'
      : `<div class="bid${valid ? '' : ' invalid'}">${bid}</div>
         <div class="verdict">${isWinner ? `★ wins +${round.profit}` : valid ? 'valid, outbid' : 'invalid bid'}</div>`;
  return `<div class="fighter${isWinner && revealed ? ' winner' : ''}">
    <div class="seat">Seat ${seat}${seat === 'A' ? ' · tie priority' : ''}</div>
    <div class="name">${bot.name}</div>
    <div class="version">v${bot.version} · ${bot.blurb}</div>
    ${bidHtml}
    <div class="meter">Capacity left <strong>${cap ?? CAPACITY_START}</strong> / ${CAPACITY_START}
      <div class="bar"><div class="cap" style="width:${((cap ?? CAPACITY_START) / CAPACITY_START) * 100}%"></div></div>
      Leg score <strong>${score ?? 0}</strong>
      <div class="bar"><div class="score" style="width:${Math.min(100, (score ?? 0) * 2)}%"></div></div>
    </div>
  </div>`;
}

function stageHtml(log, step) {
  const steps = flatten(log);
  const totals = runningTotals(log, step);
  if (step === 0) {
    const first = steps[0];
    return `<div class="stage">
      ${fighterCard('A', first.seatA, null, false, false)}
      <div class="ordercard"><div class="num">Ready</div>
        <div class="big">${botById(log.botA).name} vs ${botById(log.botB).name}</div>
        <p>60 orders over two legs. Press Step or Play.<br>
        Duel total so far — ${botById(log.botA).name} <strong>${totals.totalA}</strong> :
        <strong>${totals.totalB}</strong> ${botById(log.botB).name}</p></div>
      ${fighterCard('B', first.seatB, null, false, false)}
    </div>`;
  }
  const { leg, seatA, seatB, round } = steps[step - 1];
  const done = step === 60;
  const resultText = done
    ? log.result === 'draw'
      ? `Draw ${log.totalA} : ${log.totalB}`
      : `${botById(log.result === 'A' ? log.botA : log.botB).name} wins ${Math.max(log.totalA, log.totalB)} : ${Math.min(log.totalA, log.totalB)}`
    : `Duel total — ${botById(log.botA).name} ${totals.totalA} : ${totals.totalB} ${botById(log.botB).name}`;
  return `<div class="stage">
    ${fighterCard('A', seatA, round, round.winnerSeat === 'A', true)}
    <div class="ordercard">
      <div class="num">Leg ${leg} · Order ${round.index + 1} / 30</div>
      <div class="units">${'▰'.repeat(round.size)}${'▱'.repeat(5 - round.size)}</div>
      <div class="big">${round.size} units</div>
      <div class="row"><span>Price ceiling</span><strong>${round.ceiling} pts</strong></div>
      <div class="row"><span>Cost (3/unit)</span><strong>${round.cost} pts</strong></div>
      <div class="row"><span>Valid bid</span><strong>${round.cost + 1}…${round.ceiling}</strong></div>
      <p>${round.reason}</p>
      <p><strong>${resultText}</strong></p>
    </div>
    ${fighterCard('B', seatB, round, round.winnerSeat === 'B', true)}
  </div>`;
}

function stripHtml(log, step, onClickName) {
  const steps = flatten(log);
  return steps
    .map(({ round }, i) => {
      const cls = i < step ? (round.winnerSeat === 'A' ? 'a' : round.winnerSeat === 'B' ? 'b' : 'none') : '';
      const now = i === step - 1 ? ' now' : '';
      const label = i < step ? (round.winnerSeat || '·') : round.index + 1;
      return `<div class="cell ${cls}${now}" data-${onClickName}="${i + 1}" title="Leg ${i < 30 ? 1 : 2} order ${round.index + 1}: size ${round.size}, ceiling ${round.ceiling}">${label}</div>`;
    })
    .join('');
}

function chartHtml(log, step) {
  // Inline SVG: running duel total for both bots + capacity of seat A/B per leg.
  const steps = flatten(log);
  const W = 1160;
  const H = 180;
  const maxScore = Math.max(10, log.totalA, log.totalB);
  let runA = 0;
  let runB = 0;
  const ptsA = ['0,' + H];
  const ptsB = ['0,' + H];
  steps.forEach(({ round }, i) => {
    if (round.winnerBot === log.botA) runA += round.profit;
    if (round.winnerBot === log.botB) runB += round.profit;
    const x = ((i + 1) / 60) * W;
    ptsA.push(`${x},${H - (runA / maxScore) * (H - 18)}`);
    ptsB.push(`${x},${H - (runB / maxScore) * (H - 18)}`);
  });
  const markerX = (step / 60) * W;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Running score chart">
    <line x1="${W / 2}" y1="0" x2="${W / 2}" y2="${H}" stroke="#2a3860" stroke-dasharray="5 5"/>
    <text x="${W / 2 + 8}" y="16" fill="#9fb0d8">leg 2 · seats swapped</text>
    <polyline points="${ptsA.join(' ')}" fill="none" stroke="#ffb340" stroke-width="3"/>
    <polyline points="${ptsB.join(' ')}" fill="none" stroke="#2dd4bf" stroke-width="3"/>
    <line x1="${markerX}" y1="0" x2="${markerX}" y2="${H}" stroke="#ffffff" stroke-width="2"/>
    <text x="8" y="16" fill="#ffb340">${botById(log.botA).name} total ${log.totalA}</text>
    <text x="8" y="36" fill="#2dd4bf">${botById(log.botB).name} total ${log.totalB}</text>
  </svg>`;
}

function logTableHtml(log, step) {
  const steps = flatten(log);
  const rows = steps
    .slice(0, Math.max(step, 0))
    .map(({ leg, seatA, seatB, round }, i) => `<tr class="${i === step - 1 ? 'now' : ''}">
      <td>L${leg} #${round.index + 1}</td><td>${round.size}</td><td>${round.ceiling}</td><td>${round.cost}</td>
      <td>${botById(seatA).name}: ${round.bidA ?? 'pass'}${round.validA ? '' : ' ✗'}</td>
      <td>${botById(seatB).name}: ${round.bidB ?? 'pass'}${round.validB ? '' : ' ✗'}</td>
      <td>${round.winnerBot ? `${botById(round.winnerBot).name} +${round.profit}` : 'unfilled'}</td>
      <td>${round.capacityA} / ${round.capacityB}</td><td>${round.scoreA} : ${round.scoreB}</td></tr>`)
    .join('');
  return `<table><thead><tr><th>Order</th><th>Size</th><th>Ceiling</th><th>Cost</th>
    <th>Seat A bid</th><th>Seat B bid</th><th>Winner</th><th>Capacity A/B</th><th>Leg score</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="9">No orders revealed yet — step forward.</td></tr>'}</tbody></table>`;
}

// --- arena ----------------------------------------------------------------------
const arena = { log: null, step: 0, timer: null };
function arenaRender() {
  $('arena-stage').innerHTML = stageHtml(arena.log, arena.step);
  $('arena-strip').innerHTML = stripHtml(arena.log, arena.step, 'arena');
  $('arena-chart').innerHTML = chartHtml(arena.log, arena.step);
  $('arena-log').innerHTML = logTableHtml(arena.log, arena.step);
  $('arena-seed-show').textContent = arena.log.seed;
  $('arena-hash').textContent = arena.log.hash;
  $('arena-progress').textContent = `Order ${arena.step} / 60`;
  document.querySelectorAll('[data-arena]').forEach((c) =>
    c.addEventListener('click', () => { arena.step = Number(c.dataset.arena); arenaRender(); }));
}
function arenaNew(step = 0) {
  arena.log = runDuel($('arena-seed').value.trim() || 'arena-42', $('arena-bot-a').value, $('arena-bot-b').value);
  arena.step = Math.min(60, Math.max(0, step));
  arenaRender();
}
function arenaPlayToggle() {
  if (arena.timer) {
    clearInterval(arena.timer); arena.timer = null; $('arena-play').textContent = '▶ Play'; return;
  }
  $('arena-play').textContent = '⏸ Pause';
  arena.timer = setInterval(() => {
    if (arena.step >= 60) { arenaPlayToggle(); return; }
    arena.step++; arenaRender();
  }, 1100 - Number($('arena-speed').value) * 100);
}

// --- replay ---------------------------------------------------------------------
const replay = { log: null, step: 0, timer: null };
function replayRender() {
  $('replay-stage').innerHTML = stageHtml(replay.log, replay.step);
  $('replay-strip').innerHTML = stripHtml(replay.log, replay.step, 'replay');
  $('replay-seed-show').textContent = replay.log.seed;
  $('replay-hash').textContent = replay.log.hash;
  $('replay-progress').textContent = `Order ${replay.step} / 60`;
  $('replay-slider').value = replay.step;
  const steps = flatten(replay.log);
  $('replay-why').textContent = replay.step === 0
    ? 'Step forward to reveal the first sealed bids.'
    : steps[replay.step - 1].round.reason +
      ` Capacity after: seat A ${steps[replay.step - 1].round.capacityA}, seat B ${steps[replay.step - 1].round.capacityB}.` +
      ` Leg score ${steps[replay.step - 1].round.scoreA} : ${steps[replay.step - 1].round.scoreB}.`;
  document.querySelectorAll('[data-replay]').forEach((c) =>
    c.addEventListener('click', () => { replay.step = Number(c.dataset.replay); replayRender(); }));
}
function replayLoad(step = 0) {
  replay.log = runDuel($('replay-seed').value.trim() || 'arena-42', $('replay-bot-a').value, $('replay-bot-b').value);
  replay.step = Math.min(60, Math.max(0, step));
  replayRender();
}

// --- leaderboard ------------------------------------------------------------------
function leagueRender() {
  const seeds = $('league-seeds').value.split(',').map((s) => s.trim()).filter(Boolean);
  const { rows, matches } = runLeaderboard(seeds.length ? seeds : ['league-1']);
  $('league-table').innerHTML = `<table><thead><tr><th># Bot</th><th>Played</th><th>W</th><th>D</th><th>L</th>
    <th>League pts</th><th>Avg score</th><th>Total score</th></tr></thead><tbody>${
    rows.map((r, i) => `<tr class="${i === 0 ? 'leader' : ''}"><td>${i + 1}. ${r.name} v${r.version}</td>
      <td>${r.played}</td><td>${r.wins}</td><td>${r.draws}</td><td>${r.losses}</td>
      <td><strong>${r.points}</strong></td><td>${r.averageScore.toFixed(1)}</td><td>${r.scoreFor}</td></tr>`).join('')
  }</tbody></table>`;
  const head = BOTS.map((b) => `<th>${b.name} v${b.version}</th>`).join('');
  const body = BOTS.map((a) => `<tr><td>${a.name} v${a.version}</td>${BOTS.map((b) => {
    if (a.id === b.id) return '<td>—</td>';
    let pts = 0;
    for (const m of matches) {
      if (m.a === a.id && m.b === b.id) pts += m.totalA;
      if (m.b === a.id && m.a === b.id) pts += m.totalB;
    }
    return `<td>${pts}</td>`;
  }).join('')}</tr>`).join('');
  $('league-matrix').innerHTML = `<table><thead><tr><th>scores vs →</th>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

// --- version comparison -------------------------------------------------------------
function compareRender() {
  const x = $('compare-x').value;
  const y = $('compare-y').value;
  const seeds = $('compare-seeds').value.split(',').map((s) => s.trim()).filter(Boolean);
  const opponents = ['sprint', 'marge', 'zufall-fix'].filter((id) => id !== x && id !== y);
  while (opponents.length < 3) opponents.push(['spar', 'taktik-v1', 'taktik-v2'].find((id) => id !== x && id !== y && !opponents.includes(id)));
  const r = compareVersions(x, y, opponents, seeds.length ? seeds : ['cmp-1']);
  const xName = `${botById(x).name} v${botById(x).version}`;
  const yName = `${botById(y).name} v${botById(y).version}`;
  $('compare-summary').innerHTML = `<div class="summary">
    <div class="stat"><div class="k">${xName} total</div><div class="v">${r.totalX}</div></div>
    <div class="stat"><div class="k">${yName} total</div><div class="v">${r.totalY}</div></div>
    <div class="stat"><div class="k">Difference (Y − X)</div>
      <div class="v ${r.diff > 0 ? 'pos' : r.diff < 0 ? 'neg' : ''}">${r.diff > 0 ? '+' : ''}${r.diff}</div></div>
    <div class="stat"><div class="k">Changed orders</div><div class="v">${r.changedOrders.length}</div></div>
  </div>
  <div class="card"><h2>Per opponent (same seeds: ${r.seeds.join(', ')})</h2>
  <table><thead><tr><th>Opponent</th><th>${xName}</th><th>${yName}</th><th>Diff</th></tr></thead><tbody>${
    r.perOpponent.map((p) => `<tr><td>${botById(p.opponent).name} v${botById(p.opponent).version}</td>
      <td>${p.scoreX}</td><td>${p.scoreY}</td>
      <td class="${p.diff > 0 ? 'pos' : p.diff < 0 ? 'neg' : ''}">${p.diff > 0 ? '+' : ''}${p.diff}</td></tr>`).join('')
  }</tbody></table></div>`;
  $('compare-changed').innerHTML = r.changedOrders.length
    ? `<table><thead><tr><th>Opponent</th><th>Seed</th><th>Leg/Order</th><th>Size</th><th>Ceiling</th>
       <th>${xName} bid → result</th><th>${yName} bid → result</th></tr></thead><tbody>${
      r.changedOrders.slice(0, 80).map((c) => `<tr><td>${botById(c.opponent).name}</td><td>${c.seed}</td>
        <td>L${c.leg} #${c.order}</td><td>${c.size}</td><td>${c.ceiling}</td>
        <td>${c.xBid ?? 'pass'} → ${c.xOutcome}</td><td>${c.yBid ?? 'pass'} → ${c.yOutcome}</td></tr>`).join('')
      }</tbody></table>${r.changedOrders.length > 80 ? `<p class="hint">Showing first 80 of ${r.changedOrders.length} changed orders.</p>` : ''}`
    : '<p>No order changed outcome between these versions on these seeds.</p>';
}

// --- developer ----------------------------------------------------------------------
function devRender() {
  $('dev-bots').innerHTML = `<table><thead><tr><th>Bot</th><th>Version</th><th>Strategy</th></tr></thead><tbody>${
    BOTS.map((b) => `<tr><td>${b.name}</td><td>v${b.version}</td><td style="text-align:left">${b.blurb}</td></tr>`).join('')
  }</tbody></table>`;
}

// --- wiring ---------------------------------------------------------------------------
fillBotSelect($('arena-bot-a'), params.get('a') || 'taktik-v2');
fillBotSelect($('arena-bot-b'), params.get('b') || 'marge');
fillBotSelect($('replay-bot-a'), params.get('a') || 'taktik-v2');
fillBotSelect($('replay-bot-b'), params.get('b') || 'marge');
fillBotSelect($('compare-x'), 'taktik-v1');
fillBotSelect($('compare-y'), 'taktik-v2');
if (params.get('seed')) { $('arena-seed').value = params.get('seed'); $('replay-seed').value = params.get('seed'); }

$('arena-new').addEventListener('click', () => arenaNew(0));
$('arena-step').addEventListener('click', () => { arena.step = Math.min(60, arena.step + 1); arenaRender(); });
$('arena-back').addEventListener('click', () => { arena.step = Math.max(0, arena.step - 1); arenaRender(); });
$('arena-reset').addEventListener('click', () => { arena.step = 0; arenaRender(); });
$('arena-play').addEventListener('click', arenaPlayToggle);

$('replay-load').addEventListener('click', () => replayLoad(0));
$('replay-step').addEventListener('click', () => { replay.step = Math.min(60, replay.step + 1); replayRender(); });
$('replay-back').addEventListener('click', () => { replay.step = Math.max(0, replay.step - 1); replayRender(); });
$('replay-slider').addEventListener('input', (e) => { replay.step = Number(e.target.value); replayRender(); });
$('replay-play').addEventListener('click', () => {
  if (replay.timer) { clearInterval(replay.timer); replay.timer = null; $('replay-play').textContent = '▶ Play'; return; }
  $('replay-play').textContent = '⏸ Pause';
  replay.timer = setInterval(() => {
    if (replay.step >= 60) { clearInterval(replay.timer); replay.timer = null; $('replay-play').textContent = '▶ Play'; return; }
    replay.step++; replayRender();
  }, 700);
});

$('league-run').addEventListener('click', leagueRender);
$('compare-run').addEventListener('click', compareRender);

$('dev-export').addEventListener('click', () => {
  $('dev-log').value = exportDuelLog(arena.log);
  $('dev-status').textContent = `Exported seed ${arena.log.seed}, hash ${arena.log.hash}.`;
});
$('dev-download').addEventListener('click', () => {
  const blob = new Blob([exportDuelLog(arena.log)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `botarena-${arena.log.seed}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});
$('dev-import').addEventListener('click', () => {
  try {
    const log = importDuelLog($('dev-log').value);
    replay.log = log; replay.step = 0; replayRender();
    $('replay-seed').value = log.seed;
    $('dev-status').textContent = `Verified: hash ${log.hash} reproduces from seed ${log.seed}. Loaded into Replay.`;
  } catch (err) {
    $('dev-status').textContent = `Import refused: ${err.message}`;
  }
});

document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select, textarea')) return;
  const screens = ['arena', 'replay', 'leaderboard', 'compare', 'developer'];
  if (e.key >= '1' && e.key <= '5') showScreen(screens[Number(e.key) - 1]);
  const cur = activeScreen === 'replay' ? replay : arena;
  const render = activeScreen === 'replay' ? replayRender : arenaRender;
  if (e.key === 'ArrowRight') { cur.step = Math.min(60, cur.step + 1); render(); }
  if (e.key === 'ArrowLeft') { cur.step = Math.max(0, cur.step - 1); render(); }
  if (e.key === ' ') { e.preventDefault(); if (activeScreen === 'arena') arenaPlayToggle(); }
});

// Initial state (URL params double as screenshot presets).
arenaNew(Number(params.get('step') || 14));
replayLoad(Number(params.get('replayStep') || params.get('step') || 14));
leagueRender();
compareRender();
devRender();
showScreen(activeScreen);
