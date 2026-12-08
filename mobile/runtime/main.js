const game = document.getElementById('game');
const byId = (id) => document.getElementById(id);
const endowment = 20;
const members = formalNames;
const format = (value) => Number(value.toFixed(1)).toString();
let playing = false;
let gameInitialized = false;

const tutorialKey = storageKey('tutorialCompleted.v1');
const tutorialResultKey = storageKey('tutorialResult.v1');
const draftKey = storageKey('draft');
let tutorialCompleted = false;
try {
  tutorialCompleted = localStorage.getItem(tutorialKey) === '1';
} catch {
  // Storage can be unavailable for local files or private browsing.
}

let session = null;
let selectedColor = null;
let teachingPlayer = 3;
let choosingFormal = false;
let selectionState;
let teachingAdjusted = false;
let lastAmount = 10;

function showRolePicker(formal) {
  choosingFormal = formal;
  selectionState = savedState;
  selectedColor = null;
  for (const button of byId('roles').children) button.setAttribute('aria-pressed', 'false');
  const start = byId('role-start');
  start.disabled = true;
  start.replaceChildren(localText(msg(formal ? 'roleFormal' : 'tutorial')));
  showScreen('intro');
}

function askToReplace(kind) {
  const dialog = byId('restart-dialog');
  if (dialog.open) return Promise.resolve(false);
  byId('restart-title').replaceChildren(localText(msg('restartTitle_'+kind)));
  byId('restart-description').replaceChildren(localText(msg('restartBody_'+kind)));
  renderSaveProgress(byId('restart-progress'),savedState.active);
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise(resolve => dialog.addEventListener('close',
    () => resolve(dialog.returnValue === 'restart'), { once: true }));
}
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

let leaveThoughtPage;
function prepareThoughtContinue(screen) {
  if (!screen.classList.contains('thought-page')) return;
  const button = screen.querySelector(':scope > button');
  let active = true;
  let pause, fade;
  const textFades = screen.querySelector('.thought-lines').getAnimations({ subtree: true })
    .filter(animation => animation.animationName === 'curtain-fade');
  Promise.allSettled(textFades.map(animation => animation.finished)).then(() => {
    if (!active) return;
    pause = setTimeout(async () => {
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        fade = button.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out', fill: 'forwards' });
        try { await fade.finished; } catch { return; }
      }
      if (!active) return;
      button.disabled = false;
      fade?.cancel();
    }, 400);
  });
  return () => {
    active = false;
    clearTimeout(pause);
    fade?.cancel();
    button.disabled = true;
  };
}

function showScreen(id) {
  byId('reset-notice').hidden = true;
  const next = byId(id);
  const entering = next.hidden;
  if (mobilePresentation && entering) leaveThoughtPage?.();
  const mapping = mobilePresentation && next.classList.contains('thought-page')
    ? savedState?.active?.roster ?? legacyRoster
    : roster;
  for (const crew of next.querySelectorAll('.ordered-crew:not(#home-crew)')) renderOrderedCrew(crew, mapping);
  for (const screen of game.children) screen.hidden = screen !== next;
  const heading = next.querySelector('h1, h2');
  if (mobilePresentation) {
    if (entering) leaveThoughtPage = prepareThoughtContinue(next);
    if (id !== 'reveal') byId('penalty-lineup').classList.remove('show-deduction');
    if (id !== 'title') byId('fullscreen-tip').hidden = true;
    heading.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  } else heading.focus();
}

const fullscreenToggle = byId('fullscreen-toggle');
if (fullscreenToggle && document.fullscreenEnabled &&
    document.documentElement.requestFullscreen && document.exitFullscreen) {
  const tip = byId('fullscreen-tip');
  const tipKey = storageKey('fullscreenTipSeen');
  const hideTip = () => {
    tip.hidden = true;
    try { localStorage.setItem(tipKey, '1'); } catch { /* Keep the dismissal for this visit. */ }
  };
  let seen = false;
  try { seen = localStorage.getItem(tipKey) === '1'; } catch { /* Show for this visit. */ }
  if (!seen && !byId('title').hidden) {
    tip.hidden = false;
    try { localStorage.setItem(tipKey, '1'); } catch { /* The visible control still dismisses it. */ }
  }
  byId('dismiss-fullscreen-tip').addEventListener('click', hideTip);
  const syncFullscreen = () => {
    const active = Boolean(document.fullscreenElement);
    if (active) hideTip();
    fullscreenToggle.setAttribute('aria-pressed', String(active));
    localAttribute(fullscreenToggle, 'aria-label', msg(active ? 'exitFullscreen' : 'enterFullscreen'));
  };
  fullscreenToggle.hidden = false;
  syncFullscreen();
  document.addEventListener('fullscreenchange', syncFullscreen);
  fullscreenToggle.addEventListener('click', async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      // Fullscreen can be denied by the embedding browser.
      syncFullscreen();
    }
  });
}

