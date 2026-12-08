// Presentation only: the existing settlement and save paths own all round data.
const roundPalette = ['#a46f27', '#527658', '#a34e45', '#436b89'];
function cumulativeHoldings(rounds) {
  return allIds.map(id => rounds.reduce((total, round) => total + round.balances[id], 0));
}
function displayAmount(value, compact = false) {
  const text = localText(msg(compact && storagePrefix === 'doubleLoss.mobile.' ? 'compactAmount' : 'amount', format(value)));
  if (storagePrefix !== 'doubleLoss.mobile.') return text;
  const amount = document.createElement('span');
  amount.className = 'coin-amount';
  amount.append(text);
  return amount;
}
function roundValue(label, value, { unit = true } = {}) {
  const row = document.createElement('div');
  const name = document.createElement('small');
  const amount = document.createElement('b');
  name.append(localText(msg(label === 'contrib' && storagePrefix === 'doubleLoss.mobile.' ? 'cardInput' : label)));
  amount.append(unit ? displayAmount(value) : format(value));
  row.append(name, amount);
  return row;
}
function roundBar(value, maximum) {
  const bar = document.createElement('span');
  const fill = document.createElement('i');
  bar.className = 'round-bar';
  bar.setAttribute('aria-hidden','true');
  fill.style.width = 100 * value / (maximum || 1) + '%';
  bar.append(fill);
  return bar;
}
function renderRoundCards(container, content) {
  const cards = displayOrder().map(id => {
    const card = document.createElement('div');
    card.dataset.slot = id;
    card.style.setProperty('--role-ink', roundPalette[roster[id]]);
    card.classList.toggle('mine', id === playerIndex);
    const name = document.createElement('strong');
    name.append(localText(formalNames[id]));
    card.append(corePortrait(id), name, ...content(id));
    return card;
  });
  byId(container).replaceChildren(...cards);
}
function renderRoundResult(round, cumulative) {
  const retained = endowment - round.contributions[playerIndex];
  renderRoundCards('balances', id => {
    const rows = [roundValue('contrib', round.contributions[id]),
      roundValue(cumulative ? 'roundHolding' : 'finalAmount', round.balances[id])];
    if (cumulative) rows.push(roundValue('journalBalances', cumulative[id]), roundBar(cumulative[id], Math.max(...cumulative)));
    return rows;
  });
  coreBalance('lesson-balance', round.balances[playerIndex]);
  const holding = round.balances[playerIndex];
  const segments = () => Array.from({length:20}, (_, i) => {
    const coin = document.createElement('i');
    const proportion = 20 * retained / holding;
    coin.style.setProperty('--kept', Math.max(0, Math.min(1, proportion - i)) * 100 + '%');
    return coin;
  });
  for (const id of ['holding', 'settlement']) {
    const bar = byId(id + '-coins');
    if (mobilePresentation) {
      bar.style.setProperty('--kept', (holding ? retained / holding : 0) * 100 + '%');
      byId(id + '-sources').replaceChildren(roundValue('holdingKept', retained), roundValue('holdingReturned', round.share));
    } else {
      bar.replaceChildren(...segments());
    }
  }
  for (const id of ['holding-equation', 'settlement-holding'])
    byId(id).replaceChildren(roundValue('retainedCoins', retained), document.createTextNode('+'),
      roundValue('perShare', round.share), document.createTextNode('='), roundValue('finalAmount', holding));
  const flow = [roundValue('treasuryInput', round.total), document.createTextNode('×1.6 →'),
    roundValue('treasuryGrowth', round.pool), document.createTextNode('÷4 →'), roundValue('perShare', round.share)];
  byId('settlement-flow').replaceChildren(...flow);
  byId('settlement-equation').replaceChildren(localText(msg('lessonEquation', endowment, round.contributions[playerIndex],
    format(round.share), format(round.balances[playerIndex]))));
}
byId('open-settlement').addEventListener('click', () => byId('settlement-dialog').showModal());

async function askAfterTeaching() {
  const alternate = byId('continue-original');
  alternate.hidden = false;
  const dialog = byId('restart-dialog');
  try {
    await askToReplace('lesson');
    return dialog.returnValue === 'restart' || dialog.returnValue === 'continue' ? dialog.returnValue : 'cancel';
  } finally {
    alternate.hidden = true;
  }
}

