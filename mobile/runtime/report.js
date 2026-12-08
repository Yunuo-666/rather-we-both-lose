// Save the decisions, then use the game's settlement rules to reconstruct the report.
const reportKey = storageKey('report.v1');
const viewingKey = storageKey('viewingReport');
let report = null;
let reportId = null;

function showReportError() {
  byId('report-error').hidden = false;
}

function appendReport(state, reports, id, before, after, roster) {
  reports.add({ schemaVersion: storageVersion, reportId: id, before, after, roster }, id);
  state.latest = id;
}

function legacyReport() {
  const raw = localStorage.getItem(reportKey);
  if (raw === null) return null;
  const data = JSON.parse(raw);
  if (!validA(data?.before) || data.before.length !== 6 ||
      !validB(data.after) || data.after.length !== 6) throw new Error('invalid legacy report');
  return data;
}

async function selectReport(id) {
  try {
    const snapshot = await loadGameReport(id);
    report = [snapshot.before.map(calculateRound), snapshot.after.map(decodeB)];
    reportId = id;
    useRoster(snapshot.roster);
    return true;
  } catch {
    showReportError();
    return false;
  }
}


function canResumeExperiment(run) {
  return Boolean(run && run.checkpoint !== 'ending' &&
    (storagePrefix !== 'doubleLoss.mobile.' || run.bRounds.length < roundLimit));
}

function syncHomeStart() {
  const unavailable = !gameInitialized || storageFailed;
  const active = savedState?.active;
  const homeCrew = byId('home-crew');
  if (!mobilePresentation) {
    homeCrew.hidden = !active;
    byId('title').querySelector('img.group').hidden = Boolean(active);
    if (active) renderOrderedCrew(homeCrew, active.roster ?? legacyRoster);
  }
  const unfinished = canResumeExperiment(active);
  const eligible = tutorialCompleted || Boolean(savedState?.latest);
  const start = byId('home-teaching');
  start.classList.toggle('secondary', unfinished || eligible);
  start.replaceChildren(localText(msg(unfinished || eligible ? 'replayTeaching' : 'start')));
  byId('returning-entry').hidden = !unfinished && !eligible;
  byId('returning-entry').classList.toggle('secondary', unfinished);
  byId('returning-entry').disabled = unavailable;
  byId('home-progress').hidden = !unfinished;
  if (unfinished) {
    const rounds = active.stage === 'A' ? active.aRounds : active.bRounds;
    const n = Math.min(roundLimit, rounds.length + (['result','reveal'].includes(active.checkpoint) ? 0 : 1));
    byId('home-progress').replaceChildren(localText(msg('savedRound', active.stage, n, msg('checkpoint_' + (active.transitionPage ?? active.checkpoint)))));
  }
  const formal = byId('enter-formal');
  formal.disabled = unavailable || !tutorialCompleted;
  formal.replaceChildren(localText(msg('startFormalLesson')));
  byId('lesson-done').replaceChildren(localText(msg(unfinished ? 'lessonResume' : 'complete')));
  byId('resume-game').hidden = !unfinished;
  byId('resume-game').disabled = unavailable;
}

