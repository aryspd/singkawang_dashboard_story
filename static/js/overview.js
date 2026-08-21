const DATA = '/static/data/';
const fmt = new Intl.NumberFormat('id-ID', {maximumFractionDigits:2});

async function loadJSON(url){ const r = await fetch(url); if(!r.ok) throw new Error(url); return r.json(); }
function kpi(label,value,detail=''){return `<div class="col-6 col-lg-4 col-xl-2"><div class="kpi-card"><div class="label">${label}</div><div class="value">${value}</div><div class="detail">${detail}</div></div></div>`}

(async()=>{
  const stats = await loadJSON(DATA+'stats.json');
  const o = stats.overview;
  document.getElementById('kpiCards').innerHTML = [
    kpi('Kelurahan',o.jumlah_kelurahan,'Singkawang Timur'),
    kpi('Luas Administrasi',fmt.format(o.luas_administrasi_ha)+' ha','5 kelurahan'),
    kpi('Forest',fmt.format(o.luas_forest_ha)+' ha',o.jumlah_kelurahan+' wilayah administrasi'),
    kpi('Planted',fmt.format(o.luas_planted_ha)+' ha','701 fitur planted'),
    kpi('Deforestasi',fmt.format(o.luas_deforestasi_ha)+' ha','62 fitur deforestasi'),
    kpi('Mill & POD',o.jumlah_mill_pod,o.jumlah_mill+' Mill • '+o.jumlah_pod+' POD')
  ].join('');

  document.getElementById('insightList').innerHTML = [
    ['01',`${o.kelurahan_terluas} merupakan kelurahan terluas (${fmt.format(o.kelurahan_terluas_ha)} ha).`],
    ['02',`Deforestasi tahunan tertinggi pada ${o.deforestasi_tertinggi_tahun}, sekitar ${fmt.format(o.deforestasi_tertinggi_ha)} ha.`],
    ['03',`Planted tahunan tertinggi pada ${o.planted_tertinggi_tahun}, sekitar ${fmt.format(o.planted_tertinggi_ha)} ha.`],
    ['04',`Titik terdekat dari lokasi kasus adalah ${o.lokasi_terdekat}, sekitar ${fmt.format(o.jarak_terdekat_km)} km.`]
  ].map(x=>`<div class="insight-row"><div class="insight-number">${x[0]}</div><div>${x[1]}</div></div>`).join('');

  new Chart(document.getElementById('defChart'),{
    type:'bar',data:{labels:stats.deforestasi_tahunan.map(d=>d.tahun),datasets:[{label:'Luas deforestasi (ha)',data:stats.deforestasi_tahunan.map(d=>d.luas_ha)}]},
    options:{responsive:true,plugins:{legend:{display:false}},scales:{y:{beginAtZero:true,title:{display:true,text:'ha'}}}}
  });
  new Chart(document.getElementById('actorChart'),{
    type:'doughnut',data:{labels:stats.planted_actor.map(d=>d.actor),datasets:[{data:stats.planted_actor.map(d=>d.luas_ha)}]},
    options:{responsive:true,plugins:{legend:{position:'bottom'}}}
  });

  const map = L.map('overviewMap',{zoomControl:false}).setView(o.center,11);
  const base = window.BASEMAPS['Google Satellite (Current)'];
  L.tileLayer(base.url,{subdomains:base.subdomains||'abc',maxZoom:20,attribution:base.attribution}).addTo(map);
  const [admin,forest,planted,deforestasi] = await Promise.all([
    loadJSON(DATA+'administrasi.geojson'),loadJSON(DATA+'forest.geojson'),loadJSON(DATA+'planted.geojson'),loadJSON(DATA+'deforestasi.geojson')
  ]);
  L.geoJSON(admin,{style:{color:'#ffffff',weight:2,fillOpacity:0.02}}).addTo(map);
  L.geoJSON(forest,{style:{color:'#1d683e',weight:1,fillColor:'#2f8d52',fillOpacity:.42}}).addTo(map);
  L.geoJSON(planted,{style:{color:'#d49232',weight:.7,fillColor:'#f2b84b',fillOpacity:.38}}).addTo(map);
  L.geoJSON(deforestasi,{style:{color:'#a9342d',weight:1,fillColor:'#df584b',fillOpacity:.65}}).addTo(map);
  L.control.zoom({position:'bottomright'}).addTo(map);
})();
