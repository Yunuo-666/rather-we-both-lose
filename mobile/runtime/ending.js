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
  renderRoundCards('simulation-results', id => {
    const delta = Number((simulated.balances[id] - actualRound.balances[id]).toFixed(1));
    const change = document.createElement('strong');
    change.className = delta < 0 ? 'simulation-loss' : 'simulation-gain';
    if (storagePrefix === 'doubleLoss.mobile.') {
      const label = document.createElement('small');
      const signed = delta < 0 ? '−' + format(-delta) : (delta > 0 ? '+' : '') + format(delta);
      label.append(localText(msg('delta')));
      change.classList.add('simulation-delta');
      if (!delta) change.classList.remove('simulation-gain');
      change.append(label, signed);
      const input = roundValue('cardInput', actualRound.contributions[id], { unit: false });
      const actual = roundValue('simulationActualHolding', actualRound.balances[id], { unit: false });
      const modeled = roundValue('simulationModeledHolding', simulated.balances[id], { unit: false });
      input.className = 'simulation-input';
      actual.className = 'simulation-actual';
      modeled.className = 'simulation-modeled';
      return [input, actual, modeled, change];
    }
    change.append(localText(msg('caption',msg('delta'),(delta>0?'+':'')+format(delta))));
    return [roundValue('contrib',actualRound.contributions[id]),roundValue('base',actualRound.baseIncome[id]),
      roundValue('simulated',simulated.balances[id]),change];
  });
  const original = sum(actualRound.balances), revised = sum(simulated.balances);
  const holdingsLabel = storagePrefix === 'doubleLoss.mobile.' ? 'simulationTableHoldings' : 'simulationHoldings';
  byId('simulation-total').replaceChildren(localText(msg('simulationSpending',actualRound.cost[playerIndex],simulated.cost[playerIndex])),
    document.createElement('br'),localText(msg(holdingsLabel, format(original), format(revised))));
  table('actual-points', msg('matrixTitle'), [msg('giverArrow'), ...displayNames()],
    displayOrder().map(i => [formalNames[i], ...displayOrder().map(j => {
      if (i === j) return '—';
      const actual = actualRound.points[i][j];
      return i === playerIndex && actual !== row[j] ? actual+' → '+row[j] : actual;
    })]));
});
byId('restore-choice').onclick = () => simulation.set(actualRound.points[playerIndex]);
byId('simulation-zero').onclick = () => simulation.set();

function openSimulation() {
  actualRound = widestRound(report[1]);
  byId('simulation-case').replaceChildren(localText(msg('simCase', report[1].indexOf(actualRound) + 1)));
  byId('actual-decisions').open = false;
  memberTable('actual-inputs', msg('actualInputs'), [[msg('contrib'),actualRound.contributions],
    [msg('base'),actualRound.baseIncome],[msg('spent'),actualRound.cost],[msg('lost'),actualRound.loss],
    [msg('finalAmount'),actualRound.balances]]);
  simulation.set(actualRound.points[playerIndex]);
}

function saveEndingView(page, origin, archive) {
  try { sessionStorage.setItem(viewingKey, JSON.stringify({ page, origin, answer, reportId, archive, readingOrigin })); }
  catch { /* Keep navigation available without browser storage. */ }
}

function clearEndingView() {
  try { sessionStorage.removeItem(viewingKey); } catch { /* Storage unavailable. */ }
}

