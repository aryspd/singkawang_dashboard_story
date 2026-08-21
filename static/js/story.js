const STORY_DATA = '/static/data/';
const storyFmt = new Intl.NumberFormat('id-ID', {maximumFractionDigits: 2});
const fieldPhotos = Array.isArray(window.FIELD_PHOTOS) ? window.FIELD_PHOTOS : [];

async function storyLoadJSON(url){
  const response = await fetch(url);
  if(!response.ok) throw new Error(`Gagal memuat ${url}`);
  return response.json();
}

const storyMap = L.map('storyMap', {
  zoomControl: false,
  preferCanvas: true,
  attributionControl: true,
  scrollWheelZoom: false
}).setView([0.9169873136,109.0927326508], 11);
L.control.zoom({position:'bottomright'}).addTo(storyMap);

let storyBase = null;
let storyStats = null;
const storyGeo = {};
const sceneLayers = [];
const fieldMarkerLayer = L.layerGroup().addTo(storyMap);
let currentScene = 'overview';
let imageryTimer = null;
let fieldTimer = null;
let fieldPaused = false;
let activeFieldPool = [];
let lastFieldIndex = -1;
let currentFieldPhotoId = null;
let selectedFieldFilter = 'all';
let spotlightClosed = false;
let galleryClosed = false;

const filterLabels = {all:'Semua', kanal:'Kanal', bukaan_lahan:'Bukaan Lahan', planted:'Planted', drone:'Drone', tepi_hutan:'Tepi Hutan'};

const sceneMeta = {
  overview: {tag:'01 / WILAYAH', title:'Batas administrasi Singkawang Timur', subtitle:'5 kelurahan • 22.039,29 ha', basemap:'Google Satellite (Current)', badge:'CURRENT'},
  forest: {tag:'02 / FOREST', title:'Tutupan forest yang masih terpetakan', subtitle:'Forest + Peat Forest', basemap:'Google Satellite (Current)', badge:'FOREST'},
  deforestasi: {tag:'03 / DEFORESTASI', title:'Deforestasi tertinggi pada 2023', subtitle:'Polygon difilter pada periode 2023', basemap:'Wayback 2023', badge:'2023'},
  planted: {tag:'04 / PLANTED', title:'Perkembangan planted pada 2025', subtitle:'Polygon difilter pada periode 2025', basemap:'Wayback 2025', badge:'2025'},
  temporal: {tag:'05 / CITRA MULTITEMPORAL', title:'Membandingkan rupa lanskap dari waktu ke waktu', subtitle:'2015 → 2020 → 2023 → 2025 → Current', basemap:'Wayback 2015', badge:'2015'},
  mill: {tag:'06 / MILL & POD', title:'Jarak lokasi kasus terhadap Mill dan POD', subtitle:'8 Mill • 6 POD • radius analisis 50 km', basemap:'Google Satellite (Current)', badge:'50 KM'},
  context: {tag:'07 / KONTEKS', title:'Membaca lanskap bersama konteks lapangan', subtitle:'Layer ditampilkan bersama secara transparan', basemap:'Google Satellite (Current)', badge:'KONTEKS'},
  field: {tag:'08 / FOTO LAPANGAN', title:'Foto lapangan memperkaya pembacaan di atas peta', subtitle:'Auto play random • kanal • bukaan • tepi hutan • planted', basemap:'Google Satellite (Current)', badge:'FOTO'},
  conclusion: {tag:'09 / TEMUAN', title:'Area prioritas untuk pemeriksaan lebih lanjut', subtitle:'Forest • Deforestasi • Planted • Mill/POD • Temuan lapangan', basemap:'Google Satellite (Current)', badge:'TEMUAN'}
};

const layerStyles = {
  admin: {color:'#f7f7f2', weight:2.4, fillColor:'#9ec6ad', fillOpacity:.04},
  forest: {color:'#0c5c33', weight:1, fillColor:'#25834a', fillOpacity:.58},
  deforestasi: {color:'#9f2d24', weight:1.2, fillColor:'#e05a4f', fillOpacity:.78},
  planted: {color:'#b66a0c', weight:1, fillColor:'#f2b84b', fillOpacity:.68},
  buffer: {color:'#35a6c8', weight:2, dashArray:'8 7', fillColor:'#53b4d1', fillOpacity:.07},
  distance: {color:'#7867c2', weight:2.2, dashArray:'6 7', opacity:.85}
};