function renderSaveProgress(container,run) {
  container.replaceChildren();
  if (!run) return;
  const a = run.aRounds.length, b = run.bRounds.length;
  const index = Math.min(6,(run.stage==='A'?a:b)+(['result','reveal'].includes(run.checkpoint)?0:1));
  const progress = document.createElement('p');
  progress.append(localText(msg('savedRound',run.stage,index,msg('checkpoint_'+(run.transitionPage??run.checkpoint)))),
    ' · ',localText(msg('saveRounds',a+b)));
  const bars = document.createElement('div');
  bars.className = 'save-progress';
  bars.setAttribute('aria-hidden','true');
  for(let i=0;i<12;i++){
    const cell = document.createElement('i');
    if(i<6?a>i:b>i-6)cell.className=i<6?'stage-a':'stage-b';
    bars.append(cell);
  }
  container.append(progress,bars);
}
const savesDialog = byId('saves-dialog');
for (const id of ['close-saves', 'close-saves-bottom']) {
  const button = byId(id);
  if (button) button.onclick = () => savesDialog.close();
}
byId('open-saves').onclick = () => {
  if (!gameInitialized || storageFailed || savingGame || savesDialog.open) return;
  savesDialog.showModal();
  renderSaves();
};
let saveReadVersion = 0;
async function renderSaves() {
  const version = ++saveReadVersion;
  const content = byId('saves-content');
  content.replaceChildren(localText(msg('savesLoading')));
  const mobile = storagePrefix === 'doubleLoss.mobile.';
  const entry = (label, latest, onClick) => {
    const row = document.createElement('div');
    row.className = 'save-row';
    const button = document.createElement('button');
    button.append(localText(msg('openSaveReport')));
    button.onclick = onClick;
    if (mobile) {
      const name = document.createElement('div');
      name.className = 'save-report-name';
      name.append(localText(msg('savesReport', label, '')));
      if (latest) {
        const status = document.createElement('small');
        status.append(localText(msg('savesLatestLabel')));
        name.append(status);
      }
      row.append(name, button);
    } else row.append(localText(msg('savesReport', label, latest ? msg('savesLatest') : '')), button);
    return row;
  };
  const heading = key => {
    const node = document.createElement('h3');
    node.append(localText(msg(key)));
    return node;
  };
  try {
    const state = await loadGameState();
    const ids = await listGameReports();
    if (!savesDialog.open || version !== saveReadVersion) return;
    const rows = [heading('savesActive')];
    const active = state.active;
    if (canResumeExperiment(active) && active.bRounds.length < roundLimit) {
      const card = document.createElement('div');card.className='active-save';
      renderSaveProgress(card,active);
      const resume = document.createElement('button');resume.append(localText(msg('continueSave')));
      resume.onclick=async()=>{
        if(savingGame||!savesDialog.open)return;
        try {
          savedState=await loadGameState();
          if(!savesDialog.open) return;
          if(savedState.active?.runId!==active.runId || savedState.revision!==state.revision){await renderSaves();return;}
          savesDialog.close();clearEndingView();await renderSavedGame();
        }catch{await renderSaves();}
      };
      card.append(resume);rows.push(card);
    }else rows.push(localText(msg('savesNoActive')));
    const historyHeading = rows.length;
    rows.push(heading('savesCompleted'));
    if (ids.length) rows.push(...ids.map((id, index) =>
      entry(index + 1, id === state.latest, async () => {
        if (!await selectReport(id)) {
          const notice = document.createElement('p');
          notice.append(localText(msg('reportReadError')));
          content.prepend(notice);
          return;
        }
        savesDialog.close();
        answer = null;
        showComparison();
      })));
    if(!ids.length)rows.push(localText(msg('savesNoHistory')));
    if (mobile) {
      const group = entries => {
        const section = document.createElement('section');
        section.className = 'saves-group';
        section.append(...entries);
        return section;
      };
      content.replaceChildren(group(rows.slice(0, historyHeading)), group(rows.slice(historyHeading)));
    } else content.replaceChildren(...rows);
  } catch (error) {
    if (!savesDialog.open || version !== saveReadVersion) return;
    const retry=document.createElement('button');retry.className='secondary';retry.append(localText(msg('retry')));retry.onclick=renderSaves;
    content.replaceChildren(localText(msg('reportReadError')),retry);
  }
};

function reportStats(rounds) {
  const stats = summarizeRounds(rounds);
  const totals = key => allIds.map(i => sum(rounds.map(r => r[key]?.[i] ?? 0)));
  const final = totals('balances');
  const profit = final.map(n => n - endowment * rounds.length);
  return { ...stats, final, profit, groupProfit: sum(profit), costs: totals('cost'),
    losses: totals('loss'), received: totals('received') };
}