function renderOutcome() {
  const [first, second] = report.map(reportStats);
  table('stage-results', msg('stageTotals'), [msg('aStage'), '', msg('bStage')], [
    [first.overallAverage.toFixed(2), msg('avgInput'), second.overallAverage.toFixed(2)],
    [format(first.groupProfit), msg('groupNet'), format(second.groupProfit)]
  ]);
  for (const row of byId('stage-results').querySelectorAll('tbody tr')) {
    row.cells[0].dataset.animateValue = '';
    row.cells[2].dataset.animateValue = '';
  }
  const spending = sum(second.costs), loss = sum(second.losses);
  const total = spending + loss;
  const bar = document.createElement('div');
  bar.className = 'outcome-penalty-bar';
  bar.setAttribute('aria-hidden','true');
  for (const [name, value] of [['spending',spending],['loss',loss]]) {
    const part = document.createElement('i');
    part.className = name;
    part.style.width = (total ? 100 * value / total : 0) + '%';
    bar.append(part);
  }
  const breakdown = document.createElement('p');
  breakdown.append(localText(msg('tablePenaltyMath',spending,loss,total)));
  byId('outcome-penalty').replaceChildren(bar,breakdown);
  if (storagePrefix === 'doubleLoss.mobile.') {
    breakdown.id = 'outcome-penalty-equation';
    renderMobileEquation(breakdown.id, [['tableSpending', spending],
      ['tablePunishmentLoss', loss], ['penaltyTableTerm', total]], '+');
  }
  const delta = second.overallAverage - first.overallAverage;
  const input = delta === 0 ? msg('flatInput') : msg(delta > 0 ? 'moreInput' : 'lessInput', Math.abs(delta).toFixed(2));
  byId('outcome-summary').replaceChildren(localText(msg('outcomeSummary', input, difference(first.groupProfit, second.groupProfit))));
}

// Keep the formatted result in the table for layout and assistive technology.
function animateOutcomeNumbers() {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  if (motion.matches) return;
  const cells = [...byId('stage-results').querySelectorAll('[data-animate-value]')].map(cell => {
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
    setAboutOrigin('ending');
  }
  if (page === 'closing') renderOutcome();
  if (page === 'simulation') {
    openSimulation();
    configureSimulationBack(false);
  }
  if (page === 'reflection') renderAnswer();
  if (page === 'final-title') byId(page).classList.toggle('ending-read', byId('reflection').hidden || !animate);
  showScreen(page);
  if (page === 'author-note' || page === 'about') window.scrollTo(0, 0);
  if (page === 'final-title') restoreReadingOrigin('final-title');
  if (page === 'closing' && animate) animateOutcomeNumbers();
  saveEndingView(page);
  return true;
}

game.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || button.disabled || savingGame || playing) return;
  if (button.dataset.ending && !button.closest('section').hidden) {
    if (button.id === 'history-results') answer = null;
    if (button.closest('#final-title') && ['author-note','about'].includes(button.dataset.ending))
      rememberReadingOrigin('final-title',button);
    openEnding(button.dataset.ending);
  } else if (button.dataset.answer && !byId('reflection').hidden) {
    answer = button.dataset.answer;
    renderAnswer();
    saveEndingView('reflection');
  }
});

