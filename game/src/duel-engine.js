// duel-engine.js — the real BotArena sealed-bid duel engine.
//
// Rules implemented exactly:
//   * A duel is one sequence of exactly 30 delivery orders, played TWICE:
//     playing 1 seats bot A in seat 1 and bot B in seat 2, playing 2 swaps
//     the seats. Both bots start each playing with 24 capacity units.
//   * Each order needs 1-5 capacity units and has a price ceiling of 8-28
//     cents. Fulfilling an order costs 3 cents per capacity unit.
//   * On every order both bots see the order size, the price ceiling and
//     their own remaining capacity, then submit one hidden integer bid
//     (in cents) or pass.
//   * A bid is valid iff bid > cost AND bid <= ceiling AND the bot still
//     has enough capacity for the order. The lowest valid bid wins the
//     order; on equal valid bids SEAT 1 has priority (fixed, and shown in
//     the UI). The winner spends the capacity and earns bid - cost cents.
//   * An order with no valid bid goes to nobody.
//   * The higher total score over both playings wins the duel; equal
//     totals are a draw.
// Everything is deterministic: the same seed and the same two bots always
// produce the identical duel log (and therefore the identical log hash).

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const SEAT_PRIORITY = 1; // seat 1 wins ties on equal valid bids

// --- deterministic seeded randomness (string seed -> mulberry32 stream) ---
export function hashSeedString(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0) * 4294967296 + (h1 >>> 0);
}

export function seededRandom(seedText) {
  let state = hashSeedString(String(seedText)) % 4294967296;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The 30 orders of a duel, derived only from the seed.
export function generateOrders(seed) {
  const rand = seededRandom('botarena-orders:' + seed);
  const orders = [];
  for (let i = 0; i < ORDERS_PER_DUEL; i++) {
    orders.push({
      index: i + 1,
      size: 1 + Math.floor(rand() * 5), // 1..5 capacity units
      ceiling: 8 + Math.floor(rand() * 21), // 8..28 cents
    });
  }
  return orders;
}

export function orderCost(order) {
  return COST_PER_UNIT * order.size;
}

// Why a bid counts or not; returned verbatim in the log for the replay UI.
export function judgeBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, reason: 'pass' };
  if (!Number.isInteger(bid)) return { valid: false, reason: 'not an integer bid' };
  if (capacityLeft < order.size) return { valid: false, reason: 'not enough capacity' };
  if (bid <= orderCost(order)) return { valid: false, reason: 'bid not above cost ' + orderCost(order) + '¢' };
  if (bid > order.ceiling) return { valid: false, reason: 'bid above ceiling ' + order.ceiling + '¢' };
  return { valid: true, reason: 'valid' };
}

// One playing of the order sequence: seat1Bot vs seat2Bot, 24 capacity each.
// A bot is { id, name, decideBid(view) } — see reference-bots.js for the
// bot interface. view.random is a deterministic stream unique to this bot,
// this playing and this order, so even "random" bots replay identically.
export function runPlaying(seed, orders, seat1Bot, seat2Bot, playingNumber) {
  const seats = [
    { bot: seat1Bot, seat: 1, capacity: START_CAPACITY, score: 0, ordersWon: 0 },
    { bot: seat2Bot, seat: 2, capacity: START_CAPACITY, score: 0, ordersWon: 0 },
  ];
  const rounds = [];
  for (const order of orders) {
    const bids = seats.map((side) => {
      const view = {
        seed,
        playing: playingNumber,
        seat: side.seat,
        orderIndex: order.index,
        ordersTotal: ORDERS_PER_DUEL,
        ordersLeft: ORDERS_PER_DUEL - order.index + 1,
        order: { size: order.size, ceiling: order.ceiling },
        cost: orderCost(order),
        myCapacity: side.capacity,
        myScore: side.score,
        random: seededRandom(
          ['botarena-bot', seed, playingNumber, side.bot.id, order.index].join(':'),
        ),
      };
      const bid = side.bot.decideBid(view);
      return bid === undefined ? null : bid;
    });
    const judged = bids.map((bid, i) => judgeBid(bid, order, seats[i].capacity));
    let winnerSeat = 0;
    let reason;
    if (judged[0].valid && judged[1].valid) {
      if (bids[0] < bids[1]) { winnerSeat = 1; reason = 'lower valid bid wins'; }
      else if (bids[1] < bids[0]) { winnerSeat = 2; reason = 'lower valid bid wins'; }
      else { winnerSeat = SEAT_PRIORITY; reason = 'equal bids — seat 1 priority decides'; }
    } else if (judged[0].valid) { winnerSeat = 1; reason = 'only seat 1 bid validly'; }
    else if (judged[1].valid) { winnerSeat = 2; reason = 'only seat 2 bid validly'; }
    else reason = 'no valid bid — order goes to nobody';

    let profit = 0;
    if (winnerSeat > 0) {
      const winner = seats[winnerSeat - 1];
      profit = bids[winnerSeat - 1] - orderCost(order);
      winner.capacity -= order.size;
      winner.score += profit;
      winner.ordersWon += 1;
    }
    rounds.push({
      order: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: orderCost(order),
      bidSeat1: bids[0],
      bidSeat2: bids[1],
      bidSeat1Verdict: judged[0].reason,
      bidSeat2Verdict: judged[1].reason,
      winnerSeat,
      winnerBotId: winnerSeat ? seats[winnerSeat - 1].bot.id : null,
      profit,
      reason,
      capacityAfter: [seats[0].capacity, seats[1].capacity],
      scoreAfter: [seats[0].score, seats[1].score],
    });
  }
  return {
    playing: playingNumber,
    seat1BotId: seat1Bot.id,
    seat2BotId: seat2Bot.id,
    rounds,
    scoreSeat1: seats[0].score,
    scoreSeat2: seats[1].score,
    capacityLeftSeat1: seats[0].capacity,
    capacityLeftSeat2: seats[1].capacity,
    ordersWonSeat1: seats[0].ordersWon,
    ordersWonSeat2: seats[1].ordersWon,
  };
}

// A full duel: same order sequence twice, seats swapped, totals decide.
export function runDuel(seed, botA, botB) {
  const orders = generateOrders(seed);
  const playing1 = runPlaying(seed, orders, botA, botB, 1);
  const playing2 = runPlaying(seed, orders, botB, botA, 2);
  const totalA = playing1.scoreSeat1 + playing2.scoreSeat2;
  const totalB = playing1.scoreSeat2 + playing2.scoreSeat1;
  const log = {
    format: 'botarena-duel-log/v1',
    seed: String(seed),
    botA: botA.id,
    botB: botB.id,
    rules: {
      ordersPerDuel: ORDERS_PER_DUEL,
      startCapacity: START_CAPACITY,
      costPerUnit: COST_PER_UNIT,
      seatPriority: SEAT_PRIORITY,
    },
    orders,
    playings: [playing1, playing2],
    totals: { [botA.id]: totalA, [botB.id]: totalB },
    winnerBotId: totalA === totalB ? null : totalA > totalB ? botA.id : botB.id,
    result: totalA === totalB ? 'draw' : 'win',
  };
  log.logHash = duelLogHash(log);
  return log;
}

// Short stable hash of the canonical duel log (FNV-1a over sorted JSON).
export function duelLogHash(log) {
  const { logHash, ...rest } = log;
  const text = canonicalJson(rest);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return ('0000000' + (hash >>> 0).toString(16)).slice(-8);
}

export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalJson(value[k])).join(',') + '}';
}
