// arena-ui.js — the five BotArena screens, all driven by the real engine:
//   1. Arena live duel (pick bots + seed, play / pause / step order by order)
//   2. Replay (open a finished duel from its seed, step with win reasons,
//      seed + duel-log hash shown large)
//   3. Leaderboard (round-robin league of all reference bots)
//   4. Version comparison (version X vs Y, same opponents, same seeds,
//      every order whose outcome changed)
//   5. Developer page (bot interface + duel-log JSON export / import)
import { runDuel, START_CAPACITY, ORDERS_PER_DUEL } from './duel-engine.js';
import { REFERENCE_BOTS, BOT_VERSIONS, findBot, botDisplayName } from './reference-bots.js';
import { runRoundRobinLeague, compareBotVersions, LEAGUE_SEEDS, COMPARE_SEEDS } from './league-and-compare.js';
import { exportDuelLogJSON, importDuelLogJSON, downloadDuelLogJSON } from './duel-log-export-import.js';

const screenEl = document.getElementById('screen');
const params = new URLSearchParams(location.search);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bidText = (bid) => (bid === null || bid === undefined ? 'PASS' : bid + '¢');

// ------------------------------------------------------------------ state
const state = {
  screen: params.get('screen') || 'arena',
  arena: {
    botAId: params.get('a') || 'taktik-v1',
    botBId: params.get('b') || 'sprint-v1',
    seed: params.get('seed') || 'arena-7',
    cursor: params.has('step') ? Number(params.get('step')) : 0,
    playing: false,
    timer: null,
    log: null,
  },
  replay: {
    botAId: params.get('a') || 'marge-v1',
    botBId: params.get('b') || 'zufall-fix-v1',
    seed: params.get('seed') || 'replay-42',
    cursor: params.has('step') ? Number(params.get('step')) : 17,
    log: null,
    importedNote: '',
  },
  compare: {
    xId: params.get('x') || 'taktik-v1',
    yId: params.get('y') || 'taktik-v2',
  },
};
function arenaLog() {
  const s = state.arena;
  s.log = runDuel(s.seed, findBot(s.botAId), findBot(s.botBId));
  return s.log;
}
function replayLog() {
  const s = state.replay;
  if (!s.log) s.log = runDuel(s.seed, findBot(s.botAId), findBot(s.botBId));
  return s.log;
}

// Flatten both playings into one 60-step timeline for stepping.
function timeline(log) {
  const steps = [];
  for (const playing of log.playings) {
    for (const round of playing.rounds) steps.push({ playing, round });
  }
  return steps;
}
function botOptions(selectedId, versions = false) {
  return (versions ? BOT_VERSIONS : REFERENCE_BOTS)
    .map((bot) => `<option value="${bot.id}" ${bot.id === selectedId ? 'selected' : ''}>${esc(botDisplayName(bot))} — ${esc(bot.tagline.split(' — ')[0])}</option>`)
    .join('');
}