byId('review-report').onclick = event => {
  rememberReadingOrigin('final-title',event.currentTarget);
  showComparison('final-title');
};
byId('round-details').onclick = () => showComparison('closing');
async function restoreEndingView() {
  try {
    const state = JSON.parse(sessionStorage.getItem(viewingKey));
    if (state === null) return false;
    const id = state.reportId ?? 'legacy-v1';
    const page = state.page === 'review' ? 'closing' : state.page;
    if (state !== 1 && page !== 'comparison' && !endingPages.includes(page)) throw new Error('invalid report view');
    if (!await selectReport(id)) return false;
    readingOrigin = state.readingOrigin ?? null;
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

const contactChannels = [
  { label: 'authorEmail', value: '2087497883@qq.com' },
  { label: 'authorQQ', value: '2087497883' }
];

function renderMobileAuthorContact(section) {
  section.className = 'author-contact mobile-author-contact';
  const heading = document.createElement('h3');
  heading.append(localText(msg('authorContact')));
  const invite = document.createElement('p');
  invite.append(localText(msg('authorMobileInvite')));
  const status = document.createElement('p');
  status.className = 'contact-status';
  status.setAttribute('role', 'status');
  let statusTimer;
  section.append(heading, invite);
  for (const { label, value } of contactChannels) {
    const email = label === 'authorEmail';
    const row = document.createElement('div');
    row.className = 'contact-row';
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(icon.namespaceURI, 'path');
    path.setAttribute('d', email
      ? 'M3 5h18v14H3z M3 6l9 7 9-7'
      : 'M20 11a8 7 0 0 1-8 7H9l-5 3 1-6a7 7 0 1 1 15-4Z M8 11h.1m4 0h.1m4 0h.1');
    icon.append(path);
    const address = document.createElement(email ? 'a' : 'span');
    address.className = 'contact-value';
    address.textContent = value;
    if (email) address.href = 'mailto:' + value;
    localAttribute(address, 'aria-label', msg('authorContactValue', msg(label), value));
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.append(localText(msg('authorCopy')));
    localAttribute(button, 'aria-label', msg('authorCopyChannel', msg(label)));
    button.addEventListener('click', async () => {
      clearTimeout(statusTimer);
      status.replaceChildren();
      let copied = false;
      try {
        await navigator.clipboard.writeText(value);
        copied = true;
      } catch {
        const field = document.createElement('textarea');
        field.value = value;
        field.readOnly = true;
        field.className = 'contact-copy-buffer';
        section.append(field);
        try {
          field.select();
          copied = document.execCommand('copy');
        } catch {
          // The visible value stays selectable when both clipboard APIs fail.
        } finally {
          field.remove();
          button.focus({ preventScroll: true });
        }
      }
      clearTimeout(statusTimer);
      status.replaceChildren(localText(msg(copied ? 'authorCopied' : 'authorManualCopy')));
      if (copied) {
        statusTimer = setTimeout(() => status.replaceChildren(), 1800);
      } else {
        const selection = window.getSelection();
        if (selection) {
          const range = document.createRange();
          range.selectNodeContents(address);
          selection.removeAllRanges();
          selection.addRange(range);
        }
      }
    });
    row.append(icon, address, button);
    section.append(row);
  }
  section.append(status);
}


for (const section of document.querySelectorAll('[data-author-contact]')) {
  if (mobilePresentation) {
    renderMobileAuthorContact(section);
    continue;
  }
  section.className = 'author-contact';
  const heading = document.createElement('h3');
  heading.append(localText(msg('authorContact')));
  const invite = document.createElement('p');
  invite.append(localText(msg('authorInvite')));
  const status = document.createElement('p');
  status.setAttribute('role','status');
  section.append(heading, invite);
  for (const channel of contactChannels) {
    const row = document.createElement('div');
    row.className = 'contact-row';
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.readOnly = true;
    input.value = channel.value;
    label.append(localText(msg(channel.label)),input);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.append(localText(msg('authorCopy')));
    localAttribute(button,'aria-label',msg('authorCopyChannel',msg(channel.label)));
    button.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(channel.value);
        status.replaceChildren(localText(msg('authorCopied')));
      } catch {
        input.focus();
        input.select();
        status.replaceChildren(localText(msg('authorManualCopy')));
      }
    });
    row.append(label,button);
    section.append(row);
  }
  section.append(status);
}
for (const group of document.querySelectorAll('.reading-tools:has([data-reading-size])')) {
  const page = group.closest('section');
  const buttons = [...group.querySelectorAll('button')];
  for (const button of buttons) button.addEventListener('click', () => {
    page.classList.toggle('reading-large',button.dataset.readingSize === 'large');
    for (const option of buttons) option.setAttribute('aria-pressed',String(option === button));
  });
  buttons[0].setAttribute('aria-pressed','false');
  buttons[1].setAttribute('aria-pressed','true');
}

let readingOrigin = null;
function rememberReadingOrigin(page,button) {
  const buttons = [...byId(page).querySelectorAll('button')];
  readingOrigin = { page, y:window.scrollY, index:buttons.indexOf(button) };
}
function restoreReadingOrigin(page) {
  if (readingOrigin?.page !== page) return;
  const { y,index } = readingOrigin;
  readingOrigin = null;
  byId(page).querySelectorAll('button')[index]?.focus({preventScroll:true});
  if (Number.isFinite(y)) window.scrollTo(0,y);
}
function setAboutOrigin(origin) {
  for (const button of byId('about').querySelectorAll('[data-about-return]'))
    button.hidden = button.dataset.aboutReturn !== origin;
}