function updateChoice() {
  const amount = byId('amount').valueAsNumber;
  byId('offered').textContent = amount;
  byId('remaining').textContent = endowment - amount;
  for (const [index, coin] of [...byId('lesson-coins').children].entries())
    coin.classList.toggle('offered', index < amount);
  if (mobilePresentation) {
    byId('lesson-offer').replaceChildren(...roundValue('offerLabel', amount).childNodes);
    byId('lesson-keep').replaceChildren(...roundValue('keepLabel', endowment - amount).childNodes);
  } else {
    byId('lesson-offer').replaceChildren(localText(msg('offerCount', amount)));
    byId('lesson-keep').replaceChildren(localText(msg('keepCount', endowment - amount)));
  }
  const confirmation = byId('investment-confirm');
  confirmation.disabled = !session && !tutorialCompleted && !teachingAdjusted;
  confirmation.replaceChildren(localText(msg(session ? 'formalConfirmCount' : 'confirmCount', amount)));
  byId('less-coin').disabled = amount === 0;
  byId('more-coin').disabled = amount === endowment;
}

function showResult(round) {
  const teaching = !session;
  byId('result').classList.toggle('teaching-result', teaching);
  byId('retry').hidden = !teaching;
  byId('enter-formal').hidden = !teaching;
  byId('lesson-home').hidden = !teaching;
  byId('result-home').hidden = teaching;
  byId('advance').hidden = teaching;
  byId('result-mode').replaceChildren(localText(teaching ? msg('practiceResult') :
    msg('roundLabel', msg('noStage'), session.rounds.length, roundLimit)));
  if (!teaching) byId('advance').replaceChildren(localText(msg(session.rounds.length === roundLimit ? 'viewJournal' : 'next')));
  renderRoundResult(round, teaching ? null : cumulativeHoldings(session.rounds));
  showScreen('result');
  if (!teaching) return;
  if (!tutorialCompleted) {
    tutorialCompleted = true;
    try { localStorage.setItem(tutorialKey, '1'); }
    catch { /* Keep the unlock for this visit. */ }
  }
  syncHomeStart();
  if (!storageFailed && savedState) {
    try {
      sessionStorage.setItem(tutorialResultKey, JSON.stringify({
        amount: round.contributions[playerIndex], color: teachingPlayer,
        generation: savedState.generation, revision: savedState.revision
      }));
    } catch { /* The completion flag still permits starting from home. */ }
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
  const status = byId('status');
  byId('mode').replaceChildren(localText(session ? roundLabel() : msg('practiceSettle')));
  const skip = byId('skip-animation');
  skip.hidden = !tutorialCompleted && !session;
  let skipped = false;
  let timer;
  let release;
  skip.onclick = () => {
    skipped = true;
    skip.hidden = true;
    clearTimeout(timer);
    release?.();
  };
  const wait = ms => skipped ? Promise.resolve() : new Promise(resolve => {
    release = resolve;
    timer = setTimeout(resolve, ms);
  });
  if (storagePrefix === 'doubleLoss.mobile.') {
    const labels = byId('machine-position');
    labels.style.setProperty('--player-ink', roundPalette[roster[playerIndex]]);
    const names = displayOrder().slice(1).map(id => {
      const name = document.createElement('span');
      name.className = 'machine-name';
      name.style.setProperty('--role-ink', roundPalette[roster[id]]);
      name.append(localText(formalNames[id]));
      return name;
    });
    labels.replaceChildren(byId('machine-you'), ...names);
  }
  showScreen('machine');
  try {
    status.replaceChildren(localText(msg('collect')));
    machine.className = 'collect';
    window.gameAudio.coin('deposit');
    await wait(1650);
    machine.className = 'grow';
    status.replaceChildren(localText(msg('grow')));
    await wait(1550);
    machine.className = 'distribute';
    status.replaceChildren(localText(msg('blindShare')));
    if (!skipped) window.gameAudio.coin('share');
    await wait(1750);
    if (committedRound) await renderSavedGame();
    else showResult(round);
  } finally {
    clearTimeout(timer);
    if (storagePrefix === 'doubleLoss.mobile.') machine.className = '';
    skip.onclick = null;
    playing = false;
  }
}

function openChoice(amount = 10) {
  byId('amount').value = amount;
  teachingAdjusted = false;
  lastAmount = amount;
  byId('choice').classList.toggle('teaching-choice', !session);
  byId('choice').classList.toggle('formal-choice', Boolean(session));
  byId('investment-confirm').disabled = false;
  byId('investment-confirm').replaceChildren(localText(msg('confirmInput')));
  byId('choice-heading').replaceChildren(localText(msg(session ? 'choose' : 'twentyTitle')));
  byId('choice').querySelector('img.lineup').hidden = true;
  byId('formal-portraits').hidden = !session;
  if (session) renderRoundCards('formal-portraits', () => []);
  if (!session) byId('lesson-portrait').replaceChildren(corePortrait(playerIndex));
  byId('restart-round').hidden = !session;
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
  try { sessionStorage.setItem(draftKey, JSON.stringify({ runId: run.runId, revision: run.revision, value })); }
  catch { /* Drafts are optional. */ }
}

function readDraft(run) {
  try {
    const draft = JSON.parse(sessionStorage.getItem(draftKey));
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
  useRoster(run.roster);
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
    case 'transition':
      if (run.transitionPage === 'effort') showScreen('effort-and-reward');
      else if (run.transitionPage === 'rights') showScreen('new-rights');
      else showPenaltyRules();
      break;
    case 'allocate':
      openAllocation(calculateRound([...current.npcInputs, current.playerInput]),
        validRow(draft, 4, 10) && draft[3] === 0 ? draft : undefined);
      break;
    case 'reveal':
      renderPenaltyResult(session.rounds.at(-1));
      break;
    case 'ending':
      if (run.endingPage === 'resistance') showScreen('resistance');
      else await openActiveOutcome(run);
      break;
  }
}

function showStatistics() {
  openRoundJournal();
  showScreen('statistics');
}

byId('amount').addEventListener('input', () => {
  const amount = byId('amount').valueAsNumber;
  if (!session && amount !== lastAmount) teachingAdjusted = true;
  lastAmount = amount;
  updateChoice();
  if (session) storeDraft(byId('amount').valueAsNumber);
});
game.addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button || button.disabled || button.hidden || playing || savingGame || button.closest('section').hidden) return;
  if (button.dataset.screen) {
    if (button.dataset.screen === 'about') {
      rememberReadingOrigin('title',button);
      setAboutOrigin('home');
    }
    if (button.dataset.screen === 'title') {
      clearTutorialResult();
      session = null;
      syncHomeStart();
      clearEndingView();
    }
    showScreen(button.dataset.screen);
    if (button.dataset.aboutReturn === 'home') restoreReadingOrigin('title');
  }
  if (button.dataset.color !== undefined) {
    selectedColor = Number(button.dataset.color);
    for (const candidate of byId('roles').children)
      candidate.setAttribute('aria-pressed', String(candidate === button));
    byId('role-start').disabled = false;
    return;
  }
  switch (button.dataset.action) {
    case 'teaching-entry':
      showRolePicker(false);
      break;
    case 'new-entry': {
      if (!gameInitialized || storageFailed || !savedState ||
          (!tutorialCompleted && !savedState.active && !savedState.latest)) return;
      const expected = savedState;
      if (canResumeExperiment(expected.active) && !await askToReplace('home')) return;
      if (expected === savedState && !byId('title').hidden) showRolePicker(true);
      break;
    }
    case 'role-start':
      if (selectedColor === null) return;
      if (choosingFormal) {
        if (selectionState === savedState) await startFormal(newRoster(selectedColor));
      } else {
        teachingPlayer = selectedColor;
        useRoster(newRoster(teachingPlayer, false));
        session = null;
        openChoice();
      }
      break;
    case 'coin-step': {
      const amount = byId('amount');
      amount.valueAsNumber += Number(button.dataset.step);
      amount.dispatchEvent(new Event('input', { bubbles: true }));
      break;
    }
    case 'resume-game':
      if (!button.disabled && gameInitialized && !storageFailed && canResumeExperiment(savedState?.active)) {
        clearEndingView();
        await renderSavedGame();
      }
      break;
    case 'formal':
      if (button.disabled || !gameInitialized || storageFailed || !savedState) return;
      if (button.id === 'enter-formal' && !tutorialCompleted) return;
      if (button.id === 'enter-formal') {
        const expected = savedState;
        if (canResumeExperiment(expected.active)) {
          const action = await askAfterTeaching();
          if (savedState !== expected || byId('result').hidden || action === 'cancel') return;
          if (action === 'continue') {
            clearTutorialResult();
            clearEndingView();
            await renderSavedGame();
            return;
          }
        }
        await startFormal(newRoster(teachingPlayer));
        return;
      }
      const expected = savedState;
      if (!await askToReplace(session?.baseline && button.id === 'restart-round' ? 'B' : 'A') || savedState !== expected || button.closest('section').hidden) return;
      await startFormal(expected.active?.roster, Boolean(session?.baseline && button.id === 'restart-round'));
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
      else if (tutorialCompleted || teachingAdjusted) await playMachine(byId('amount').valueAsNumber);
      break;
  }
});

function clearTutorialResult() {
  try { sessionStorage.removeItem(tutorialResultKey); }
  catch { /* The result is optional. */ }
}

async function startFormal(roster, restartB = false) {
  if (!gameInitialized || storageFailed || !savedState) return;
  if (await changeGame(state => {
    state.active = {
      schemaVersion: storageVersion, runId: newGameId(), stage: restartB ? 'B' : 'A',
      roster, aRounds: restartB ? state.active.aRounds : [], bRounds: []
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
}