function esc(value){
  if(value === null || value === undefined || value === '') return '-';
  return String(value).replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
}

function popupTable(title, props, fields){
  return `<div class="popup-title">${esc(title)}</div><table class="popup-table">${fields.map(([key,label]) => `<tr><td>${label}</td><td>${esc(props[key])}</td></tr>`).join('')}</table>`;
}

function setStoryBasemap(name){
  const cfg = window.BASEMAPS[name];
  if(!cfg) return;
  if(storyBase) storyMap.removeLayer(storyBase);
  storyBase = L.tileLayer(cfg.url, {
    subdomains: cfg.subdomains || 'abc',
    maxZoom: 20,
    attribution: cfg.attribution || ''
  }).addTo(storyMap);
  storyBase.bringToBack();
  document.querySelectorAll('.imagery-year').forEach(btn => btn.classList.toggle('active', btn.dataset.basemap === name));
  const badgeMap = {
    'Wayback 2015':'2015','Wayback 2020':'2020','Wayback 2023':'2023','Wayback 2025':'2025','Google Satellite (Current)':'CURRENT'
  };
  if(currentScene === 'temporal') document.getElementById('storyYearBadge').textContent = badgeMap[name] || '';
}

function clearSceneLayers(){
  while(sceneLayers.length){
    const layer = sceneLayers.pop();
    if(storyMap.hasLayer(layer)) storyMap.removeLayer(layer);
  }
}

function clearFieldMarkers(){ fieldMarkerLayer.clearLayers(); }

function addAdmin(opacity=.04){
  const layer = L.geoJSON(storyGeo.admin, {
    style:{...layerStyles.admin, fillOpacity:opacity},
    onEachFeature:(f,l)=>l.bindPopup(popupTable(f.properties.WADMKD || 'Administrasi', f.properties, [
      ['WADMKD','Kelurahan'],['WADMKC','Kecamatan'],['WADMKK','Kota'],['LUAS','Luas (ha)']
    ]))
  }).addTo(storyMap);
  sceneLayers.push(layer);
  return layer;
}

function addPolygon(key, year=null, opacity=null){
  const style = {...layerStyles[key]};
  if(opacity !== null) style.fillOpacity = opacity;
  const fields = key === 'forest'
    ? [['Luas','Luas (ha)'],['Tipe','Tipe'],['Peat','Peat'],['Imagery','Imagery']]
    : key === 'deforestasi'
      ? [['Actor','Actor'],['Period','Tahun'],['Tipe','Tipe'],['Area','Luas (ha)'],['Notes','Catatan']]
      : [['Actor','Actor'],['Period','Tahun'],['Area','Luas (ha)'],['Status_Kaw','Status Kawasan']];
  const layer = L.geoJSON(storyGeo[key], {
    filter:f => !year || String(f.properties.Period) === String(year),
    style,
    onEachFeature:(f,l)=>l.bindPopup(popupTable(key === 'forest' ? 'Forest' : key === 'planted' ? 'Planted' : 'Deforestasi', f.properties, fields))
  }).addTo(storyMap);
  sceneLayers.push(layer);
  return layer;
}

function addMill(){
  const layer = L.geoJSON(storyGeo.mill, {
    pointToLayer:(f,ll)=>{
      const isMill = String(f.properties.Tipe).toLowerCase() === 'mill';
      return L.circleMarker(ll, {radius:isMill?7:6, color:'#fff', weight:2, fillColor:isMill?'#173b2c':'#7758a6', fillOpacity:.98});
    },
    onEachFeature:(f,l)=>l.bindPopup(popupTable(f.properties.Name || 'Mill/POD', f.properties, [
      ['Tipe','Tipe'],['Group_','Group'],['Jarak_Dari','Jarak dari kasus'],['Longitude','Longitude'],['Latitude','Latitude']
    ]))
  }).addTo(storyMap);
  sceneLayers.push(layer);
  return layer;
}