// ------------------------------------------------------------- duel stage
// Renders the versus stage at a cursor position (0 = before order 1,
// 60 = duel finished). Used by both the Arena and the Replay screens.
function stageHtml(log, cursor) {
  const steps = timeline(log);
  const botA = findBot(log.botA);
  const botB = findBot(log.botB);
  const done = cursor >= steps.length;
  const current = done ? steps[steps.length - 1] : steps[Math.max(0, cursor - 1)];
  const playing = current.playing;
  const round = current.round;
  const seat1Bot = findBot(playing.seat1BotId);
  const seat2Bot = findBot(playing.seat2BotId);
  const started = cursor > 0;
  const cap = started ? round.capacityAfter : [START_CAPACITY, START_CAPACITY];
  const score = started ? round.scoreAfter : [0, 0];
  // Running duel totals up to the cursor.
  let totalA = 0; let totalB = 0;
  for (let i = 0; i < Math.min(cursor, steps.length); i++) {
    const r = steps[i].round;
    if (r.winnerBotId === log.botA) totalA += r.profit;
    if (r.winnerBotId === log.botB) totalB += r.profit;
  }
  const winnerName = round.winnerSeat === 1 ? seat1Bot.name : round.winnerSeat === 2 ? seat2Bot.name : null;
  const verdict = !started
    ? 'Sealed bids ready — press play or step to reveal order 1.'
    : done
      ? (log.winnerBotId
          ? `🏆 ${esc(findBot(log.winnerBotId).name)} wins the duel ${log.totals[log.botA]}¢ : ${log.totals[log.botB]}¢`
          : `🤝 Draw — ${log.totals[log.botA]}¢ : ${log.totals[log.botB]}¢`)
      : winnerName
        ? `${esc(winnerName)} takes order ${round.order} for ${round.winnerSeat === 1 ? round.bidSeat1 : round.bidSeat2}¢ (+${round.profit}¢ profit)`
        : `Order ${round.order} goes to nobody`;
  const why = started ? round.reason : 'lowest valid bid wins · seat 1 wins ties';

  const botCard = (side) => {
    const bot = side === 1 ? seat1Bot : seat2Bot;
    const bid = side === 1 ? round.bidSeat1 : round.bidSeat2;
    const verdictText = side === 1 ? round.bidSeat1Verdict : round.bidSeat2Verdict;
    const won = started && round.winnerSeat === side;
    const total = bot.id === log.botA ? totalA : totalB;
    return `<div class="bot-card ${side === 1 ? 'left' : 'right'} ${won ? 'winner-glow' : ''}">
      <div class="seat-tag">Seat ${side}${side === 1 ? ' · tie priority' : ''} · ${bot.id === log.botA ? 'Bot A' : 'Bot B'}</div>
      <div class="bot-name">${esc(bot.name)} <span style="font-size:18px">v${bot.version}</span></div>
      <div class="bot-tag">${esc(bot.tagline)}</div>
      <div class="bid-chip ${won ? 'won' : started ? 'lost' : ''}">
        <div class="bid-label">SEALED BID · ORDER ${round.order}</div>
        <div class="bid-value">${started ? bidText(bid) : '•••'}</div>
        <div class="bid-verdict">${started ? esc(verdictText) + (won ? ' · WINS +' + round.profit + '¢' : '') : 'hidden until reveal'}</div>
      </div>
      <div class="meter-row"><span>Capacity left</span><b>${cap[side - 1]} / ${START_CAPACITY} units</b></div>
      <div class="meter"><div style="width:${(cap[side - 1] / START_CAPACITY) * 100}%"></div></div>
      <div class="meter-row"><span>Score this playing</span><span class="big-score">${score[side - 1]}¢</span></div>
      <div class="meter-row"><span>Duel total so far</span><b>${total}¢</b></div>
    </div>`;
  };

  const dots = (playingNumber) => steps
    .filter((s) => s.playing.playing === playingNumber)
    .map((s, i) => {
      const idx = (playingNumber - 1) * ORDERS_PER_DUEL + i;
      const revealed = idx < cursor;
      const cls = !revealed ? '' : s.round.winnerSeat === 1 ? 'seat1' : s.round.winnerSeat === 2 ? 'seat2' : 'nobody';
      const cur = idx === cursor - 1 ? ' current' : '';
      const label = !revealed ? s.round.order : s.round.winnerSeat === 0 ? '∅' : s.round.winnerSeat === 1 ? '①' : '②';
      return `<div class="dot ${cls}${cur}" title="Order ${s.round.order}: ${s.round.size} units, ceiling ${s.round.ceiling}¢">${label}</div>`;
    }).join('');

  return `
  <div class="stage">
    ${botCard(1)}
    <div class="order-card">
      <div class="playing-label">Playing ${playing.playing} of 2 · seats ${playing.playing === 1 ? 'A vs B' : 'swapped: B vs A'}</div>
      <div class="order-title">Order ${round.order} / ${ORDERS_PER_DUEL}</div>
      <div class="crates">${'📦'.repeat(round.size)}</div>
      <div class="order-facts">
        <div class="fact"><div class="k">Size</div><div class="v">${round.size} units</div></div>
        <div class="fact"><div class="k">Ceiling</div><div class="v">${round.ceiling}¢</div></div>
        <div class="fact"><div class="k">Cost 3¢/u</div><div class="v">${round.cost}¢</div></div>
      </div>
      <div class="verdict">${verdict}<span class="why">${esc(why)}</span></div>
      <div class="dim" style="font-size:13px">Valid bid: ${round.cost}¢ &lt; bid ≤ ${round.ceiling}¢ · lowest wins · seat 1 wins ties</div>
    </div>
    ${botCard(2)}
  </div>
  <div class="seed-strip">
    <span><span class="k">SEED&nbsp;</span><span class="v">${esc(log.seed)}</span></span>
    <span><span class="k">DUEL LOG HASH&nbsp;</span><span class="v">#${log.logHash}</span></span>
    <span><span class="k">DUEL&nbsp;</span><span class="v">${esc(botA.name)} ${totalA}¢ : ${totalB}¢ ${esc(botB.name)}</span></span>
    <span><span class="k">STEP&nbsp;</span><span class="v">${Math.min(cursor, 60)} / 60 orders</span></span>
  </div>
  <div class="track-label">Playing 1 — ${esc(findBot(log.playings[0].seat1BotId).name)} (seat 1) vs ${esc(findBot(log.playings[0].seat2BotId).name)} (seat 2)</div>
  <div class="progress-track">${dots(1)}</div>
  <div class="track-label">Playing 2 — seats swapped, capacity reset to ${START_CAPACITY}</div>
  <div class="progress-track">${dots(2)}</div>`;
}

