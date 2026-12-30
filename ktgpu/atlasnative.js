'use strict';
const economy=location.hash==='#economy'||(navigator.deviceMemory>0&&navigator.deviceMemory<=4)||(navigator.hardwareConcurrency>0&&navigator.hardwareConcurrency<=4);
const renderBudget=Object.freeze({ratio:economy?1.2:1.5,particleCount:economy?60:105,motionMs:economy?72:50});
const ORIGIN=location.origin,STYLE=ORIGIN+'/ktgpu/local/style.json';
let port, map, pin, wind, metar, extra, ready=false, reported=false, failed=null, queued=null, generation=-1, layers=[], drawn=-1, symbolAnchor;
const EARTH='https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg';
let lastNudge=0,earthOn=false,ground=[],geographicGuide=[],wantWind=false,exactSeq=-1,exactParts=[],pendingExact=null;
const localBlob=u=>typeof u==='string'&&u.startsWith('blob:'+ORIGIN+'/')&&/^[0-9a-f-]{36}$/.test(u.slice(6+ORIGIN.length));
const safe=(v)=>typeof v==='number'&&Number.isFinite(v);
const msg=(type,more={})=>{if(port)port.postMessage(JSON.stringify({type,...more}));};
function status(){if(failed&&port){msg('fallback',{reason:failed});return;}if(ready&&!reported&&port){reported=true;msg('ready');if(queued){apply(queued);queued=null;}}}
function removeParts(ids){for(const id of ids){if(map.getLayer(id))map.removeLayer(id);if(map.getSource(id))map.removeSource(id);}}
// Dos ranuras estables de imagen (a/b), una por parte. Al cambiar de capa u hora la
// imagen se sustituye en su sitio con updateImage(): no se recrean fuentes ni capas y el
// mapa nunca se queda sin frame. La ranura que entra sólo se enciende cuando su imagen ya
// está cargada; la que sale sigue pintando hasta ese momento.
let oldTimer=null,slot='a',pendingSwap=null;
const otherSlot=s=>s==='a'?'b':'a';
const slotPart=(s,i)=>'kt-'+s+'-'+i, slotCoast=(s,i)=>'kt-c-'+s+'-'+i;
const imageUrl=(x,g,i)=>x.png??`/ktgpu/frame/${g}-${i}.png`, coastUrl=(g,i)=>`/ktgpu/frame/${g}-${i}.coast`;
const SLOTS=10;
function hideSlot(s){for(let i=0;i<SLOTS;i++){const id=slotPart(s,i);if(map.getLayer(id))map.setPaintProperty(id,'raster-opacity',0);const c=slotCoast(s,i);if(map.getLayer(c))map.setPaintProperty(c,'line-opacity',0);}}
function trimSlot(s,from){for(let i=from;i<SLOTS;i++){const id=slotPart(s,i);if(map.getLayer(id))map.setLayoutProperty(id,'visibility','none');const c=slotCoast(s,i);if(map.getLayer(c))map.setLayoutProperty(c,'visibility','none');}}
function ensurePart(s,i,x,g,before){
 const id=slotPart(s,i),url=imageUrl(x,g,i),coordinates=[[x.w,x.n],[x.e,x.n],[x.e,x.s],[x.w,x.s]];
 let fresh=false;
 if(!map.getSource(id)){
  map.addSource(id,{type:'image',url,coordinates});
  // La malla mundial es muy gruesa (celdas de miles de km): con NEAREST salen escalones
 // rectangulares. Se interpola en lineal cuando la parte cubre mucha extensión; la malla
 // regional de Canarias (0,25°) sigue con NEAREST, igual que la app.
  map.addLayer({id,type:'raster',source:id,paint:{'raster-opacity':0,'raster-opacity-transition':{duration:0},'raster-fade-duration':0,'raster-resampling':(x.e-x.w)>12?'linear':'nearest'}},before);
  fresh=true;
 }else{
  map.getSource(id).updateImage({url,coordinates});
  if(map.getLayoutProperty(id,'visibility')==='none')map.setLayoutProperty(id,'visibility','visible');
 }
 const cid=slotCoast(s,i);
 if(x.coast===true){
  if(!map.getSource(cid)){
   map.addSource(cid,{type:'geojson',data:coastUrl(g,i),tolerance:.16,maxzoom:15});
   map.addLayer({id:cid,type:'line',source:cid,layout:{'line-cap':'round','line-join':'round'},paint:{'line-color':'#183548','line-width':['interpolate',['linear'],['zoom'],0,.92,4,1.22,10,1.52],'line-opacity':0,'line-opacity-transition':{duration:0}}},before);
   fresh=true;
  }else{
   map.getSource(cid).setData(coastUrl(g,i));
   if(map.getLayoutProperty(cid,'visibility')==='none')map.setLayoutProperty(cid,'visibility','visible');
  }
  try{map.moveLayer(cid,before);}catch(_){}
 }else if(map.getLayer(cid)){map.setPaintProperty(cid,'line-opacity',0);map.setLayoutProperty(cid,'visibility','none');}
 return {fresh,url,coordinates};
}
// Relevo: la capa anterior se queda visible hasta que la nueva esté comprometida.
function keepOld(){clearTimeout(oldTimer);const snapshot=layers;if(!snapshot.length)return;oldTimer=setTimeout(()=>{if(layers===snapshot&&!pendingSwap){drop();gateBase();}},12000);}
function drop(){hideSlot('a');hideSlot('b');layers=[];drawn=-1;}
function cancelPending(){if(!pendingSwap)return;const p=pendingSwap;pendingSwap=null;clearTimeout(p.timer);}
function stale(p,id){const src=map.getSource(id);return !src||src.url!==p.urls.get(id);}
function reissue(p,id){const src=map.getSource(id);if(!src)return;try{src.updateImage({url:p.urls.get(id),coordinates:p.coords.get(id)});}catch(_){}}
function tryCommit(){
 const p=pendingSwap;if(!p)return;
 // Una parte sólo cuenta si la imagen que tiene cargada es la de esta generación: si se
 // quedó con la anterior (actualización abortada), se vuelve a pedir y no se enciende nada.
 for(const id of p.rasters){if(p.loaded.has(id)&&stale(p,id)){p.loaded.delete(id);reissue(p,id);}}
 if(!p.rasters.every(id=>p.loaded.has(id)&&!stale(p,id)))return;
 const outgoing=slot;
 const ids=[];
 for(let i=0;i<p.parts.length;i++){const id=slotPart(p.slot,i);if(map.getLayer(id)){map.setPaintProperty(id,'raster-opacity',1);ids.push(id);}}
 for(const cid of p.coasts)if(map.getLayer(cid)){map.setPaintProperty(cid,'line-opacity',1);ids.push(cid);}
 slot=p.slot;layers=ids;drawn=p.g;pendingSwap=null;clearTimeout(p.timer);
 hideSlot(outgoing);
 wind?.load(p.g,p.parts,p.mode);
 gateBase();
 try{map.triggerRepaint();}catch(_){}
 msg('texture-ready',{g:p.g});
}
function failPending(p){if(pendingSwap!==p)return;const g=p.g;cancelPending();msg('texture-failed',{g});}
function stage(v){
 if(!Number.isSafeInteger(v.g)||v.g<generation||v.g===drawn||pendingSwap?.g===v.g||!Array.isArray(v.parts)||v.parts.length<1||v.parts.length>SLOTS)return;
 const parts=v.parts;if(parts.some(x=>x&&(x.png!==undefined&&!localBlob(x.png)||x.vec!==undefined&&!localBlob(x.vec))))return;if(!parts.every((x,i)=>x&&x.i===i&&[x.w,x.e,x.s,x.n].every(safe)&&x.w>=-180&&x.e<=180&&x.w<x.e&&x.s>=-85.052&&x.n<=85.052&&x.s<x.n))return;
 generation=v.g;cancelPending();const style=map.getStyle().layers;const before=style.find(l=>l.id.startsWith('kt-guide-')||l.type==='line'&&['boundary','boundaries'].includes(l['source-layer']))?.id||(wind&&map.getLayer(wind.id)?wind.id:symbolAnchor);
 const s=otherSlot(slot);
 const p={g:v.g,slot:s,parts,mode:Number.isInteger(v.mode)?v.mode:0,before,timer:null,loaded:new Set(),coasts:new Set(),rasters:[],urls:new Map(),coords:new Map()};pendingSwap=p;
 p.timer=setTimeout(()=>failPending(p),9000);
 try{
  for(let i=0;i<parts.length;i++){
   const x=parts[i];
   const made=ensurePart(s,i,x,v.g,before);
   const id=slotPart(s,i);
   p.rasters.push(id);
   p.urls.set(id,made.url);p.coords.set(id,made.coordinates);
   if(x.coast===true)p.coasts.add(slotCoast(s,i));
  }
  trimSlot(s,parts.length);
 }catch(_){failPending(p);return;}
 // Una fuente recién creada ya está cargada cuando avisa; una actualizada avisa al terminar
 // updateImage. Las que ya estaban cargadas antes de este cambio cuentan al instante.
 for(const id of p.rasters){const src=map.getSource(id);if(src&&src.loaded()&&!src._request)p.loaded.add(id);}
 tryCommit();
}
let detailMap=false, basemapLayers=[], regionalStaged=false, basemapInitialized=false;
const OPACITY={fill:['fill-opacity'],line:['line-opacity'],symbol:['text-opacity','icon-opacity'],circle:['circle-opacity','circle-stroke-opacity'],'fill-extrusion':['fill-extrusion-opacity'],raster:['raster-opacity']};
function basemapAlpha(group,visible){
 for(const l of basemapLayers){if(l.source!==group)continue;
  for(const k of OPACITY[l.type]||[]){let alpha=visible?(l.paint?.[k]??1):0;
   if(visible&&earthOn&&l.type==='fill')alpha=['interpolate',['linear'],['zoom'],7.7,0,9.5,typeof alpha==='number'?alpha:1];
   map.setPaintProperty(l.id,k,alpha);
  }
 }
}
function selectBasemap(){
 if(!basemapInitialized)return;
 const b=map.getBounds(),wants=map.getZoom()>=5&&b.getWest()>=-19&&b.getEast()<=-12.45&&b.getSouth()>=26.35&&b.getNorth()<=30.27;
 if(wants&&!regionalStaged){regionalStaged=true;basemapAlpha('canarias',false);for(const l of basemapLayers)if(l.source==='canarias')map.setLayoutProperty(l.id,'visibility','visible');return;}
 if(wants&&detailMap)return; // Already active: do not enumerate tile feature arrays at every settled zoom.
 const loaded=wants&&regionalStaged&&map.isSourceLoaded('canarias')&&(map.querySourceFeatures('canarias',{'sourceLayer':'water'}).length>0||map.querySourceFeatures('canarias',{'sourceLayer':'earth'}).length>0);
 if((!wants&&detailMap)||(loaded&&!detailMap)){detailMap=loaded;basemapAlpha('world',!detailMap);basemapAlpha('canarias',detailMap);gateBase();}
 if(!wants&&regionalStaged){regionalStaged=false;for(const l of basemapLayers)if(l.source==='canarias')map.setLayoutProperty(l.id,'visibility','none');}
}
function viewport(){const c=map.getCenter(), width=map.getCanvas().clientWidth, span=Math.max(.011,Math.min(360,width*360/(512*2**map.getZoom())));if(width>0){const b=map.getBounds();msg('idle',{a:c.lat,b:c.lng,s:span,w:b.getWest(),e:b.getEast(),south:b.getSouth(),north:b.getNorth()});}}
// Restyle the basemap only. Forecast layers and source palettes are never recolored.
function nightBase(initial){
 for(const layer of initial){
  const {id,type}=layer,kind=layer['source-layer'],paint=layer.paint||{};
  const set=(key,color)=>map.setPaintProperty(id,key,color);
  if(type==='background'){set('background-color','#223d4b');continue;}
  if(type==='raster'&&id==='natural_earth'){set('raster-saturation',-.8);set('raster-brightness-min',.03);set('raster-brightness-max',.27);continue;}
  if(type==='fill'){
   if(paint['fill-pattern']&&!paint['fill-color']){set('fill-opacity',0);continue;}
   const tint=kind==='water'?'#132d49':kind==='building'?'#365363':kind==='park'||kind==='landcover'?'#28454c':kind==='landuse'?'#2a4453':'#314f5d';
   if(paint['fill-color'])set('fill-color',tint);
   if(paint['fill-outline-color'])set('fill-outline-color','#24404c');
  }else if(type==='line'&&paint['line-color']){
   const tint=kind==='boundary'?'#617d89':kind==='waterway'?'#285174':kind==='transportation'?(id.includes('casing')?'#203644':'#607981'):'#456471';
   set('line-color',tint);
  }else if(type==='symbol'&&layer.layout?.['text-field']){
   set('text-color',kind==='water_name'||kind==='waterway'?'#9cbacb':'#f4fbfc');set('text-halo-color','#0b1f2c');set('text-halo-width',1.6);
  }else if(type==='fill-extrusion'&&paint['fill-extrusion-color'])set('fill-extrusion-color','#365463');
 }
}
// OSM inland cover/river guides are a separate cartographic overlay, not altered weather data.
// Only existing real basemap sources are reused; no proxy geometry and no extra provider.
function buildGeographicGuide(initial){
 const tint={earth:'#3e5f43',water:'#102a49',water_river:'#223f61',landuse_park:'#173a3e',landuse_beach:'#e8d3a4'};
 for(const l of initial){const name=l.id.replace('regional-',''),shade=tint[name];if(!shade||!l.source||!l['source-layer'])continue;
  const id='kt-guide-'+l.id,river=name==='water_river',water=name==='water',land=name==='earth';
  const alpha=land?['interpolate',['linear'],['zoom'],0,.13,5,.14,10,.23]:water?.23:['interpolate',['linear'],['zoom'],6,0,8,river?.36:.12,11,river?.46:.16];
  const paint=river?{'line-color':shade,'line-opacity':alpha,'line-width':['interpolate',['linear'],['zoom'],6,.45,12,1.2]}:{'fill-color':shade,'fill-opacity':alpha,'fill-antialias':false};
  map.addLayer({id,type:river?'line':'fill',source:l.source,'source-layer':l['source-layer'],minzoom:8,filter:l.filter,paint,layout:{visibility:'none'}},symbolAnchor);
  geographicGuide.push({id,source:l.source});
 }
}
function toggleEarth(on){
 if(on===earthOn)return;earthOn=on;
 if(on&&!map.getSource('kt-earth-source')){
  map.addSource('kt-earth-source',{type:'raster',tiles:[EARTH],tileSize:256,maxzoom:8,attribution:'NASA GIBS · Blue Marble (relieve y batimetría)'});
  const before=ground[0]?.id;
  map.addLayer({id:'kt-earth',source:'kt-earth-source',type:'raster',paint:{'raster-fade-duration':0,'raster-opacity':['interpolate',['linear'],['zoom'],7.7,1,9.5,0]}},before);
 }
 basemapAlpha('world',!detailMap);if(regionalStaged)basemapAlpha('canarias',detailMap);
 if(map.getLayer('kt-earth'))map.setLayoutProperty('kt-earth','visibility',on?'visible':'none');
}
function paintedLayers(){return layers.length>0&&layers.every(id=>{const l=map.getLayer(id);if(!l)return false;const k=l.type==='line'?'line-opacity':'raster-opacity';return (map.getPaintProperty(id,k)??0)>0;});}
function gateBase(){const visible=!extra?.mode&&!exactParts.length&&(layers.length===0||paintedLayers()),setting=visible?'visible':'none';for(const id of layers)if(map.getLayer(id)&&(map.getLayoutProperty(id,'visibility')??'visible')!==setting)map.setLayoutProperty(id,'visibility',setting);for(const {id,source} of geographicGuide){const v=visible&&layers.length>0&&source==='canarias'?'visible':'none';if(map.getLayer(id)&&(map.getLayoutProperty(id,'visibility')??'visible')!==v)map.setLayoutProperty(id,'visibility',v);}wind?.enable(wantWind&&visible);}
function cancelExact(){if(!pendingExact)return;const p=pendingExact;pendingExact=null;clearTimeout(p.timer);p.abort?.abort();removeParts(p.ids);}
function dropExact(){cancelExact();removeParts(exactParts);exactParts=[];}
function failExact(p){if(pendingExact!==p)return;const g=p.g;cancelExact();msg('exact-failed',{g});}
function commitExact(p){if(pendingExact!==p||!p.ids.every(id=>p.loaded.has(id)))return;
 const old=exactParts;exactParts=p.ids;pendingExact=null;clearTimeout(p.timer);removeParts(old);
 for(const id of exactParts)map.setPaintProperty(id,'raster-opacity',.76);
 if(p.regional&&p.parts.length===1){const t=p.parts[0],id='exact-bound-'+p.g;try{
  map.addSource(id,{type:'geojson',data:{type:'Feature',properties:{},geometry:{type:'LineString',coordinates:[[t.w,t.s],[t.e,t.s],[t.e,t.n],[t.w,t.n],[t.w,t.s]]}}});
  map.addLayer({id,type:'line',source:id,paint:{'line-color':'#e6fff4','line-opacity':.68,'line-width':1.2,'line-dasharray':[1,3]}},p.before);exactParts.push(id);
 }catch(_){if(map.getSource(id)&&!map.getLayer(id))map.removeSource(id);}}
 if(extra)extra.clear();gateBase();msg('exact-ready',{g:p.g});
}
function exactWorld(parts){const m=85.0511287798;return parts.length===4&&parts.every((p,i)=>p.w===(i%2?0:-180)&&p.e===(i%2?180:0)&&Math.abs(p.s-(i<2?0:-m))<1e-5&&Math.abs(p.n-(i<2?m:0))<1e-5);}
function noteExact(p){if(pendingExact===p&&!p.decoded&&p.ids.every(id=>p.loaded.has(id))&&(!p.global||p.verified)){p.decoded=true;msg('exact-decoded',{g:p.g});}}
async function exactTile(params,c){const a=/^cielix-exact:\/\/(\d{1,9})\/1\/([01])\/([01])$/.exec(params.url);
 if(!a)throw Error('Invalid forecast tile');const r=await fetch(`/ktgpu/run/${a[1]}-${Number(a[2])+Number(a[3])*2}.webp`,{signal:c.signal});if(!r.ok)throw Error('Missing forecast tile');return {data:await r.arrayBuffer()};}