function difference(before, after, digits = 1) {
  const delta = Number((after - before).toFixed(digits));
  if (!delta) return msg('unchanged');
  return msg(delta > 0 ? 'up' : 'down', Math.abs(delta).toFixed(digits));
}

function contributionBars(container, values) {
  container.replaceChildren();
  values.forEach((n, i) => {
    const row = document.createElement('div');
    row.className = 'report-bar';
    const track = document.createElement('span');
    const bar = document.createElement('i');
    bar.style.width = (n * 100 / endowment) + '%';
    track.append(bar);
    row.append(localText(msg(i ? 'with' : 'without')), track, localText(msg('amount', n.toFixed(1))));
    container.append(row);
  });
}

function recordBlock(parent, id) {
  const node = document.createElement('div');
  node.id = id;
  parent.append(node);
  return id;
}

function renderRecords(stages, stats) {
  const parent = byId('records');
  parent.replaceChildren();
  stages.forEach((rounds, stage) => {
    const s = stats[stage];
    const phase = stage ? msg('with') : msg('without');
    const average = values => values.map(n => n / rounds.length);
    memberTable(recordBlock(parent, 'members-' + stage), msg('sixRecord', phase), [
      [msg('avgInput'), s.averageInputs], [msg('avgCost'), average(s.costs)],
      [msg('avgReceived'), average(s.received)], [msg('totalCost'), s.costs],
      [msg('totalLoss'), s.losses], [msg('totalEarned'), s.final], [msg('totalNet'), s.profit]
    ]);
    const note = document.createElement('p');
    note.replaceChildren(localText(msg('stageNote', phase, (sum(s.averageInputs.slice(0, playerIndex)) / 3).toFixed(1),
      s.groupEarnings.toFixed(1), s.groupProfit.toFixed(1))));
    parent.append(note);
    rounds.forEach((r, index) => {
      const details = document.createElement('details');
      details.id = 'record-details-' + stage + '-' + index;
      const summary = document.createElement('summary');
      const roundId = archiveRound(stage * roundLimit + index);
      summary.replaceChildren(localText(mobilePresentation ? msg('selectedLedger', roundId) : msg('recordRound', phase, index + 1)));
      details.append(summary);
      parent.append(details);
      const prefix = 'record-' + stage + '-' + index;
      const metrics = [[msg('contrib'), r.contributions]];
      if (r.points) metrics.push([msg('basePay'), r.baseIncome], [msg('spent'), r.cost], [msg('lost'), r.loss]);
      metrics.push([msg('paid'), r.balances], [msg('roundNet'), r.balances.map(n => n - endowment)]);
      memberTable(recordBlock(details, prefix), mobilePresentation ? msg('selectedLedger', roundId) : msg('eachRecord'), metrics);
      const group = document.createElement('p');
      group.replaceChildren(localText(msg('groupRecord', (sum(r.balances) - endowment * allIds.length).toFixed(1), sum(r.cost ?? []), sum(r.cost ?? []))));
      details.append(group);
      if (r.points) table(recordBlock(details, prefix + '-points'), mobilePresentation ? msg('selectedMatrix', roundId) : msg('points'), [msg('giver'), ...displayNames()],
        displayOrder().map(i => [formalNames[i], ...displayOrder().map(j => i === j ? '—' : r.points[i][j])]));
    });
  });
  const heading = document.createElement('h3');
  heading.replaceChildren(localText(msg('roundGroup')));
  parent.prepend(heading);
  const chart = document.createElement('div');
  heading.after(chart);
  stats[0].groupInputs.forEach((n, i) => {
    const label = document.createElement('strong');
    label.replaceChildren(localText(msg('round', i + 1)));
    const pair = document.createElement('div');
    contributionBars(pair, [n, stats[1].groupInputs[i]]);
    chart.append(label, pair);
  });
}


