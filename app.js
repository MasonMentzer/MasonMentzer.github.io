const $ = (s, root=document) => (typeof root==='string'?document.querySelector(root):root).querySelector(s);
const $$ = (s, root=document) => [...(typeof root==='string'?document.querySelector(root):root).querySelectorAll(s)];
const store = {
  get(key, fallback){ try{return JSON.parse(localStorage.getItem(`techpro:${key}`)) ?? fallback}catch{return fallback} },
  set(key, value){ localStorage.setItem(`techpro:${key}`, JSON.stringify(value)) }
};
const state = {
  catalog:null, machines:null, view:'home', filter:'all', orderType:'Regular Order',
  favorites:new Set(store.get('favorites',[])), cart:store.get('cart',{}), settings:{technician:'',email:'',dark:true,accent:'coke',vivid:true,...store.get('settings',{})}
};
const aliasQueries = {
  'mcains carb motor':'3524216','mccann carb motor':'3524216','mccanns carb motor':'3524216',
  'lev paddle':'3509611','cherry switch':'3506279','carb water pump':'3522987',
  'probe float kit':'3511245','9100 agitation board':'3504061','9000 shelf bearing':'3509153'
};
let barcodeReader=null;
let barcodeControls=null;
let barcodeLocked=false;

function esc(v=''){return String(v).replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]))}
function norm(v=''){return String(v).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()}
function titleCase(v=''){return v.length>44?v[0]+v.slice(1).toLowerCase():v}
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.classList.remove('show'),1900)}
function setBarcodeStatus(message){$('#barcodeStatus').textContent=message}
function stopBarcodeCamera(){
  try{barcodeControls?.stop()}catch{}
  barcodeControls=null;
  const video=$('#barcodeVideo');
  const stream=video.srcObject;
  if(stream?.getTracks)stream.getTracks().forEach(track=>track.stop());
  video.srcObject=null;
}
async function finishBarcodeScan(value){
  const code=String(value||'').trim();
  if(!code||barcodeLocked)return;
  barcodeLocked=true;
  stopBarcodeCamera();
  $('#scanDialog').close();
  toast(`Scanned ${code}`);
  await runSearch(code);
}
async function startBarcodeCamera(){
  stopBarcodeCamera();
  barcodeLocked=false;
  if(!window.ZXingBrowser){
    setBarcodeStatus('Scanner could not load. Enter the part number below.');
    return;
  }
  setBarcodeStatus('Allow camera access, then center the barcode inside the frame.');
  barcodeReader=new ZXingBrowser.BrowserMultiFormatReader();
  try{
    barcodeControls=await barcodeReader.decodeFromConstraints(
      {audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}},
      $('#barcodeVideo'),
      result=>{
        if(result&&!barcodeLocked){
          const value=typeof result.getText==='function'?result.getText():result.text;
          finishBarcodeScan(value);
        }
      }
    );
    setBarcodeStatus('Point the rear camera at a barcode or QR code.');
  }catch{
    setBarcodeStatus('Camera access was unavailable. Take a barcode photo or enter the number below.');
  }
}
async function openBarcodeScanner(){
  const dialog=$('#scanDialog');
  $('#manualBarcode').value='';
  $('#barcodePhoto').value='';
  dialog.showModal();
  await startBarcodeCamera();
}
async function scanBarcodePhoto(file){
  if(!file)return;
  stopBarcodeCamera();
  barcodeLocked=false;
  setBarcodeStatus('Reading barcode from photo…');
  if(!window.ZXingBrowser){
    setBarcodeStatus('Scanner could not load. Enter the part number below.');
    return;
  }
  barcodeReader=new ZXingBrowser.BrowserMultiFormatReader();
  const url=URL.createObjectURL(file);
  try{
    const result=await barcodeReader.decodeFromImageUrl(url);
    const value=typeof result.getText==='function'?result.getText():result.text;
    await finishBarcodeScan(value);
  }catch{
    setBarcodeStatus('No barcode was found in that photo. Try again with the code larger and in focus.');
  }finally{URL.revokeObjectURL(url)}
}
function imageHTML(item){return item.i?`<img src="${esc(item.i)}" alt="${esc(item.t)}" loading="lazy" onerror="this.parentElement.innerHTML='<span class=\'no-image\'>Image unavailable</span>'">`:`<span class="no-image">No catalog image</span>`}
function compatibilityNames(refs=''){
  // Only machine|section records count; commas inside section descriptions are not machines.
  return [...new Set(catalogRefs(refs).map(x=>x.machine))];
}
function compatibilityHTML(refs=''){
  const names=compatibilityNames(refs);
  if(!names.length)return '<div class="part-compatibility"><span class="compatibility-heading">Works with</span><span>Compatibility not listed</span></div>';
  return `<div class="part-compatibility"><span class="compatibility-heading">Works with · Catalog-listed machines / sections</span><ul>${names.map(name=>`<li>${esc(name)}</li>`).join('')}</ul></div>`;
}
function shard(pid){return String([...pid].reduce((n,c)=>n+c.charCodeAt(0),0)%32).padStart(2,'0')}
function labelStyle(item){
  const text=norm(`${item.t} ${item.r}`);
  if(/\b(uf1|sf1)\b/.test(text))return 'uf1';
  if(/\blev\b/.test(text))return 'lev';
  if(/\b(line tape|linetape|lintap|lntap|lntape)\b/.test(text))return 'line';
  return '';
}