function showExact(v){
 if(!Number.isSafeInteger(v.g)||v.g<=exactSeq||!Array.isArray(v.parts)||v.parts.length<1||v.parts.length>4||!v.parts.every((x,i)=>x?.i===i&&[x.w,x.e,x.s,x.n].every(safe)&&x.w>=-180&&x.e<=180&&x.w<x.e&&x.s>=-85.052&&x.n<=85.052&&x.s<x.n))return;
 exactSeq=v.g;cancelExact();const before=symbolAnchor;
 const p={g:v.g,ids:[],loaded:new Set(),parts:v.parts,regional:v.regional===true,global:v.regional!==true&&exactWorld(v.parts),before,timer:null};pendingExact=p;p.timer=setTimeout(()=>failExact(p),9000);
 try{if(p.global){const id=`exact-world-${v.g}`;p.ids.push(id);p.abort=new AbortController();
  map.addSource(id,{type:'raster',tiles:[`cielix-exact://${v.g}/{z}/{x}/{y}`],tileSize:256,minzoom:1,maxzoom:1});
  map.addLayer({id,type:'raster',source:id,paint:{'raster-opacity':0,'raster-opacity-transition':{duration:0},'raster-fade-duration':0,'raster-resampling':v.bins===true?'nearest':'linear'}},before);
  // Validate every part before approving the new hour, including quadrants outside the current view.
  Promise.all(v.parts.map(async t=>{const response=await fetch(`/ktgpu/run/${v.g}-${t.i}.webp`,{signal:p.abort.signal});if(!response.ok)throw Error();const bit=await createImageBitmap(await response.blob());bit.close();})).then(()=>{p.verified=true;noteExact(p);}).catch(()=>failExact(p));
  return;
 }for(const t of v.parts){const id='exact-'+v.g+'-'+t.i;p.ids.push(id);map.addSource(id,{type:'image',url:`/ktgpu/run/${v.g}-${t.i}.webp`,coordinates:[[t.w,t.n],[t.e,t.n],[t.e,t.s],[t.w,t.s]]});
  map.addLayer({id,type:'raster',source:id,paint:{'raster-opacity':0,'raster-opacity-transition':{duration:0},'raster-fade-duration':0,'raster-resampling':v.bins===true?'nearest':'linear'}},before);
 }}catch(_){failExact(p);}
}
function markPoint(lng,lat){
 if(!safe(lng)||!safe(lat)||lat< -85.052||lat>85.052)return;
 if(!pin){const icon=document.createElement('div');icon.className='cielix-point';icon.setAttribute('aria-hidden','true');
  icon.innerHTML='<svg width="26" height="30" viewBox="-13 -30 26 30" aria-hidden="true"><path d="M0 0 C-3 -4 -11 -10 -11 -17 C-11 -31 11 -31 11 -17 C11 -10 3 -4 0 0Z" fill="#103448" stroke="#f1fffc" stroke-width="1.6" stroke-linejoin="round"/><circle cy="-17" r="4.6" fill="#74f2d3"/><circle cy="-17" r="1.5" fill="#103448"/></svg>';
  pin=new maplibregl.Marker({element:icon,anchor:'bottom'}).setLngLat([lng,lat]).addTo(map);
 }else pin.setLngLat([lng,lat]);
}
function apply(v){
 if(!v||typeof v!=='object')return;
 if(v.type==='camera'&&[v.a,v.b,v.span,v.pa,v.pb].every(safe)){
  markPoint(v.pb,v.pa);if(v.go){const w=map.getCanvas().clientWidth||320;map.jumpTo({center:[v.b,v.a],zoom:Math.max(0,Math.min(18,Math.log2(w*360/(512*v.span))))});}
 }else if(v.type==='exact-show'){showExact(v);}
 else if(v.type==='exact-clear'){dropExact();gateBase();}
 else if(v.type==='exact-cancel'&&pendingExact?.g===v.g){cancelExact();}
 else if(v.type==='exact-commit'&&pendingExact?.g===v.g&&pendingExact.decoded){commitExact(pendingExact);}
 else if(v.type==='provider-warm'){ProviderLayers.warm(v.mode);}
 else if(v.type==='provider'){if(extra){if(v.mode==='off'){extra.clear();gateBase();}else{cancelExact();extra.show(v.mode);}}}
 else if(v.type==='stations'){if(metar){if(v.on===true)metar.show(v.g,v.mode);else metar.hide();}}
 else if(v.type==='relief'){toggleEarth(v.on===true);}
 else if(v.type==='motion'){wantWind=v.on===true;gateBase();}
 else if(v.type==='zoom'){v.in?map.zoomIn({duration:210}):map.zoomOut({duration:210});}
 else if(v.type==='repaint'){try{map.triggerRepaint();}catch(_){}}
 else if(v.type==='texture-wait'&&Number.isSafeInteger(v.g)&&v.g>generation){generation=v.g;cancelPending();}
 else if(v.type==='clear'){if(Number.isSafeInteger(v.g)&&v.g>=generation){generation=v.g;cancelPending();keepOld();if(wind)wind.reset(v.g);gateBase();}}
 else if(v.type==='texture'){stage(v);}

}
window.addEventListener('message',e=>{
 if(port||e.data!=='kragea-atlas-port'||e.ports.length!==1||(e.origin&&e.origin!==ORIGIN))return;
 port=e.ports[0];port.onmessage=ev=>{if(typeof ev.data!=='string'||ev.data.length>2048)return;try{const v=JSON.parse(ev.data);if(ready)apply(v);else if(v.type==='camera')queued=v;}catch(_){}};port.start();status();
});
try{
 // Bound the continuously composited WebGL backing surface, not the Android UI or geographic precision.
 // Do not resize during gestures: a fixed density avoids recreating render buffers mid-pan.
 maplibregl.addProtocol('cielix-sat',ProviderLayers.nasaTile);
 maplibregl.setWorkerCount(Math.min(maplibregl.getWorkerCount(),economy?1:2));
 const basemapProtocol=new pmtiles.Protocol();maplibregl.addProtocol('pmtiles',basemapProtocol.tile);
 maplibregl.addProtocol('cielix-exact',exactTile);
 maplibregl.addProtocol('cielix-cams',ProviderLayers.camsTile);
 map=new maplibregl.Map({container:'m',pixelRatio:Math.min(renderBudget.ratio,window.devicePixelRatio||1),style:STYLE,center:[-15.4,28.55],zoom:5.4,projection:'mercator',attributionControl:false,dragRotate:false,pitchWithRotate:false,fadeDuration:80,maxTileCacheSize:economy?20:36,maxTileCacheZoomLevels:economy?2:3});
 map.touchZoomRotate.disableRotation();
 map.once('load',()=>{try{ready=Boolean(map.getCanvas().getContext('webgl2'));if(!ready)failed='webgl-unavailable';if(ready){const initial=map.getStyle().layers;basemapLayers=initial.filter(l=>l.source==='world'||l.source==='canarias');basemapInitialized=true;symbolAnchor=initial.find(l=>l.type==='symbol'&&l.layout?.['text-field'])?.id||initial.find(l=>l.type==='symbol')?.id;extra=new ExtraAtlas(map,msg,()=>{dropExact();gateBase();},gateBase,()=>symbolAnchor);metar=new MetarAtlas(map,()=>msg('station-unavailable'),(id,view)=>msg('camera-open',{id,view}));ground=initial.filter(l=>l.type==='fill').map(l=>({id:l.id,opacity:l.paint?.['fill-opacity']??1}));buildGeographicGuide(initial);wind=new WindTrails(map,renderBudget);map.addLayer(wind,symbolAnchor);selectBasemap();}}catch(_){ready=false;failed='startup-error';}status();});
 map.on('sourcedata',e=>{if(e.sourceId==='canarias'&&e.isSourceLoaded)selectBasemap();const p=pendingSwap,x=pendingExact,meta=e.sourceDataType==='metadata';
  if(meta&&p&&(p.rasters.includes(e.sourceId)||p.coasts.has(e.sourceId))&&map.getSource(e.sourceId)?.loaded()){if(!p.urls.has(e.sourceId)||!stale(p,e.sourceId)){p.loaded.add(e.sourceId);tryCommit();}}
  if(x?.ids.includes(e.sourceId)&&(x.global?e.tile?.state==='loaded'&&e.isSourceLoaded:meta&&map.getSource(e.sourceId)?.loaded())){x.loaded.add(e.sourceId);noteExact(x);}
 });
 map.on('error',e=>{extra?.tileError(e.sourceId);const p=pendingSwap,x=pendingExact;
  if(p&&typeof e.sourceId==='string'&&p.coasts.has(e.sourceId)){p.coasts.delete(e.sourceId);if(map.getLayer(e.sourceId))map.setPaintProperty(e.sourceId,'line-opacity',0);tryCommit();return;}
  if(p?.rasters.includes(e.sourceId))failPending(p);
  if(x?.ids.includes(e.sourceId))failExact(x);});
 map.on('moveend',()=>{selectBasemap();viewport();wind?.resumeAfterGesture();});map.on('idle',selectBasemap);map.on('webglcontextlost',()=>{ready=false;failed='context-lost';status();});
 map.on('click',e=>{if(ready&&!metar?.intercept(e)){markPoint(e.lngLat.lng,e.lngLat.lat);msg('pin',{a:e.lngLat.lat,b:e.lngLat.lng});}});
}catch(_){failed='startup-error';status();}
