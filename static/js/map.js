const DATA = '/static/data/';
const fmt = new Intl.NumberFormat('id-ID',{maximumFractionDigits:2});
const map = L.map('mainMap',{zoomControl:false,preferCanvas:true}).setView([0.9169873136,109.0927326508],11);
L.control.zoom({position:'bottomright'}).addTo(map);

let activeBaseLayer = null;
let currentOpacity = .70;
let selectedYear = null;
let playTimer = null;
let stats = null;
const geoData = {};
const layers = {};

const layerConfig = {
  admin:{label:'Batas Administrasi',file:'administrasi.geojson',color:'#ffffff',fill:'#71a48a',default:true},
  forest:{label:'Forest',file:'forest.geojson',color:'#0c5c33',fill:'#2b9957',default:true},
  planted:{label:'Planted',file:'planted.geojson',color:'#ca7d18',fill:'#f2b84b',default:true},
  deforestasi:{label:'Deforestasi',file:'deforestasi.geojson',color:'#a72c26',fill:'#e75b4d',default:true},
  mill:{label:'Mill & POD',file:'mill_pod.geojson',color:'#173b2c',fill:'#173b2c',default:true},
  distance:{label:'Jarak Kasus–Mill/POD',file:'jarak_mill_pod.geojson',color:'#5f64a9',fill:'#5f64a9',default:false},
  buffer:{label:'Buffer 50 km',file:'buffer_50km.geojson',color:'#2987a7',fill:'#53b4d1',default:false}
};

async function loadJSON(url){const r=await fetch(url);if(!r.ok)throw new Error(url);return r.json()}
function safe(v){return v===null||v===undefined||v===''?'-':String(v)}
function popupHTML(title,props,fields){return `<div class="popup-title">${title}</div><table class="popup-table">${fields.map(([k,l])=>`<tr><td>${l}</td><td>${safe(props[k])}</td></tr>`).join('')}</table>`}

function setBasemap(name){
  if(activeBaseLayer) map.removeLayer(activeBaseLayer);
  const cfg=window.BASEMAPS[name];
  activeBaseLayer=L.tileLayer(cfg.url,{subdomains:cfg.subdomains||'abc',maxZoom:20,attribution:cfg.attribution||''}).addTo(map);
  activeBaseLayer.bringToBack();
  document.getElementById('basemapSelect').value=name;
  document.querySelectorAll('[id^="compare"]').forEach(b=>b.classList.remove('btn-dark'));
}

function yearMatch(props){
  if(!selectedYear) return true;
  const year=props.Period ? String(props.Period) : null;
  return !year || year===selectedYear;
}