function roundsTableHtml(log, cursor) {
  const steps = timeline(log);
  const rows = steps.slice(0, Math.max(cursor, 0)).map((s, i) => {
    const r = s.round;
    const winner = r.winnerBotId ? findBot(r.winnerBotId).name : '— nobody —';
    const cls = r.winnerSeat === 1 ? 'win-a' : r.winnerSeat === 2 ? 'win-b' : 'dim';
    return `<tr class="${i === cursor - 1 ? 'current-row' : ''}">
      <td>P${s.playing.playing} · #${r.order}</td><td class="num">${r.size}u</td>
      <td class="num">${r.ceiling}¢</td><td class="num">${r.cost}¢</td>
      <td class="num">${bidText(r.bidSeat1)}</td><td class="num">${bidText(r.bidSeat2)}</td>
      <td class="${cls}">${esc(winner)}${r.profit ? ' +' + r.profit + '¢' : ''}</td>
      <td class="dim">${esc(r.reason)}</td>
      <td class="num">${r.capacityAfter[0]} / ${r.capacityAfter[1]}</td>
      <td class="num">${r.scoreAfter[0]}¢ : ${r.scoreAfter[1]}¢</td></tr>`;
  }).join('');
  return `<div class="scrollbox"><table>
    <thead><tr><th>Order</th><th class="num">Size</th><th class="num">Ceiling</th><th class="num">Cost</th>
    <th class="num">Bid seat 1</th><th class="num">Bid seat 2</th><th>Winner</th><th>Reason</th>
    <th class="num">Capacity left</th><th class="num">Playing score</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="10" class="dim">No orders revealed yet.</td></tr>'}</tbody></table></div>`;
}

