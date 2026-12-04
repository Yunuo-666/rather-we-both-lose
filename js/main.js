const game = document.getElementById('game');
const byId = (id) => document.getElementById(id);
const endowment = 20;
const members = formalNames;
const format = (value) => Number(value.toFixed(1)).toString();
const pause = (ms) => new Promise(resolve => setTimeout(resolve, ms));
let playing = false;
let gameInitialized = false;

const tutorialKey = 'doubleLoss.tutorialCompleted.v1';
const tutorialResultKey = 'doubleLoss.tutorialResult.v1';
let tutorialCompleted = false;
try {
  tutorialCompleted = localStorage.getItem(tutorialKey) === '1';
} catch {
  // Storage can be unavailable for local files or private browsing.
}

let session = null;
const roundLabel = () => session.baseline && session.rounds.length + 1 === roundLimit
  ? msg('stageBLast', roundLimit, roundLimit)
  : msg('roundLabel', msg(session.baseline ? 'penaltyStage' : 'noStage'), session.rounds.length + 1, roundLimit);

function calculateRound(contributions) {

  const total = contributions.reduce((sum, amount) => sum + amount, 0);
  const pool = total * 1.6;
  const share = pool / members.length;
  const balances = contributions.map(amount => endowment - amount + share);
  return { contributions, total, pool, share, balances };
}

function showScreen(id) {
  byId('reset-notice').hidden = true;
  const next = byId(id);
  for (const screen of game.children) screen.hidden = screen !== next;
  next.querySelector('h1, h2').focus();
}

function updateChoice() {
  const amount = byId('amount').valueAsNumber;
  byId('offered').textContent = amount;
  byId('remaining').textContent = endowment - amount;
}

function showLedger(id, amounts, label) {
  const names = session ? formalNames : members;
  const cards = names.map((name, index) => {
    const card = document.createElement('div');
    if (index === playerIndex) card.className = 'mine';
    const caption = document.createElement('small');
    caption.replaceChildren(localText(msg('caption', name, label)));
    const value = document.createElement('strong');
    value.replaceChildren(localText(msg('amount', format(amounts[index]))));
    card.append(caption, value);
    return card;
  });
  byId(id).replaceChildren(...cards);
}

function showResult(round) {
  const amount = round.contributions[playerIndex];
  byId('summary').replaceChildren(localText(msg('summary', round.total, format(round.pool), format(round.share))));
  showLedger('balances', round.balances, msg('finalAmount'));
  byId('feedback').replaceChildren(localText(msg('feedback', endowment - amount, format(round.balances[playerIndex] - endowment))));
  byId('retry').hidden = Boolean(session);
  byId('enter-formal').hidden = Boolean(session);
  byId('advance').hidden = !session;
  byId('result-mode').replaceChildren(localText(session ? roundLabel() : msg('practiceResult')));
  const teaching = !session;
  byId('result').classList.toggle('teaching-result', teaching);
  for (const id of ['lesson-balance', 'lesson-flow', 'lesson-equation']) byId(id).hidden = !teaching;
  for (const id of ['summary', 'feedback']) byId(id).hidden = teaching;
  byId('result').querySelector('.lineup').hidden = teaching;
  byId('balances').classList.toggle('core-lineup', teaching);
  if (teaching) renderLessonLedger(round);
  if (session) {
    const previous = session.rounds.at(-2) ?? null;
    round.balances.forEach((_, i) => {
      const input = document.createElement('small');
      input.replaceChildren(localText(historyLabel(round, i, previous)));
      byId('balances').children[i].append(input);
    });
    const decreased = previous && round.contributions.some((v, i) => v < previous.contributions[i]);
    byId('feedback').replaceChildren(localText(decreased ? msg('less')
      : round.contributions.includes(endowment) ? msg('allIn')
      : msg('equal')));
    byId('result-mode').replaceChildren(localText(msg('roundLabel', msg('noStage'), session.rounds.length, roundLimit)));
    byId('advance').replaceChildren(localText(session.rounds.length === roundLimit ? msg('stats') : msg('next')));
  }
  byId('lesson-done').hidden = Boolean(session);
  showScreen('result');
  if (teaching && !tutorialCompleted) {
    tutorialCompleted = true;
    try {
      localStorage.setItem(tutorialKey, '1');
    } catch {
      // Keep the unlock for this visit when persistent storage is unavailable.
    }
  }
  if (teaching) {
    syncHomeStart();
    if (!storageFailed && savedState) {
      try { sessionStorage.setItem(tutorialResultKey, JSON.stringify({ amount, generation: savedState.generation })); }
      catch { /* The completion flag still permits starting from the home page. */ }
    }
  }
}