function makeGeoLayer(key,data){
  const cfg=layerConfig[key];
  if(key==='mill'){
    return L.geoJSON(data,{
      filter:f=>yearMatch(f.properties),
      pointToLayer:(f,ll)=>{
        const isMill=String(f.properties.Tipe).toLowerCase()==='mill';
        return L.circleMarker(ll,{radius:isMill?7:6,color:'#fff',weight:2,fillColor:isMill?'#1a3c2d':'#7758a6',fillOpacity:.95});
      },
      onEachFeature:(f,l)=>l.bindPopup(popupHTML(f.properties.Name||'Mill/POD',f.properties,[['Tipe','Tipe'],['Tipe_Data','Data'],['Group_','Group'],['Jarak_Dari','Jarak dari kasus'],['Longitude','Longitude'],['Latitude','Latitude']]))
    });
  }
  if(key==='distance'){
    return L.geoJSON(data,{style:{color:cfg.color,weight:2,dashArray:'6 6',opacity:.8},onEachFeature:(f,l)=>l.bindPopup(popupHTML(f.properties.Nama||'Jarak',f.properties,[['Nama','Tujuan'],['Jarak','Jarak (km)']]))});
  }
  if(key==='buffer'){
    return L.geoJSON(data,{style:{color:cfg.color,weight:2,dashArray:'8 6',fillColor:cfg.fill,fillOpacity:.08},onEachFeature:(f,l)=>l.bindPopup(popupHTML('Buffer 50 km',f.properties,[['BUFF_DIST','Buffer (meter)'],['Longitude','Longitude'],['Latitude','Latitude']]))});
  }
  const fields={
    admin:[['WADMKD','Kelurahan'],['WADMKC','Kecamatan'],['WADMKK','Kota'],['WADMPR','Provinsi'],['LUAS','Luas (ha)']],
    forest:[['Luas','Luas (ha)'],['Tipe','Tipe'],['Peat','Peat'],['Imagery','Imagery'],['Forest','Kelas']],
    planted:[['Actor','Actor'],['Period','Tahun'],['Area','Luas (ha)'],['Status_Kaw','Status Kawasan'],['Perizinan','Perizinan']],
    deforestasi:[['Actor','Actor'],['Period','Tahun'],['Tipe','Tipe'],['Area','Luas (ha)'],['Notes','Catatan'],['Imagery','Imagery']]
  }[key];
  return L.geoJSON(data,{
    filter:f=>yearMatch(f.properties),
    style:()=>({color:cfg.color,weight:key==='admin'?2:1,fillColor:cfg.fill,fillOpacity:key==='admin'?.05:currentOpacity}),
    onEachFeature:(f,l)=>{
      const title=key==='admin'?(f.properties.WADMKD||cfg.label):cfg.label;
      l.bindPopup(popupHTML(title,f.properties,fields));
      l.on('mouseover',()=>l.setStyle({weight:3})); l.on('mouseout',()=>layers[key]&&layers[key].resetStyle(l));
    }
  });
}

function rebuildLayer(key){
  const wasOn=layers[key] && map.hasLayer(layers[key]);
  const switchEl=document.querySelector(`.layer-switch[data-layer="${key}"]`);
  const shouldBeOn=switchEl ? switchEl.checked : (wasOn || layerConfig[key].default);
  if(layers[key]) map.removeLayer(layers[key]);
  layers[key]=makeGeoLayer(key,geoData[key]);
  if(shouldBeOn) layers[key].addTo(map);
}

function updateAllStyles(){
  ['forest','planted','deforestasi'].forEach(key=>{
    if(layers[key]) layers[key].setStyle({fillOpacity:currentOpacity});
  });
}

function renderToggles(){
  const el=document.getElementById('layerToggles');
  el.innerHTML=Object.entries(layerConfig).map(([key,cfg])=>`<div class="layer-toggle"><label><span class="swatch" style="background:${cfg.fill}"></span>${cfg.label}</label><div class="form-check form-switch m-0"><input class="form-check-input layer-switch" type="checkbox" data-layer="${key}" ${cfg.default?'checked':''}></div></div>`).join('');
  el.addEventListener('change',e=>{if(!e.target.classList.contains('layer-switch'))return;const k=e.target.dataset.layer;if(e.target.checked)layers[k].addTo(map);else map.removeLayer(layers[k]);});
}

function renderLegend(){
  document.getElementById('mapLegend').innerHTML=Object.entries(layerConfig).filter(([k])=>!['distance','buffer'].includes(k)).map(([k,c])=>`<div class="legend-item"><span class="swatch" style="background:${c.fill}"></span>${c.label}</div>`).join('')+'<div class="legend-item"><span style="width:18px;border-top:2px dashed #5f64a9"></span>Jarak</div>';
}