// ------------------------------------------------------------ 1. Arena
function renderArena() {
  const s = state.arena;
  const log = arenaLog();
  s.cursor = Math.max(0, Math.min(60, s.cursor));
  screenEl.innerHTML = `
    <h2 class="screen-title">⚔ Arena — live duel</h2>
    <p class="screen-sub">Pick two bots and a seed. The 30 orders are generated from the seed and
    played twice with seats swapped; step through every sealed bid as it is revealed.</p>
    <div class="controls">
      <label>Bot A<select id="arena-a">${botOptions(s.botAId)}</select></label>
      <label>Bot B<select id="arena-b">${botOptions(s.botBId)}</select></label>
      <label>Seed<input type="text" id="arena-seed" value="${esc(s.seed)}" size="14"></label>
      <button class="action" id="arena-new">▶ New duel</button>
      <button class="ghost" id="arena-back">⏮ Back</button>
      <button class="ghost" id="arena-step">Step ⏭</button>
      <button class="ghost" id="arena-play">${s.playing ? '⏸ Pause' : '▶ Play'}</button>
      <button class="ghost" id="arena-finish">Finish ⏩</button>
    </div>
    ${stageHtml(log, s.cursor)}
    <div class="panel" style="margin-top:14px"><b>Order-by-order log</b>${roundsTableHtml(log, s.cursor)}</div>`;
  const restart = () => {
    s.botAId = document.getElementById('arena-a').value;
    s.botBId = document.getElementById('arena-b').value;
    s.seed = document.getElementById('arena-seed').value || 'arena-7';
    s.cursor = 0; stopArenaTimer(); renderArena();
  };
  document.getElementById('arena-new').onclick = restart;
  document.getElementById('arena-a').onchange = restart;
  document.getElementById('arena-b').onchange = restart;
  document.getElementById('arena-back').onclick = () => { s.cursor = Math.max(0, s.cursor - 1); renderArena(); };
  document.getElementById('arena-step').onclick = () => { s.cursor = Math.min(60, s.cursor + 1); renderArena(); };
  document.getElementById('arena-finish').onclick = () => { s.cursor = 60; stopArenaTimer(); renderArena(); };
  document.getElementById('arena-play').onclick = () => {
    if (s.playing) { stopArenaTimer(); renderArena(); return; }
    if (s.cursor >= 60) s.cursor = 0;
    s.playing = true;
    s.timer = setInterval(() => {
      s.cursor += 1;
      if (s.cursor >= 60) stopArenaTimer();
      if (state.screen === 'arena') renderArena();
    }, 650);
    renderArena();
  };
}
function stopArenaTimer() {
  const s = state.arena;
  if (s.timer) clearInterval(s.timer);
  s.timer = null; s.playing = false;
}

// ------------------------------------------------------------ 2. Replay
function renderReplay() {
  const s = state.replay;
  const log = replayLog();
  s.cursor = Math.max(0, Math.min(60, s.cursor));
  const steps = timeline(log);
  const current = steps[Math.max(0, s.cursor - 1)];
  screenEl.innerHTML = `
    <h2 class="screen-title">⏪ Replay — deterministic duel playback</h2>
    <p class="screen-sub">Open any finished duel from its seed and step through it order by order.
    The engine re-runs the duel from seed + bots; the log hash proves the replay is bit-identical
    to the original duel. ${esc(s.importedNote)}</p>
    <div class="hash-hero">
      <div><div class="k">Seed</div><div class="big">${esc(log.seed)}</div></div>
      <div><div class="k">Duel log hash</div><div class="big teal">#${log.logHash}</div></div>
      <div><div class="k">Final score</div><div class="big" style="font-size:34px">${esc(findBot(log.botA).name)} ${log.totals[log.botA]}¢ : ${log.totals[log.botB]}¢ ${esc(findBot(log.botB).name)}</div>
      <div class="dim">${log.winnerBotId ? '🏆 ' + esc(findBot(log.winnerBotId).name) + ' wins the duel' : '🤝 Draw'}</div></div>
    </div>
    <div class="controls">
      <label>Bot A<select id="replay-a">${botOptions(s.botAId)}</select></label>
      <label>Bot B<select id="replay-b">${botOptions(s.botBId)}</select></label>
      <label>Seed<input type="text" id="replay-seed" value="${esc(s.seed)}" size="14"></label>
      <button class="action" id="replay-open">Open replay</button>
      <button class="ghost" id="replay-start">⏮ Start</button>
      <button class="ghost" id="replay-back">◀ Prev order</button>
      <button class="ghost" id="replay-next">Next order ▶</button>
      <button class="ghost" id="replay-end">End ⏭</button>
      <span class="dim">Step ${s.cursor} / 60${s.cursor ? ` — playing ${current.playing.playing}, order ${current.round.order}: ${esc(current.round.reason)}` : ''}</span>
    </div>
    ${stageHtml(log, s.cursor)}
    <div class="panel" style="margin-top:14px"><b>Replay log — every order with its win/loss reason</b>${roundsTableHtml(log, s.cursor)}</div>`;
  const reopen = () => {
    s.botAId = document.getElementById('replay-a').value;
    s.botBId = document.getElementById('replay-b').value;
    s.seed = document.getElementById('replay-seed').value || 'replay-42';
    s.log = null; s.importedNote = ''; s.cursor = 0; renderReplay();
  };
  document.getElementById('replay-open').onclick = reopen;
  document.getElementById('replay-start').onclick = () => { s.cursor = 0; renderReplay(); };
  document.getElementById('replay-back').onclick = () => { s.cursor = Math.max(0, s.cursor - 1); renderReplay(); };
  document.getElementById('replay-next').onclick = () => { s.cursor = Math.min(60, s.cursor + 1); renderReplay(); };
  document.getElementById('replay-end').onclick = () => { s.cursor = 60; renderReplay(); };
}