const archiveTabs = ['overview', 'people', 'journal', 'costs'];
const archiveColors = ['#d9ad70', '#9caf9e', '#d7a396', '#9cadbf'];
const archiveText = (key, ...args) => translate(msg(key, ...args));
const archiveNumber = value => String(Number(value.toFixed(2)));
const archiveRound = i => (i < roundLimit ? 'A' : 'B') + (i % roundLimit + 1);
const archiveName = i => translate(formalNames[i]);
let archiveView;
let archiveOrigin;
let archiveSimulation = false;

function archiveDelta(before, after) {
  const diff = after - before;
  return Math.abs(diff) < 1e-9 ? msg('flat') : msg(diff > 0 ? 'rose' : 'fell', archiveNumber(Math.abs(diff)));
}

// Each metric shares its domain across all participants or both stages.
function archiveScale(values, minimumMax = 0) {
  const low = Math.min(0, ...values), high = Math.max(minimumMax, 0, ...values);
  const scale = 100 / (high - low || 1);
  return (value, color) => `<span class="archive-track"><i style="left:${(Math.min(0,value)-low)*scale}%;width:${Math.abs(value)*scale}%;background:${color}"></i><b style="left:${-low*scale}%"></b></span>`;
}

function archiveTimeline(values, selectable) {
  return '<div class="archive-timeline">' + values.map((n,i) => {
    const selected = selectable && i === archiveView.round;
    return `<button data-round="${i}" title="${archiveRound(i)} · ${archiveNumber(n)}" ${selectable ? 'aria-pressed="'+selected+'"' : ''}>
      <span class="plot"><i style="height:${100*n/endowment}%"></i></span>
      <strong>${archiveRound(i)}</strong><small>${archiveNumber(n)}</small></button>`;
  }).join('') + '</div>';
}

function archiveTry() {
  return `<div class="archive-try"><div><h4>${archiveText('tryQ')}</h4><p>${archiveText('tryNote')}</p></div><button data-try>${archiveText('tryGo')}</button></div>`;
}

function archiveOverview() {
  const stats = report.map(reportStats);
  const consumption = stats.map(s => sum(s.costs) + sum(s.losses));
  const metrics = [
    ['perInput', stats.map(s=>s.overallAverage)], ['groupNet',stats.map(s=>s.groupProfit)],
    ['mineNet', stats.map(s=>s.profit[playerIndex])], ['burn',consumption]
  ];
  const measures = metrics.map(([key,values])=>{
    const bar = archiveScale(values,key==='perInput' ? endowment : 0);
    return `<div><h4>${archiveText(key)}</h4>${values.map((n,i)=>`<div class="archive-reading"><small>${i?'B':'A'}</small><strong>${archiveNumber(n)}</strong>${bar(n,i?'#9caf9e':'#dfb969')}</div>`).join('')}</div>`;
  }).join('');
  return `<p class="archive-observation">${archiveText('observed',archiveDelta(...metrics[0][1]),archiveDelta(...metrics[1][1]))} ${archiveText(consumption[1]?'spentNote':'none',consumption[1])}</p>
    <p>${archiveText('aStage')}　 /　 ${archiveText('bStage')}</p><div class="archive-metrics">${measures}</div><small>${archiveText('metricsUnit')}</small>
    ${mobilePresentation ? `<p class="round-note">${archiveText('roundingNote')}</p>` : ''}
    <div class="decision-actions archive-overview-actions"><button class="secondary" data-try>${archiveText('shortTryRound')}</button></div>`;
}

