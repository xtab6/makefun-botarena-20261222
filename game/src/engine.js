// BotArena duel engine — pure, deterministic, no DOM, no network.
// Rules: 30 orders, size 1..5, ceiling 8..28, cost 3/unit, capacity 24 per leg.
// Hidden integer bid or pass; valid iff cost < bid <= ceiling and capacity suffices.
// Lowest valid bid wins; equal bids go to seat A (fixed priority, shown in the UI).
// Winner spends capacity and earns bid - cost. The same 30 orders are played twice
// with seats swapped; higher combined score wins, equal totals draw.

import { BOTS, botById } from './bots.js';

export const ORDERS_PER_DUEL = 30;
export const CAPACITY_START = 24;
export const COST_PER_UNIT = 3;
export const LOG_FORMAT = 'botarena-duel-log/1';

// --- deterministic randomness -------------------------------------------------
export function hashString(str) {
  // cyrb53 — small, stable across runs and platforms.
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

export function seededRng(seedText) {
  let state = parseInt(hashString(seedText).slice(0, 8), 16) >>> 0;
  return function rng() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function ordersForSeed(seed) {
  const rng = seededRng(`orders:${seed}`);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    orders.push({
      index: i,
      size: 1 + Math.floor(rng() * 5),
      ceiling: 8 + Math.floor(rng() * 21),
    });
  }
  return orders;
}

// --- one leg ------------------------------------------------------------------
export function isValidBid(bid, order, capacityLeft) {
  return (
    Number.isInteger(bid) &&
    bid > COST_PER_UNIT * order.size &&
    bid <= order.ceiling &&
    capacityLeft >= order.size
  );
}

export function explainRound(round, seatAName, seatBName) {
  const { bidA, bidB, validA, validB, winnerSeat } = round;
  if (!validA && !validB) {
    const why = (bid, valid) =>
      bid === null ? 'passed' : valid ? '' : `bid ${bid} invalid (must be > cost ${round.cost}, <= ceiling ${round.ceiling}, with capacity)`;
    return `No valid bid — ${seatAName} ${why(bidA, validA) || 'passed'}, ${seatBName} ${why(bidB, validB) || 'passed'}. Order unfilled.`;
  }
  if (validA && validB) {
    if (bidA === bidB) return `Equal bids ${bidA} — seat A priority gives it to ${seatAName}.`;
    const winner = winnerSeat === 'A' ? seatAName : seatBName;
    return `${winner} bid lower (${Math.min(bidA, bidB)} vs ${Math.max(bidA, bidB)}) and wins.`;
  }
  const winner = winnerSeat === 'A' ? seatAName : seatBName;
  const loser = winnerSeat === 'A' ? seatBName : seatAName;
  const loserBid = winnerSeat === 'A' ? bidB : bidA;
  return loserBid === null
    ? `${loser} passed, so ${winner}'s valid bid takes the order.`
    : `${loser}'s bid ${loserBid} was invalid, so ${winner} takes the order.`;
}

function playLeg(seed, legNumber, orders, seatABot, seatBBot) {
  const cap = { A: CAPACITY_START, B: CAPACITY_START };
  const score = { A: 0, B: 0 };
  const rngs = {
    A: seededRng(`bot:${seed}:${legNumber}:${seatABot.id}`),
    B: seededRng(`bot:${seed}:${legNumber}:${seatBBot.id}`),
  };
  const rounds = orders.map((order) => {
    const cost = COST_PER_UNIT * order.size;
    const viewFor = (seat) => ({
      seed,
      leg: legNumber,
      orderIndex: order.index,
      ordersTotal: ORDERS_PER_DUEL,
      ordersLeft: ORDERS_PER_DUEL - order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost,
      capacityLeft: cap[seat],
      capacityStart: CAPACITY_START,
      ownScore: score[seat],
      seat,
      rng: rngs[seat],
    });
    const rawA = seatABot.bid(viewFor('A'));
    const rawB = seatBBot.bid(viewFor('B'));
    const bidA = rawA === null || rawA === undefined ? null : Math.round(rawA);
    const bidB = rawB === null || rawB === undefined ? null : Math.round(rawB);
    const validA = isValidBid(bidA, order, cap.A);
    const validB = isValidBid(bidB, order, cap.B);
    let winnerSeat = null;
    if (validA && validB) winnerSeat = bidA <= bidB ? 'A' : 'B'; // seat A wins ties
    else if (validA) winnerSeat = 'A';
    else if (validB) winnerSeat = 'B';
    let profit = 0;
    if (winnerSeat) {
      const winningBid = winnerSeat === 'A' ? bidA : bidB;
      profit = winningBid - cost;
      cap[winnerSeat] -= order.size;
      score[winnerSeat] += profit;
    }
    const round = {
      index: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost,
      bidA,
      bidB,
      validA,
      validB,
      winnerSeat,
      winnerBot: winnerSeat === 'A' ? seatABot.id : winnerSeat === 'B' ? seatBBot.id : null,
      profit,
      capacityA: cap.A,
      capacityB: cap.B,
      scoreA: score.A,
      scoreB: score.B,
    };
    round.reason = explainRound(round, seatABot.name, seatBBot.name);
    return round;
  });
  return {
    leg: legNumber,
    seatA: seatABot.id,
    seatB: seatBBot.id,
    rounds,
    scoreA: score.A,
    scoreB: score.B,
    capacityLeftA: cap.A,
    capacityLeftB: cap.B,
  };
}

// --- full duel (two legs, seats swapped) --------------------------------------
export function runDuel(seed, botAId, botBId) {
  const botA = botById(botAId);
  const botB = botById(botBId);
  const orders = ordersForSeed(seed);
  const leg1 = playLeg(seed, 1, orders, botA, botB);
  const leg2 = playLeg(seed, 2, orders, botB, botA);
  const totalA = leg1.scoreA + leg2.scoreB;
  const totalB = leg1.scoreB + leg2.scoreA;
  const log = {
    format: LOG_FORMAT,
    seed: String(seed),
    botA: botAId,
    botB: botBId,
    orders,
    legs: [leg1, leg2],
    totalA,
    totalB,
    result: totalA > totalB ? 'A' : totalB > totalA ? 'B' : 'draw',
  };
  log.hash = duelLogHash(log);
  return log;
}

export function duelLogHash(log) {
  const canonical = JSON.stringify({
    seed: log.seed,
    botA: log.botA,
    botB: log.botB,
    legs: log.legs.map((leg) => ({
      seatA: leg.seatA,
      seatB: leg.seatB,
      rounds: leg.rounds.map((r) => [r.size, r.ceiling, r.bidA, r.bidB, r.winnerSeat, r.profit]),
    })),
    totalA: log.totalA,
    totalB: log.totalB,
  });
  return hashString(canonical).slice(0, 12);
}

export function exportDuelLog(log) {
  return JSON.stringify(log, null, 2);
}

export function importDuelLog(text) {
  const log = JSON.parse(text);
  if (!log || log.format !== LOG_FORMAT) throw new Error('not a botarena-duel-log/1 document');
  if (!Array.isArray(log.legs) || log.legs.length !== 2) throw new Error('log must hold exactly two legs');
  for (const leg of log.legs) {
    if (!Array.isArray(leg.rounds) || leg.rounds.length !== ORDERS_PER_DUEL) {
      throw new Error('each leg must hold exactly 30 rounds');
    }
  }
  const recomputed = duelLogHash(log);
  if (log.hash !== recomputed) throw new Error(`hash mismatch: log says ${log.hash}, recomputed ${recomputed}`);
  // Cross-check against a fresh deterministic run of the same seed and bots.
  const fresh = runDuel(log.seed, log.botA, log.botB);
  if (fresh.hash !== log.hash) throw new Error('log does not reproduce from its seed and bots');
  return log;
}

// --- leaderboard ---------------------------------------------------------------
export function runLeaderboard(seeds = ['league-1', 'league-2', 'league-3', 'league-4']) {
  const table = new Map(
    BOTS.map((b) => [b.id, { bot: b.id, name: b.name, version: b.version, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreFor: 0 }]),
  );
  const matches = [];
  for (let i = 0; i < BOTS.length; i++) {
    for (let j = i + 1; j < BOTS.length; j++) {
      for (const seed of seeds) {
        // runDuel already plays both seat orders (leg 1 + leg 2 swapped).
        const log = runDuel(`${seed}:${BOTS[i].id}-vs-${BOTS[j].id}`, BOTS[i].id, BOTS[j].id);
        matches.push({ a: BOTS[i].id, b: BOTS[j].id, seed, totalA: log.totalA, totalB: log.totalB, result: log.result });
        const rowA = table.get(BOTS[i].id);
        const rowB = table.get(BOTS[j].id);
        rowA.played++; rowB.played++;
        rowA.scoreFor += log.totalA; rowB.scoreFor += log.totalB;
        if (log.result === 'A') { rowA.wins++; rowB.losses++; rowA.points += 3; }
        else if (log.result === 'B') { rowB.wins++; rowA.losses++; rowB.points += 3; }
        else { rowA.draws++; rowB.draws++; rowA.points += 1; rowB.points += 1; }
      }
    }
  }
  const rows = [...table.values()].map((r) => ({ ...r, averageScore: r.played ? r.scoreFor / r.played : 0 }));
  rows.sort((x, y) => y.points - x.points || y.averageScore - x.averageScore || x.name.localeCompare(y.name));
  return { seeds, rows, matches };
}

// --- version comparison ----------------------------------------------------------
export function compareVersions(versionXId, versionYId, opponentIds, seeds) {
  const perOpponent = [];
  const changedOrders = [];
  let totalX = 0;
  let totalY = 0;
  let winsX = 0;
  let winsY = 0;
  let draws = 0;
  for (const opponentId of opponentIds) {
    let scoreX = 0;
    let scoreY = 0;
    for (const seed of seeds) {
      const duelSeed = `${seed}:vs-${opponentId}`;
      const logX = runDuel(duelSeed, versionXId, opponentId);
      const logY = runDuel(duelSeed, versionYId, opponentId);
      scoreX += logX.totalA;
      scoreY += logY.totalA;
      for (let leg = 0; leg < 2; leg++) {
        for (let i = 0; i < ORDERS_PER_DUEL; i++) {
          const rx = logX.legs[leg].rounds[i];
          const ry = logY.legs[leg].rounds[i];
          // Normalise to "did the version under test win this order, and for how much?"
          const outcome = (round, versionId) =>
            round.winnerBot === versionId ? `won +${round.profit}` : round.winnerBot === null ? 'unfilled' : 'lost';
          const ox = outcome(rx, versionXId);
          const oy = outcome(ry, versionYId);
          if (ox !== oy) {
            changedOrders.push({
              opponent: opponentId,
              seed,
              leg: leg + 1,
              order: i + 1,
              size: rx.size,
              ceiling: rx.ceiling,
              xBid: leg === 0 ? rx.bidA : rx.bidB,
              yBid: leg === 0 ? ry.bidA : ry.bidB,
              xOutcome: ox,
              yOutcome: oy,
            });
          }
        }
      }
    }
    perOpponent.push({ opponent: opponentId, scoreX, scoreY, diff: scoreY - scoreX });
    totalX += scoreX;
    totalY += scoreY;
    if (scoreY > scoreX) winsY++;
    else if (scoreX > scoreY) winsX++;
    else draws++;
  }
  return { versionX: versionXId, versionY: versionYId, opponents: opponentIds, seeds, perOpponent, totalX, totalY, diff: totalY - totalX, winsX, winsY, draws, changedOrders };
}