function isLabelSheet(item){
  const title=String(item.t||'');
  return /\b\d+\s*\/\s*sh\b/i.test(title)||/\bsheet\b/i.test(title);
}

function prioritizeLabelStyles(items){
  const preferred=[];const used=new Set();
  for(const style of ['uf1','lev','line']){
    const matchingStyle=items.filter(item=>labelStyle(item)===style);
    const match=matchingStyle.find(isLabelSheet)||matchingStyle[0];
    if(match){preferred.push(match);used.add(match.p)}
  }
  return preferred.concat(items.filter(item=>!used.has(item.p)));
}

function labelVariantPenalty(item,queryTerms){
  const requested=new Set(queryTerms);
  const variants=['chry','cherry','lymonade','tropicberry','cucumber','vanilla','diet','lighted','braille','mcd','mcdonalds'];
  return variants.reduce((total,word)=>total+(!requested.has(word)&&norm(item.t).includes(word)?80:0),0);
}

function isMcCannCarbonatorPart(item){
  const text=norm(`${item.m} ${item.t} ${item.r}`);
  return /\bmccann\b|\bbig mac\b|\be200397\b|\be200092\b|\be300092\b|\be400397\b|\b43 5002 small carb\b|\bfrp 250\b|\blarge (reserve low profile )?carbonator\b/.test(text);
}

function termMatches(fields,term){
  if(['carb','carbonator','carbonation'].includes(term))return /\bcarb|\bcarbonat/.test(fields);
  return fields.includes(term);
}

async function loadCatalog(){
  if(state.catalog)return state.catalog;
  $('#catalogSummary').textContent='Loading 73,866 cataloged parts…';
  const response=await fetch('data/catalog-index.json');
  if(!response.ok)throw new Error('Catalog could not be loaded');
  state.catalog=await response.json();
  $('#catalogSummary').textContent=`Catalog updated Sep 13, 2026 • ${state.catalog.length.toLocaleString()} parts`;
  decorateSplashCards();
  return state.catalog;
}

function partHue(value=''){
  return 165+[...String(value)].reduce((total,char)=>total+char.charCodeAt(0),0)%190;
}

function decorateSplashCards(){
  if(!state.catalog)return;
  $$('[data-art-query]').forEach(card=>{
    if(card.querySelector('.card-art'))return;
    const item=searchCatalog(card.dataset.artQuery).find(part=>part.i);
    if(!item)return;
    const image=document.createElement('img');
    image.className='card-art';image.src=item.i;image.alt='';image.loading='lazy';image.setAttribute('aria-hidden','true');
    image.onerror=()=>image.remove();card.append(image);card.classList.add('has-art');
  });
}

