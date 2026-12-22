// duel-log-export-import.js — export a complete duel log as JSON, import it
// back, and verify it. An imported log is re-run through the engine from its
// seed and bot ids; the import only succeeds when the re-run reproduces the
// identical log hash, which is what makes every duel replayable and
// tamper-evident.
import { runDuel, duelLogHash, ORDERS_PER_DUEL } from './duel-engine.js';
import { findBot } from './reference-bots.js';

// Serialize a duel log (from runDuel) to pretty JSON for download / sharing.
export function exportDuelLogJSON(log) {
  return JSON.stringify(log, null, 2);
}

// Parse + validate + verify an exported duel log.
// Returns { ok, log, error } — never throws on bad input.
export function importDuelLogJSON(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, log: null, error: 'Not valid JSON: ' + err.message };
  }
  if (!parsed || parsed.format !== 'botarena-duel-log/v1') {
    return { ok: false, log: null, error: 'Missing format "botarena-duel-log/v1".' };
  }
  if (typeof parsed.seed !== 'string' || !parsed.botA || !parsed.botB) {
    return { ok: false, log: null, error: 'Log needs seed, botA and botB.' };
  }
  if (!Array.isArray(parsed.orders) || parsed.orders.length !== ORDERS_PER_DUEL) {
    return { ok: false, log: null, error: 'Log must carry exactly ' + ORDERS_PER_DUEL + ' orders.' };
  }
  if (!Array.isArray(parsed.playings) || parsed.playings.length !== 2) {
    return { ok: false, log: null, error: 'Log must carry both playings (seats swapped).' };
  }
  // Determinism check: re-run the duel from seed + bots and compare hashes.
  const rerun = runDuel(parsed.seed, findBot(parsed.botA), findBot(parsed.botB));
  const claimedHash = parsed.logHash || duelLogHash(parsed);
  if (rerun.logHash !== claimedHash) {
    return {
      ok: false,
      log: null,
      error: 'Hash mismatch: log claims ' + claimedHash +
        ' but re-running seed "' + parsed.seed + '" gives ' + rerun.logHash + '.',
    };
  }
  return { ok: true, log: rerun, error: null };
}

// Trigger a browser download of the duel log JSON (developer page).
export function downloadDuelLogJSON(log) {
  const blob = new Blob([exportDuelLogJSON(log)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'botarena-duel-' + log.seed + '-' + log.logHash + '.json';
  link.click();
  URL.revokeObjectURL(url);
}