function archivePeople() {
  const scope = archiveView.scope;
  const rounds = scope===2 ? report.flat() : report[scope];
  const s = reportStats(rounds), spending = sum(s.costs);
  const inputBar = archiveScale(s.averageInputs,endowment), profitBar = archiveScale([report[0],report[1],report.flat()].flatMap(rows=>reportStats(rows).profit));
  const controls = ['aStage','bStage','allStage'].map((key,i)=>`<button data-scope="${i}" aria-pressed="${i===scope}">${archiveText(key)}</button>`).join('');
  const people = displayOrder().map(i=>`<div class="archive-person ${i===playerIndex?"mine":""}"><div class="archive-portrait"><img alt="" src="assets/group.svg#${colors[roster[i]]}" style="left:-${100*roster[i]}%"></div>
    <div class="archive-person-data"><h4>${archiveName(i)}</h4><small>${archiveText('avgInput')}</small><strong>${archiveNumber(s.averageInputs[i])}</strong>${inputBar(s.averageInputs[i],archiveColors[roster[i]])}
    <small>${archiveText('totalNet')}</small><strong>${archiveNumber(s.profit[i])}</strong>${profitBar(s.profit[i],archiveColors[roster[i]])}</div></div>`).join('');
  const rows = [
    ['avgInput',s.averageInputs],['totalNet',s.profit],['inputTotal',allIds.map(i=>sum(rounds.map(r=>r.contributions[i])))],
    ['hold',s.final],['spent',s.costs],['lost',s.losses],['shareCost',s.costs.map(n=>spending?archiveNumber(100*n/spending)+'%':'—')]
  ];
  return `<div class="archive-switch">${controls}</div><div class="archive-people">${people}</div>
    ${mobilePresentation ? `<p class="round-note">${archiveText('reportPrincipal')} ${archiveText('roundingNote')}</p>` : ''}
    <details id="archive-accounts"><summary>${archiveText('accounts')}</summary><div class="archive-scroll"><table><thead><tr><th>${archiveText('metric')}</th>${displayOrder().map(i=>'<th>'+archiveName(i)+'</th>').join('')}</tr></thead><tbody>
    ${rows.map(([key,values])=>'<tr><th>'+archiveText(key)+'</th>'+displayOrder().map(i=>values[i]).map(n=>'<td>'+(typeof n==='number'?archiveNumber(n):n)+'</td>').join('')+'</tr>').join('')}</tbody></table></div>${spending?'':'<p>'+archiveText('none')+'</p>'}</details>`;
}

function archiveJournal() {
  const rounds=report.flat(), i=archiveView.round, r=rounds[i];
  const inputs=rounds.map(row=>row.contributions[playerIndex]);
  const roundId = archiveRound(i);
  const ledger = mobilePresentation ? archiveText('selectedLedger', roundId) : archiveText('roundLedger');
  return `<p>${archiveText('timelineHint')}</p>${archiveTimeline(inputs,true)}
    <div class="archive-pager"><button data-round="${i-1}" ${i===0?'disabled':''}>${archiveText('prevArchive')}</button><h4>${archiveRound(i)}</h4><button data-round="${i+1}" ${i===11?'disabled':''}>${archiveText('nextArchive')}</button></div>
    <p>${i?archiveText('previousInput',archiveRound(i-1),archiveDelta(inputs[i-1],inputs[i])):archiveText('firstEntry')}</p>
    <div id="archive-round-crew" class="round-lineup"></div><p id="archive-round-total"></p>
    <details id="archive-round-details"><summary>${ledger}</summary><div id="archive-ledger" class="archive-scroll"></div>${r.points?'<div id="archive-matrix" class="archive-scroll"></div><ul id="archive-transfers"></ul>':''}</details>
    <details id="report-details"><summary>${archiveText('allRecords')}</summary>${mobilePresentation ? `<button id="locate-record" class="secondary">${archiveText('locateRound', roundId)}</button>
      <p class="round-note">${archiveText('reportPrincipal')}</p>` : ''}
      <div id="records" class="archive-scroll"></div></details>`;
}

