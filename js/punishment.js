// Matrix rows give points, columns receive them. Indices match the illustration.
const sum = values => values.reduce((a, b) => a + b, 0);
const allIds = [0, 1, 2, playerIndex];
const displayOrder = [playerIndex, 1, 0, 2];
const displayNames = displayOrder.map(id => formalNames[id]);
const baselineKey = 'doubleLoss.baseline.v1';
const practiceKey = 'doubleLoss.penaltyPractice.v1';
let baseline = null;
let baselineReadError;
let practiced = false;

try {
  practiced = localStorage.getItem(practiceKey) === '1';
  const raw = localStorage.getItem(baselineKey);
  const saved = JSON.parse(raw);
  if (raw !== null && (!validA(saved) || saved.length !== roundLimit)) throw new Error('invalid baseline');
  if (saved) {
    baseline = saved.map(calculateRound);
  }
} catch (error) { baselineReadError = error; }
byId('resume-penalty').hidden = !baseline;

function lockPunishments(contributions) {
  const average = sum(contributions) / contributions.length;
  return Object.freeze([0, 1, 2].map(actor => Object.freeze(contributions.map((amount, target) => {
    if (actor === target) return 0;
    const gap = average - amount;
    if (actor === 0) return gap >= 8 && Math.random() < .12 ? 1 : 0;
    if (actor === 1 && gap >= 3 && Math.random() < .75) return Math.min(10, Math.ceil(gap / 2));
    if (actor === 2 && gap >= 4 && Math.random() < .5) return Math.min(5, Math.ceil(gap / 3));
    return 0;
  }))));
}

function settlePunishments(base, points) {
  const cost = points.map(sum);
  const received = allIds.map(i => sum(points.map(row => row[i])));
  const loss = received.map(n => 3 * n);
  const balances = base.balances.map((v, i) => v - cost[i] - loss[i]);
  return { ...base, baseIncome: base.balances, points, cost, received, loss, balances };
}

function table(id, caption, headers, rows) {
  const node = document.createElement('table');
  node.createCaption().replaceChildren(localText(caption));
  const head = node.createTHead().insertRow();
  headers.forEach(label => {
    const th = document.createElement('th');
    th.scope = 'col';
    th.replaceChildren(localText(label));
    head.append(th);
  });
  const body = node.createTBody();
  rows.forEach(values => {
    const row = body.insertRow();
    values.forEach(value => row.insertCell().append(localText(value)));
  });
  byId(id).replaceChildren(node);
}

function memberTable(id, caption, metrics) {
  table(id, caption, [msg('metric'), ...displayNames], metrics.map(([name, values]) =>
    [name, ...displayOrder.map(i => values[i].toFixed(1))]));
}

function widestRound(rounds) {
  const gap = r => Math.max(...r.contributions) - Math.min(...r.contributions);
  return rounds.reduce((best, r) => gap(r) > gap(best) ? r : best);
}

function allocationControls(container, onChange) {
  const row = [0, 0, 0, 0];
  const fields = [1, 0, 2].map(id => {
    const label = document.createElement('label');
    const output = document.createElement('span');
    const input = document.createElement('input');
    Object.assign(input, { type: 'range', min: 0, max: 10, step: 1, value: 0 });
    localAttribute(input, 'aria-label', msg('pointsFor', formalNames[id]));
    input.oninput = update;
    if (container === 'sliders') {
      const target = document.createElement('span');
      const balance = document.createElement('small');
      balance.id = 'target-base-' + id;
      target.className = 'core-target';
      target.append(corePortrait(id), localText(formalNames[id]), balance);
      label.append(target, input, output);
    } else label.append(localText(msg('target', formalNames[id])), output, input);
    byId(container).append(label);
    return { input, output, id };
  });
  function update() {
    for (const { input, output, id } of fields) {
      row[id] = input.valueAsNumber;
      output.replaceChildren(localText(msg(container === 'sliders' ? 'targetEffect' : 'lossPreview', row[id], 3 * row[id])));
    }
    onChange(row.slice());
  }
  function set(values = []) {
    fields.forEach(({ input, id }) => { input.value = values[id] ?? 0; });
    update();
  }
  return { set, read: () => row.slice() };
}