// -------------------------------------------------------- 3. Leaderboard
function renderLeaderboard() {
  const { standings, fixtures } = runRoundRobinLeague();
  const rows = standings.map((row, i) => `<tr>
    <td><span class="rank-badge ${i === 0 ? 'first' : ''}">${i + 1}</span></td>
    <td><b>${esc(row.bot.name)}</b> v${row.bot.version}<div class="dim" style="font-size:12.5px">${esc(row.bot.tagline)}</div></td>
    <td class="num">${row.played}</td><td class="num good">${row.wins}</td>
    <td class="num">${row.draws}</td><td class="num bad">${row.losses}</td>
    <td class="num"><b>${row.leaguePoints}</b></td>
    <td class="num">${row.averageScore.toFixed(1)}¢</td>
    <td class="num">${row.scoreFor}¢ : ${row.scoreAgainst}¢</td>
    <td class="num">${row.scoreDiff >= 0 ? '+' : ''}${row.scoreDiff}¢</td></tr>`).join('');
  const fixtureRows = fixtures.map((f) => `<tr>
    <td class="dim">${esc(f.seed)}</td>
    <td>${esc(findBot(f.botA).name)} vs ${esc(findBot(f.botB).name)}</td>
    <td class="num">${f.log.totals[f.botA]}¢ : ${f.log.totals[f.botB]}¢</td>
    <td>${f.log.winnerBotId ? '🏆 ' + esc(findBot(f.log.winnerBotId).name) : '🤝 draw'}</td>
    <td class="dim">#${f.log.logHash}</td></tr>`).join('');
  screenEl.innerHTML = `
    <h2 class="screen-title">🏆 Leaderboard — round-robin league</h2>
    <p class="screen-sub">All ${REFERENCE_BOTS.length} reference bots, every pairing, ${LEAGUE_SEEDS.length} seeds
    (${fixtures.length} duels). Each duel already plays the sequence twice with seats swapped, so every
    pairing is seat-fair. League points: <b>win 3 · draw 1 · loss 0</b>. Computed live by the duel engine.</p>
    <div class="panel"><table>
      <thead><tr><th>#</th><th>Bot</th><th class="num">Played</th><th class="num">W</th><th class="num">D</th>
      <th class="num">L</th><th class="num">League pts</th><th class="num">Avg score</th>
      <th class="num">Score for : against</th><th class="num">Diff</th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    <div class="panel" style="margin-top:14px"><b>All ${fixtures.length} fixtures</b>
      <div class="scrollbox"><table>
      <thead><tr><th>Seed</th><th>Pairing</th><th class="num">Score</th><th>Result</th><th>Log hash</th></tr></thead>
      <tbody>${fixtureRows}</tbody></table></div></div>`;
}