function fillArchiveJournal() {
  const r=report.flat()[archiveView.round];
  const zero=allIds.map(()=>0);
  renderRoundCards('archive-round-crew', id => [roundValue('contrib',r.contributions[id]),roundValue('finalAmount',r.balances[id])]);
  const net = sum(r.balances) - endowment * allIds.length;
  const consumption = sum(r.cost ?? zero) + sum(r.loss ?? zero);
  byId('archive-round-total').replaceChildren(localText(msg('caption',msg('groupNet'),msg('amount',format(net)))));
  if (r.points) byId('archive-round-total').append(' · ',localText(msg('caption',msg('burn'),msg('amount',format(consumption)))));
  const roundId = archiveRound(archiveView.round);
  memberTable('archive-ledger',mobilePresentation ? msg('selectedLedger', roundId) : msg('roundLedger'),[
    [msg('contrib'),r.contributions],[msg('retainedCoins'),r.contributions.map(n=>endowment-n)],[msg('sharePool'),allIds.map(()=>r.share)],[msg('basePay'),r.baseIncome??r.balances],
    [msg('spent'),r.cost??zero],[msg('lost'),r.loss??zero],[msg('paid'),r.balances],[msg('roundNet'),r.balances.map(n=>n-endowment)]
  ]);
  if(r.points) {
    table('archive-matrix',mobilePresentation ? msg('selectedMatrix', roundId) : msg('matrixTitle'),[msg('giver'),...displayNames()],displayOrder().map(i=>[formalNames[i],...displayOrder().map(j=>i===j?'—':r.points[i][j])]));
    const transfers=byId('archive-transfers');
    const order = displayOrder();
    order.forEach(i=>order.forEach(j=>{
      const n = r.points[i][j];
      if(!n)return;
      const li=document.createElement('li');
      li.append(localText(msg('transfer',formalNames[i],formalNames[j],n,n,3*n,4*n)));
      transfers.append(li);
    }));
    if(!transfers.children.length)transfers.append(localText(msg('noRound')));
  }
  const details = byId('report-details');
  const ensureRecords = () => {
    if (!byId('records').children.length) renderRecords(report, report.map(reportStats));
  };
  details.ontoggle = () => { if (details.open) ensureRecords(); };
  if (mobilePresentation) byId('locate-record').onclick = () => {
    const selected = archiveView.round;
    ensureRecords();
    const record = byId('record-details-' + Math.floor(selected / roundLimit) + '-' + selected % roundLimit);
    record.open = true;
    const heading = record.querySelector('summary');
    const nav = byId('comparison').querySelector('.archive-nav');
    heading.style.scrollMarginTop = nav.getBoundingClientRect().height + 12 + 'px';
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start', inline: 'nearest' });
    captureArchiveReading();
  };
}

