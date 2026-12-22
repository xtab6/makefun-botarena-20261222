// Engine self-tests: node tests/engine.test.mjs
import assert from 'node:assert/strict';
import {
  runDuel, ordersForSeed, isValidBid, runLeaderboard, compareVersions,
  exportDuelLog, importDuelLog, ORDERS_PER_DUEL, CAPACITY_START,
} from '../game/src/engine.js';
import { BOTS } from '../game/src/bots.js';

let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };

check('orders: exactly 30, size 1..5, ceiling 8..28', () => {
  for (const seed of ['a', 'arena-42', 'xyz-9']) {
    const orders = ordersForSeed(seed);
    assert.equal(orders.length, ORDERS_PER_DUEL);
    for (const o of orders) {
      assert.ok(o.size >= 1 && o.size <= 5);
      assert.ok(o.ceiling >= 8 && o.ceiling <= 28);
    }
  }
});

check('bid validity: above cost, at most ceiling, capacity required, integer', () => {
  const order = { size: 2, ceiling: 20 }; // cost 6
  assert.equal(isValidBid(6, order, 24), false); // equal to cost
  assert.equal(isValidBid(7, order, 24), true);
  assert.equal(isValidBid(20, order, 24), true);
  assert.equal(isValidBid(21, order, 24), false); // above ceiling
  assert.equal(isValidBid(10, order, 1), false); // not enough capacity
  assert.equal(isValidBid(10.5, order, 24), false);
  assert.equal(isValidBid(null, order, 24), false);
});

check('duel: two legs, seats swapped, capacity never negative, scores add up', () => {
  const log = runDuel('arena-42', 'taktik-v2', 'marge');
  assert.equal(log.legs.length, 2);
  assert.equal(log.legs[0].seatA, 'taktik-v2');
  assert.equal(log.legs[1].seatA, 'marge'); // swapped
  assert.equal(log.legs[1].seatB, 'taktik-v2');
  for (const leg of log.legs) {
    assert.equal(leg.rounds.length, 30);
    let capA = CAPACITY_START;
    let capB = CAPACITY_START;
    let scoreA = 0;
    let scoreB = 0;
    for (const r of leg.rounds) {
      if (r.winnerSeat === 'A') { capA -= r.size; scoreA += r.profit; assert.equal(r.profit, r.bidA - r.cost); }
      if (r.winnerSeat === 'B') { capB -= r.size; scoreB += r.profit; assert.equal(r.profit, r.bidB - r.cost); }
      assert.equal(r.capacityA, capA);
      assert.equal(r.capacityB, capB);
      assert.ok(capA >= 0 && capB >= 0);
      if (r.validA && r.validB && r.bidA === r.bidB) assert.equal(r.winnerSeat, 'A'); // seat priority
      if (r.validA && r.validB && r.bidA !== r.bidB) assert.equal(r.winnerSeat, r.bidA < r.bidB ? 'A' : 'B');
    }
    assert.equal(leg.scoreA, scoreA);
    assert.equal(leg.scoreB, scoreB);
  }
  assert.equal(log.totalA, log.legs[0].scoreA + log.legs[1].scoreB);
  assert.equal(log.totalB, log.legs[0].scoreB + log.legs[1].scoreA);
});

check('determinism: same seed+bots = identical log and hash; different seed differs', () => {
  const a = runDuel('seed-7', 'zufall-fix', 'sprint');
  const b = runDuel('seed-7', 'zufall-fix', 'sprint');
  assert.deepEqual(a, b);
  assert.equal(a.hash, b.hash);
  assert.notEqual(runDuel('seed-8', 'zufall-fix', 'sprint').hash, a.hash);
});

check('every built-in bot duels cleanly against every other', () => {
  assert.ok(BOTS.length >= 4);
  for (const a of BOTS) for (const b of BOTS) {
    const log = runDuel('round-robin', a.id, b.id);
    assert.ok(['A', 'B', 'draw'].includes(log.result));
  }
});

check('leaderboard math: points = 3W + D, played counts, sorted', () => {
  const { rows, matches } = runLeaderboard(['league-1', 'league-2']);
  assert.equal(rows.length, BOTS.length);
  for (const r of rows) {
    assert.equal(r.points, 3 * r.wins + r.draws);
    assert.equal(r.played, r.wins + r.draws + r.losses);
    assert.equal(r.played, (BOTS.length - 1) * 2);
    assert.ok(Math.abs(r.averageScore - r.scoreFor / r.played) < 1e-9);
  }
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].points >= rows[i].points);
  assert.equal(matches.length, (BOTS.length * (BOTS.length - 1)) / 2 * 2);
});

check('version comparison: same opponents/seeds, diff and changed orders consistent', () => {
  const r = compareVersions('taktik-v1', 'taktik-v2', ['sprint', 'marge', 'zufall-fix'], ['cmp-1', 'cmp-2']);
  assert.equal(r.perOpponent.length, 3);
  assert.equal(r.diff, r.totalY - r.totalX);
  assert.equal(r.totalX, r.perOpponent.reduce((s, p) => s + p.scoreX, 0));
  for (const c of r.changedOrders) assert.notEqual(c.xOutcome, c.yOutcome);
});

check('export/import round-trip verifies hash; tampering is refused', () => {
  const log = runDuel('arena-42', 'taktik-v2', 'marge');
  const back = importDuelLog(exportDuelLog(log));
  assert.equal(back.hash, log.hash);
  const tampered = JSON.parse(exportDuelLog(log));
  tampered.totalA += 5;
  assert.throws(() => importDuelLog(JSON.stringify(tampered)));
});

console.log(`\n${passed} engine self-tests passed`);