// ------------------------------------------------- 4. Version comparison
function renderCompare() {
  const s = state.compare;
  const cmp = compareBotVersions(s.xId, s.yId);
  const delta = cmp.totalY - cmp.totalX;
  const matchupRows = cmp.matchups.map((m) => `<tr>
    <td><b>${esc(m.opponent.name)}</b> v${m.opponent.version}</td><td class="dim">${esc(m.seed)}</td>
    <td class="num">${m.scoreX}¢ : ${m.oppVsX}¢</td><td class="${m.resultX === 'W' ? 'good' : m.resultX === 'L' ? 'bad' : ''}">${m.resultX}</td>
    <td class="num">${m.scoreY}¢ : ${m.oppVsY}¢</td><td class="${m.resultY === 'W' ? 'good' : m.resultY === 'L' ? 'bad' : ''}">${m.resultY}</td>
    <td class="num ${m.scoreY - m.scoreX > 0 ? 'good' : m.scoreY - m.scoreX < 0 ? 'bad' : 'dim'}">${m.scoreY - m.scoreX >= 0 ? '+' : ''}${m.scoreY - m.scoreX}¢</td>
    <td class="dim">#${m.hashX} → #${m.hashY}</td></tr>`).join('');
  const changedRows = cmp.changedOrders.slice(0, 40).map((c) => `<tr>
    <td>${esc(c.opponent)}</td><td class="dim">${esc(c.seed)}</td>
    <td>P${c.playing} · #${c.order}</td><td class="num">${c.size}u / ${c.ceiling}¢</td>
    <td class="num">${bidText(c.bidX)} → ${bidText(c.bidY)}</td>
    <td>${esc(c.outcomeX)} → <b>${esc(c.outcomeY)}</b></td></tr>`).join('');
  screenEl.innerHTML = `
    <h2 class="screen-title">🔀 Version comparison</h2>
    <p class="screen-sub">Version X and version Y face the <b>same three opponents</b> on the
    <b>same seeds</b> (${COMPARE_SEEDS.join(', ')}), so every difference is the version change —
    nothing else. Orders whose bid or outcome changed are listed below.</p>
    <div class="controls">
      <label>Version X<select id="compare-x">${botOptions(s.xId, true)}</select></label>
      <label>Version Y<select id="compare-y">${botOptions(s.yId, true)}</select></label>
      <button class="action" id="compare-run">Run comparison</button>
    </div>
    <div class="summary-cards">
      <div class="summary-card"><div class="k">${esc(botDisplayName(cmp.botX))} total</div>
        <div class="v" style="color:var(--amber)">${cmp.totalX}¢</div><div class="dim">${cmp.winsX} duel wins / ${cmp.matchups.length}</div></div>
      <div class="summary-card"><div class="k">Difference Y − X</div>
        <div class="v ${delta > 0 ? 'good' : delta < 0 ? 'bad' : ''}">${delta >= 0 ? '+' : ''}${delta}¢</div>
        <div class="dim">${cmp.changedOrders.length} orders changed</div></div>
      <div class="summary-card"><div class="k">${esc(botDisplayName(cmp.botY))} total</div>
        <div class="v" style="color:var(--teal)">${cmp.totalY}¢</div><div class="dim">${cmp.winsY} duel wins / ${cmp.matchups.length}</div></div>
    </div>
    <div class="panel"><b>Matchups — identical opponents, identical seeds</b><table>
      <thead><tr><th>Opponent</th><th>Seed</th><th class="num">X score</th><th>X</th>
      <th class="num">Y score</th><th>Y</th><th class="num">Δ score</th><th>Log hash X → Y</th></tr></thead>
      <tbody>${matchupRows}</tbody></table></div>
    <div class="panel" style="margin-top:14px"><b>Orders whose outcome changed (${cmp.changedOrders.length})</b>
      <div class="scrollbox"><table>
      <thead><tr><th>Opponent</th><th>Seed</th><th>Order</th><th class="num">Size / ceiling</th>
      <th class="num">Bid X → Y</th><th>Outcome X → Y</th></tr></thead>
      <tbody>${changedRows || '<tr><td colspan="6" class="dim">No order changed — versions behave identically here.</td></tr>'}</tbody>
      </table></div></div>`;
  const rerun = () => {
    s.xId = document.getElementById('compare-x').value;
    s.yId = document.getElementById('compare-y').value;
    renderCompare();
  };
  document.getElementById('compare-run').onclick = rerun;
  document.getElementById('compare-x').onchange = rerun;
  document.getElementById('compare-y').onchange = rerun;
}