function addDistance(){
  const layer = L.geoJSON(storyGeo.distance, {
    style: layerStyles.distance,
    onEachFeature:(f,l)=>l.bindPopup(popupTable(f.properties.Nama || 'Jarak', f.properties,[['Nama','Tujuan'],['Jarak','Jarak (km)']]))
  }).addTo(storyMap);
  sceneLayers.push(layer);
  return layer;
}

function addBuffer(){
  const layer = L.geoJSON(storyGeo.buffer, {
    style:layerStyles.buffer,
    onEachFeature:(f,l)=>l.bindPopup(popupTable('Buffer analisis 50 km',f.properties,[['BUFF_DIST','Buffer (meter)']]))
  }).addTo(storyMap);
  sceneLayers.push(layer);
  return layer;
}

function fitLayer(layer, maxZoom=12){
  try{
    const bounds = layer.getBounds();
    if(bounds.isValid()) storyMap.flyToBounds(bounds,{padding:[45,45],maxZoom,duration:1.1});
  }catch(e){}
}

function setLegend(items){
  document.getElementById('storyLegend').innerHTML = items.map(item =>
    item.line
      ? `<div><i class="legend-line" style="border-color:${item.color}"></i><span>${item.label}</span></div>`
      : `<div><i style="background:${item.color}"></i><span>${item.label}</span></div>`
  ).join('');
}

function refreshFieldFilterUI(){
  document.querySelectorAll('.field-filter-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.filter === selectedFieldFilter);
  });
  const label = document.getElementById('activeFieldFilterLabel');
  if(label) label.textContent = `Filter aktif: ${filterLabels[selectedFieldFilter] || 'Semua'}`;
}

function updateSpotlightVisibility(scene=currentScene){
  const wrap = document.getElementById('storyPhotoSpotlight');
  const reopen = document.getElementById('storyPhotoReopenBtn');
  const galleryWrap = document.getElementById('storyPhotoGalleryWrap');
  const galleryReopen = document.getElementById('storyGalleryReopenBtn');
  const relevantScenes = ['forest','deforestasi','planted','mill','context','field','conclusion'];
  const canShow = relevantScenes.includes(scene) && !!currentFieldPhotoId;
  if(wrap) wrap.hidden = !canShow || spotlightClosed;
  if(reopen) reopen.hidden = !canShow || !spotlightClosed;
  if(galleryWrap) galleryWrap.hidden = !relevantScenes.includes(scene) || galleryClosed;
  if(galleryReopen) galleryReopen.hidden = !relevantScenes.includes(scene) || !galleryClosed;
}

function stopImageryReplay(){
  if(imageryTimer){ clearInterval(imageryTimer); imageryTimer = null; }
  const btn = document.getElementById('storyReplay');
  if(btn) btn.textContent = '▶ Putar citra otomatis';
}

function getPhotosForScene(scene){
  if(!fieldPhotos.length) return [];
  const filteredByScene = fieldPhotos.filter(item => Array.isArray(item.scenes) && item.scenes.includes(scene));
  const basePool = filteredByScene.length ? filteredByScene : fieldPhotos;
  if(selectedFieldFilter === 'all') return basePool;
  const filteredByType = basePool.filter(item => item.type === selectedFieldFilter);
  return filteredByType.length ? filteredByType : [];
}

function pickRandomIndex(length, previous){
  if(length <= 1) return 0;
  let idx = Math.floor(Math.random() * length);
  while(idx === previous) idx = Math.floor(Math.random() * length);
  return idx;
}

function formatCoord(value){
  if(value === null || value === undefined || value === '') return '-';
  return Number(value).toFixed(6);
}

function photoPopup(photo){
  return `
    <div class="photo-popup">
      <img src="${photo.src}" alt="${esc(photo.title || 'Foto lapangan')}">
      <div class="photo-popup-body">
        <strong>${esc(photo.title || 'Foto lapangan')}</strong>
        <small>${esc(photo.location_label || 'Singkawang Timur')}</small>
      </div>
    </div>`;
}

