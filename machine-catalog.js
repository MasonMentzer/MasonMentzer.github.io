// The source uses machine|section records separated by commas; section text
// and parenthesized model lists can also contain commas.
function catalogRefs(raw=''){
  const tokens=[];let depth=0,start=0;
  const text=String(raw||'');
  for(let i=0;i<text.length;i++){
    if(text[i]==='(')depth++;
    if(text[i]===')')depth=Math.max(0,depth-1);
    if(text[i]===','&&depth===0){tokens.push(text.slice(start,i));start=i+1;}
  }
  tokens.push(text.slice(start));
  const refs=[];let prefix=[];
  for(const token of tokens){
    const bar=token.indexOf('|');
    if(bar>=0){
      const machine=(refs.length?token.slice(0,bar):[...prefix,token.slice(0,bar)].join(',')).trim();
      if(machine)refs.push({machine,section:token.slice(bar+1).trim()||'General parts'});
      prefix=[];
    }else if(refs.length){refs[refs.length-1].section+=','+token;}
    else if(token.trim())prefix.push(token);
  }
  return refs;
}

const machineBrowser={index:null,selected:'',section:'',limit:48,machineLimit:60};
function buildMachineIndex(parts){
  const index=new Map();
  for(const part of parts)for(const ref of catalogRefs(part.r)){
    if(!index.has(ref.machine))index.set(ref.machine,{name:ref.machine,parts:new Map(),sections:new Map()});
    const unit=index.get(ref.machine);unit.parts.set(part.p,part);
    if(!unit.sections.has(ref.section))unit.sections.set(ref.section,new Map());
    unit.sections.get(ref.section).set(part.p,part);
  }
  return index;
}
function machineQuery(name){
  let value=norm(name).replace(/\bmc ?cains?\b|\bmccann s\b|\bmccanns\b/g,'mccann');
  if(/big mac|e2000|e300092|e400397|43 5002/.test(value))value+=' mccann carbonator';
  if(/^(7000|7100|8000|8100|9000|9100|3100|4000)\b/.test(value))value+=' freestyle';
  return value;
}
async function renderMachineCatalog(){
  try{
    await loadCatalog();
    if(!machineBrowser.index)machineBrowser.index=buildMachineIndex(state.catalog);
    wireMachineCatalog();
    if(machineBrowser.selected){renderMachineParts();return;}
    $('#machinePicker').classList.remove('hidden');$('#machineWorkspace').classList.add('hidden');
    const terms=machineQuery($('#machineSearch').value).split(' ').filter(Boolean);
    const list=[...machineBrowser.index.values()].filter(x=>terms.every(t=>machineQuery(x.name).includes(t))).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
    $('#machineCount').textContent=`${list.length.toLocaleString()} machines / catalog groups`;
    const root=$('#machineList');
    root.innerHTML=list.slice(0,machineBrowser.machineLimit).map(x=>machineTile(x)).join('')||'<div class="empty-state"><h3>No machines found</h3><p>Try the model number, such as 9100, or a shorter name.</p></div>';
    wireMachineTiles(root);
    $('#moreMachines').classList.toggle('hidden',list.length<=machineBrowser.machineLimit);
    const common=['9100 Self-Serve','9000 Self-Serve','8100 Crew-Serve','8000 Crew-Serve','7000 Ice Combo','E400397 - Big Mac (Molded Base)'];
    $('#commonMachines').innerHTML=common.filter(n=>machineBrowser.index.has(n)).map(n=>`<button class="chip" data-unit="${esc(n)}">${esc(n)}</button>`).join('');
    wireMachineTiles($('#commonMachines'));
  }catch{
    $('#machineList').innerHTML='<div class="empty-state"><h3>Catalog unavailable</h3><p>Check your connection, then try again.</p><button class="secondary" id="retryMachineCatalog">Try again</button></div>';
    $('#retryMachineCatalog').onclick=renderMachineCatalog;
  }
}
function machineTile(unit){const sample=[...unit.parts.values()].find(part=>part.i);return `<button class="machine-card" data-unit="${esc(unit.name)}" style="--part-hue:${partHue(unit.name)}">${sample?`<img class="machine-art" src="${esc(sample.i)}" alt="" loading="lazy" aria-hidden="true" onerror="this.remove()">`:''}<span class="machine-content"><strong>${esc(unit.name)}</strong><small>${unit.parts.size} parts · ${unit.sections.size} sections</small><span class="browse-prompt">Open catalog</span></span></button>`;}
function wireMachineTiles(root){$$('[data-unit]',root).forEach(b=>b.onclick=()=>selectMachine(b.dataset.unit));}
function selectMachine(name){
  machineBrowser.selected=name;machineBrowser.section='';machineBrowser.limit=48;
  $('#machinePartSearch').value='';$('#machinePhotosOnly').checked=false;
  const unit=machineBrowser.index.get(name);
  $('#machineSection').innerHTML='<option value="">All sections</option>'+[...unit.sections].sort(([a],[b])=>a.localeCompare(b)).map(([section,parts])=>`<option value="${esc(section)}">${esc(section)} (${parts.size})</option>`).join('');
  renderMachineParts();window.scrollTo({top:0,behavior:'smooth'});
}

