// Bot interface: a bot is a plain object { id, name, version, blurb, bid(view) }.
// bid(view) receives ONLY what a bot may see and returns an integer bid, or null to pass.
// view = { seed, leg, orderIndex, ordersTotal, ordersLeft, size, ceiling, cost,
//          capacityLeft, capacityStart, ownScore, seat, rng }
//   size          capacity units this order needs (1..5)
//   ceiling       highest price the customer pays (8..28 points)
//   cost          your cost for this order: 3 points per unit
//   capacityLeft  your remaining capacity this leg (starts at 24)
//   seat          'A' or 'B' — seat A wins equal bids (fixed priority)
//   rng()         deterministic pseudo-random in [0,1), seeded per duel+bot+leg
// A bid counts only if cost < bid <= ceiling and capacityLeft >= size.
// To add a bot: write one object like the ones below and add it to BOTS.

export function clampBid(raw, view) {
  if (raw === null || raw === undefined) return null;
  const bid = Math.round(raw);
  if (view.capacityLeft < view.size) return null;
  if (bid <= view.cost || bid > view.ceiling) return null;
  return bid;
}

function marginBid(view, keepFraction) {
  // Bid so the profit keeps `keepFraction` of the headroom above cost.
  const headroom = view.ceiling - view.cost;
  if (headroom < 1) return null;
  return clampBid(view.cost + Math.max(1, Math.round(headroom * keepFraction)), view);
}

export const sprintBot = {
  id: 'sprint',
  name: 'Sprint',
  version: '1.0',
  family: 'sprint',
  blurb: 'Bids one point above cost to win volume before its 24 units run out.',
  bid(view) {
    return clampBid(view.cost + 1, view);
  },
};

export const margeBot = {
  id: 'marge',
  name: 'Marge',
  version: '1.0',
  family: 'marge',
  blurb: 'Keeps about 70% of the headroom; happily loses cheap orders.',
  bid(view) {
    return marginBid(view, 0.7);
  },
};

export const taktikV1Bot = {
  id: 'taktik-v1',
  name: 'Taktik',
  version: '1.0',
  family: 'taktik',
  blurb: 'Adapts margin to remaining capacity versus orders left.',
  bid(view) {
    const pressure = view.capacityLeft / Math.max(1, view.ordersLeft);
    // Lots of capacity per remaining order -> bid keener; scarce -> hold margin.
    // 24 units over 30 orders is scarce, so ration: skip big thin orders early.
    if (view.size >= 4 && view.ordersLeft > 12 && view.ceiling - view.cost < 10) return null;
    const keep = pressure > 1.2 ? 0.3 : pressure > 0.7 ? 0.5 : 0.68;
    return marginBid(view, keep);
  },
};

export const taktikV2Bot = {
  id: 'taktik-v2',
  name: 'Taktik',
  version: '2.0',
  family: 'taktik',
  blurb: 'v2: keener on small orders, protects capacity late, spends leftovers at the end.',
  bid(view) {
    const pressure = view.capacityLeft / Math.max(1, view.ordersLeft);
    if (view.size >= 5 && view.ordersLeft > 10 && view.ceiling - view.cost < 12) return null;
    if (view.size >= 4 && view.ordersLeft > 14 && view.ceiling - view.cost < 8) return null;
    let keep = pressure > 1.2 ? 0.22 : pressure > 0.7 ? 0.44 : 0.62;
    if (view.size <= 2) keep -= 0.08; // small orders are cheap capacity
    if (view.size >= 4 && view.ordersLeft > 8) keep += 0.12; // save room early
    if (view.ordersLeft <= 4 && view.capacityLeft >= view.size) keep = 0.05; // spend it or lose it
    return marginBid(view, Math.max(0.05, keep));
  },
};

export const zufallFixBot = {
  id: 'zufall-fix',
  name: 'Zufall-fix',
  version: '1.0',
  family: 'zufall',
  blurb: 'Seeded pseudo-random margin between 10% and 90% of headroom. Same seed, same bids.',
  bid(view) {
    return marginBid(view, 0.1 + view.rng() * 0.8);
  },
};

export const sparBot = {
  id: 'spar',
  name: 'Spar',
  version: '1.0',
  family: 'spar',
  blurb: 'Only bids when the ceiling leaves at least 6 points of profit at half headroom.',
  bid(view) {
    if (view.ceiling - view.cost < 6) return null;
    return marginBid(view, 0.5);
  },
};

export const BOTS = [sprintBot, margeBot, taktikV1Bot, taktikV2Bot, zufallFixBot, sparBot];

export function botById(id) {
  const bot = BOTS.find((b) => b.id === id);
  if (!bot) throw new Error(`unknown bot: ${id}`);
  return bot;
}