function archiveCosts() {
  const stats = reportStats(report[1]);
  const cost = sum(stats.costs), loss = sum(stats.losses), total = cost + loss;
  const { bRound, target } = archiveView;
  const round = report[1][bRound];
  const stack = (spent, lost, maximum) => `<div class="archive-stack" aria-hidden="true"><i style="width:${100 * spent / (maximum || 1)}%"></i><b style="width:${100 * lost / (maximum || 1)}%"></b></div>`;
  const maximum = Math.max(...stats.costs.map((value, id) => value + stats.losses[id]));
  const cards = displayOrder().map(id => `<div class="archive-person ${id===playerIndex?'mine':''}">
    <div class="archive-portrait"><img alt="" src="assets/group.svg#${colors[roster[id]]}" style="left:-${100*roster[id]}%"></div>
    <div class="archive-person-data"><h4>${archiveName(id)}</h4>
    ${mobilePresentation ? `<div class="cost-card-metrics">
      <div><small>${archiveText('spendingCard')}</small><strong>${stats.costs[id]}</strong></div>
      <div><small>${archiveText('lossCard')}</small><strong>${stats.losses[id]}</strong></div>
    </div><small>${archiveText('totalDeducted')} ${stats.costs[id]+stats.losses[id]}</small>` : `
      <small>${archiveText('spent')} ${stats.costs[id]} · ${archiveText('lost')} ${stats.losses[id]}</small>
      <strong>${archiveText('roundPenaltyDeduction').replace(language==='zh'?'本轮':'Round ', '')} ${stats.costs[id]+stats.losses[id]}</strong>`}
    ${stack(stats.costs[id],stats.losses[id],maximum)}</div></div>`).join('');
  const controls = (field, label, ids, names, selected) => `<div class="archive-cost-controls" role="group" aria-label="${archiveText(label)}">
    ${ids.map(id=>`<button class="secondary" data-cost-field="${field}" data-value="${id}" aria-pressed="${id===selected}">${names(id)}</button>`).join('')}</div>`;
  const gap = (label, measure) => {
    const before = measure(round.baseIncome), after = measure(round.balances);
    const bar = archiveScale([before,after]);
    return `<div><h4>${label}</h4><strong>${archiveText('gapValues',archiveNumber(before),archiveNumber(after))}</strong>
      ${bar(before,'#d3ad73')}${bar(after,'#ba9185')}<p>${translate(archiveDelta(before,after))}</p></div>`;
  };
  return `<div class="archive-cost-summary"><h4>${archiveText('sixRoundBurn')}</h4><strong class="archive-total">${total} <small>${archiveText('coinUnit')}</small></strong>
    ${stack(cost,loss,total)}<p>${archiveText('spent')} ${cost} · ${archiveText('lost')} ${loss}</p><p>${archiveText('burnExplain')}</p></div>
    <h4>${archiveText('spentBy')}</h4><div class="archive-people archive-cost-people">${cards}</div>
    <p>${cost?archiveText('yourShare',stats.costs[playerIndex],(100*stats.costs[playerIndex]/cost).toFixed(1)):archiveText('none')}</p>
    <h4>${archiveText('gapTitle')}</h4>
    ${controls('bRound','roundLabelArchive',[0,1,2,3,4,5],id=>'B'+(id+1),bRound)}
    ${controls('target','targetLabel',displayOrder().slice(1),archiveName,target)}
    <div class="archive-gaps">${gap(archiveText('pairGap',formalNames[target]),values=>Math.abs(values[playerIndex]-values[target]))}
    ${gap(archiveText('tableGap'),values=>Math.max(...values)-Math.min(...values))}</div>
    <p>${archiveText('gapFairness')}</p>
    <div class="archive-try"><button data-try>${archiveText('tryRound')}</button><p>${archiveText('tryDefaultRound')}</p></div>
    <div class="decision-actions archive-overview-actions"></div>`;
}

function renderArchive() {
  const {tab}=archiveView;
  const pages={overview:archiveOverview,people:archivePeople,journal:archiveJournal,costs:archiveCosts};
  const panel=byId('archive-panel');
  const returnButton=byId('return-report');
  byId('comparison').querySelector('.archive-heading').append(returnButton);
  panel.innerHTML='<h3>'+archiveText(tab+'Q')+'</h3>'+pages[tab]();
  if(tab==='journal')fillArchiveJournal();
  if(tab==='overview'||tab==='costs')panel.querySelector('.archive-overview-actions').append(returnButton);
  byId('comparison').querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===tab)));
  saveEndingView('comparison',archiveOrigin,archiveView);
}

function showComparison(origin='title',view={}) {
  if(!report)return false;
  archiveOrigin=['closing','final-title'].includes(origin)?origin:'title';
  archiveView={tab:archiveTabs.includes(view?.tab)?view.tab:'overview'};
  for(const [key,max] of Object.entries({round:11,bRound:5,target:2,scope:2})) {
    archiveView[key]=validInt(view?.[key],max)?view[key]:key==='scope'?2:0;
  }
  archiveView.reading = {};
  for (const tab of archiveTabs) {
    const saved = view?.reading?.[tab];
    if (saved && Number.isFinite(saved.y) && saved.y >= 0)
      archiveView.reading[tab] = { y: saved.y, open: Array.isArray(saved.open) ? saved.open.filter(id => typeof id === 'string') : [] };
  }
  byId('return-report').replaceChildren(localText(msg(archiveOrigin==='closing'?'backResult':archiveOrigin==='final-title'?'backEnding':'home')));
  byId('history-results').hidden=archiveOrigin!=='title';
  renderArchive();
  showScreen('comparison');
  restoreArchiveReading();
  return true;
}

