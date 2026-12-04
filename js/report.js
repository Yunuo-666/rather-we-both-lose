// Save the decisions, then use the game's settlement rules to reconstruct the report.
const reportKey = 'doubleLoss.report.v1';
const viewingKey = 'doubleLoss.viewingReport';
let report = null;
let reportId = null;

function showReportError() {
  byId('report-error').hidden = false;
}

function appendReport(state, reports, id, before, after) {
  reports.add({ schemaVersion: storageVersion, reportId: id, before, after }, id);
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
    return true;
  } catch {
    showReportError();
    return false;
  }
}


function syncHomeStart() {
  const unavailable = !gameInitialized || storageFailed;
  const active = savedState?.active;
  const unfinished = Boolean(active && active.checkpoint !== 'ending');
  byId('returning-entry').disabled = unavailable;
  const formal = byId('enter-formal');
  formal.disabled = unavailable || !tutorialCompleted;
  formal.replaceChildren(localText(msg(unfinished ? 'continueSave' : 'startA')));
  byId('lesson-done').replaceChildren(localText(msg(unfinished ? 'lessonResume' : 'complete')));
  byId('resume-game').hidden = !unfinished;
  byId('resume-game').disabled = unavailable;
}

const savesDialog = byId('saves-dialog');
byId('close-saves').onclick = () => savesDialog.close();