function highlightPhotoThumb(photoId){
  document.querySelectorAll('.story-photo-thumb').forEach(el => el.classList.toggle('active', el.dataset.photoId === photoId));
}

function focusPhotoOnMap(photo, openPopup=true){
  if(!(photo && photo.lat && photo.lng)) return;
  fieldMarkerLayer.eachLayer(layer => {
    const isMatch = layer.options.photoId === photo.id;
    if(layer.getElement) layer.getElement()?.classList.toggle('active', isMatch);
    if(isMatch){
      storyMap.flyTo([photo.lat, photo.lng], Math.max(storyMap.getZoom(), 14), {duration:1});
      if(openPopup) layer.openPopup();
    }
  });
}

function renderFieldPhoto(photo, idx, total){
  if(!photo) return;
  currentFieldPhotoId = photo.id;
  const category = photo.type_label ? `${photo.type_label} • ${photo.category || 'Temuan Lapangan'}` : (photo.category || 'Temuan Lapangan');
  const counterText = `${idx + 1} / ${total}`;
  const ids = {
    slideImage: document.getElementById('fieldSlideImage'),
    slideCategory: document.getElementById('fieldSlideCategory'),
    slideTitle: document.getElementById('fieldSlideTitle'),
    slideCaption: document.getElementById('fieldSlideCaption'),
    slideCounter: document.getElementById('fieldSlideCounter'),
    spotlightWrap: document.getElementById('storyPhotoSpotlight'),
    spotlightImage: document.getElementById('storySpotlightImage'),
    spotlightTitle: document.getElementById('storySpotlightTitle'),
    spotlightCaption: document.getElementById('storySpotlightCaption'),
    spotlightCounter: document.getElementById('storySpotlightCounter'),
    spotlightScene: document.getElementById('storyPhotoSceneLabel')
  };
  if(ids.slideImage){ ids.slideImage.src = photo.src; ids.slideImage.alt = photo.title || 'Temuan lapangan'; }
  if(ids.slideCategory) ids.slideCategory.textContent = category;
  if(ids.slideTitle) ids.slideTitle.textContent = photo.title || 'Temuan lapangan';
  if(ids.slideCaption) ids.slideCaption.textContent = photo.caption || '';
  if(ids.slideCounter) ids.slideCounter.textContent = counterText;
  if(ids.spotlightImage){ ids.spotlightImage.src = photo.src; ids.spotlightImage.alt = photo.title || 'Temuan lapangan'; }
  if(ids.spotlightTitle) ids.spotlightTitle.textContent = photo.title || 'Temuan lapangan';
  if(ids.spotlightCaption) ids.spotlightCaption.textContent = photo.caption || '';
  if(ids.spotlightCounter) ids.spotlightCounter.textContent = counterText;
  if(ids.spotlightScene) ids.spotlightScene.textContent = `${(sceneMeta[currentScene] || {}).tag || 'TEMUAN'} • ${category}`;
  highlightPhotoThumb(photo.id);
  focusPhotoOnMap(photo, false);
  updateSpotlightVisibility(currentScene);
}

function showSpecificFieldPhoto(idx, focusMap=false, openPopup=true){
  if(!activeFieldPool.length) return;
  const safeIndex = Math.max(0, Math.min(idx, activeFieldPool.length - 1));
  lastFieldIndex = safeIndex;
  const photo = activeFieldPool[safeIndex];
  renderFieldPhoto(photo, safeIndex, activeFieldPool.length);
  if(focusMap) focusPhotoOnMap(photo, openPopup);
}

function showRandomFieldPhoto(scene=currentScene, forcePoolRefresh=false){
  if(!fieldPhotos.length) return;
  const pool = forcePoolRefresh ? getPhotosForScene(scene) : (activeFieldPool.length ? activeFieldPool : getPhotosForScene(scene));
  activeFieldPool = pool.length ? pool : [];
  if(!activeFieldPool.length) return;
  const nextIndex = pickRandomIndex(activeFieldPool.length, lastFieldIndex);
  showSpecificFieldPhoto(nextIndex, false, false);
}

