const endingPages = ['closing', 'simulation', 'reflection', 'final-title', 'author-note', 'about'];
const answers = [...byId('reflection').querySelectorAll('[data-answer]')];
let answer = null;

function renderAnswer() {
  answers.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.answer === answer)));
  byId('finish-ending').disabled = !answer;
}

let actualRound;
const simulation = allocationControls('simulation-sliders', row => {
  const points = actualRound.points.map((original, i) => i === playerIndex ? row : original.slice());
  const simulated = settlePunishments(calculateRound(actualRound.contributions.slice()), points);
  memberTable('simulation-results', msg('simIncome'), [
    [msg('actual'), actualRound.balances], [msg('simulated'), simulated.balances],
    [msg('delta'), simulated.balances.map((v, i) => v - actualRound.balances[i])]
  ]);
  const original = sum(actualRound.balances), revised = sum(simulated.balances);
  byId('simulation-total').replaceChildren(localText(msg('simTotal', actualRound.cost[playerIndex], simulated.cost[playerIndex],
    format(original), format(revised), difference(original, revised))));
});
byId('restore-choice').onclick = () => simulation.set(actualRound.points[playerIndex]);
byId('simulation-zero').onclick = () => simulation.set();

function openSimulation() {
  actualRound = widestRound(report[1]);
  byId('simulation-case').replaceChildren(localText(msg('simCase', report[1].indexOf(actualRound) + 1)));
  byId('actual-decisions').open = true;
  memberTable('actual-inputs', msg('actualInputs'), [[msg('contrib'), actualRound.contributions]]);
  table('actual-points', msg('actualPoints'), [msg('giverArrow'), ...displayNames],
    displayOrder.map(i => [formalNames[i], ...displayOrder.map(j => i === j ? '—' : actualRound.points[i][j])]));
  simulation.set(actualRound.points[playerIndex]);
}

function saveEndingView(page, origin, archive) {
  try { sessionStorage.setItem(viewingKey, JSON.stringify({ page, origin, answer, reportId, archive })); }
  catch { /* Keep navigation available without browser storage. */ }
}

function clearEndingView() {
  try { sessionStorage.removeItem(viewingKey); } catch { /* Storage unavailable. */ }
}

function renderOutcome() {
  const [first, second] = report.map(reportStats);
  table('stage-results', msg('stageTotals'), [msg('metric'), msg('without'), msg('with')], [
    [msg('avgInput'), first.overallAverage.toFixed(2), second.overallAverage.toFixed(2)],
    [msg('groupNet'), format(first.groupProfit), format(second.groupProfit)],
    [msg('pcost'), sum(first.costs), sum(second.costs)],
    [msg('ploss'), sum(first.losses), sum(second.losses)]
  ]);
  const delta = second.overallAverage - first.overallAverage;
  const input = delta === 0 ? msg('flatInput') : msg(delta > 0 ? 'moreInput' : 'lessInput', Math.abs(delta).toFixed(2));
  byId('outcome-summary').replaceChildren(localText(msg('outcomeSummary', input, difference(first.groupProfit, second.groupProfit))));
}

// Keep the formatted result in the table for layout and assistive technology.
function animateOutcomeNumbers() {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  if (motion.matches) return;
  const cells = [...byId('stage-results').querySelectorAll('tbody td:not(:first-child)')].map(cell => {
    const text = cell.textContent;
    const overlay = document.createElement('span');
    overlay.className = 'count-overlay';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.dataset.display = '0';
    cell.append(overlay);
    return { overlay, value: Number(text), decimals: text.split('.')[1]?.length || 0,
      delay: cell.cellIndex === 2 ? 80 : 0 };
  });
  const start = performance.now();
  function tick(now) {
    if (motion.matches || byId('closing').hidden || !cells[0].overlay.isConnected || now - start >= 560) {
      cells.forEach(({ overlay }) => overlay.remove());
      return;
    }
    for (const { overlay, value, decimals, delay } of cells) {
      const progress = Math.max(0, Math.min(1, (now - start - delay) / 480));
      overlay.dataset.display = (value * (1 - (1 - progress) ** 3)).toFixed(decimals);
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

function openEnding(page, animate = true) {
  if (!report || !endingPages.includes(page)) return false;
  if (page === 'about') {
    byId('about-home').hidden = true;
    byId('about-ending').hidden = false;
  }
  if (page === 'closing') renderOutcome();
  if (page === 'simulation') {
    openSimulation();
    configureSimulationBack(false);
  }
  if (page === 'reflection') renderAnswer();
  const returningFromNote = page === 'final-title' && !byId('author-note').hidden;
  if (page === 'final-title') byId(page).classList.toggle('ending-read', byId('reflection').hidden || !animate);
  showScreen(page);
  if (page === 'author-note') window.scrollTo(0, 0);
  if (returningFromNote) byId('final-title').querySelector('[data-ending="author-note"]').focus({ preventScroll: true });
  if (page === 'closing' && animate) animateOutcomeNumbers();
  saveEndingView(page);
  return true;
}

game.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || button.disabled || savingGame || playing) return;
  if (button.dataset.ending && !button.closest('section').hidden) {
    if (button.id === 'history-results') answer = null;
    openEnding(button.dataset.ending);
  } else if (button.dataset.answer && !byId('reflection').hidden) {
    answer = button.dataset.answer;
    renderAnswer();
    saveEndingView('reflection');
  }
});

byId('review-report').onclick = () => showComparison('final-title');
byId('round-details').onclick = () => showComparison('closing');
async function restoreEndingView() {
  try {
    const state = JSON.parse(sessionStorage.getItem(viewingKey));
    if (state === null) return false;
    const id = state.reportId ?? 'legacy-v1';
    const page = state.page === 'review' ? 'closing' : state.page;
    if (state !== 1 && page !== 'comparison' && !endingPages.includes(page)) throw new Error('invalid report view');
    if (!await selectReport(id)) return false;
    answer = answers.some(button => button.dataset.answer === state.answer) ? state.answer : null;
    if (state === 1 || page === 'comparison') {
      const origin = ['closing', 'final-title'].includes(state.origin) ? state.origin : 'title';
      return showComparison(origin, state.archive);
    }
    if (page === 'simulation' && state.archive) {
      showComparison(state.origin, state.archive);
      return simulateFromArchive();
    }
    return openEnding(page, false);
  } catch {
    showReportError();
    return false;
  }
}