function preview(id, row) {
  const cost = sum(row);
  if (id === 'cost-preview') {
    byId('settle-choice').replaceChildren(localText(cost ? msg('payConfirm', cost) : msg('skipConfirm')));
    byId(id).replaceChildren(localText(msg('myDecisionCost', cost, 4 * cost)));
    return;
  }
  byId(id).replaceChildren(localText(cost ? msg('cost', cost) : msg('zeroCost')));
}
const sliders = allocationControls('sliders', row => {
  preview('cost-preview', row);
  storeDraft(row);
});
const practice = allocationControls('practice-sliders', row => preview('practice-result', row));
byId('practice-zero').onclick = () => practice.set();

function openAllocation(round, draft) {
  const number = session.rounds.length + 1;
  byId('allocation-label').replaceChildren(localText(msg(number === roundLimit ? 'stageBLast' : 'stageBNumber', number, roundLimit)));
  coreLineup('base-record', round, 'base');
  for (const id of allIds.slice(0, playerIndex)) {
    byId('target-base-' + id).replaceChildren(localText(msg('targetBase', format(round.balances[id]))));
  }
  sliders.set(draft);
  showScreen('allocate');
}

async function submitPenalty() {
  if (savedState?.active?.checkpoint !== 'allocate') return;
  const row = sliders.read();
  if (!validRow(row, 4, 10) || row[3] !== 0) return;
  if (!await changeGame((state, reports) => {
    const run = state.active;
    const current = run.currentRound;
    run.bRounds.push({
      contributions: [...current.npcInputs, current.playerInput],
      points: [...current.npcPoints, row]
    });
    run.currentRound = null;
    run.checkpoint = 'reveal';
    if (run.bRounds.length === roundLimit) {
      run.reportId = newGameId();
      appendReport(state, reports, run.reportId, run.aRounds, run.bRounds);
    }
  })) return;
  const hasDeduction = savedState.active.bRounds.at(-1).points.some(row => row.some(Boolean));
  if (hasDeduction) window.gameAudio.coin('deduction');
  await renderSavedGame();
  if (hasDeduction) byId('penalty-lineup').classList.add('show-deduction');
}

function renderPenaltyResult(settled) {
  const { baseIncome, cost, loss, balances } = settled;
  coreBalance('penalty-balance', balances[playerIndex]);
  byId('penalty-equation').replaceChildren(localText(msg('myPenaltyMath', format(baseIncome[playerIndex]), cost[playerIndex], loss[playerIndex], format(balances[playerIndex]))));
  coreLineup('penalty-lineup', settled, 'finalAmount');
  byId('penalty-lineup').classList.remove('show-deduction');
  const spent = sum(cost), lost = sum(loss);
  byId('table-penalty').replaceChildren(localText(msg('tablePenaltyMath', spent, lost, spent + lost)));
  byId('penalty-details').open = false;
  byId('reveal-label').replaceChildren(localText(msg('roundLabel', msg('penaltyStage'), session.rounds.length, roundLimit)));
  table('decisions', msg('decisions'), [msg('giverArrow'), ...displayNames],
    displayOrder.map(i => [formalNames[i], ...displayOrder.map(j => i === j ? '—' : settled.points[i][j])]));
  memberTable('net', msg('breakdown'), [
    [msg('base'), settled.baseIncome], [msg('pcost'), settled.cost],
    [msg('ploss'), settled.loss], [msg('finalEarnings'), settled.balances]
  ]);
  byId('next-penalty').replaceChildren(localText(session.rounds.length === roundLimit ? msg('outcome') : msg('next')));
  showScreen('reveal');
}

function showPenaltyRules() {
  const example = widestRound(baseline);
  table('baseline-case', msg('widest', baseline.indexOf(example) + 1),
    [msg('player'), msg('contrib'), msg('income'), msg('versus')], displayOrder.map(i => [formalNames[i],
      example.contributions[i], format(example.balances[i]), format(example.balances[i] - example.balances[playerIndex])]));
  practice.set();
  showScreen('transition');
}

