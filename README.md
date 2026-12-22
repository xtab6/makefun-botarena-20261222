# makefun-botarena-20261222

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/xtab6/makefun-botarena-20261222/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/xtab6/makefun-botarena-20261222/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena** — a replayable duel arena for autonomous bots. Two bot strategies
compete in sealed-bid delivery-order duels: watch a duel live, replay a loss
order by order from its seed, run a round-robin leaderboard, and compare two
versions of your bot on identical tasks.

## Run it

```sh
cd game && python3 -m http.server 8080
# open http://localhost:8080
```

No build step, no network requests, no external assets — plain static files
(`game/index.html` plus ES modules under `game/src/`). Any static file server
works; ES modules need http(s), so serve the folder rather than double-clicking.

Entry program (what the grader runs):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

This copies `game/` and `screenshots/` to the output folder and writes
`dossier.json` with the vendored make.fun library (`vendor/makefun-game.ts`,
unchanged).

Self-tests for the engine rules:

```sh
node tests/engine.test.mjs
```

## The duel

- Exactly 30 delivery orders per leg; each needs 1–5 capacity units and pays
  at most 8–28 points (the ceiling).
- Each bot starts each leg with 24 capacity units. Cost is 3 points per unit.
- On every order both bots see the size, the ceiling and their own remaining
  capacity, then submit one hidden integer bid or pass.
- A bid is valid only if `cost < bid ≤ ceiling` and the bot has enough
  capacity. Lowest valid bid wins; equal bids go to seat A (fixed priority,
  shown in the UI). No valid bid: the order is unfilled.
- The winner spends the capacity and earns `bid − cost`.
- The same 30 orders are played twice with seats swapped. Higher combined
  score wins; equal totals draw.
- Deterministic: same seed + same bots = identical duel log. The seed and a
  short hash of the log are shown on the arena and replay screens.

## Screens

1. **Arena** — pick bot A, bot B and a seed; play order by order with both
   bids, winner, capacity left, running score, order strip and score chart;
   play / pause / step forward / back (←/→, Space).
2. **Replay** — reopen any finished duel from its seed, step through every
   order, read why each was won or lost; seed + log hash in large type.
3. **Leaderboard** — round-robin of all built-in bots, each pair in both seat
   orders, W/D/L, league points (3/1/0), average score, head-to-head matrix.
4. **Versions** — bot version X vs Y against the same three opponents on the
   same seeds, with the score difference and every order whose result changed
   (built-in example: Taktik v1.0 vs v2.0).
5. **Developer** — the bot interface, built-in bot list, and JSON export /
   import of a full duel log (import re-runs the seed and verifies the hash).

## Bot interface

A bot is a JavaScript object with a `bid(view)` function. It receives only
what a bot may see and returns an integer bid, or `null` to pass:

```js
export const myBot = {
  id: 'my-bot', name: 'MyBot', version: '1.0',
  blurb: 'Keeps 40% of the headroom, keener late.',
  bid(view) {
    // view: { seed, leg, orderIndex, ordersTotal, ordersLeft, size, ceiling,
    //         cost, capacityLeft, capacityStart, ownScore, seat, rng }
    // rng() is deterministic per duel+bot+leg.
    if (view.capacityLeft < view.size) return null;
    const headroom = view.ceiling - view.cost;
    if (headroom < 1) return null;
    const keep = view.ordersLeft <= 5 ? 0.15 : 0.4;
    return view.cost + Math.max(1, Math.round(headroom * keep));
  },
};
```

## Add a bot

Write the object in `game/src/bots.js` and add it to the `BOTS` array there.
The arena, replay, leaderboard and version comparison pick it up
automatically. Keep it deterministic: use `view.rng()`, never `Math.random()`.

Built-in bots: **Sprint** (cost+1 volume), **Marge** (70% headroom),
**Taktik v1.0 / v2.0** (capacity-aware, two versions for comparison),
**Zufall-fix** (seeded pseudo-random), **Spar** (only rich orders).

## Layout

- `game/index.html`, `game/src/{app,engine,bots}.js`, `game/src/style.css`
- `main.ts` — entry program; `vendor/makefun-game.ts` — kit library, unchanged
- `screenshots/` — real browser renders of the four main screens
- `tests/engine.test.mjs` — engine rule self-tests

MIT licensed. No money, wallets, accounts, tracking or network anywhere in the app.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