function captureArchiveReading() {
  archiveView.reading[archiveView.tab] = {
    y: window.scrollY,
    open: [...byId('archive-panel').querySelectorAll('details[id][open]')].map(node => node.id)
  };
  saveEndingView('comparison',archiveOrigin,archiveView);
}
function restoreArchiveReading(fallback = 0) {
  const saved = archiveView.reading[archiveView.tab];
  if (saved) {
    const records = byId('report-details');
    if (records && saved.open.includes(records.id)) {
      records.open = true;
      if (!byId('records').children.length) renderRecords(report,report.map(reportStats));
    }
    for (const details of byId('archive-panel').querySelectorAll('details[id]'))
      details.open = saved.open.includes(details.id);
  }
  window.scrollTo(0,saved?.y ?? fallback);
}
let archiveScrollFrame;
window.addEventListener('scroll', () => {
  if (byId('comparison').hidden || archiveScrollFrame) return;
  archiveScrollFrame = requestAnimationFrame(() => {
    archiveScrollFrame = undefined;
    if (!byId('comparison').hidden) captureArchiveReading();
  });
}, { passive:true });

byId('return-report').onclick=()=>{
  if(archiveOrigin==='title'){session=null;syncHomeStart();showScreen('title');clearEndingView();}
  else openEnding(archiveOrigin);
};

function configureSimulationBack(fromReport) {
  archiveSimulation=fromReport;
  const button=byId('simulation-back');
  if(fromReport)delete button.dataset.ending;
  else button.dataset.ending='closing';
  const mobile = storagePrefix === 'doubleLoss.mobile.';
  const archiveLabel = mobile ? 'backArchiveShort' : 'backArchive';
  const outcomeLabel = mobile ? 'backResultsShort' : 'backResult';
  button.replaceChildren(localText(msg(fromReport ? archiveLabel : outcomeLabel)));
}
function simulateFromArchive() {
  openEnding('simulation');
  configureSimulationBack(true);
  saveEndingView('simulation',archiveOrigin,archiveView);
  return true;
}
byId('simulation-back').onclick=()=>{if(archiveSimulation)showComparison(archiveOrigin,archiveView);};
byId('comparison').addEventListener('click',event=>{
  if (byId('comparison').hidden) return;
  const b=event.target.closest('button');
  if(!b || b.disabled)return;
  if(b.hasAttribute('data-try')){captureArchiveReading();simulateFromArchive();return;}
  const tabSwitch = b.dataset.tab && b.dataset.tab !== archiveView.tab;
  const nav = byId('comparison').querySelector('.archive-nav');
  const anchor = byId('archive-nav-anchor');
  const fallback = nav.getBoundingClientRect().top <= 1 ?
    Math.ceil(anchor.getBoundingClientRect().top + window.scrollY + parseFloat(getComputedStyle(nav).marginTop)) : 0;
  captureArchiveReading();
  if(b.dataset.tab)archiveView.tab=b.dataset.tab;
  else if(b.dataset.costField)archiveView[b.dataset.costField]=Number(b.dataset.value);
  else if(b.dataset.scope!==undefined)archiveView.scope=Number(b.dataset.scope);
  else if(b.dataset.round!==undefined){archiveView.tab='journal';archiveView.round=Number(b.dataset.round);}
  else return;
  // The panel replaces its controls. Keep their click local to the archive.
  event.stopPropagation();
  renderArchive();
  restoreArchiveReading(tabSwitch ? fallback : window.scrollY);
  if(!b.isConnected)byId('archive-panel').querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
});
document.querySelector('.language-switch').addEventListener('click',()=>{
  if(byId('comparison').hidden)return;
  captureArchiveReading();
  renderArchive();
  restoreArchiveReading();
});
