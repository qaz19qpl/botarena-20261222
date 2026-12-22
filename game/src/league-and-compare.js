// league-and-compare.js — round-robin leaderboard and version comparison,
// both computed live by running real duels through duel-engine.js.
import { runDuel } from './duel-engine.js';
import { REFERENCE_BOTS, BOT_VERSIONS, findBot } from './reference-bots.js';

export const LEAGUE_SEEDS = ['league-1', 'league-2', 'league-3', 'league-4', 'league-5', 'league-6'];

// Round robin: every pair of reference bots duels on every league seed.
// A duel already contains both seatings (sequence played twice, seats
// swapped), so each pairing is seat-fair by construction.
// League points: win 3, draw 1, loss 0.
export function runRoundRobinLeague(seeds = LEAGUE_SEEDS) {
  const table = new Map(REFERENCE_BOTS.map((bot) => [bot.id, {
    bot, played: 0, wins: 0, draws: 0, losses: 0,
    leaguePoints: 0, scoreFor: 0, scoreAgainst: 0,
  }]));
  const fixtures = [];
  for (let i = 0; i < REFERENCE_BOTS.length; i++) {
    for (let j = i + 1; j < REFERENCE_BOTS.length; j++) {
      for (const seed of seeds) {
        const a = REFERENCE_BOTS[i];
        const b = REFERENCE_BOTS[j];
        const log = runDuel(seed, a, b);
        const rowA = table.get(a.id);
        const rowB = table.get(b.id);
        rowA.played++; rowB.played++;
        rowA.scoreFor += log.totals[a.id];
        rowA.scoreAgainst += log.totals[b.id];
        rowB.scoreFor += log.totals[b.id];
        rowB.scoreAgainst += log.totals[a.id];
        if (log.winnerBotId === a.id) {
          rowA.wins++; rowB.losses++; rowA.leaguePoints += 3;
        } else if (log.winnerBotId === b.id) {
          rowB.wins++; rowA.losses++; rowB.leaguePoints += 3;
        } else {
          rowA.draws++; rowB.draws++; rowA.leaguePoints += 1; rowB.leaguePoints += 1;
        }
        fixtures.push({ seed, botA: a.id, botB: b.id, log });
      }
    }
  }
  const standings = [...table.values()].map((row) => ({
    ...row,
    averageScore: row.played ? row.scoreFor / row.played : 0,
    scoreDiff: row.scoreFor - row.scoreAgainst,
  })).sort((x, y) =>
    y.leaguePoints - x.leaguePoints ||
    y.scoreDiff - x.scoreDiff ||
    y.averageScore - x.averageScore);
  return { standings, fixtures, seeds };
}

export const COMPARE_SEEDS = ['compare-1', 'compare-2', 'compare-3'];
export const COMPARE_OPPONENT_IDS = ['sprint-v1', 'marge-v1', 'zufall-fix-v1'];

// Version comparison: version X and version Y of (usually) the same bot each
// face the same three opponents on the same seeds. Reports per-matchup
// totals plus every individual order whose outcome changed between versions.
export function compareBotVersions(versionXId, versionYId) {
  const botX = findBot(versionXId);
  const botY = findBot(versionYId);
  const matchups = [];
  const changedOrders = [];
  for (const opponentId of COMPARE_OPPONENT_IDS) {
    const opponent = findBot(opponentId);
    for (const seed of COMPARE_SEEDS) {
      const logX = runDuel(seed, botX, opponent);
      const logY = runDuel(seed, botY, opponent);
      matchups.push({
        opponent, seed,
        scoreX: logX.totals[botX.id], oppVsX: logX.totals[opponentId],
        scoreY: logY.totals[botY.id], oppVsY: logY.totals[opponentId],
        resultX: logX.winnerBotId === botX.id ? 'W' : logX.winnerBotId ? 'L' : 'D',
        resultY: logY.winnerBotId === botY.id ? 'W' : logY.winnerBotId ? 'L' : 'D',
        hashX: logX.logHash, hashY: logY.logHash,
      });
      for (let p = 0; p < 2; p++) {
        for (let r = 0; r < logX.playings[p].rounds.length; r++) {
          const rx = logX.playings[p].rounds[r];
          const ry = logY.playings[p].rounds[r];
          // The compared bot sits in seat 1 in playing 1, seat 2 in playing 2.
          const bidX = p === 0 ? rx.bidSeat1 : rx.bidSeat2;
          const bidY = p === 0 ? ry.bidSeat1 : ry.bidSeat2;
          const wonX = rx.winnerBotId === botX.id;
          const wonY = ry.winnerBotId === botY.id;
          if (bidX !== bidY || wonX !== wonY || rx.winnerBotId !== ry.winnerBotId) {
            changedOrders.push({
              opponent: opponent.name, seed, playing: p + 1, order: rx.order,
              size: rx.size, ceiling: rx.ceiling,
              bidX, bidY,
              outcomeX: wonX ? 'won +' + rx.profit + '¢' : rx.winnerBotId ? 'lost' : 'nobody',
              outcomeY: wonY ? 'won +' + ry.profit + '¢' : ry.winnerBotId ? 'lost' : 'nobody',
            });
          }
        }
      }
    }
  }
  const sum = (key) => matchups.reduce((acc, m) => acc + m[key], 0);
  return {
    botX, botY, matchups, changedOrders,
    totalX: sum('scoreX'), totalY: sum('scoreY'),
    winsX: matchups.filter((m) => m.resultX === 'W').length,
    winsY: matchups.filter((m) => m.resultY === 'W').length,
    allVersions: BOT_VERSIONS,
  };
}
