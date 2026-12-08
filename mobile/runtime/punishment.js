// Matrix rows give points, columns receive them. Indices match the illustration.
const sum = values => values.reduce((a, b) => a + b, 0);
const allIds = [0, 1, 2, playerIndex];
const displayNames = () => displayOrder().map(id => formalNames[id]);
const baselineKey = storageKey('baseline.v1');
const practiceKey = storageKey('penaltyPractice.v1');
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
    values.forEach((value, index) => {
      const cell = row.insertCell();
      if (storagePrefix === 'doubleLoss.mobile.' && index > 0 && /^[-−]\d/.test(String(value))) cell.className = 'numeric-loss';
      cell.append(localText(value));
    });
  });
  byId(id).replaceChildren(node);
}

function memberTable(id, caption, metrics) {
  table(id, caption, [msg('metric'), ...displayNames()], metrics.map(([name, values]) =>
    [storagePrefix === 'doubleLoss.mobile.' && name.key === 'contrib' ? msg('cardInput') : name,
      ...displayOrder().map(i => values[i].toFixed(1))]));
  const lastMetric = metrics.at(-1)?.[0]?.key;
  if (storagePrefix === 'doubleLoss.mobile.' && ['finalEarnings', 'penaltyFinalHolding'].includes(lastMetric))
    byId(id).querySelector('tbody tr:last-child')?.classList.add('final-metric');
}

function widestRound(rounds) {
  const gap = r => Math.max(...r.contributions) - Math.min(...r.contributions);
  return rounds.reduce((best, r) => gap(r) > gap(best) ? r : best);
}

function allocationControls(container, onChange) {
  const row = [0, 0, 0, 0];
  const fields = new Map(allIds.filter(id => id !== playerIndex).map(id => {
    const output = document.createElement('span');
    const input = document.createElement('input');
    Object.assign(input, { type: 'range', min: 0, max: 10, step: 1, value: 0 });
    localAttribute(input, 'aria-label', msg('pointsFor', formalNames[id]));
    input.oninput = update;
    const field = document.createElement('div');
    field.className = 'penalty-field';
    const name = document.createElement('b');
    const control = document.createElement('div');
    control.className = 'penalty-range';
    const step = (value, message, symbol) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'secondary';
      button.textContent = symbol;
      button.onclick = () => { input.valueAsNumber += value; update(); };
      button.dataset.label = message;
      return button;
    };
    const less = step(-1,'penaltyDecrease','−');
    const more = step(1,'penaltyIncrease','＋');
    control.append(less,input,more);
    field.append(name,output,control);
    return [id,{ input, output, id, name, less, more, element: field }];
  }));
  function update() {
    for (const { input, output, id, less, more } of fields.values()) {
      row[id] = input.valueAsNumber;
      const pointsLabel = storagePrefix === 'doubleLoss.mobile.' ? 'cardPoints' : 'penaltyPoints';
      output.replaceChildren(localText(msg(pointsLabel, row[id])));
      less.disabled = row[id] === 0;
      more.disabled = row[id] === 10;
    }
    onChange(row.slice());
  }
  function set(values = []) {
    for (const id of displayOrder().slice(1)) {
      const { input, name, less, more, element } = fields.get(id);
      input.value = values[id] ?? 0;
      byId(container).append(element);
      name.replaceChildren(localText(formalNames[id]));
      localAttribute(input, 'aria-label', msg('pointsFor',formalNames[id]));
      for (const button of [less, more])
        localAttribute(button,'aria-label',msg(button.dataset.label,formalNames[id]));
    }
    update();
  }
  return { set, read: () => row.slice() };
}

let practiceCards;
let allocationCards;

function penaltyPreviewCards(container, round) {
  const views = [];
  renderRoundCards(container, id => {
    const mobile = storagePrefix === 'doubleLoss.mobile.';
    const original = document.createElement(mobile ? 'small' : 's');
    const arrow = mobile ? null : document.createElement('span');
    const current = document.createElement('strong');
    const account = document.createElement('div');
    account.className = 'preview-account';
    if (mobile) {
      const value = document.createElement('span');
      value.className = 'preview-original-value';
      value.textContent = format(round.balances[id]);
      original.append(localText(msg('previewOriginal')), ' ', value);
      account.append(original, current);
    } else {
      arrow.textContent = ' → ';
      original.append(displayAmount(round.balances[id]));
      account.append(original, arrow, current);
    }
    const loss = document.createElement('b');
    loss.className = 'preview-loss';
    const bar = document.createElement('div');
    bar.className = 'preview-bar';
    bar.setAttribute('aria-hidden','true');
    const coin = document.createElement('i');
    coin.className = 'preview-coin';
    coin.setAttribute('aria-hidden','true');
    views[id] = { original, arrow, current, loss, bar, coin };
    const input = mobile ? roundValue('cardInput', round.contributions[id], { unit: false })
      : roundValue('contrib', round.contributions[id]);
    if (mobile) input.className = 'preview-input';
    return [input, account, bar, loss, coin];
  });
  for (const [id, view] of views.entries()) {
    view.portrait = [...byId(container).children].find(card => Number(card.dataset.slot) === id).querySelector('img');
    if (!view.arrow) view.portrait.parentElement.append(view.coin);
  }
  return { round, views };
}