function renderPhotoGallery(){
  const wrap = document.getElementById('storyPhotoGalleryWrap');
  const el = document.getElementById('storyPhotoGallery');
  if(!wrap || !el) return;
  refreshFieldFilterUI();
  if(!activeFieldPool.length){
    el.innerHTML = `<div class="story-photo-empty">Tidak ada foto untuk filter <strong>${filterLabels[selectedFieldFilter] || 'Semua'}</strong> pada bab ini.</div>`;
    updateSpotlightVisibility(currentScene);
    return;
  }
  el.innerHTML = activeFieldPool.map((photo, idx) => `
    <button type="button" class="story-photo-thumb ${photo.id === currentFieldPhotoId ? 'active' : ''}" data-photo-id="${photo.id}" data-idx="${idx}">
      <img src="${photo.src}" alt="${esc(photo.title || 'Foto lapangan')}">
      <span>${esc(photo.type_label || photo.category || 'Foto')}</span>
    </button>`).join('');
  el.querySelectorAll('.story-photo-thumb').forEach(btn => btn.addEventListener('click', ()=>{
    const idx = Number(btn.dataset.idx || 0);
    showSpecificFieldPhoto(idx, true, true);
  }));
  updateSpotlightVisibility(currentScene);
}

function renderFieldMarkers(){
  clearFieldMarkers();
  activeFieldPool.filter(photo => photo.lat && photo.lng).forEach((photo, idx)=>{
    const marker = L.circleMarker([photo.lat, photo.lng], {
      radius: 7,
      color: '#fff',
      weight: 2,
      fillColor: '#0f8b6d',
      fillOpacity: .96,
      photoId: photo.id
    }).addTo(fieldMarkerLayer);
    marker.bindPopup(photoPopup(photo), {maxWidth: 220});
    marker.on('click', ()=> showSpecificFieldPhoto(idx, true, false));
  });
}

function stopFieldAutoplay(hideSpotlight=true){
  if(fieldTimer){ clearInterval(fieldTimer); fieldTimer = null; }
  if(hideSpotlight){
    const wrap = document.getElementById('storyPhotoSpotlight');
    const reopen = document.getElementById('storyPhotoReopenBtn');
    const galleryReopen = document.getElementById('storyGalleryReopenBtn');
    if(wrap) wrap.hidden = true;
    if(reopen) reopen.hidden = true;
    if(galleryReopen) galleryReopen.hidden = true;
  }
  const galleryWrap = document.getElementById('storyPhotoGalleryWrap');
  if(galleryWrap && hideSpotlight) galleryWrap.hidden = true;
  clearFieldMarkers();
  const toggleBtn = document.getElementById('fieldToggleBtn');
  if(toggleBtn) toggleBtn.textContent = fieldPaused ? 'Lanjutkan Auto Play' : 'Jeda Auto Play';
}

function startFieldAutoplay(scene=currentScene){
  if(!fieldPhotos.length) return;
  const spotlightVisibleScenes = ['forest','deforestasi','planted','mill','context','field','conclusion'];
  const visible = spotlightVisibleScenes.includes(scene);

  activeFieldPool = getPhotosForScene(scene);
  renderPhotoGallery();
  renderFieldMarkers();
  if(activeFieldPool.length) showRandomFieldPhoto(scene, false);
  updateSpotlightVisibility(scene);

  if(fieldPaused){
    const toggleBtn = document.getElementById('fieldToggleBtn');
    if(toggleBtn) toggleBtn.textContent = 'Lanjutkan Auto Play';
    return;
  }
  if(fieldTimer) clearInterval(fieldTimer);
  fieldTimer = setInterval(()=>{
    activeFieldPool = getPhotosForScene(currentScene);
    renderPhotoGallery();
    renderFieldMarkers();
    if(activeFieldPool.length) showRandomFieldPhoto(currentScene, false);
    else updateSpotlightVisibility(currentScene);
  }, 3200);
  const toggleBtn = document.getElementById('fieldToggleBtn');
  if(toggleBtn) toggleBtn.textContent = 'Jeda Auto Play';
}