function updateStats(){
  const o=stats.overview;
  const yearDef=selectedYear?stats.deforestasi_tahunan.find(x=>x.tahun===selectedYear):null;
  const yearPlant=selectedYear?stats.planted_tahunan.find(x=>x.tahun===selectedYear):null;
  document.getElementById('mapStats').innerHTML=`
    <div class="mini-stat"><small>Forest</small><strong>${fmt.format(o.luas_forest_ha)} ha</strong></div>
    <div class="mini-stat"><small>Deforestasi</small><strong>${fmt.format(yearDef?yearDef.luas_ha:o.luas_deforestasi_ha)} ha</strong></div>
    <div class="mini-stat"><small>Planted</small><strong>${fmt.format(yearPlant?yearPlant.luas_ha:o.luas_planted_ha)} ha</strong></div>
    <div class="mini-stat"><small>Mill & POD</small><strong>${o.jumlah_mill_pod}</strong></div>`;
  document.getElementById('mapContextTitle').textContent=selectedYear?`Tahun ${selectedYear}`:'Semua tahun';
  document.getElementById('mapContextSubtitle').textContent=selectedYear?`Deforestasi ${fmt.format(yearDef?yearDef.luas_ha:0)} ha • Planted ${fmt.format(yearPlant?yearPlant.luas_ha:0)} ha`:'Klik objek pada peta untuk melihat atribut.';
}

function applyYear(year){
  selectedYear=year;
  ['planted','deforestasi'].forEach(rebuildLayer);
  document.querySelectorAll('.layer-switch').forEach(sw=>{const k=sw.dataset.layer;if(sw.checked && layers[k] && !map.hasLayer(layers[k]))layers[k].addTo(map)});
  document.getElementById('yearLabel').textContent=year||'Semua';
  updateStats();
}

(async()=>{
  stats=await loadJSON(DATA+'stats.json');
  const entries=Object.entries(window.BASEMAPS);
  const select=document.getElementById('basemapSelect');
  select.innerHTML=entries.map(([n])=>`<option>${n}</option>`).join('');
  select.addEventListener('change',()=>setBasemap(select.value));
  setBasemap('Google Satellite (Current)');

  await Promise.all(Object.entries(layerConfig).map(async([key,cfg])=>{geoData[key]=await loadJSON(DATA+cfg.file);layers[key]=makeGeoLayer(key,geoData[key]);if(cfg.default)layers[key].addTo(map)}));
  renderToggles(); renderLegend(); updateStats();
  if(layers.admin.getBounds().isValid()) map.fitBounds(layers.admin.getBounds(),{padding:[25,25]});

  document.getElementById('opacitySlider').addEventListener('input',e=>{currentOpacity=Number(e.target.value)/100;document.getElementById('opacityValue').textContent=e.target.value+'%';updateAllStyles()});

  const years=['Semua','2016','2017','2018','2019','2020','2021','2022','2023','2024','2025','2026'];
  const slider=document.getElementById('yearSlider');
  slider.max=years.length-1;
  slider.addEventListener('input',()=>applyYear(slider.value==='0'?null:years[Number(slider.value)]));
  document.getElementById('resetTimeline').addEventListener('click',()=>{slider.value=0;applyYear(null)});
  document.getElementById('playTimeline').addEventListener('click',e=>{
    if(playTimer){clearInterval(playTimer);playTimer=null;e.target.textContent='▶ Putar';return}
    e.target.textContent='⏸ Jeda'; if(Number(slider.value)===years.length-1)slider.value=0;
    playTimer=setInterval(()=>{let i=Number(slider.value)+1;if(i>=years.length){clearInterval(playTimer);playTimer=null;e.target.textContent='▶ Putar';return}slider.value=i;applyYear(years[i]);},1200);
  });

  document.querySelectorAll('.focus-btn').forEach(btn=>btn.addEventListener('click',()=>{
    const k=btn.dataset.focus==='admin'?'admin':btn.dataset.focus==='deforestasi'?'deforestasi':'mill';
    const b=layers[k].getBounds();if(b.isValid())map.fitBounds(b,{padding:[40,40]});
  }));

  const buttons={compare2015:'Wayback 2015',compare2020:'Wayback 2020',compare2023:'Wayback 2023',compare2025:'Wayback 2025',compareCurrent:'Google Satellite (Current)'};
  Object.entries(buttons).forEach(([id,name])=>document.getElementById(id).addEventListener('click',()=>{setBasemap(name);document.getElementById(id).classList.add('btn-dark')}));
})();