function historyLabel(round, id, previous = session.rounds.at(-1)) {
  const current = round.contributions[id];
  const last = previous?.contributions?.[id];
  if (!Number.isFinite(last)) return msg('firstInput', msg(previous ? 'missing' : 'initial'), current);
  const delta = current - last;
  return msg('history', last, current, delta ? msg(delta > 0 ? 'up' : 'down', Math.abs(delta)) : msg('same'));
}

async function playMachine(amount, committedRound) {
  playing = true;
  const round = committedRound ?? calculateRound([endowment, endowment, endowment, amount]);
  const machine = byId('apparatus');
  const counter = byId('counter');
  const status = byId('status');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  byId('mode').replaceChildren(localText(session ? roundLabel() : msg('practiceSettle')));
  const skip = byId('skip-animation');
  skip.hidden = !tutorialCompleted;
  let skipped = false;
  let release;
  const signal = new Promise(resolve => { release = resolve; });
  skip.onclick = () => { skipped = true; skip.hidden = true; release(); };
  const wait = ms => skipped ? Promise.resolve() : Promise.race([pause(ms), signal]);
  showLedger('contributions', round.contributions, msg('contrib'));
  if (session) round.contributions.forEach((_, i) => {
    const note = document.createElement('small');
    note.replaceChildren(localText(historyLabel(round, i)));
    byId('contributions').children[i].append(note);
  });
  const coins = machine.querySelectorAll('.tracks i');
  coins.forEach((coin, index) => { coin.hidden = round.contributions[index] === 0; });
  showScreen('machine');
  try {
    counter.textContent = '0';
    status.replaceChildren(localText(msg('collect')));
    machine.className = 'collect';
    if (round.total > 0) window.gameAudio.coin('deposit');
    await wait(900);
    counter.textContent = round.total;
    status.replaceChildren(localText(msg('collected', round.total)));
    await wait(750);
    machine.className = 'grow';
    status.replaceChildren(localText(msg('grow')));
    const steps = reduced ? 1 : 12;
    for (let step = 1; step <= steps; step++) {
      await wait(900 / steps);
      counter.textContent = format(round.total + (round.pool - round.total) * step / steps);
    }
    status.replaceChildren(localText(msg('split', format(round.pool))));
    await wait(650);
    coins.forEach(coin => { coin.hidden = round.pool === 0; });
    machine.className = 'distribute';
    if (!skipped && round.pool > 0) window.gameAudio.coin('share');
    await wait(900);
    counter.textContent = '0';
    status.replaceChildren(localText(msg('share', format(round.pool), format(round.share))));
    await wait(850);
    if (committedRound) await renderSavedGame();
    else showResult(round);
  } finally {
    skip.onclick = null;
    playing = false;
  }
}

function openChoice(amount = 10) {
  if (session) byId('amount').value = amount;
  byId('restart-round').hidden = !session || session.rounds.length === 0;
  byId('choice-mode').replaceChildren(localText(session ? roundLabel() : msg('practiceRound')));
  byId('instructions').replaceChildren(localText(session
    ? msg('formalHint')
    : msg('tutorialHint')));
  updateChoice();
  showScreen('choice');
}

const decodeB = row => settlePunishments(calculateRound(row.contributions), row.points);
const gameDraws = new Map();
let drawRevision;

function drawForSave(key, draw) {
  if (drawRevision !== savedState.revision) {
    gameDraws.clear();
    drawRevision = savedState.revision;
  }
  if (!gameDraws.has(key)) gameDraws.set(key, draw());
  return gameDraws.get(key);
}