function showView(name){
  state.view=name;
  $$('.view').forEach(v=>v.classList.toggle('active',v.id===`${name}View`));
  $$('.bottom-nav [data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===name));
  window.scrollTo({top:0,behavior:'smooth'});
  if(name==='favorites')renderFavorites();
  if(name==='orders')renderOrder();
  if(name==='machines')renderMachines();
  if(name==='settings')fillSettings();
}

function formatUnitOfMeasure(value){
  const unit=String(value||'').trim();
  if(!unit)return '—';
  return unit.replace(/^(\d+)\.0(?=\/)/,'$1');
}

function partCard(item){
  const fav=state.favorites.has(item.p);
  return `<article class="part-card" data-pid="${esc(item.p)}" style="--part-hue:${partHue(item.p)}">
    ${item.s?`<span class="status">${esc(item.s)}</span>`:''}
    <button class="part-image open-image" aria-label="View full-screen image of ${esc(item.t)}">${imageHTML(item)}</button>
    <div class="part-body">
      <button class="text-button open-part part-title">${esc(titleCase(item.t))}</button>
      <div class="number-row"><div class="number-box"><small>Coke part</small><b>${esc(item.p)}</b></div><div class="number-box"><small>Legacy</small><b>${esc(item.l||'—')}</b></div></div>
      <div class="unit-measure"><small>Pack / unit of measure</small><strong>${esc(formatUnitOfMeasure(item.u))}</strong></div>
      ${compatibilityHTML(item.r)}
      <div class="card-actions"><button class="favorite-button ${fav?'active':''}" aria-label="Favorite">${fav?'★':'☆'}</button><button class="add">Add to order</button></div>
    </div></article>`;
}
function wireCards(root){
  $$('.part-card',root).forEach(card=>{
    const pid=card.dataset.pid;
    $$('.open-part',card).forEach(b=>b.onclick=()=>openPart(pid));
    $$('.open-image',card).forEach(b=>b.onclick=()=>openImage(state.catalog?.find(x=>x.p===pid)||state.cart[pid]));
    $('.favorite-button',card).onclick=()=>toggleFavorite(pid);
    $('.add',card).onclick=()=>addToOrder(pid);
  });
}

function openImage(item){
  if(!item?.i)return toast('No catalog image available');
  const dialog=$('#imageDialog'),img=$('#fullScreenPartImage');
  img.src=item.i;img.alt=titleCase(item.t||'Part image');
  $('#fullScreenPartTitle').textContent=titleCase(item.t||'Part image');
  dialog.showModal();
}

function searchCatalog(query){
  const q=norm(query).replace(/\bmccann s\b|\bmcains?\b|\bmccains?\b|\bmccanns?\b/g,'mccann'); if(!q)return [];
  const direct=aliasQueries[q];
  const rawTerms=q.split(' ').filter(Boolean);
  const labelIntent=rawTerms.some(t=>['label','labels','decal','decals'].includes(t));
  const carbonatorIntent=rawTerms.some(t=>['carb','carbonator','carbonation'].includes(t));
  const explicitOtherCarbonator=carbonatorIntent&&rawTerms.some(t=>['lancer','cornelius','freestyle','sanmina','chart','carbo','mizer','international','carbonic','multiplex','7000','7100','8000','8100','9000','9100','3100'].includes(t));
  const carbonatorDefaultPid=!explicitOtherCarbonator&&rawTerms.includes('motor')?'3524216':!explicitOtherCarbonator&&rawTerms.includes('pump')?'3522987':!explicitOtherCarbonator&&rawTerms.some(t=>['probe','float'].includes(t))?'3511245':!explicitOtherCarbonator&&rawTerms.includes('backflow')?'3521847':'';
  const ignoredTerms=labelIntent?['label','labels','decal','decals','flavor']:carbonatorIntent?['part','parts']:[];
  const terms=rawTerms.filter(t=>!ignoredTerms.includes(t));
  const scored=[];
  for(const x of state.catalog){
    const fields=norm(`${x.p} ${x.l} ${x.t} ${x.m} ${x.n} ${x.r} ${x.a||''}`);
    const isFlavorLabel=/\b(decal|label)\b/.test(norm(x.t))||norm(x.r).includes('flavor decal');
    if((labelIntent&&!isFlavorLabel)||(!terms.every(t=>termMatches(fields,t))&&x.p!==direct))continue;
    let score=0;
    if(x.p===q||x.l===q)score+=1000;
    if(x.p===direct)score+=1200;
    if(norm(x.t)===q)score+=500;
    if(norm(x.t).startsWith(q))score+=260;
    if(norm(x.a||'').includes(q))score+=220;
    if(labelIntent&&labelStyle(x))score+=300;
    if(labelIntent&&isLabelSheet(x))score+=450;
    if(labelIntent&&!isLabelSheet(x)&&/\b(ea|single|sngl)\b/i.test(x.t))score-=160;
    if(labelIntent)score-=labelVariantPenalty(x,terms);
    if(labelIntent)score-=norm(x.t).split(' ').length*10;
    if(carbonatorIntent){
      const title=norm(x.t);
      if(/\bcarb|\bcarbonat/.test(title))score+=220;
      score+=terms.filter(t=>!['carb','carbonator','carbonation'].includes(t)&&title.includes(t)).length*140;
      if(!explicitOtherCarbonator)score+=isMcCannCarbonatorPart(x)?700:-180;
      if(x.p===carbonatorDefaultPid)score+=900;
    }
    if(x.s.toLowerCase()==='active')score+=20;
    if(x.i)score+=5;
    scored.push([score,x]);
  }
  const sorted=scored.sort((a,b)=>b[0]-a[0]||a[1].t.localeCompare(b[1].t)).map(x=>x[1]);
  return labelIntent?prioritizeLabelStyles(sorted):sorted;
}

let searchTimer;
async function runSearch(query, forceView=true){
  if(forceView)showView('search');
  $('#searchInput').value=query;
  const stateBox=$('#searchState'),results=$('#searchResults');
  if(!query.trim()){results.innerHTML='';stateBox.style.display='block';return}
  stateBox.style.display='block';stateBox.innerHTML='<span>◌</span><h3>Searching catalog…</h3>';
  try{
    await loadCatalog();
    let matches=searchCatalog(query);
    if(state.filter==='active')matches=matches.filter(x=>x.s.toLowerCase()==='active');
    if(state.filter==='stock')matches=matches.filter(x=>/stock/i.test(x.k||''));
    if(state.filter==='favorites')matches=matches.filter(x=>state.favorites.has(x.p));
    const shown=matches.slice(0,80);
    stateBox.style.display=shown.length?'none':'block';
    if(!shown.length)stateBox.innerHTML='<span>∅</span><h3>No exact match</h3><p>Try fewer words, a legacy number, or the machine model.</p>';
    results.innerHTML=shown.map(partCard).join(''); wireCards(results);
    if(matches.length>80)results.insertAdjacentHTML('beforeend',`<div class="loading-card">Showing the best 80 of ${matches.length.toLocaleString()} matches. Add another search term to narrow it.</div>`);
  }catch(e){stateBox.innerHTML='<span>!</span><h3>Catalog unavailable</h3><p>Check your connection and try again.</p>'}
}

async function getPart(pid){
  const response=await fetch(`data/parts-${shard(pid)}.json`);
  if(!response.ok)throw new Error('Part detail unavailable');
  const data=await response.json();return data[pid];
}
async function openPart(pid){
  const dialog=$('#partDialog'); $('#partDetail').innerHTML='<div class="empty-state"><h3>Loading part…</h3></div>';dialog.showModal();
  try{
    const d=await getPart(pid); if(!d)throw new Error();
    const img=d.images[0]||''; const compatibility=(d.compatibility||[]).filter(x=>x.includes('|'));
    const dims=d.dimensionsIn?.filter(Boolean).length?d.dimensionsIn.map(x=>x||'—').join(' × ')+' in':'—';
    $('#partDetail').innerHTML=`
      <div class="detail-hero"><button class="detail-image open-detail-image" ${img?'':'disabled'} aria-label="View full-screen image of ${esc(d.title)}">${img?`<img src="${esc(img)}" alt="${esc(d.title)}">`:'<span class="no-image">No catalog image</span>'}</button>
      <div class="detail-main"><button class="dialog-close" aria-label="Close">×</button><span class="eyebrow">${esc(d.status||'CATALOG PART')}</span><h2>${esc(titleCase(d.title))}</h2>
      <div class="detail-numbers"><div class="number-box"><small>Coke part number</small><b>${esc(d.cokePartNumber)}</b></div><div class="number-box"><small>Legacy number</small><b>${esc(d.legacyNumber||'—')}</b></div></div></div></div>
      <section class="detail-section"><h3>Part details</h3><div class="detail-grid">
      ${detailCell('Manufacturer',d.manufacturer)}${detailCell('Manufacturer number',d.manufacturerPartNumber)}${detailCell('Stock type',d.stockType)}${detailCell('Unit of measure',d.unitOfMeasure)}${detailCell('Returnable',d.returnableForCredit)}${detailCell('Country of origin',d.countryOfOrigin)}${detailCell('Weight',d.weightLbs?d.weightLbs+' lb':'')}${detailCell('Dimensions L × W × H',dims)}</div>
      ${d.description?`<p>${esc(d.description)}</p>`:''}${d.replacement?`<p><strong>Replacement:</strong> ${esc(d.replacement)}</p>`:''}</section>
      <section class="detail-section"><h3>Machine compatibility</h3><div class="compat-list">${compatibility.length?compatibility.map(x=>{const [machine,section]=x.split('|');return `<div><strong>${esc(machine)}</strong>${section?`<small>${esc(section)}</small>`:''}</div>`}).join(''):'<p>Compatibility is not listed in this catalog record.</p>'}</div></section>
      <div class="detail-footer"><button class="favorite-button ${state.favorites.has(pid)?'active':''}">${state.favorites.has(pid)?'★':'☆'}</button><button class="primary add-detail">Add to order</button></div>`;
    $('.dialog-close','#partDetail').onclick=()=>dialog.close();
    if(img)$('.open-detail-image','#partDetail').onclick=()=>openImage({i:img,t:d.title});
    $('.favorite-button','#partDetail').onclick=()=>{toggleFavorite(pid);openPart(pid)};
    $('.add-detail','#partDetail').onclick=()=>addToOrder(pid);
  }catch{$('#partDetail').innerHTML='<div class="empty-state"><h3>Part details unavailable</h3><p>Please try again.</p><button class="secondary dialog-close">Close</button></div>';$('.dialog-close','#partDetail').onclick=()=>dialog.close()}
}
function detailCell(label,value){return `<div><small>${esc(label)}</small><strong>${esc(value||'—')}</strong></div>`}

function toggleFavorite(pid){
  state.favorites.has(pid)?state.favorites.delete(pid):state.favorites.add(pid);
  store.set('favorites',[...state.favorites]);toast(state.favorites.has(pid)?'Saved to favorites':'Removed from favorites');
  if(state.view==='favorites')renderFavorites();else if(state.view==='search')runSearch($('#searchInput').value,false);
  else if(state.view==='machines'&&machineBrowser.selected)renderMachineParts();
}
async function addToOrder(pid,qty=1){
  await loadCatalog(); const item=state.catalog.find(x=>x.p===pid);if(!item)return;
  if(state.cart[pid])state.cart[pid].qty+=qty;else state.cart[pid]={...item,qty};
  saveCart();toast(`${titleCase(item.t)} added`);
}
function saveCart(){store.set('cart',state.cart);updateCounts();if(state.view==='orders')renderOrder()}
function updateCounts(){const items=Object.values(state.cart);$('#cartCount').textContent=items.length;$('#lineCount').textContent=items.length;$('#quantityCount').textContent=items.reduce((n,x)=>n+Number(x.qty||0),0)}

function renderFavorites(){
  const root=$('#favoritesResults');
  loadCatalog().then(()=>{const items=state.catalog.filter(x=>state.favorites.has(x.p));root.innerHTML=items.length?items.map(partCard).join(''):'<div class="empty-state"><span>☆</span><h3>No favorites yet</h3><p>Tap the star on a part to save it here.</p></div>';wireCards(root)});
}
async function renderMachines(){
  return renderMachineCatalog();
}

function updateOrderFields(){
  const showNationalFields=state.orderType==='National Order';
  $('#businessNameField').classList.toggle('hidden',!showNationalFields);
  $('#workOrderField').classList.toggle('hidden',!showNationalFields);
}

function renderOrder(){
  const items=Object.values(state.cart);const root=$('#orderItems');
  root.innerHTML=items.length?items.map(x=>`<div class="order-row" data-pid="${esc(x.p)}" style="--part-hue:${partHue(x.p)}"><button class="part-image open-order-image" aria-label="View full-screen image of ${esc(x.t)}">${imageHTML(x)}</button><div><strong>${esc(titleCase(x.t))}</strong><small>Material ${esc(x.p)} • Legacy ${esc(x.l||'—')} • Pack/UOM ${esc(formatUnitOfMeasure(x.u))}</small></div><div class="qty-control"><button data-delta="-1">−</button><input type="number" min="1" value="${Number(x.qty)}" aria-label="Quantity"><button data-delta="1">+</button></div><button class="remove" aria-label="Remove">×</button></div>`).join(''):'<div class="order-empty"><h3>Your order is empty</h3><p>Search the catalog and add the parts you need.</p><button class="primary" data-view="search">Search parts</button></div>';
  $$('.order-row',root).forEach(row=>{const pid=row.dataset.pid,input=$('input',row);$('.open-order-image',row).onclick=()=>openImage(state.cart[pid]);$$('[data-delta]',row).forEach(b=>b.onclick=()=>{state.cart[pid].qty=Math.max(1,Number(state.cart[pid].qty)+Number(b.dataset.delta));saveCart()});input.onchange=()=>{state.cart[pid].qty=Math.max(1,Number(input.value)||1);saveCart()};$('.remove',row).onclick=()=>{delete state.cart[pid];saveCart()}});
  $$('.order-row',root).forEach(row=>{
    const item=state.catalog?.find(x=>x.p===row.dataset.pid)||state.cart[row.dataset.pid];
    row.insertAdjacentHTML('beforeend',compatibilityHTML(item?.r));
  });
  $$('[data-view]',root).forEach(b=>b.onclick=()=>showView(b.dataset.view));
  $('#technicianName').value=$('#technicianName').value||state.settings.technician||'';$('#recipientEmail').value=$('#recipientEmail').value||state.settings.email||'';updateOrderFields();updateCounts();
}
function orderText(){
  const items=Object.values(state.cart);const lines=items.map(x=>`${titleCase(x.t)}\n\tMaterial #: ${x.p}\n\tLegacy #: ${x.l||'—'}\n\tPack / UOM: ${formatUnitOfMeasure(x.u)}\n\tOrder Qty: ${x.qty}`);
  const nationalDetails=state.orderType==='National Order'?`\nBusiness Name: ${$('#businessName').value||'—'}\nWork Order #: ${$('#workOrder').value||'—'}`:'';
  return `${state.orderType}\nOrder Date: ${new Date().toLocaleDateString()}\nTechnician: ${$('#technicianName').value||'—'}${nationalDetails}\n\n${lines.join('\n\n')}\n\nLine Items: ${items.length}\nTotal Quantity: ${items.reduce((n,x)=>n+Number(x.qty),0)}${$('#orderNotes').value?`\n\nNotes: ${$('#orderNotes').value}`:''}`;
}
function orderSubject(){const orderName=state.orderType==='National Order'?($('#businessName').value||new Date().toLocaleDateString()):new Date().toLocaleDateString();return `${state.orderType} - ${orderName}`}
function orderMailto(){const to=$('#recipientEmail').value.trim();return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(orderSubject())}&body=${encodeURIComponent(orderText())}`}
function saveOrderHistory(){
  const history=store.get('history',[]);history.unshift({id:Date.now(),date:new Date().toISOString(),type:state.orderType,business:state.orderType==='National Order'?$('#businessName').value:'',items:Object.values(state.cart),text:orderText()});store.set('history',history.slice(0,50));
}
function prepareEmailOrder(event){
  if(!Object.keys(state.cart).length){event.preventDefault();toast('Add at least one part');return}
  event.currentTarget.href=orderMailto();saveOrderHistory();toast('Opening your email app…');
}
async function copyOrder(){
  const text=orderText();
  try{await navigator.clipboard.writeText(text)}catch{const area=document.createElement('textarea');area.value=text;area.style.position='fixed';area.style.opacity='0';document.body.append(area);area.select();document.execCommand('copy');area.remove()}
  toast('Order copied');
}
async function shareOrder(){
  if(!Object.keys(state.cart).length)return toast('Add at least one part');
  if(!navigator.share){await copyOrder();return toast('Order copied — paste it into Mail')}
  try{await navigator.share({title:orderSubject(),text:orderText()});saveOrderHistory();toast('Order shared')}catch(error){if(error?.name!=='AbortError')toast('Could not open sharing — use Copy instead')}
}
function previewOrder(){if(!Object.keys(state.cart).length)return toast('Add at least one part');$('#previewText').textContent=orderText();$('#emailPreview').href=orderMailto();$('#previewDialog').showModal()}
function renderHistory(){const root=$('#historyList'),history=store.get('history',[]);root.innerHTML=history.length?history.map(h=>`<article class="history-card"><header><div><strong>${esc(h.business||h.type)}</strong><small>${new Date(h.date).toLocaleString()} • ${h.items.length} lines</small></div><button class="secondary" data-reorder="${h.id}">Reorder</button></header></article>`).join(''):'<div class="empty-state"><h3>No order history yet</h3><p>Orders you email will appear here.</p></div>';$$('[data-reorder]',root).forEach(b=>b.onclick=()=>{const h=history.find(x=>x.id===Number(b.dataset.reorder));state.cart=Object.fromEntries(h.items.map(x=>[x.p,x]));state.orderType=h.type;saveCart();$$('.order-tabs button').forEach(x=>x.classList.toggle('active',x.dataset.orderType===h.type));$('#historyWorkspace').classList.add('hidden');$('#orderWorkspace').classList.remove('hidden');toast('Order restored')})}

function applyTheme(){
  const accents=['coke','blue','lime','orange','purple'];
  document.body.classList.toggle('light',!state.settings.dark);
  document.body.classList.toggle('vivid',!!state.settings.vivid);
  document.body.dataset.accent=accents.includes(state.settings.accent)?state.settings.accent:'coke';
  $('#themeToggle').textContent=state.settings.dark?'☀':'☾';
  document.querySelector('meta[name="theme-color"]').content=state.settings.dark?'#07111f':'#eef3f9';
}
function fillSettings(){
  $('#settingTechnician').value=state.settings.technician||'';
  $('#settingEmail').value=state.settings.email||'';
  $('#settingDark').checked=!!state.settings.dark;
  $('#settingVivid').checked=!!state.settings.vivid;
  $$('.color-swatch').forEach(button=>button.classList.toggle('active',button.dataset.accent===state.settings.accent));
}

$$('[data-view]').forEach(b=>b.onclick=()=>showView(b.dataset.view));
$('#heroSearchForm').onsubmit=e=>{e.preventDefault();runSearch($('#heroSearch').value)};
$$('[data-quick]').forEach(b=>b.onclick=()=>runSearch(b.dataset.quick));
$('#searchInput').oninput=e=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>runSearch(e.target.value,false),220)};
$('#clearSearch').onclick=()=>runSearch('',false);
$$('.chip').forEach(b=>b.onclick=()=>{$$('.chip').forEach(x=>x.classList.remove('active'));b.classList.add('active');state.filter=b.dataset.filter;runSearch($('#searchInput').value,false)});
$('#machineSearch').oninput=renderMachines;$('#clearMachine').onclick=()=>{$('#machineSearch').value='';renderMachines()};
$('#clearOrder').onclick=()=>{if(!Object.keys(state.cart).length)return;state.cart={};saveCart();toast('Order cleared')};
$$('[data-order-type]').forEach(b=>b.onclick=()=>{$$('[data-order-type]').forEach(x=>x.classList.remove('active'));b.classList.add('active');const history=b.dataset.orderType==='History';$('#orderWorkspace').classList.toggle('hidden',history);$('#historyWorkspace').classList.toggle('hidden',!history);if(history)renderHistory();else{state.orderType=b.dataset.orderType;renderOrder()}});
$('#previewOrder').onclick=previewOrder;$('#emailOrder').onclick=prepareEmailOrder;$('#emailPreview').onclick=prepareEmailOrder;$('#shareOrder').onclick=shareOrder;$('#sharePreview').onclick=shareOrder;$('#copyPreview').onclick=copyOrder;
$$('[data-close-dialog]').forEach(b=>b.onclick=()=>document.getElementById(b.dataset.closeDialog).close());
$$('.color-swatch').forEach(button=>button.onclick=()=>{state.settings.accent=button.dataset.accent;$$('.color-swatch').forEach(x=>x.classList.toggle('active',x===button));applyTheme()});
$('#settingDark').onchange=e=>{state.settings.dark=e.target.checked;applyTheme()};
$('#settingVivid').onchange=e=>{state.settings.vivid=e.target.checked;applyTheme()};
$('#saveSettings').onclick=()=>{state.settings={...state.settings,technician:$('#settingTechnician').value.trim(),email:$('#settingEmail').value.trim(),dark:$('#settingDark').checked,vivid:$('#settingVivid').checked};store.set('settings',state.settings);applyTheme();toast('Settings saved')};
$('#themeToggle').onclick=()=>{state.settings.dark=!state.settings.dark;store.set('settings',state.settings);applyTheme()};
$$('[data-scan-part]').forEach(button=>button.onclick=openBarcodeScanner);
$('#restartBarcodeCamera').onclick=startBarcodeCamera;
$('#barcodePhoto').onchange=e=>scanBarcodePhoto(e.target.files?.[0]);
$('#manualBarcodeForm').onsubmit=e=>{e.preventDefault();const value=$('#manualBarcode').value.trim();if(!value)return setBarcodeStatus('Enter a part number to search.');finishBarcodeScan(value)};
$('#scanDialog').addEventListener('close',stopBarcodeCamera);
$('#scanDialog').onclick=e=>{if(e.target===$('#scanDialog'))$('#scanDialog').close()};
$('#partDialog').onclick=e=>{if(e.target===$('#partDialog'))$('#partDialog').close()};$('#previewDialog').onclick=e=>{if(e.target===$('#previewDialog'))$('#previewDialog').close()};
$('#closeImageDialog').onclick=()=>$('#imageDialog').close();
$('#imageDialog').onclick=e=>{if(e.target===$('#imageDialog'))$('#imageDialog').close()};

applyTheme();updateCounts();loadCatalog().catch(()=>$('#catalogSummary').textContent='Catalog will load when you search');