function syncFieldExperience(scene){
  const relevantScenes = ['forest','deforestasi','planted','mill','context','field','conclusion'];
  if(relevantScenes.includes(scene)) startFieldAutoplay(scene);
  else stopFieldAutoplay(true);
}

function setScene(scene){
  if(!sceneMeta[scene] || !storyStats) return;
  if(currentScene !== scene) stopImageryReplay();
  currentScene = scene;
  const meta = sceneMeta[scene];
  clearSceneLayers();
  setStoryBasemap(meta.basemap);
  document.getElementById('storyChapterTag').textContent = meta.tag;
  document.getElementById('storyMapTitle').textContent = meta.title;
  document.getElementById('storyMapSubtitle').textContent = meta.subtitle;
  document.getElementById('storyYearBadge').textContent = meta.badge;

  let target;
  if(scene === 'overview'){
    target = addAdmin(.08);
    setLegend([{label:'Batas administrasi',color:'#9ec6ad'}]);
    fitLayer(target,11);
  }
  if(scene === 'forest'){
    addAdmin(.01); target = addPolygon('forest');
    setLegend([{label:'Forest',color:'#25834a'},{label:'Batas administrasi',color:'#f7f7f2'},{label:'Marker foto',color:'#0f8b6d'}]);
    fitLayer(target,12);
  }
  if(scene === 'deforestasi'){
    addAdmin(.01); addPolygon('forest',null,.15); target = addPolygon('deforestasi','2023');
    setLegend([{label:'Deforestasi 2023',color:'#e05a4f'},{label:'Forest',color:'#25834a'},{label:'Marker foto',color:'#0f8b6d'}]);
    fitLayer(target,13);
  }
  if(scene === 'planted'){
    addAdmin(.01); addPolygon('forest',null,.10); target = addPolygon('planted','2025');
    setLegend([{label:'Planted 2025',color:'#f2b84b'},{label:'Forest',color:'#25834a'},{label:'Marker foto',color:'#0f8b6d'}]);
    fitLayer(target,13);
  }
  if(scene === 'temporal'){
    addAdmin(.02); addPolygon('forest',null,.16); addPolygon('deforestasi',null,.40); target = addPolygon('planted',null,.30);
    setLegend([{label:'Forest',color:'#25834a'},{label:'Deforestasi',color:'#e05a4f'},{label:'Planted',color:'#f2b84b'}]);
    fitLayer(target,11);
  }
  if(scene === 'mill'){
    addAdmin(.02); addBuffer(); addDistance(); target = addMill();
    setLegend([{label:'Mill',color:'#173b2c'},{label:'POD',color:'#7758a6'},{label:'Jarak',color:'#7867c2',line:true},{label:'Buffer 50 km',color:'#35a6c8',line:true},{label:'Marker foto',color:'#0f8b6d'}]);
    const group = L.featureGroup(sceneLayers); fitLayer(group,10);
  }
  if(scene === 'context'){
    addAdmin(.01); addPolygon('forest',null,.22); addPolygon('planted',null,.24); addPolygon('deforestasi',null,.35); target = addMill();
    setLegend([{label:'Forest',color:'#25834a'},{label:'Deforestasi',color:'#e05a4f'},{label:'Planted',color:'#f2b84b'},{label:'Mill/POD',color:'#173b2c'},{label:'Marker foto',color:'#0f8b6d'}]);
    fitLayer(L.featureGroup(sceneLayers),11);
  }
  if(scene === 'field'){
    addAdmin(.01); addPolygon('forest',null,.20); addPolygon('planted',null,.24); addPolygon('deforestasi',null,.28); addMill(); addDistance();
    setLegend([{label:'Forest',color:'#25834a'},{label:'Deforestasi',color:'#e05a4f'},{label:'Planted',color:'#f2b84b'},{label:'Jarak',color:'#7867c2',line:true},{label:'Marker foto',color:'#0f8b6d'}]);
    fitLayer(L.featureGroup(sceneLayers),11);
  }
  if(scene === 'conclusion'){
    addAdmin(.01); addPolygon('forest',null,.28); addPolygon('planted',null,.32); addPolygon('deforestasi',null,.48); target = addMill();
    setLegend([{label:'Forest',color:'#25834a'},{label:'Deforestasi',color:'#e05a4f'},{label:'Planted',color:'#f2b84b'},{label:'Mill/POD',color:'#173b2c'},{label:'Marker foto',color:'#0f8b6d'}]);
    fitLayer(L.featureGroup(sceneLayers),11);
  }

  syncFieldExperience(scene);
  document.querySelectorAll('.story-progress a').forEach(a => a.classList.toggle('active', a.dataset.progress === scene));
}