game.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button || playing || savingGame || button.disabled || button.closest('section').hidden) return;
  switch (button.dataset.action) {
    case 'rules':
      if (!savedState || !baseline) return;
      await advanceGame(state => {
        state.active ??= { schemaVersion: storageVersion, runId: newGameId(), stage: 'A',
          aRounds: baseline.map(round => round.contributions), bRounds: [], currentRound: null };
        state.active.checkpoint = 'transition';
      });
      byId('resume-penalty').hidden = !!savedState.active;
      break;
    case 'penalty':
      if (savedState?.active?.checkpoint !== 'transition') return;
      if (await changeGame(({ active }) => {
        active.stage = 'B';
        makeRound(active);
      })) {
        practiced = true;
        try { localStorage.setItem(practiceKey, '1'); } catch { /* Keep the unlock in memory. */ }
        await renderSavedGame();
      }
      break;
    case 'abstain':
      sliders.set();
      break;
    case 'settle':
      await submitPenalty();
      break;
    case 'next-penalty':
      if (savedState?.active?.checkpoint !== 'reveal') return;
      answer = null;
      if (session.rounds.length === roundLimit) {
        if (await changeGame(({ active }) => {
          active.stage = 'ending';
          active.checkpoint = 'ending';
        })) await openActiveOutcome(savedState.active, true);
      } else await advanceGame(({ active }) => makeRound(active));
      break;
  }
});

function corePortrait(id) {
  const portrait = document.createElement('span');
  portrait.className = 'core-portrait';
  const img = document.createElement('img');
  img.alt = '';
  img.src = 'assets/group.svg#' + ['yellow', 'green', 'red', 'blue'][id];
  img.style.left = -100 * id + '%';
  portrait.append(img);
  return portrait;
}

function coreBalance(container, balance) {
  const amount = document.createElement('strong');
  amount.append(localText(msg('amount', format(balance))));
  byId(container).replaceChildren(localText(msg('myHolding')), amount);
}

function coreLineup(container, round, balanceLabel) {
  const cards = allIds.map(id => {
    const card = document.createElement('div');
    if (id === playerIndex) card.className = 'mine';
    const name = document.createElement('strong');
    name.append(localText(formalNames[id]));
    const input = document.createElement('small');
    const balance = document.createElement('small');
    input.append(localText(msg('caption', msg('contrib'), msg('amount', round.contributions[id]))));
    balance.append(localText(msg('caption', msg(balanceLabel), msg('amount', format(round.balances[id])))));
    card.append(corePortrait(id), name, input, balance);
    const deduction = (round.cost?.[id] ?? 0) + (round.loss?.[id] ?? 0);
    if (deduction) {
      const marker = document.createElement('span');
      marker.className = 'core-deduction';
      marker.setAttribute('aria-hidden', 'true');
      marker.append(localText(msg('roundDeduction', deduction)));
      card.append(marker);
    }
    return card;
  });
  byId(container).replaceChildren(...cards);
}

function renderLessonLedger(round) {
  const amount = round.contributions[playerIndex];
  const retained = endowment - amount;
  coreBalance('lesson-balance', round.balances[playerIndex]);
  const flow = [
    ['retainedCoins', retained],
    ['treasuryInput', round.total],
    ['treasuryGrowth', round.pool],
    ['perShare', round.share]
  ];
  byId('lesson-flow').replaceChildren(...flow.map(([label, value]) => {
    const item = document.createElement('div');
    const coins = document.createElement('strong');
    coins.append(localText(msg('amount', format(value))));
    item.append(localText(msg(label)), coins);
    return item;
  }));
  byId('lesson-formula').replaceChildren(localText(msg('lessonEquation', endowment, amount, format(round.share), format(round.balances[playerIndex]))));
  byId('lesson-equation').open = false;
  coreLineup('balances', round, 'finalAmount');
}