function showPenaltyPreview(cards, row) {
  const cost = sum(row);
  for (const [id, view] of cards.views.entries()) {
    const base = cards.round.balances[id];
    const lost = id === playerIndex ? cost : 3 * row[id];
    const changed = lost !== (view.previous ?? 0);
    if (view.arrow) view.original.hidden = view.arrow.hidden = lost === 0;
    const balance = base - lost;
    if (view.arrow) {
      view.current.replaceChildren(displayAmount(balance, true));
      view.loss.replaceChildren(localText(msg(lost ? 'penaltyHit' : 'amount', lost)));
    } else {
      view.current.textContent = balance < 0 ? '−' + format(-balance) : format(balance);
      view.current.classList.toggle('numeric-loss', balance < 0);
      view.loss.replaceChildren(localText(msg('cardLoss')), ' ', lost ? '−' + format(lost) : '0');
    }
    view.loss.classList.toggle('has-loss',lost > 0);
    view.bar.style.setProperty('--remaining',100 * Math.max(0,base - lost) / (base || 1) + '%');
    const color = roster[id];
    const asset = 'assets/group.svg#' + colors[color] + (lost ? '-loss' : '');
    if (view.portrait.getAttribute('src') !== asset) view.portrait.src = asset;
    if (changed && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const path = [{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(12px)' }];
      view.coin.animate(lost > view.previous || view.previous === undefined ? path : path.reverse(), {duration:260});
    }
    view.previous = lost;
  }
  return cost;
}

function renderPreviewCost(id, cost) {
  const target = byId(id);
  if (storagePrefix !== 'doubleLoss.mobile.') {
    target.replaceChildren(localText(msg('myDecisionCost', cost, 4 * cost)));
    return;
  }
  const spending = document.createElement('span');
  spending.append(localText(msg('previewSpending', cost)));
  const loss = document.createElement('span');
  const value = document.createElement('span');
  value.className = 'semantic-run';
  value.append(localText(msg('mobilePreviewLossValue', 4 * cost)));
  const lead = document.createElement('span');
  lead.className = 'semantic-run';
  lead.append(localText(msg('mobilePreviewLossLead')));
  loss.append(lead, value);
  target.replaceChildren(spending, loss);
}

const sliders = allocationControls('sliders', row => {
  const cost = showPenaltyPreview(allocationCards,row);
  const mobile = storagePrefix === 'doubleLoss.mobile.';
  const label = cost ? msg(mobile ? 'mobilePayConfirm' : 'payConfirm', cost)
    : msg(mobile ? 'mobileSkipConfirm' : 'skipConfirm');
  byId('settle-choice').replaceChildren(localText(label));
  renderPreviewCost('cost-preview', cost);
  storeDraft(row);
});
const practice = allocationControls('practice-sliders', row => {
  const cost = showPenaltyPreview(practiceCards,row);
  renderPreviewCost('practice-result', cost);
});
byId('practice-zero').onclick = () => practice.set();

function openAllocation(round, draft) {
  const number = session.rounds.length + 1;
  byId('allocation-label').replaceChildren(localText(msg(number === roundLimit ? 'stageBLast' : 'stageBNumber', number, roundLimit)));
  allocationCards = penaltyPreviewCards('base-record',round);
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
      appendReport(state, reports, run.reportId, run.aRounds, run.bRounds, run.roster);
    }
  })) return;
  const hasDeduction = savedState.active.bRounds.at(-1).points.some(row => row.some(Boolean));
  if (hasDeduction) window.gameAudio.coin('deduction');
  await renderSavedGame();
  if (hasDeduction && (!mobilePresentation || (!byId('reveal').hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches)))
    byId('penalty-lineup').classList.add('show-deduction');
}

if (mobilePresentation) byId('penalty-lineup').addEventListener('animationend', event => {
  if (event.animationName === 'coin-loss' && event.target.classList.contains('core-deduction'))
    event.currentTarget.classList.remove('show-deduction');
});