function makeRound(run) {
  const before = run.aRounds.map(calculateRound);
  const isB = run.stage === 'B';
  const previous = isB ? run.bRounds.at(-1) : run.aRounds.at(-1);
  const key = 'inputs:' + run.stage + ':' + run.aRounds.length + ':' + run.bRounds.length;
  run.currentRound = { npcInputs: drawForSave(key, () => lockNpcChoices(
    previous && (isB ? decodeB(previous) : calculateRound(previous)),
    isB ? before.at(-1) : undefined
  )) };
  run.checkpoint = 'choice';
}

async function advanceGame(update) {
  if (await changeGame(update)) await renderSavedGame();
}

async function submitInvestment(amount) {
  if (!validInt(amount, endowment) || savedState?.active?.checkpoint !== 'choice') return;
  const run = savedState.active;
  const round = calculateRound([...run.currentRound.npcInputs, amount]);
  if (!await changeGame(({ active }) => {
    if (active.stage === 'A') {
      active.aRounds.push(round.contributions);
      active.currentRound = null;
      active.checkpoint = 'result';
    } else {
      active.currentRound.playerInput = amount;
      active.currentRound.npcPoints = drawForSave('points:' + amount, () => lockPunishments(round.contributions));
      active.checkpoint = 'allocate';
    }
  })) return;
  await playMachine(amount, round);
}

function storeDraft(value) {
  const run = savedState?.active;
  if (!run || byId(run.checkpoint)?.hidden || !['choice', 'allocate'].includes(run.checkpoint)) return;
  try { sessionStorage.setItem('doubleLoss.draft', JSON.stringify({ runId: run.runId, revision: run.revision, value })); }
  catch { /* Drafts are optional. */ }
}

function readDraft(run) {
  try {
    const draft = JSON.parse(sessionStorage.getItem('doubleLoss.draft'));
    if (draft?.runId === run.runId && draft.revision === run.revision) return draft.value;
  } catch { /* Drafts are optional. */ }
}

async function openActiveOutcome(run, animate = false) {
  if (!await selectReport(run.reportId)) {
    // The active ending checkpoint has its own validated six rounds per stage.
    report = [run.aRounds.map(calculateRound), run.bRounds.map(decodeB)];
    reportId = run.reportId;
  }
  openEnding('closing', animate);
}

async function renderSavedGame() {
  const run = savedState.active;
  if (!run) return;
  const before = run.aRounds.map(calculateRound);
  const current = run.currentRound;
  const draft = readDraft(run);
  session = {
    baseline: run.stage === 'A' ? null : before,
    rounds: run.stage === 'A' ? before : run.bRounds.map(decodeB),
    locked: current?.npcInputs
  };
  if (before.length === roundLimit) baseline = before;
  switch (run.checkpoint) {
    case 'choice': openChoice(validInt(draft, 20) ? draft : 10); break;
    case 'result': showResult(before.at(-1)); break;
    case 'statistics': showStatistics(); break;
    case 'transition': showPenaltyRules(); break;
    case 'allocate':
      openAllocation(calculateRound([...current.npcInputs, current.playerInput]),
        validRow(draft, 4, 10) && draft[3] === 0 ? draft : undefined);
      break;
    case 'reveal':
      renderPenaltyResult(session.rounds.at(-1));
      break;
    case 'ending':
      await openActiveOutcome(run);
      break;
  }
}

