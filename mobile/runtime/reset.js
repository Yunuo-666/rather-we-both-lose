const resetDialog = byId('reset-dialog');
const resetNoticeKey = storagePrefix === 'doubleLoss.mobile.' ? storageKey('gameDataCleared') : 'gameDataCleared';
let resetProgress;
const resetProcessing = byId('reset-processing');
const confirmReset = byId('confirm-reset');
const cancelReset = byId('cancel-reset');
resetDialog.addEventListener('cancel', event => {
  if (resetProcessing && !resetProcessing.hidden) event.preventDefault();
});
byId('open-reset').addEventListener('click', () => {
  byId('reset-error').hidden = !resetProgress;
  resetDialog.showModal();
});
byId('cancel-reset').addEventListener('click', () => resetDialog.close());

function showResetResult(reason, targets = []) {
  const notice = byId('reset-error');
  notice.replaceChildren(localText(msg(reason)));
  for (const target of targets) {
    notice.append(document.createElement('br'), localText(msg('resetItem', msg(target.label), msg(target.status))));
  }
  notice.hidden = false;
}

function clearResetTarget(target) {
  try {
    window[target.storage].removeItem(target.key);
    target.status = 'resetRemoved';
  } catch {
    try {
      target.status = window[target.storage].getItem(target.key) === null ? 'resetRemoved' : 'resetRetained';
    } catch {
      target.status = 'resetUnverified';
    }
  }
}

async function clearGameData() {
  if (savingGame) return;
  savingGame = true;
  let reloadRequested = false;
  let resetBlocked = false;
  if (resetProcessing) {
    byId('reset-error').hidden = true;
    resetProcessing.hidden = false;
    confirmReset.disabled = cancelReset.disabled = true;
  }
  try {
    if (!resetProgress) {
      try {
        savedState = await eraseGameState();
      } catch {
        showResetResult('resetDatabaseFailed');
        return;
      }
      resetProgress = {
        generation: savedState.generation,
        revision: savedState.revision,
        targets: [
          ['localStorage', baselineKey, 'resetBaseline'],
          ['localStorage', practiceKey, 'resetPractice'],
          ['localStorage', reportKey, 'resetLegacyReport'],
          ['localStorage', tutorialKey, 'resetTutorial'],
          ['sessionStorage', viewingKey, 'resetReportView'],
          ['sessionStorage', tutorialResultKey, 'resetTutorialResult'],
          ['sessionStorage', draftKey, 'resetDraft']
        ].map(([storage, key, label]) => ({ storage, key, label, status: 'resetUnchecked' }))
      };
      session = baseline = report = reportId = null;
      storageFailed = true;
      for (const id of ['resume-game', 'resume-penalty', 'open-saves']) byId(id).hidden = true;
      if (!resetProcessing) confirmReset.replaceChildren(localText(msg('resetRetry')));
    }

    const { generation, revision, targets } = resetProgress;
    try {
      // Hold the same transaction scope as a game save while checking and cleaning shared keys.
      await gameTransaction('readwrite', state => {
        if (state.generation !== generation || state.revision !== revision) throw new Error('stale');
        for (const target of targets) {
          if (target.status !== 'resetRemoved') clearResetTarget(target);
        }
      });
    } catch (error) {
      const changed = error?.message === 'stale';
      showResetResult(changed ? 'resetChanged' : 'resetCleanupUnavailable', targets);
      confirmReset.disabled = resetBlocked = changed;
      return;
    }
    if (targets.find(target => target.key === tutorialKey).status === 'resetRemoved') {
      tutorialCompleted = false;
      syncHomeStart();
    }
    if (targets.some(target => target.status !== 'resetRemoved')) {
      showResetResult('resetPartial', targets);
      return;
    }
    // A one-use navigation notice survives reload without creating a game save.
    try {
      history.replaceState({ [resetNoticeKey]: true }, '');
      location.reload();
      reloadRequested = true;
    } catch {
      showResetResult('resetReload');
      confirmReset.disabled = resetBlocked = true;
    }
  } finally {
    if (resetProcessing && !reloadRequested) {
      resetProcessing.hidden = true;
      cancelReset.disabled = false;
      confirmReset.disabled = resetBlocked;
      if (resetProgress && !resetBlocked) confirmReset.replaceChildren(localText(msg('resetRetry')));
    }
    savingGame = false;
  }
}

byId('confirm-reset').addEventListener('click', clearGameData);
if (history.state?.[resetNoticeKey]) {
  history.replaceState(null, '');
  byId('reset-notice').hidden = false;
}

// Removing the tutorial unlock is unique to a full reset. Drop stale live rounds
// in other open tabs so that they cannot write an old report back afterwards.
window.addEventListener('storage', event => {
  if (resetProgress) return;
  if (event.key === tutorialKey && event.newValue === null) {
    clearEndingView();
    location.reload();
  }
});

async function importLegacyReport() {
  let legacy;
  try {
    legacy = legacyReport();
  } catch {
    showReportError();
    return;
  }
  if (!await changeGame((state, reports) => {
    if (legacy) {
      reports.add({ schemaVersion: storageVersion, reportId: 'legacy-v1',
        before: legacy.before, after: legacy.after }, 'legacy-v1');
      state.latest ??= 'legacy-v1';
    }
    state.legacyImported = true;
  }, showReportError)) savedState = await loadGameState();
}

async function initializeGame() {
  try {
    savedState = await loadGameState();
    if (!savedState.active && savedState.generation === null && baselineReadError) throw baselineReadError;
    if (!savedState.legacyImported) await importLegacyReport();
    if (savedState.generation !== null) baseline = null;
    byId('resume-penalty').hidden = !!savedState.active || !baseline;

    if (savedState.latest) {
      try { await loadGameReport(savedState.latest); }
      catch { showReportError(); }
    }
    // Mobile starts on the HTML home screen; save data still populates its entries.
    if (storagePrefix !== 'doubleLoss.mobile.' && !await restoreEndingView()) {
      if (!restoreTutorialResult() && savedState.active) await renderSavedGame();
    }
    if (storageFailed) return;
    gameInitialized = true;
    syncHomeStart();
    byId('open-saves').disabled = false;
  } catch (error) {
    storageFailed = true;
    showStorageError(error);
  }
}

function restoreTutorialResult() {
  let result;
  try { result = JSON.parse(sessionStorage.getItem(tutorialResultKey)); }
  catch { return false; }
  if (!tutorialCompleted || result?.generation !== savedState.generation || !validInt(result.amount, endowment)) return false;
  if (savedState.active && savedState.active.checkpoint !== 'ending' && result.revision !== savedState.revision) return false;
  teachingPlayer = validInt(result.color, 3) ? result.color : 3;
  useRoster(newRoster(teachingPlayer, false));
  showResult(calculateRound([endowment, endowment, endowment, result.amount]));
  return true;
}

initializeGame();
