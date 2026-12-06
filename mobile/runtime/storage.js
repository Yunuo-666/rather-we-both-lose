const storageVersion = 1;
const newGameId = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('');
let savedState;
let storageFailed = false;
let savingGame = false;
const storageText = {
  failed: ['无法读取或保存游戏进度。请检查浏览器存储后重试。', 'Game progress could not be read or saved. Check browser storage and try again.'],
  stale: ['另一个标签页已更新游戏进度。请刷新页面。', 'Game progress changed in another tab. Reload this page.']
};

function showStorageError(error) {
  const notice = byId('save-error');
  notice.textContent = storageText[error?.message === 'stale' ? 'stale' : 'failed'][language === 'en' ? 1 : 0];
  notice.hidden = false;
}

const gameDatabase = new Promise((resolve, reject) => {
  const request = indexedDB.open(storageKey('game'), storageVersion);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('state');
    request.result.createObjectStore('reports');
  };
  request.onblocked = () => reject(new Error('blocked'));
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    request.result.onversionchange = () => request.result.close();
    resolve(request.result);
  };
});

const emptyState = () => ({ schemaVersion: storageVersion, revision: 0, generation: null, active: null, latest: null });
const validInt = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
const validRow = (row, length, max) => Array.isArray(row) && row.length === length && Array.from(row).every(n => validInt(n, max));
const validMatrix = (rows, length) => Array.isArray(rows) && rows.length === length &&
  Array.from(rows).every((row, i) => validRow(row, 4, 10) && row[i] === 0);
const validA = rows => Array.isArray(rows) && rows.length <= 6 && Array.from(rows).every(row => validRow(row, 4, 20));
const validB = rows => Array.isArray(rows) && rows.length <= 6 &&
  Array.from(rows).every(row => validRow(row?.contributions, 4, 20) && validMatrix(row.points, 4));

function validateSave(state) {
  if (state?.schemaVersion !== storageVersion || !Number.isSafeInteger(state.revision) || state.revision < 0 ||
      !(state.latest === null || typeof state.latest === 'string') ||
      !(state.generation === null || typeof state.generation === 'string')) throw new Error('invalid save');
  const run = state.active;
  if (run === null) return;
  if (!run || run.schemaVersion !== storageVersion || typeof run.runId !== 'string' || !validRoster(run.roster) ||
      run.revision !== state.revision || !validA(run.aRounds) || !validB(run.bRounds) ||
      !['A', 'B', 'ending'].includes(run.stage)) throw new Error('invalid experiment');
  const a = run.aRounds.length, b = run.bRounds.length;
  const current = run.currentRound;
  const choice = current && validRow(current.npcInputs, 3, 20) &&
    current.npcInputs[0] <= 5 && current.npcInputs[1] >= 15;
  const valid = {
    choice: choice && current.playerInput === undefined &&
      (run.stage === 'A' ? a < 6 && b === 0 : run.stage === 'B' && a === 6 && b < 6),
    result: current === null && run.stage === 'A' && a > 0 && b === 0,
    statistics: current === null && run.stage === 'A' && a === 6 && b === 0,
    transition: current === null && run.stage === 'A' && a === 6 && b === 0 &&
      (run.transitionPage === undefined || ['effort','rights'].includes(run.transitionPage)),
    allocate: choice && run.stage === 'B' && a === 6 && b < 6 && validInt(current.playerInput, 20) &&
      validMatrix(current.npcPoints, 3),
    reveal: current === null && run.stage === 'B' && a === 6 && b > 0 &&
      (b < 6 || typeof run.reportId === 'string'),
    ending: current === null && run.stage === 'ending' && a === 6 && b === 6 && typeof run.reportId === 'string' &&
      (run.endingPage === undefined || run.endingPage === 'resistance')
  };
  if (!Object.hasOwn(valid, run.checkpoint) || !valid[run.checkpoint]) throw new Error('invalid checkpoint');
}

async function gameTransaction(mode, callback, validate = true) {
  const db = await gameDatabase;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['state', 'reports'], mode);
    const states = tx.objectStore('state');
    const reports = tx.objectStore('reports');
    let result, failure;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure || tx.error);
    const request = states.get('game');
    request.onsuccess = () => {
      try {
        const state = request.result === undefined ? emptyState() : request.result;
        if (validate) validateSave(state);
        result = callback(state, states, reports);
      } catch (error) {
        failure = error;
        tx.abort();
      }
    };
  });
}

async function listGameReports() {
  const db = await gameDatabase;
  return new Promise((resolve, reject) => {
    const request = db.transaction('reports').objectStore('reports').getAllKeys();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function eraseGameState() {
  return gameTransaction('readwrite', (state, states, reports) => {
    const cleared = emptyState();
    cleared.generation = newGameId();
    cleared.revision = Number.isSafeInteger(state?.revision) && state.revision < Number.MAX_SAFE_INTEGER ? state.revision + 1 : 1;
    cleared.legacyImported = true;
    states.put(cleared, 'game');
    reports.clear();
    return cleared;
  }, false);
}

function loadGameState() {
  return gameTransaction('readonly', state => state);
}

async function changeGame(update, onError = showStorageError) {
  if (savingGame || storageFailed || !savedState) return false;
  savingGame = true;
  try {
    const expected = savedState;
    savedState = await gameTransaction('readwrite', (state, states, reports) => {
      if (state.generation !== expected.generation || state.revision !== expected.revision || state.active?.runId !== expected.active?.runId ||
          state.active?.checkpoint !== expected.active?.checkpoint) throw new Error('stale');
      state.revision++;
      update(state, reports);
      if (state.active) state.active.revision = state.revision;
      validateSave(state);
      states.put(state, 'game');
      return state;
    });
    byId('save-error').hidden = true;
    return true;
  } catch (error) {
    onError(error);
    return false;
  } finally {
    savingGame = false;
  }
}

async function loadGameReport(id) {
  const db = await gameDatabase;
  return new Promise((resolve, reject) => {
    const request = db.transaction('reports').objectStore('reports').get(id);
    request.onsuccess = () => {
      const snapshot = request.result;
      if (snapshot?.schemaVersion !== storageVersion || snapshot.reportId !== id || !validRoster(snapshot.roster) ||
          !validA(snapshot.before) || snapshot.before.length !== 6 ||
          !validB(snapshot.after) || snapshot.after.length !== 6) reject(new Error('invalid report'));
      else resolve(snapshot);
    };
    request.onerror = () => reject(request.error);
  });
}