function renderStoryStats(){
  const o = storyStats.overview;
  document.getElementById('overviewKpis').innerHTML = [
    ['Luas wilayah',`${storyFmt.format(o.luas_administrasi_ha)} ha`],
    ['Forest',`${storyFmt.format(o.luas_forest_ha)} ha`],
    ['Planted',`${storyFmt.format(o.luas_planted_ha)} ha`],
    ['Deforestasi',`${storyFmt.format(o.luas_deforestasi_ha)} ha`]
  ].map(([label,value])=>`<div><span>${label}</span><strong>${value}</strong></div>`).join('');

  const maxDef = Math.max(...storyStats.deforestasi_tahunan.map(d=>d.luas_ha));
  document.getElementById('deforestasiBars').innerHTML = storyStats.deforestasi_tahunan.map(d=>{
    const height = Math.max(7, Math.round((d.luas_ha/maxDef)*86));
    const peak = d.tahun === o.deforestasi_tertinggi_tahun ? ' peak' : '';
    return `<div class="mini-bar-col${peak}" title="${d.tahun}: ${storyFmt.format(d.luas_ha)} ha"><i style="height:${height}px"></i><span>${d.tahun.slice(2)}</span></div>`;
  }).join('');

  const actorTotal = storyStats.planted_actor.reduce((sum,d)=>sum+d.luas_ha,0);
  document.getElementById('actorStack').innerHTML = storyStats.planted_actor.map(d=>{
    const pct = d.luas_ha/actorTotal*100;
    return `<div><div><span>${d.actor}</span><b>${storyFmt.format(d.luas_ha)} ha</b></div><em><i style="width:${pct}%"></i></em></div>`;
  }).join('');

  document.getElementById('distanceList').innerHTML = storyStats.jarak_mill_pod.slice(1,5).map(d=>
    `<div><span>${d.nama}</span><strong>${storyFmt.format(d.jarak_km)} km</strong></div>`
  ).join('');
}

function setupStoryObserver(){
  const steps = [...document.querySelectorAll('.story-step')];
  const observer = new IntersectionObserver(entries => {
    const visible = entries.filter(e=>e.isIntersecting).sort((a,b)=>b.intersectionRatio-a.intersectionRatio)[0];
    if(!visible) return;
    steps.forEach(s=>s.classList.toggle('active', s === visible.target));
    setScene(visible.target.dataset.scene);
  }, {threshold:[0.35,0.55,0.75], rootMargin:'-12% 0px -28% 0px'});
  steps.forEach(step=>observer.observe(step));
}

function startImageryReplay(){
  stopImageryReplay();
  const sequence = ['Wayback 2015','Wayback 2020','Wayback 2023','Wayback 2025','Google Satellite (Current)'];
  let idx = 0;
  setStoryBasemap(sequence[idx]);
  document.getElementById('storyReplay').textContent = '⏸ Hentikan replay';
  imageryTimer = setInterval(()=>{
    if(currentScene !== 'temporal'){ stopImageryReplay(); return; }
    idx = (idx + 1) % sequence.length;
    setStoryBasemap(sequence[idx]);
  }, 2200);
}