// --------------------------------------------------------- 5. Developer
function renderDeveloper() {
  const log = arenaLog();
  const botRows = BOT_VERSIONS.map((bot) => `<tr><td><b>${esc(botDisplayName(bot))}</b></td>
    <td class="dim">${bot.id}</td><td>${esc(bot.tagline)}</td></tr>`).join('');
  screenEl.innerHTML = `
    <h2 class="screen-title">&lt;/&gt; Developer page</h2>
    <p class="screen-sub">Write a bot as one JS function, drop it into
    <code>game/src/reference-bots.js</code>, and it fights in every screen.
    Export any duel as JSON and re-import it anywhere — import re-runs the
    seed and verifies the log hash before accepting.</p>
    <div class="grid2">
      <div class="panel"><b>Bot interface</b>
<pre class="code">// A bot = { id, name, version, tagline, decideBid(view) }
// decideBid returns an integer bid in cents, or null to pass.
// The bid only counts when cost &lt; bid &lt;= ceiling and the
// bot has at least order.size capacity left.
export function createMyBot() {
  return {
    id: 'my-bot-v1', name: 'MyBot', version: 1,
    tagline: 'Bids halfway to the ceiling.',
    decideBid(view) {
      // view.order { size, ceiling } · view.cost = 3 * size
      // view.myCapacity · view.myScore · view.seat (1 wins ties)
      // view.orderIndex 1..30 · view.ordersLeft · view.playing
      // view.seed · view.random() deterministic in [0,1)
      if (view.myCapacity &lt; view.order.size) return null;
      if (view.order.ceiling &lt;= view.cost) return null;
      const margin = view.order.ceiling - view.cost;
      return view.cost + Math.max(1, Math.round(margin / 2));
    },
  };
}
// Then add createMyBot() to REFERENCE_BOTS in
// game/src/reference-bots.js — arena, replay, leaderboard
// and comparison pick it up automatically.</pre>
      <table><thead><tr><th>Built-in bot</th><th>Id</th><th>Strategy</th></tr></thead>
      <tbody>${botRows}</tbody></table></div>
      <div class="panel"><b>Duel log export / import (JSON)</b>
        <p class="dim" style="margin:8px 0">Current arena duel: seed <b>${esc(log.seed)}</b>,
        ${esc(findBot(log.botA).name)} vs ${esc(findBot(log.botB).name)}, hash <b>#${log.logHash}</b>.</p>
        <div class="controls">
          <button class="action" id="dev-export">⬇ Export duel log JSON</button>
          <button class="ghost" id="dev-copy">Copy to box</button>
          <button class="ghost" id="dev-import">⬆ Import + verify</button>
        </div>
        <textarea class="logbox" id="dev-logbox" placeholder="Paste an exported botarena-duel-log/v1 JSON here, then Import + verify."></textarea>
        <p id="dev-status" style="margin-top:10px"></p>
        <p class="dim" style="margin-top:10px;line-height:1.55">Import validates the format, re-runs the duel
        from its seed and bot ids through the engine, and only accepts the log when the
        recomputed hash matches — so an imported replay is guaranteed identical to the
        original duel. A verified import opens directly in the Replay screen.</p>
      </div>
    </div>`;
  const box = document.getElementById('dev-logbox');
  const status = document.getElementById('dev-status');
  document.getElementById('dev-export').onclick = () => downloadDuelLogJSON(log);
  document.getElementById('dev-copy').onclick = () => { box.value = exportDuelLogJSON(log); status.textContent = 'Exported JSON placed in the box — now try Import + verify.'; };
  document.getElementById('dev-import').onclick = () => {
    const result = importDuelLogJSON(box.value);
    if (!result.ok) {
      status.innerHTML = '<span class="bad">✗ Import rejected:</span> ' + esc(result.error);
      return;
    }
    state.replay.log = result.log;
    state.replay.seed = result.log.seed;
    state.replay.botAId = result.log.botA;
    state.replay.botBId = result.log.botB;
    state.replay.cursor = 60;
    state.replay.importedNote = 'Imported log verified: hash #' + result.log.logHash + ' reproduced from seed.';
    showScreen('replay');
  };
}

// --------------------------------------------------------------- routing
const RENDERERS = {
  arena: renderArena,
  replay: renderReplay,
  leaderboard: renderLeaderboard,
  compare: renderCompare,
  developer: renderDeveloper,
};
function showScreen(name) {
  if (name !== 'arena') stopArenaTimer();
  state.screen = RENDERERS[name] ? name : 'arena';
  document.querySelectorAll('#tabs button').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.screen === state.screen);
  });
  RENDERERS[state.screen]();
  window.scrollTo(0, 0);
}
document.querySelectorAll('#tabs button').forEach((btn) => {
  btn.onclick = () => showScreen(btn.dataset.screen);
});
showScreen(state.screen);
if (state.screen === 'arena' && !params.has('step')) {
  document.getElementById('arena-play').click();
}
