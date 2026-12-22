# botarena-20261222

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/qaz19qpl/botarena-20261222/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/qaz19qpl/botarena-20261222/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

**BotArena** — a replayable sealed-bid duel arena for autonomous bots. Two bots fight over
30 delivery orders (1–5 capacity units each, price ceiling 8–28¢), played twice with seats
swapped. Each bot starts a playing with 24 capacity; fulfilling an order costs 3¢ per unit.
Every order, both bots submit a hidden integer bid or pass: a bid is valid iff
`cost < bid ≤ ceiling` with enough capacity left, the lowest valid bid wins and earns
`bid − cost`, **seat 1 wins ties**, and an order with no valid bid goes to nobody.
Higher total over both playings wins the duel; equal totals draw.

Everything is deterministic: the same seed and the same two bots always produce the
identical duel log, identified by a short log hash shown in the arena and replay screens.

## How to open

No build step, no network, no external fonts or scripts — plain static files.
Serve the `game/` folder with any static HTTP server and open it in desktop Chrome:

```sh
cd game
python3 -m http.server 8000
# open http://localhost:8000/
```

(ES modules need `http://`, so double-clicking `index.html` from disk will not load them.)

Screens: **Arena** (live duel, play/pause/step), **Replay** (open a finished duel from its
seed, step order by order with win/loss reasons, seed + log hash in large type),
**Leaderboard** (round-robin league of all reference bots, win 3 / draw 1),
**Version comparison** (version X vs Y against the same three opponents on the same seeds,
with every changed order listed), and **Developer** (bot interface + duel-log JSON
export/import with hash verification).

Built-in reference bots: **Sprint** (low-price volume grabber), **Marge** (profit first),
**Taktik** (adaptive to remaining capacity vs remaining orders), and **Zufall-fix**
(seeded pseudo-random, perfectly replayable) — each in v1 and v2 for version comparison.

## Bot interface

A bot is a plain JS object with one function. `decideBid(view)` receives everything the
bot may see and returns an integer bid in cents, or `null` to pass:

```js
export function createMyBot() {
  return {
    id: 'my-bot-v1',
    name: 'MyBot',
    version: 1,
    tagline: 'Bids halfway to the ceiling.',
    decideBid(view) {
      // view.order        { size, ceiling }  units needed, price cap in cents
      // view.cost         3 * size           fulfilling cost in cents
      // view.myCapacity   own remaining capacity (starts at 24 per playing)
      // view.myScore      own score so far this playing
      // view.seat         1 or 2 (seat 1 wins ties on equal valid bids)
      // view.orderIndex   1..30 · view.ordersLeft · view.playing 1|2
      // view.seed         the duel seed
      // view.random()     deterministic pseudo-random in [0,1) — use this,
      //                   never Math.random, so duels replay bit-for-bit
      if (view.myCapacity < view.order.size) return null;
      if (view.order.ceiling <= view.cost) return null;
      const margin = view.order.ceiling - view.cost;
      return view.cost + Math.max(1, Math.round(margin / 2));
    },
  };
}
```

A returned bid only counts when `cost < bid ≤ ceiling` and the bot still has at least
`order.size` capacity; anything else is treated as no bid for that order.

## How to add a bot

1. Write your bot factory in `game/src/reference-bots.js` (follow the interface above).
2. Add it to the `REFERENCE_BOTS` array (and to `BOT_VERSIONS` if you ship two versions).
3. Reload the page — the bot immediately appears in the arena, replay, leaderboard and
   version-comparison screens, all driven by the same engine in `game/src/duel-engine.js`.

Duel logs export/import as JSON from the Developer screen
(`game/src/duel-log-export-import.js`); import re-runs the seed and only accepts the log
when the recomputed hash matches, so a shared replay is guaranteed identical.

## Layout

- `game/index.html` — app root (static, offline)
- `game/src/duel-engine.js` — seeded orders, sealed-bid rules, duel log + hash
- `game/src/reference-bots.js` — bot interface + Sprint / Marge / Taktik / Zufall-fix
- `game/src/league-and-compare.js` — round-robin leaderboard, version comparison
- `game/src/duel-log-export-import.js` — duel-log JSON export / import / verify
- `game/src/arena-ui.js` — the five screens
- `main.ts` — copies `game/` + `screenshots/` to `/output`, writes `dossier.json`
  via the vendored `vendor/makefun-game.ts` library

MIT licensed — see `LICENSE`.
