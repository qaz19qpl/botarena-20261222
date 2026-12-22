// reference-bots.js — the bot interface and the built-in reference bots.
//
// BOT INTERFACE (what a developer writes):
//   A bot is a plain JS object:
//     {
//       id: 'my-bot',              // unique, stable
//       name: 'MyBot',             // shown in the arena
//       tagline: 'what it does',   // one line
//       decideBid(view) { ... }    // -> integer bid in cents, or null = pass
//     }
//   `view` is everything the bot is allowed to see on this order:
//     view.order        { size, ceiling }  capacity units needed, price cap ¢
//     view.cost         3 * size           fulfilling cost in cents
//     view.myCapacity   own remaining capacity units (starts at 24)
//     view.myScore      own score so far in this playing (cents earned)
//     view.orderIndex   1..30, view.ordersLeft, view.ordersTotal
//     view.seat         1 or 2 (seat 1 wins ties on equal valid bids)
//     view.playing      1 or 2 (the sequence is played twice, seats swap)
//     view.seed         the duel seed
//     view.random()     deterministic pseudo-random in [0,1), seeded from
//                       seed+bot+playing+order — use this, never Math.random,
//                       so duels replay bit-for-bit.
//   A returned bid only counts when cost < bid <= ceiling and the bot has
//   at least `size` capacity left; anything else is treated as no bid.
//   To add a bot: write the object, push it into REFERENCE_BOTS below, and
//   it immediately appears in the arena, replay, leaderboard and compare
//   screens — every screen is driven by the same duel engine.

function canAfford(view) {
  return view.myCapacity >= view.order.size && view.order.ceiling > view.cost;
}
function clampBid(view, bid) {
  return Math.max(view.cost + 1, Math.min(view.order.ceiling, Math.round(bid)));
}

// Sprint — low-price volume grabber: bids cost+1 on almost everything it can
// carry, banking 1¢ per order and starving the opponent of capacity plays.
export function createSprintBot(version = 1) {
  return {
    id: 'sprint-v' + version,
    name: 'Sprint',
    version,
    tagline: 'Low-price volume grabber — bids cost+1¢, wins on throughput.',
    decideBid(view) {
      if (!canAfford(view)) return null;
      if (version >= 2) {
        // Sprint v2 still undercuts the field, but keeps a slice of margin.
        const margin = view.order.ceiling - view.cost;
        return clampBid(view, view.cost + 1 + Math.floor(margin * 0.25));
      }
      return clampBid(view, view.cost + 1);
    },
  };
}

// Marge — profit first: only enters when the ceiling leaves real margin and
// bids near the ceiling, so every win pays; passes on thin orders.
export function createMargeBot(version = 1) {
  const minMargin = 8;
  // Marge v2 takes the full ceiling: it only wins uncontested orders anyway,
  // so shaving cents off the bid just gives profit away.
  const shave = version >= 2 ? 0 : 2;
  return {
    id: 'marge-v' + version,
    name: 'Marge',
    version,
    tagline: 'Profit first — skips thin orders, bids near the ceiling.',
    decideBid(view) {
      if (!canAfford(view)) return null;
      if (view.order.ceiling - view.cost < minMargin) return null;
      return clampBid(view, view.order.ceiling - shave);
    },
  };
}

// Taktik — adaptive: prices from remaining capacity vs remaining orders.
// Capacity-rich late in the sequence it undercuts hard; capacity-poor it
// holds out for margin or passes, saving units for better orders.
export function createTaktikBot(version = 1) {
  return {
    id: 'taktik-v' + version,
    name: 'Taktik',
    version,
    tagline: 'Adaptive — prices from remaining capacity vs remaining orders.',
    decideBid(view) {
      if (!canAfford(view)) return null;
      const headroom = view.order.ceiling - view.cost;
      const capacityPerOrder = view.myCapacity / view.ordersLeft;
      const urgency = version >= 2 ? 0.55 : 0.75; // v2 spends capacity earlier
      if (capacityPerOrder > urgency && view.ordersLeft <= 12) {
        return clampBid(view, view.cost + 1 + Math.floor(headroom * 0.15));
      }
      if (capacityPerOrder < 0.35) {
        // Scarce: only fat orders, and keep most of the margin.
        if (headroom < 7) return null;
        return clampBid(view, view.cost + Math.ceil(headroom * 0.7));
      }
      // Taktik v2 keeps more margin per unit of capacity than v1.
      const share = version >= 2 ? 0.62 : 0.5;
      return clampBid(view, view.cost + Math.max(1, Math.round(headroom * share)));
    },
  };
}

// Zufall-fix — seeded pseudo-random: same seed, same bids, every replay.
// Passes about a fifth of orders, otherwise bids uniformly in (cost, ceiling].
export function createZufallFixBot(version = 1) {
  return {
    id: 'zufall-fix-v' + version,
    name: 'Zufall-fix',
    version,
    tagline: 'Seeded pseudo-random — chaotic bids, perfectly replayable.',
    decideBid(view) {
      if (!canAfford(view)) return null;
      const roll = view.random();
      const passRate = version >= 2 ? 0.1 : 0.2;
      if (roll < passRate) return null;
      const span = view.order.ceiling - view.cost;
      return clampBid(view, view.cost + 1 + Math.floor(view.random() * span));
    },
  };
}

// The four reference bots that fight in the arena and the leaderboard.
export const REFERENCE_BOTS = [
  createSprintBot(1),
  createMargeBot(1),
  createTaktikBot(1),
  createZufallFixBot(1),
];

// Every selectable version, for the version-comparison screen.
export const BOT_VERSIONS = [
  createSprintBot(1), createSprintBot(2),
  createMargeBot(1), createMargeBot(2),
  createTaktikBot(1), createTaktikBot(2),
  createZufallFixBot(1), createZufallFixBot(2),
];

export function findBot(botId) {
  return BOT_VERSIONS.find((bot) => bot.id === botId) || REFERENCE_BOTS[0];
}
export function botDisplayName(bot) {
  return bot.name + ' v' + bot.version;
}