function openMachineDiagram(section){
  const unit=machineBrowser.index?.get(machineBrowser.selected);
  if(!unit)return;
  const selected=section||machineBrowser.section;
  if(!selected||!unit.sections.has(selected)){
    toast('Choose a machine section first');
    $('#machineSection').focus();
    return;
  }
  machineBrowser.section=selected;
  $('#machineSection').value=selected;
  const sectionSelect=$('#diagramSection');
  sectionSelect.innerHTML=[...unit.sections].sort(([a],[b])=>a.localeCompare(b)).map(([name,parts])=>`<option value="${esc(name)}">${esc(name)} (${parts.size})</option>`).join('');
  sectionSelect.value=selected;
  $('#diagramSearch').value='';
  renderDiagram();
  $('#diagramDialog').showModal();
}

function diagramParts(unit,section,query=''){
  const terms=norm(query).split(' ').filter(Boolean);
  return [...(unit.sections.get(section)||new Map()).values()]
    .filter(part=>terms.every(term=>norm(`${part.t} ${part.p} ${part.l} ${part.n} ${part.m} ${part.a||''}`).includes(term)))
    .sort((a,b)=>Number(!!b.i)-Number(!!a.i)||Number(/^active$/i.test(b.s))-Number(/^active$/i.test(a.s))||a.t.localeCompare(b.t));
}