function bindFieldControls(){
  const shuffleButtons = [document.getElementById('fieldShuffleBtn'), document.getElementById('storyPhotoShuffle')].filter(Boolean);
  shuffleButtons.forEach(btn => btn.addEventListener('click', ()=> showRandomFieldPhoto(currentScene, true)));

  document.querySelectorAll('.field-filter-btn').forEach(btn => {
    btn.addEventListener('click', ()=> {
      selectedFieldFilter = btn.dataset.filter || 'all';
      lastFieldIndex = -1;
      activeFieldPool = getPhotosForScene(currentScene);
      renderPhotoGallery();
      renderFieldMarkers();
      if(activeFieldPool.length){
        showRandomFieldPhoto(currentScene, true);
        if(!fieldPaused && ['forest','deforestasi','planted','mill','context','field','conclusion'].includes(currentScene)){
          startFieldAutoplay(currentScene);
        }
      } else {
        updateSpotlightVisibility(currentScene);
      }
    });
  });
  refreshFieldFilterUI();

  const closeBtn = document.getElementById('storyPhotoCloseBtn');
  const reopenBtn = document.getElementById('storyPhotoReopenBtn');
  const galleryCloseBtn = document.getElementById('storyGalleryCloseBtn');
  const galleryReopenBtn = document.getElementById('storyGalleryReopenBtn');
  if(closeBtn){
    closeBtn.addEventListener('click', ()=>{
      spotlightClosed = true;
      updateSpotlightVisibility(currentScene);
    });
  }
  if(reopenBtn){
    reopenBtn.addEventListener('click', ()=>{
      spotlightClosed = false;
      updateSpotlightVisibility(currentScene);
    });
  }
  if(galleryCloseBtn){
    galleryCloseBtn.addEventListener('click', ()=>{
      galleryClosed = true;
      updateSpotlightVisibility(currentScene);
    });
  }
  if(galleryReopenBtn){
    galleryReopenBtn.addEventListener('click', ()=>{
      galleryClosed = false;
      updateSpotlightVisibility(currentScene);
    });
  }

  const toggleBtn = document.getElementById('fieldToggleBtn');
  if(toggleBtn){
    toggleBtn.addEventListener('click', ()=>{
      fieldPaused = !fieldPaused;
      if(fieldPaused){
        if(fieldTimer){ clearInterval(fieldTimer); fieldTimer = null; }
        toggleBtn.textContent = 'Lanjutkan Auto Play';
      } else {
        toggleBtn.textContent = 'Jeda Auto Play';
        startFieldAutoplay(currentScene);
      }
    });
  }
}

(async function initStory(){
  try{
    [storyStats, storyGeo.admin, storyGeo.forest, storyGeo.deforestasi, storyGeo.planted, storyGeo.mill, storyGeo.distance, storyGeo.buffer] = await Promise.all([
      storyLoadJSON(STORY_DATA+'stats.json'),
      storyLoadJSON(STORY_DATA+'administrasi.geojson'),
      storyLoadJSON(STORY_DATA+'forest.geojson'),
      storyLoadJSON(STORY_DATA+'deforestasi.geojson'),
      storyLoadJSON(STORY_DATA+'planted.geojson'),
      storyLoadJSON(STORY_DATA+'mill_pod.geojson'),
      storyLoadJSON(STORY_DATA+'jarak_mill_pod.geojson'),
      storyLoadJSON(STORY_DATA+'buffer_50km.geojson')
    ]);
    renderStoryStats();
    bindFieldControls();
    if(fieldPhotos.length) showRandomFieldPhoto('field', true);
    setScene('overview');
    setupStoryObserver();

    document.querySelectorAll('.imagery-year').forEach(btn => btn.addEventListener('click', ()=>{
      stopImageryReplay();
      setStoryBasemap(btn.dataset.basemap);
    }));
    document.getElementById('storyReplay').addEventListener('click', ()=> imageryTimer ? stopImageryReplay() : startImageryReplay());
  }catch(error){
    console.error(error);
    document.getElementById('storyMapTitle').textContent = 'Data peta gagal dimuat';
    document.getElementById('storyMapSubtitle').textContent = 'Pastikan aplikasi dijalankan melalui Flask, bukan membuka file HTML langsung.';
  }
})();