function showStatistics() {
  const stats = reportStats(baseline);
  const chart = byId('chart');
  const legend = document.createElement('p');
  legend.replaceChildren(localText(msg('legend')));
  chart.replaceChildren(legend);
  stats.playerInputs.forEach((amount, index) => {
    const average = stats.groupInputs[index];
    const row = document.createElement('div');
    row.className = 'chart-row';
    const bars = document.createElement('div');
    for (const value of [amount, average]) {
      const bar = document.createElement('i');
      bar.style.width = (100 * value / endowment) + '%';
      bars.append(bar);
    }
    row.append(localText(msg('round', index + 1)), bars, amount.toFixed(1) + ' / ' + average.toFixed(1));
    chart.append(row);
  });
  const cards = [playerIndex, 1, 0, 2].map(index => {
    const card = document.createElement('div');
    const name = document.createElement('dt');
    name.replaceChildren(localText(formalNames[index]));
    const value = document.createElement('dd');
    value.replaceChildren(localText(msg('amount', stats.averageInputs[index].toFixed(1))));
    card.append(name, value);
    return card;
  });
  byId('averages').replaceChildren(...cards);
  byId('overall').replaceChildren(localText(msg('overall', stats.overallAverage.toFixed(1))));
  const principal = endowment * baseline.length;
  const wallet = (key, returned, starting, net) => {
    const line = document.createElement('p');
    const change = Number(net.toFixed(1));
    const result = change === 0 ? msg('even') : msg(change > 0 ? 'gain' : 'lossNet', format(Math.abs(change)));
    line.append(localText(msg(key, format(returned), starting, result)));
    return line;
  };
  byId('earnings').replaceChildren(
    wallet('playerWallet', stats.playerEarnings, principal, stats.profit[playerIndex]),
    wallet('groupWallet', stats.groupEarnings, principal * members.length, stats.groupProfit)
  );
  const recent = stats.playerInputs.slice(-4);
  byId('stage-bridge').replaceChildren(localText(recent.length === 4 && recent.every(n => n === 0)
    ? msg('fourZero', endowment) : msg('latestInput', recent.at(-1))));

  showScreen('statistics');
}

byId('amount').addEventListener('input', () => {
  updateChoice();
  if (session) storeDraft(byId('amount').valueAsNumber);
});
game.addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button || button.hidden || playing || savingGame || button.closest('section').hidden) return;
  if (button.dataset.screen) {
    if (button.dataset.screen === 'about') {
      byId('about-home').hidden = false;
      byId('about-ending').hidden = true;
    }
    if (button.dataset.screen === 'title') {
      clearTutorialResult();
      session = null;
      syncHomeStart();
      clearEndingView();
    }
    if (button.dataset.screen === 'intro' && !tutorialCompleted && !savedState?.latest) openChoice();
    else showScreen(button.dataset.screen);
  }
  switch (button.dataset.action) {
    case 'resume-game':
      if (!button.disabled && gameInitialized && !storageFailed && savedState?.active && savedState.active.checkpoint !== 'ending') {
        clearEndingView();
        await renderSavedGame();
      }
      break;
    case 'formal':
      if (button.disabled || !gameInitialized || storageFailed || !savedState) return;
      if (button.id === 'enter-formal' && !tutorialCompleted) return;
      const homeStart = button.id === 'returning-entry' || button.id === 'enter-formal';
      if (button.id === 'enter-formal') {
        const active = savedState.active;
        if (active && active.checkpoint !== 'ending') {
          clearTutorialResult();
          clearEndingView();
          await renderSavedGame();
          return;
        }
        if (active && !await selectReport(active.reportId)) return;
        if (savedState.active !== active) return;
      }
      if (!homeStart) {
        const dialog = byId('restart-dialog');
        if (dialog.open) return;
        const expected = savedState;
        dialog.returnValue = '';
        dialog.showModal();
        await new Promise(resolve => dialog.addEventListener('close', resolve, { once: true }));
        if (dialog.returnValue !== 'restart' || savedState !== expected || button.closest('section').hidden) return;
      }
      const restartB = session?.baseline && button.id === 'restart-round';
      if (await changeGame(state => {
        state.active = {
          schemaVersion: storageVersion, runId: newGameId(), stage: restartB ? 'B' : 'A',
          aRounds: restartB ? state.active.aRounds : [], bRounds: []
        };
        makeRound(state.active);
      })) {
        clearTutorialResult();
        clearEndingView();
        baseline = null;
        byId('resume-penalty').hidden = true;
        syncHomeStart();
        await renderSavedGame();
      }
      break;
    case 'advance':
      await advanceGame(({ active }) => {
        if (active.aRounds.length === roundLimit) active.checkpoint = 'statistics';
        else makeRound(active);
      });
      break;
    case 'choose':
      clearTutorialResult();
      openChoice();
      break;
    case 'confirm':
      if (session) await submitInvestment(byId('amount').valueAsNumber);
      else await playMachine(byId('amount').valueAsNumber);
      break;
  }
});

function clearTutorialResult() {
  try { sessionStorage.removeItem(tutorialResultKey); }
  catch { /* The result is optional. */ }
}