function renderDiagram(){
  const unit=machineBrowser.index?.get(machineBrowser.selected);if(!unit)return;
  const section=$('#diagramSection').value||machineBrowser.section;
  machineBrowser.section=section;$('#machineSection').value=section;
  const parts=diagramParts(unit,section,$('#diagramSearch').value);
  $('#diagramTitle').textContent=unit.name;
  $('#diagramSubtitle').textContent=section;
  $('#diagramCount').textContent=`${parts.length} numbered ${parts.length===1?'part':'parts'}`;
  const canvas=$('#diagramCanvas');
  canvas.innerHTML=parts.map((part,index)=>`<button class="diagram-node" data-diagram-part="${esc(part.p)}" style="--node-hue:${partHue(part.p)}" aria-label="Callout ${index+1}: ${esc(part.t)}">
    <span class="callout-number">${index+1}</span><span class="callout-line" aria-hidden="true"></span>
    <span class="diagram-part-image">${imageHTML(part)}</span>
    <span class="diagram-node-label"><b>${esc(titleCase(part.t))}</b><small>${esc(part.p)} · Legacy ${esc(part.l||'—')}</small></span>
  </button>`).join('')||'<div class="diagram-empty"><b>No matching parts</b><span>Clear the diagram search to see the full assembly.</span></div>';
  $('#diagramLegend').innerHTML=parts.map((part,index)=>`<article class="legend-row" data-diagram-part="${esc(part.p)}">
    <button class="legend-main" aria-label="Open ${esc(part.t)}"><span>${index+1}</span><div><strong>${esc(titleCase(part.t))}</strong><small>Material ${esc(part.p)} · Legacy ${esc(part.l||'—')}</small><small>Pack/UOM ${esc(formatUnitOfMeasure(part.u))}</small></div></button>
    <button class="legend-add" data-diagram-add="${esc(part.p)}">Add</button>
  </article>`).join('');
  $$('[data-diagram-part]',canvas).forEach(button=>button.onclick=()=>openPart(button.dataset.diagramPart));
  $$('.legend-main','#diagramLegend').forEach(button=>button.onclick=()=>openPart(button.closest('[data-diagram-part]').dataset.diagramPart));
  $$('[data-diagram-add]','#diagramLegend').forEach(button=>button.onclick=()=>addToOrder(button.dataset.diagramAdd));
}
function filteredMachineParts(unit,section,query,photosOnly){
  const parts=section?unit.sections.get(section):unit.parts;
  const terms=norm(query).split(' ').filter(Boolean);
  return [...(parts||new Map()).values()].filter(x=>(!photosOnly||x.i)&&terms.every(t=>norm(`${x.t} ${x.p} ${x.l} ${x.n} ${x.a||''}`).includes(t))).sort((a,b)=>Number(!!b.i)-Number(!!a.i)||Number(b.s.toLowerCase()==='active')-Number(a.s.toLowerCase()==='active')||a.t.localeCompare(b.t));
}
function renderMachineParts(){
  const unit=machineBrowser.index.get(machineBrowser.selected);if(!unit)return;
  $('#machinePicker').classList.add('hidden');$('#machineWorkspace').classList.remove('hidden');
  $('#selectedMachineTitle').textContent=unit.name;
  $('#machineSection').value=machineBrowser.section;
  const sectionRoot=$('#machineSections');
  sectionRoot.classList.toggle('hidden',!!machineBrowser.section);
  if(!machineBrowser.section){
    sectionRoot.innerHTML=[...unit.sections].sort(([a],[b])=>a.localeCompare(b)).map(([name,parts])=>{
      const sample=[...parts.values()].find(x=>x.i);
      return `<article class="section-tile">${sample?`<img src="${esc(sample.i)}" alt="Example part in ${esc(name)}" loading="lazy" onerror="this.style.display='none'">`:''}<span><strong>${esc(name)}</strong><small>${parts.size} catalog-linked parts</small></span><div class="section-actions"><button class="secondary" data-section="${esc(name)}">Parts list</button><button class="diagram-launch" data-diagram-section="${esc(name)}">View diagram</button></div></article>`;
    }).join('');
    $$('[data-section]',sectionRoot).forEach(b=>b.onclick=()=>{machineBrowser.section=b.dataset.section;machineBrowser.limit=48;renderMachineParts();$('#machineSection').focus();});
    $$('[data-diagram-section]',sectionRoot).forEach(b=>b.onclick=()=>openMachineDiagram(b.dataset.diagramSection));
  }
  const list=filteredMachineParts(unit,machineBrowser.section,$('#machinePartSearch').value,$('#machinePhotosOnly').checked);
  const shown=list.slice(0,machineBrowser.limit);
  $('#machinePartsCount').textContent=`Showing ${shown.length} of ${list.length} parts${machineBrowser.section?' · '+machineBrowser.section:' · All sections'}`;
  const root=$('#machineParts');root.innerHTML=shown.map(partCard).join('')||'<div class="empty-state"><h3>No parts match these filters</h3><p>Reset the filters to see all parts for this machine.</p></div>';wireCards(root);
  $('#moreMachineParts').classList.toggle('hidden',shown.length===list.length);
}
function wireMachineCatalog(){
  $('#backToMachines').onclick=()=>{machineBrowser.selected='';renderMachineCatalog();};
  $('#machineSection').onchange=e=>{machineBrowser.section=e.target.value;machineBrowser.limit=48;renderMachineParts();};
  $('#machinePartSearch').oninput=()=>{machineBrowser.limit=48;renderMachineParts();};
  $('#machinePhotosOnly').onchange=()=>{machineBrowser.limit=48;renderMachineParts();};
  $('#resetMachineFilters').onclick=()=>selectMachine(machineBrowser.selected);
  $('#moreMachineParts').onclick=()=>{machineBrowser.limit+=48;renderMachineParts();};
  $('#moreMachines').onclick=()=>{machineBrowser.machineLimit+=60;renderMachineCatalog();};
  $('#openCurrentDiagram').onclick=()=>openMachineDiagram();
  $('#diagramSection').onchange=renderDiagram;
  $('#diagramSearch').oninput=renderDiagram;
  $('#closeDiagram').onclick=()=>$('#diagramDialog').close();
  $('#diagramDialog').onclick=e=>{if(e.target===$('#diagramDialog'))$('#diagramDialog').close()};
}