let journalMode = 'inputs';
let journalRound = 0;
function openRoundJournal() {
  journalMode = 'inputs';
  journalRound = baseline.length - 1;
  const max = Math.max(...cumulativeHoldings(baseline));
  const totals = cumulativeHoldings(baseline);
  renderRoundCards('journal-totals', id => [roundValue('journalBalances', totals[id]), roundBar(totals[id], max)]);
  const averages = summarizeRounds(baseline).averageInputs;
  byId('averages').replaceChildren(...displayOrder().map(id => {
    const row = document.createElement('div');
    if (storagePrefix === 'doubleLoss.mobile.') {
      row.style.setProperty('--role-ink', roundPalette[roster[id]]);
      row.style.setProperty('--role-paper', ['#f6e8cf', '#e4eddf', '#f2dfda', '#e1eaf0'][roster[id]]);
    }
    row.append(localText(formalNames[id]), roundValue('contrib', averages[id]));
    return row;
  }));
  byId('journal-rounds').replaceChildren(...baseline.map((_, index) => {
    const button = document.createElement('button');
    button.className = 'secondary';
    button.type = 'button';
    button.textContent = 'A' + (index + 1);
    button.addEventListener('click', () => { journalRound = index; renderRoundJournal(); });
    return button;
  }));
  renderRoundJournal();
}
function chartNode(tag, attributes) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key,value);
  return node;
}
function renderRoundJournal() {
  for (const button of byId('statistics').querySelectorAll('[data-journal-mode]'))
    button.setAttribute('aria-pressed', String(button.dataset.journalMode === journalMode));
  for (const [index, button] of [...byId('journal-rounds').children].entries())
    button.setAttribute('aria-pressed', String(index === journalRound));
  const rounds = baseline.map((round, index) => journalMode === 'inputs' ?
    round.contributions : cumulativeHoldings(baseline.slice(0,index + 1)));
  const max = journalMode === 'inputs' ? endowment : Math.ceil(Math.max(...rounds.at(-1)) / 10) * 10;
  const x = i => 26 + 59 * i;
  const y = value => 116 - 100 * value / (max || 1);
  const svg = chartNode('svg',{viewBox:'0 0 342 133','aria-hidden':'true'});
  for (const tick of [0, max / 2, max]) {
    svg.append(chartNode('line',{x1:26,x2:321,y1:y(tick),y2:y(tick),stroke:'#d4d1c4'}));
    const label = chartNode('text',{x:0,y:y(tick)+4});
    label.textContent = tick;
    svg.append(label);
  }
  svg.append(chartNode('line',{x1:x(journalRound),x2:x(journalRound),y1:12,y2:120,stroke:'#8e9c80','stroke-dasharray':'3 3'}));
  const mobile = storagePrefix === 'doubleLoss.mobile.';
  const drawOrder = displayOrder();
  if (mobile) drawOrder.push(drawOrder.shift());
  for (const id of drawOrder) {
    const ink = roundPalette[roster[id]];
    svg.append(chartNode('polyline',{points:rounds.map((r,i)=>x(i)+','+y(r[id])).join(' '),fill:'none',stroke:ink,'stroke-width':2,...(mobile && id === playerIndex ? {'stroke-dasharray':'5 3'} : {})}));
    for (const [i, round] of rounds.entries())
      svg.append(chartNode('circle',{cx:x(i),cy:y(round[id]),r:i===journalRound?5:2.5,fill:ink,...(mobile && id === playerIndex ? {stroke:'#faf8ef','stroke-width':1} : {})}));
  }
  byId('chart').replaceChildren(svg);
  byId('journal-values').replaceChildren(...displayOrder().map(id => {
    const item = document.createElement('div');
    item.style.setProperty('--role-ink',roundPalette[roster[id]]);
    const label = document.createElement('b');
    label.append(localText(formalNames[id]));
    item.append(label, displayAmount(rounds[journalRound][id]));
    return item;
  }));
}
for (const button of byId('statistics').querySelectorAll('[data-journal-mode]')) {
  button.addEventListener('click', () => {
    journalMode = button.dataset.journalMode;
    renderRoundJournal();
  });
}