byId('open-saves').onclick = async () => {
  if (!gameInitialized || storageFailed || savingGame || savesDialog.open) return;
  const content = byId('saves-content');
  content.replaceChildren(localText(msg('savesLoading')));
  savesDialog.showModal();
  const entry = (label, action, onClick) => {
    const row = document.createElement('div');
    row.className = 'save-row';
    const button = document.createElement('button');
    button.append(localText(msg(action)));
    button.onclick = onClick;
    row.append(localText(label), button);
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
    const rows = [];
    if (ids.length) rows.push(heading('savesCompleted'), ...ids.map((id, index) =>
      entry(msg('savesReport', index + 1, id === state.latest ? msg('savesLatest') : ''), 'openSaveReport', async () => {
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
    content.replaceChildren(...(rows.length ? rows : [localText(msg('savesEmpty'))]));
  } catch (error) {
    content.replaceChildren(localText(msg('reportReadError')));
    showReportError();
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
      const summary = document.createElement('summary');
      summary.replaceChildren(localText(msg('recordRound', phase, index + 1)));
      details.append(summary);
      parent.append(details);
      const prefix = 'record-' + stage + '-' + index;
      const metrics = [[msg('contrib'), r.contributions]];
      if (r.points) metrics.push([msg('basePay'), r.baseIncome], [msg('spent'), r.cost], [msg('lost'), r.loss]);
      metrics.push([msg('paid'), r.balances], [msg('roundNet'), r.balances.map(n => n - endowment)]);
      memberTable(recordBlock(details, prefix), msg('eachRecord'), metrics);
      const group = document.createElement('p');
      group.replaceChildren(localText(msg('groupRecord', (sum(r.balances) - endowment * allIds.length).toFixed(1), sum(r.cost ?? []), sum(r.cost ?? []))));
      details.append(group);
      if (r.points) table(recordBlock(details, prefix + '-points'), msg('points'), [msg('giver'), ...displayNames],
        displayOrder.map(i => [formalNames[i], ...displayOrder.map(j => i === j ? '—' : r.points[i][j])]));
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
    <h4>${archiveText('trend')}</h4><p>${archiveText('trendHelp')}</p><div class="archive-chart"><div class="archive-axis">20<br>10<br>0</div>${archiveTimeline(stats.flatMap(s=>s.groupInputs),false)}</div>${archiveTry()}`;
}

function archivePeople() {
  const scope = archiveView.scope;
  const rounds = scope===2 ? report.flat() : report[scope];
  const s = reportStats(rounds), spending = sum(s.costs);
  const inputBar = archiveScale(s.averageInputs,endowment), profitBar = archiveScale(s.profit);
  const controls = ['aStage','bStage','allStage'].map((key,i)=>`<button data-scope="${i}" aria-pressed="${i===scope}">${archiveText(key)}</button>`).join('');
  const people = allIds.map(i=>`<div class="archive-person"><div class="archive-portrait"><img alt="" src="assets/group.svg#${['yellow','green','red','blue'][i]}" style="left:-${100*i}%"></div>
    <h4>${archiveName(i)}</h4><small>${archiveText('avgInput')}</small><strong>${archiveNumber(s.averageInputs[i])}</strong>${inputBar(s.averageInputs[i],archiveColors[i])}
    <small>${archiveText('totalNet')}</small><strong>${archiveNumber(s.profit[i])}</strong>${profitBar(s.profit[i],archiveColors[i])}</div>`).join('');
  const rows = [
    ['avgInput',s.averageInputs],['totalNet',s.profit],['inputTotal',allIds.map(i=>sum(rounds.map(r=>r.contributions[i])))],
    ['hold',s.final],['spent',s.costs],['lost',s.losses],['shareCost',s.costs.map(n=>spending?archiveNumber(100*n/spending)+'%':'—')]
  ];
  return `<div class="archive-switch">${controls}</div><div class="archive-people">${people}</div>
    <details id="archive-accounts"><summary>${archiveText('accounts')}</summary><div class="archive-scroll"><table><thead><tr><th>${archiveText('metric')}</th>${allIds.map(i=>'<th>'+archiveName(i)+'</th>').join('')}</tr></thead><tbody>
    ${rows.map(([key,values])=>'<tr><th>'+archiveText(key)+'</th>'+values.map(n=>'<td>'+(typeof n==='number'?archiveNumber(n):n)+'</td>').join('')+'</tr>').join('')}</tbody></table></div>${spending?'':'<p>'+archiveText('none')+'</p>'}</details>`;
}

function archiveJournal() {
  const rounds=report.flat(), i=archiveView.round, r=rounds[i];
  const inputs=rounds.map(row=>row.contributions[playerIndex]);
  return `<p>${archiveText('timelineHint')}</p>${archiveTimeline(inputs,true)}
    <div class="archive-pager"><button data-round="${i-1}" ${i===0?'disabled':''}>${archiveText('prevArchive')}</button><h4>${archiveRound(i)}</h4><button data-round="${i+1}" ${i===11?'disabled':''}>${archiveText('nextArchive')}</button></div>
    <p>${i?archiveText('previousInput',archiveRound(i-1),archiveDelta(inputs[i-1],inputs[i])):archiveText('firstEntry')}</p>
    <div id="archive-ledger" class="archive-scroll"></div>${r.points?'<div id="archive-matrix"></div><ul id="archive-transfers"></ul>':''}
    <details id="report-details"><summary>${archiveText('allRecords')}</summary><div id="records" class="archive-scroll"></div></details>`;
}

function fillArchiveJournal() {
  const r=report.flat()[archiveView.round];
  const zero=allIds.map(()=>0);
  memberTable('archive-ledger',msg('roundLedger'),[
    [msg('contrib'),r.contributions],[msg('sharePool'),allIds.map(()=>r.share)],[msg('basePay'),r.baseIncome??r.balances],
    [msg('spent'),r.cost??zero],[msg('lost'),r.loss??zero],[msg('paid'),r.balances],[msg('roundNet'),r.balances.map(n=>n-endowment)]
  ]);
  if(r.points) {
    table('archive-matrix',msg('matrixTitle'),[msg('giver'),...formalNames],allIds.map(i=>[formalNames[i],...r.points[i]]));
    const transfers=byId('archive-transfers');
    r.points.forEach((row,i)=>row.forEach((n,j)=>{
      if(!n)return;
      const li=document.createElement('li');
      li.append(localText(msg('transfer',formalNames[i],formalNames[j],n,n,3*n,4*n)));
      transfers.append(li);
    }));
    if(!transfers.children.length)transfers.append(localText(msg('noRound')));
  }
  byId('report-details').ontoggle=event=>{
    if(event.currentTarget.open && !byId('records').children.length)renderRecords(report,report.map(reportStats));
  };
}

function archiveCosts() {
  const s=reportStats(report[1]), cost=sum(s.costs), loss=sum(s.losses), total=cost+loss;
  const bar=archiveScale(s.costs), v=archiveView, r=report[1][v.bRound];
  const select=(field,label,options,index)=>`<label>${archiveText(label)} <select data-field="${field}">${options.map((name,i)=>`<option value="${i}" ${i===index?'selected':''}>${name}</option>`).join('')}</select></label>`;
  const gap=(label,measure)=>{
    const before=measure(r.baseIncome), after=measure(r.balances);
    return `<div><h4>${label}</h4><strong>${archiveText('gapValues',archiveNumber(before),archiveNumber(after))}</strong><p>${before===0?archiveText('atZero')+' · ':''}${translate(archiveDelta(before,after))}</p></div>`;
  };
  return `<div class="archive-cost-grid"><div><h4>${archiveText('burn')}</h4><strong class="archive-total">${total} <small>${archiveText('coinUnit')}</small></strong>
    <div class="archive-stack"><i style="width:${total?cost/total*100:0}%"></i><b style="width:${total?loss/total*100:0}%"></b></div>
    <p>${archiveText('spent')}　${cost}　 /　 ${archiveText('lost')}　${loss}</p><p>${archiveText('burnExplain')}</p></div>
    <div><h4>${archiveText('spentBy')}</h4>${allIds.map(i=>`<div class="archive-cost-row"><span>${archiveName(i)}</span>${bar(s.costs[i],archiveColors[i])}<b>${s.costs[i]}</b></div>`).join('')}
    <p>${cost?archiveText('yourShare',s.costs[playerIndex],archiveNumber(100*s.costs[playerIndex]/cost)):archiveText('none')}</p></div></div>
    <h4>${archiveText('gapTitle')}</h4><div class="archive-filters">${select('bRound','roundLabelArchive',report[1].map((_,i)=>'B'+(i+1)),v.bRound)} ${select('target','targetLabel',allIds.slice(0,3).map(archiveName),v.target)}</div>
    <div class="archive-gaps">${gap(archiveText('pairGap',formalNames[v.target]),a=>Math.abs(a[playerIndex]-a[v.target]))}${gap(archiveText('tableGap'),a=>Math.max(...a)-Math.min(...a))}</div>${archiveTry()}`;
}

function renderArchive() {
  const {tab}=archiveView;
  const pages={overview:archiveOverview,people:archivePeople,journal:archiveJournal,costs:archiveCosts};
  const panel=byId('archive-panel');
  panel.innerHTML='<h3>'+archiveText(tab+'Q')+'</h3>'+pages[tab]();
  if(tab==='journal')fillArchiveJournal();
  byId('comparison').querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===tab)));
  saveEndingView('comparison',archiveOrigin,archiveView);
}

function showComparison(origin='title',view={}) {
  if(!report)return false;
  archiveOrigin=['closing','final-title'].includes(origin)?origin:'title';
  archiveView={tab:archiveTabs.includes(view?.tab)?view.tab:'overview'};
  for(const [key,max] of Object.entries({round:11,bRound:5,target:2,scope:2})) {
    archiveView[key]=validInt(view?.[key],max)?view[key]:0;
  }
  byId('return-report').replaceChildren(localText(msg(archiveOrigin==='closing'?'backResult':archiveOrigin==='final-title'?'backEnding':'home')));
  byId('history-results').hidden=archiveOrigin!=='title';
  renderArchive();
  showScreen('comparison');
  window.scrollTo(0,0);
  return true;
}

byId('return-report').onclick=()=>{
  if(archiveOrigin==='title'){session=null;syncHomeStart();showScreen('title');clearEndingView();}
  else openEnding(archiveOrigin);
};

function configureSimulationBack(fromReport) {
  archiveSimulation=fromReport;
  const button=byId('simulation-back');
  if(fromReport)delete button.dataset.ending;
  else button.dataset.ending='closing';
  button.replaceChildren(localText(msg(fromReport?'backArchive':'backResult')));
}
function simulateFromArchive() {
  openEnding('simulation');
  configureSimulationBack(true);
  saveEndingView('simulation',archiveOrigin,archiveView);
  return true;
}
byId('simulation-back').onclick=()=>{if(archiveSimulation)showComparison(archiveOrigin,archiveView);};
byId('comparison').addEventListener('click',event=>{
  const b=event.target.closest('button');
  if(!b || b.disabled)return;
  if(b.hasAttribute('data-try')){simulateFromArchive();return;}
  if(b.dataset.tab)archiveView.tab=b.dataset.tab;
  else if(b.dataset.scope!==undefined)archiveView.scope=Number(b.dataset.scope);
  else if(b.dataset.round!==undefined){archiveView.tab='journal';archiveView.round=Number(b.dataset.round);}
  else return;
  // The panel replaces its controls. Keep their click local to the archive.
  event.stopPropagation();
  renderArchive();
  if(!b.isConnected)byId('archive-panel').querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
});
byId('comparison').addEventListener('change',event=>{
  const field=event.target.dataset.field;
  if(!['bRound','target'].includes(field))return;
  archiveView[field]=Number(event.target.value);
  renderArchive();
  byId('archive-panel').querySelector('[data-field="'+field+'"]').focus({preventScroll:true});
});
document.querySelector('.language-switch').addEventListener('click',()=>{
  if(byId('comparison').hidden)return;
  const expanded=byId('archive-panel').querySelector('details[open]')?.id;
  renderArchive();
  if(expanded)byId(expanded).open=true;
});