function renderMobileEquation(id, terms, operator, { total = true, equals = true } = {}) {
  const equation = byId(id);
  equation.classList.add('mobile-equation');
  const parts = terms.flatMap(([label, value], index) => {
    const last = total && index === terms.length - 1;
    const term = document.createElement('span');
    term.className = last ? 'term equals-term' : 'term';
    const amount = document.createElement('b');
    amount.append(displayAmount(value));
    term.append(localText(msg(label)), amount);
    return index && (!last || equals) ? [document.createTextNode(last ? '=' : operator), term] : [term];
  });
  equation.replaceChildren(...parts);
}
function renderPenaltyResult(settled) {
  const { baseIncome, cost, loss, balances } = settled;
  coreBalance('penalty-balance', balances[playerIndex]);
  byId('penalty-equation').replaceChildren(localText(msg('myPenaltyMath', format(baseIncome[playerIndex]), cost[playerIndex], loss[playerIndex], format(balances[playerIndex]))));
  coreLineup('penalty-lineup', settled, 'finalAmount');
  byId('penalty-lineup').classList.remove('show-deduction');
  const spent = sum(cost), lost = sum(loss);
  byId('table-penalty').replaceChildren(localText(msg('tablePenaltyMath', spent, lost, spent + lost)));
  if (storagePrefix === 'doubleLoss.mobile.') {
    const personal = [['penaltyBaseTerm', baseIncome[playerIndex]], ['yourSpending', cost[playerIndex]],
      ['yourPunishmentLoss', loss[playerIndex]]];
    renderMobileEquation('penalty-equation', personal, '−', { total: false });
    renderMobileEquation('penalty-detail-equation', [...personal, ['penaltyFinalHolding', balances[playerIndex]]], '−');
    renderMobileEquation('table-penalty', [['tableSpending', spent], ['tablePunishmentLoss', lost], ['penaltyTableTerm', spent + lost]], '+', { equals: false });
    byId('penalty-balance').classList.toggle('negative-holding', balances[playerIndex] < 0);
    const otherPunishment = byId('first-round-other-punishment');
    const otherPoints = spent - cost[playerIndex];
    otherPunishment.hidden = session.rounds.length !== 1;
    otherPunishment.replaceChildren(localText(otherPoints ? msg('otherPunishmentPoints', otherPoints, otherPoints * 4) : msg('noOtherPunishment')));
    // Derive the first occurrence from the formal rounds, including resumed saves.
    const firstNegative = session.rounds.findIndex(round => round.balances.some(value => value < 0));
    byId('first-negative-holdings').hidden = firstNegative !== session.rounds.length - 1;
  }
  const details = byId('penalty-details');
  if (details.open) details.close();
  const cumulative = cumulativeHoldings(session.rounds);
  const domain = [Math.min(0,...cumulative), Math.max(0,...cumulative)];
  for (const card of byId('penalty-lineup').children) {
    const id = Number(card.dataset.slot);
    const deduction = cost[id] + loss[id];
    card.append(roundValue('journalBalances',cumulative[id]), signedHoldingBar(cumulative[id],domain));
    const deductionRow = roundValue('roundPenaltyDeduction', deduction);
    if (mobilePresentation && deduction) {
      const amount = deductionRow.querySelector('b');
      amount.classList.add('deduction-amount');
      const marker = document.createElement('span');
      marker.className = 'core-deduction';
      marker.setAttribute('aria-hidden', 'true');
      marker.textContent = '−' + deduction;
      amount.append(marker);
    }
    card.append(deductionRow);
  }
  byId('reveal-label').replaceChildren(localText(msg('roundLabel', msg('penaltyStage'), session.rounds.length, roundLimit)));
  const mobile = storagePrefix === 'doubleLoss.mobile.';
  const matrixCaption = mobile ? 'penaltyMatrixCaption' : 'matrixTitle';
  table('decisions', msg(matrixCaption), [msg('giverArrow'), ...displayNames()],
    displayOrder().map(i => [formalNames[i], ...displayOrder().map(j => i === j ? '—' : settled.points[i][j])]));
  memberTable('net', msg('breakdown'), [
    [msg('base'), settled.baseIncome], [msg('pcost'), settled.cost],
    [msg(mobile ? 'penaltyLossShort' : 'ploss'), settled.loss],
    [msg(mobile ? 'penaltyFinalHolding' : 'finalEarnings'), settled.balances]
  ]);
  byId('next-penalty').replaceChildren(localText(session.rounds.length === roundLimit ? msg('continue') : msg('next')));
  showScreen('reveal');
}

function showPenaltyRules() {
  const example = widestRound(baseline);
  byId('baseline-case').replaceChildren(localText(msg('practiceRoundGap',baseline.indexOf(example) + 1)));
  practiceCards = penaltyPreviewCards('practice-preview',example);
  practice.set();
  showScreen('transition');
}

game.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button || playing || savingGame || button.disabled || button.closest('section').hidden) return;
  switch (button.dataset.action) {
    case 'open-effort':
      if (savedState?.active?.checkpoint !== 'statistics') return;
      await advanceGame(({ active }) => {
        active.checkpoint = 'transition';
        active.transitionPage = 'effort';
      });
      break;
    case 'show-rights':
      if (savedState?.active?.transitionPage !== 'effort') return;
      await advanceGame(({ active }) => { active.transitionPage = 'rights'; });
      break;
    case 'show-practice':
      if (savedState?.active?.transitionPage !== 'rights') return;
      await advanceGame(({ active }) => { delete active.transitionPage; });
      break;
    case 'rules':
      if (!savedState || !baseline) return;
      await advanceGame(state => {
        state.active ??= { schemaVersion: storageVersion, runId: newGameId(), stage: 'A',
          aRounds: baseline.map(round => round.contributions), bRounds: [], currentRound: null };
        state.active.checkpoint = 'transition';
        delete state.active.transitionPage;
      });
      byId('resume-penalty').hidden = !!savedState.active;
      break;
    case 'penalty':
      if (savedState?.active?.checkpoint !== 'transition' || savedState.active.transitionPage) return;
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
          active.endingPage = 'resistance';
        })) await renderSavedGame();
      } else await advanceGame(({ active }) => makeRound(active));
      break;
    case 'show-outcome':
      if (savedState?.active?.endingPage !== 'resistance') return;
      if (await changeGame(({ active }) => { delete active.endingPage; }))
        await openActiveOutcome(savedState.active,true);
      break;
  }
});

byId('open-penalty-details').onclick = () => byId('penalty-details').showModal();

function signedHoldingBar(value, [low, high]) {
  const bar = document.createElement('div');
  const fill = document.createElement('i');
  const width = high - low || 1;
  bar.className = 'reveal-holding-bar';
  bar.setAttribute('aria-hidden','true');
  bar.style.setProperty('--zero',-100 * low / width + '%');
  fill.style.left = 100 * (Math.min(0,value) - low) / width + '%';
  fill.style.width = 100 * Math.abs(value) / width + '%';
  fill.classList.toggle('negative',value < 0);
  bar.append(fill);
  return bar;
}

function corePortrait(id) {
  const portrait = document.createElement('span');
  portrait.className = 'core-portrait';
  const img = document.createElement('img');
  img.alt = '';
  img.src = 'assets/group.svg#' + colors[roster[id]];
  img.style.left = -(100 * roster[id]) + '%';
  portrait.append(img);
  return portrait;
}

function coreBalance(container, balance) {
  const amount = document.createElement('strong');
  amount.append(localText(msg('amount', format(balance))));
  byId(container).replaceChildren(localText(msg('myHolding')), amount);
}

function coreLineup(container, round, balanceLabel) {
  const cards = displayOrder().map(id => {
    
    const card = document.createElement('div');
    card.dataset.slot = id;
    if (storagePrefix === 'doubleLoss.mobile.') card.style.setProperty('--role-ink', roundPalette[roster[id]]);
    if (id === playerIndex) card.className = 'mine';
    const name = document.createElement('strong');
    name.append(localText(formalNames[id]));
    const input = document.createElement('small');
    const balance = document.createElement('small');
    input.append(localText(msg('caption', msg('contrib'), msg('amount', round.contributions[id]))));
    balance.append(localText(msg('caption', msg(balanceLabel), msg('amount', format(round.balances[id])))));
    card.append(corePortrait(id), name, input, balance);
    const deduction = (round.cost?.[id] ?? 0) + (round.loss?.[id] ?? 0);
    if (deduction && !mobilePresentation) {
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


function renderOrderedCrew(container, mapping = roster) {
  const order = displayOrder(mapping).map(id => mapping[id]);
  const signature = order.join(',');
  if (container.dataset.order === signature) return;
  container.dataset.order = signature;
  const ground = document.createElement('img');
  ground.className = 'crew-ground';
  ground.src = 'assets/group.svg#' + (storagePrefix === 'doubleLoss.mobile.' ? 'mobile-ground' : 'ground');
  ground.alt = '';
  const figures = order.map((color, position) => {
    const frame = document.createElement('span');
    frame.className = 'crew-frame';
    if (container.classList.contains('curtain-crew')) frame.classList.add('cast-member');
    frame.style.setProperty('--crew-position', position);
    frame.style.setProperty('--crew-color', color);
    const image = document.createElement('img');
    image.src = 'assets/group.svg#' + colors[color] + (container.dataset.crewExpression === 'flat' ? '-flat' : '');
    image.alt = '';
    frame.append(image);
    return frame;
  });
  container.replaceChildren(ground, ...figures);
}
