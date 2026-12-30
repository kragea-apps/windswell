import {inCanaryGrid,getCanaryPack} from '/canary-point.mjs';
import {viewMayNeedCanary,canaryLayerFrame,regionalSample,isCanaryField,displayDigits} from '/canary-wind.mjs';
import {showCanaryPoint} from '/canary-point-ui.mjs';
import {livePoint,cellWeights} from '/point-live.mjs';
import {conditionRows} from '/conditions.js';
import {parsePoint,pointField,groupDays,readPoint,detailText,pointTime,points,pointMatches} from '/point_forecast.mjs';
import {gridSample,legendFor,merc,layerFields,vorticity} from '/stable_weather.mjs';
const $=id=>document.getElementById(id);const atlas=$('atlas');const pane=$('panel');const content=$('dialog-content');
const release=document.documentElement.dataset.windswell==='initial-web';
const pointInspection=!release&&new URLSearchParams(location.search).has('prueba-punto');
let inspectionFrame=null, inspectionValues=null;const inspection=!release&&new URLSearchParams(location.search).get('prueba')==='viento';const localCompute=release||new URLSearchParams(location.search).get('prueba')==='horas-cliente';const hourlyPreview=true;let hourPack=null, hourFrame=null, pendingHour=null, hourSequence=99;const warningInspection=release||new URLSearchParams(location.search).has('prueba-avisos');
const responsiveWarningTitle=release?'Avisos AEMET':'Avisos AEMET · prueba local';
const worldStatus=(frame)=>release?(frame.interpolated?'Previsión mundial · hora interpolada':'Previsión mundial · hora del modelo'):(frame.interpolated?'Muestra local · hora interpolada':frame.sourceCadence?'Muestra local · archivo horario del modelo':'Muestra local · hora nativa del modelo');
const modelWaves={'WAM':'ecmwf_wam','GFS Wave':'ncep_gfswave025'};const wavePacks=new Map();let loadWaveToken=0,waveMasks=new Map();
const modelAir={IFS:'ecmwf_ifs025',GFS:'gfs_global',ICON:'dwd_icon_global_native'},airPacks=new Map();let loadAirToken=0;
const useMode=m=>m==='1'?localCompute:state.air==='IFS'?(['0','9'].includes(m)||localCompute&&Object.hasOwn(layerFields,m)):localCompute&&Object.hasOwn(layerFields,m);
function selectedPack(){return state.mode==='1'?(localCompute?hourPack:wavePacks.get(modelWaves[state.sea])):state.air==='IFS'?hourPack:airPacks.get(modelAir[state.air]);}
async function loadAir(){const model=modelAir[state.air],token=++loadAirToken;if(airPacks.has(model)){alignPack(airPacks.get(model));hourUpdate();return;}
 text('status','Cargando datos del modelo seleccionado…');try{const r=await fetch('/'+model+'.json');if(!r.ok)throw Error();const d=await r.json(),sample=y=>Array.isArray(y)&&y.length===108&&y.every(n=>n===null||Number.isFinite(n));if(d.format!=='windswell-world-air-1'||d.model!==model||d.frames.length!==96||d.frames.some((x,i)=>x.valid!==d.frames[0].valid+i*3600||!['wind','gust','east','north','pressure','cloud','precipitation','snowfall','cape'].every(k=>sample(x[k]))))throw Error();airPacks.set(model,d);if(state.mode!=='1'&&useMode(state.mode)&&model===modelAir[state.air]&&token===loadAirToken){alignPack(d);hourUpdate();}}catch{if(state.mode!=='1'&&token===loadAirToken)text('status','No están disponibles los datos del modelo seleccionado.');}} 
const units={wind:'km/h',gust:'km/h',waves:'m',precipitation:'mm',cloud:'%',snowfall:'cm',cape:'J/kg',pressure:'hPa',vorticity:'×10⁻⁵ s⁻¹',dew:'°C',humidity:'%',radiation:'W/m²',cloudLow:'%'};
function seaAt(a,b){const x=((b+180)%360+360)%360-180,index=x<0?0:1,key=index;if(!waveMasks.has(key)){
  waveMasks.set(key,null);const im=new Image();im.onload=()=>{const c=document.createElement('canvas');c.width=im.width;c.height=im.height;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(im,0,0);waveMasks.set(key,{ctx,width:im.width,height:im.height});paintPoint();};im.src='/masks/'+key+'.png';return false;
 }const p=waveMasks.get(key);if(!p||Math.abs(a)>85.05)return false;
 const u=Math.min(p.width-1,Math.round((x+(index===0?180:0))*p.width/180)),v=Math.max(0,Math.min(p.height-1,Math.round((merc(85.05)-merc(a))*p.height/(2*merc(85.05)))));return p.ctx.getImageData(u,v,1,1).data[3]>=250;}
function alignPack(d){const keep=start+Number($('hour').value)*3600000;start=d.frames[0].valid*1000;$('hour').max=String(d.frames.length-1);$('hour').value=String(Math.max(0,Math.min(d.frames.length-1,Math.floor((keep-start)/3600000))));$('dates').replaceChildren();makeDays();}
async function loadWave(){if(localCompute)return;const model=modelWaves[state.sea],token=++loadWaveToken;if(wavePacks.has(model)){alignPack(wavePacks.get(model));hourUpdate();return;}
 try{const r=await fetch('/'+model+'.json');if(!r.ok)throw Error();const d=await r.json();const sample=y=>Array.isArray(y)&&y.length===108&&y.every(n=>n===null||Number.isFinite(n));if(d.format!=='windswell-world-waves-1'||d.model!==model||d.frames.length!==96||d.frames.some((x,i)=>x.valid!==d.frames[0].valid+i*3600||!sample(x.waves)||!sample(x.direction)))throw Error();wavePacks.set(model,d);if(state.mode==='1'&&state.sea&&model===modelWaves[state.sea]&&token===loadWaveToken){alignPack(d);hourUpdate();}}
 catch{if(state.mode==='1'&&token===loadWaveToken)text('status',release?'Previsión marina no disponible.':'No está disponible la muestra local de oleaje.');}}
let inFlightFrame=null,renderQueued=null,blobKeys=new Map();
const packTokens=new WeakMap();let packCounter=0;
function packToken(pack){if(!packTokens.has(pack))packTokens.set(pack,++packCounter);return packTokens.get(pack);}
const clientFrames=localCompute&&typeof Worker==='function'?new Worker('/frame_worker.mjs',{type:'module'}):null;
function revoke(g){for(const u of blobKeys.get(g)??[])URL.revokeObjectURL(u);blobKeys.delete(g);}
function discardExcept(g){for(const k of blobKeys.keys())if(k!==g)revoke(k);}
if(clientFrames)clientFrames.onmessage=e=>{
 const {g,parts,error,regionalUsed}=e.data;inFlightFrame=null;
 if(pendingHour?.g===g){if(error||!Array.isArray(parts)){pendingHour=null;text('status','No se pudo preparar la capa en este navegador.');}else{
  if(!regionalUsed)pendingHour.regional=null;
  const urls=[],data=parts.map(({png,vec,...p})=>{const layer={...p,png:URL.createObjectURL(png)};urls.push(layer.png);if(vec){layer.vec=URL.createObjectURL(vec);urls.push(layer.vec);}return layer;});blobKeys.set(g,urls);
  send({type:'texture',g,mode:Number(pendingHour.mode),parts:data});
   // El mapa no se repinta solo al recibir la textura: se le pide un resize tras cargar las imágenes.
   const imgs=data.map(x=>x.png);Promise.all(imgs.map(u=>new Promise(r=>{const i=new Image();i.onload=i.onerror=r;i.src=u;}))).then(()=>{try{atlas.contentWindow.dispatchEvent(new Event('resize'));}catch{}});
 }}
 if(renderQueued){const next=renderQueued;renderQueued=null;inFlightFrame=next;clientFrames.postMessage(next);}
};
const names=['Viento','Mar','Temperatura','Lluvia','Nubes','Nieve','Tormentas','Presión','Giro del viento','Rachas','Rocío','Humedad','Sensación','Radiación','Nubes bajas'];
const state={mode:'0',air:'IFS',sea:'WAM',motion:true,relief:false,ready:false,sequence:0,point:{a:28.12,b:-15.43},camera:null};
let start=Math.floor(Date.now()/3600000)*3600000;const fHour=new Intl.DateTimeFormat('es-ES',{timeZone:'UTC',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}),fDay=new Intl.DateTimeFormat('es-ES',{timeZone:'UTC',weekday:'long'}),fDate=new Intl.DateTimeFormat('es-ES',{timeZone:'UTC',day:'numeric',month:'short'});let port=null,timer=null;
const text=(id,t)=>{$(id).textContent=t;};
function reading(value,unit=''){text('value',value);$('value').toggleAttribute('data-missing',value==='Sin datos');text('read-unit',unit);}
function send(v){if(port)port.postMessage(JSON.stringify(v));}
function capture(ev){let x;try{x=JSON.parse(ev.data);}catch{return;}if(!x||typeof x!=='object')return;
 if(x.type==='ready'){state.ready=true;send({type:'motion',on:state.motion});recenter(state.point.a,state.point.b);showLayer(state.mode);if(inspection)paintInspection();if(hourlyPreview)loadHourPreview();}
 else if(x.type==='idle'){state.camera={a:x.a,b:x.b,s:x.s,w:x.w,e:x.e,south:x.south,north:x.north};prepareCanaryLayer();}
 else if(x.type==='pin'&&Number.isFinite(x.a)&&Number.isFinite(x.b)){setCoordinate(x.a,x.b);}
 else if(x.type==='texture-ready'&&pendingHour?.g===x.g){hourFrame=pendingHour;pendingHour=null;discardExcept(x.g);showHourResult();repaintMap();}
 else if(x.type==='texture-failed'&&pendingHour?.g===x.g){const regional=!!pendingHour.regional;pendingHour=null;revoke(x.g);if(regional)requestHour(true);else text('status','No se pudo dibujar la hora elegida.');}
 else if(x.type==='texture-ready'&&inspectionFrame){text('status','Muestra local con datos reales; no es el servicio publicado.');}
 else if(x.type==='texture-failed'&&inspectionFrame){text('status','No se ha podido dibujar el viento de la muestra.');}
 else if(x.type==='fallback'){text('status','No se ha podido iniciar el mapa WebGL.');}
 else if(x.type==='provider-state'&&x.mode===state.mode){text('status','');text('caption',new Date(x.t).toISOString().slice(0,10)+' UTC');text('source','NASA EOSDIS GIBS · NOAA-20 VIIRS');}
 else if(x.type==='provider-unavailable'||x.type==='provider-tiles-error'){if(state.mode==='satworld'){text('status','Satélite: fuente no disponible o cobertura incompleta.');}}
}
function connect(){port?.close();state.ready=false;const c=new MessageChannel();port=c.port1;port.onmessage=capture;atlas.contentWindow.postMessage('kragea-atlas-port',new URL(atlas.src).origin,[c.port2]);}
atlas.addEventListener('load',connect,{once:true});
if(hourlyPreview)loadHourPreview();
function open(t,build){pane.classList.toggle('warn-panel',t===responsiveWarningTitle);pane.classList.toggle('point-panel',t==='Pronóstico detallado');text('dialog-title',t);content.replaceChildren();build(content);if(!pane.open)pane.showModal();}
function entry(p,label,fn){const n=document.createElement('button');n.className='choice';n.type='button';n.textContent=label;n.addEventListener('click',()=>{pane.close();fn();});p.append(n);return n;}
function note(p,t){const n=document.createElement('p');n.textContent=t;p.append(n);}
function pointIntro(){const {a,b}=state.point;text('point-summary',state.mode==='1'?'El detalle marino aún no está disponible.':inCanaryGrid(a,b)?'Condiciones y horas · ECMWF IFS · Canarias':'El detalle por punto está disponible de momento en la zona de Canarias.');}
function setCoordinate(a,b,name){state.point={a,b,name};text('place',name??`${a.toFixed(2)}, ${b.toFixed(2)}`);pointIntro();paintPoint();prepareCanaryLayer();}
function paintPoint(){const q=hourFrame?.frame??inspectionValues;if(!q)return;const field=layerFields[hourFrame?.mode]??'wind',sea=field==='waves';
 let v;if(release&&isCanaryField(field)&&hourFrame){const sample=regionalSample(q,hourFrame.regional,field,state.point.a,state.point.b);v=sample.value;const title=$('status');title.dataset.windSource=sample.source;text('status',field==='precipitation'&&v===null&&sample.source!=='world'?'Sin datos de lluvia · '+(sample.source==='canary'?'Canarias':'transición IFS'):sample.source==='canary'?'Malla IFS de Canarias · 0,25°':sample.source==='transition'?'Transición entre mallas IFS':'Malla mundial · '+(q.interpolated?'hora interpolada':'hora del modelo'));}
 else{delete $('status').dataset.windSource;if(field==='waves'&&!Array.isArray(q.waves)&&waveCache){const w=waveCache.pack.frames.find(f=>f.valid===q.valid);if(w){q={...q,waves:w.waves,direction:w.direction};}}
 v=sea&&!localCompute&&!seaAt(state.point.a,state.point.b)?null:gridSample(q[field],state.point.a,state.point.b,sea,false,q.grid||hourPack?.grid);}
 reading(v===null?'Sin datos':new Intl.NumberFormat('es-ES',{maximumFractionDigits:displayDigits(field)??(sea||['precipitation','snowfall','vorticity'].includes(field)?1:0)}).format(v),v===null?'':units[field]);}
const legendNumber=new Intl.NumberFormat('es-ES',{maximumFractionDigits:2});
function paintLegend(name='wind'){
 const el=$('legend'),rain=name==='precipitation';
 if(el.dataset.field!==name){
  el.dataset.field=name;el.replaceChildren();const scale=rain?document.createElement('div'):el;if(rain){scale.className='legend-scale';el.append(scale);}
  for(const {min,max,color} of legendFor(name)){
   const e=document.createElement('span'),lo=rain?legendNumber.format(min):min,hi=rain&&max!==null?legendNumber.format(max):max;
   e.style.setProperty('--swatch',color);e.textContent=lo+(max===null?'+':'');e.title=max===null?`${lo} ${units[name]} o más`:`De ${lo} a menos de ${hi} ${units[name]}`;scale.append(e);
  }
  if(rain){const hint=document.createElement('div');hint.className='legend-rain-hint';note(hint,'Sin color: de 0 a menos de 0,07 mm, o «Sin datos». Toca un punto.');el.append(hint);}
  el.setAttribute('aria-label',`Escala de ${(names[Object.keys(layerFields).find(k=>layerFields[k]===name)]||name).toLowerCase()} (${units[name]||''})`);
 }
 if(rain){
  const hint=el.querySelector('.legend-rain-hint'),explain=hint.children[1]??document.createElement('p');
  const copy=hourFrame?.model==='ecmwf_ifs025'?'IFS: Canarias con la misma hora y corrida. Borde: transición. Sin malla válida: mundial.':'Malla mundial del modelo elegido. No usa la malla IFS de Canarias.';
  if(explain.textContent!==copy)explain.textContent=copy;if(!explain.parentNode)hint.append(explain);
 }
 el.hidden=false;
}
function recenter(a,b,name){setCoordinate(a,b,name);const s=(a>=26.35&&a<=30.27&&b>=-19&&b<=-12.45)?3.7:6;send({type:'camera',a,b,span:s,pa:a,pb:b,go:true});const moved=Math.abs(a-gridCenter.lat)>gridCenter.span*0.25||Math.abs(b-gridCenter.lon)>gridCenter.span*0.25||Math.abs(s-gridCenter.span)>gridCenter.span*0.25;if(moved){gridCenter={lat:a,lon:b,span:s};loadHourPreview();}}
async function paintInspection(){try{const [r,s]=await Promise.all([fetch('/frame_ifs.json'),fetch('/source-fixture-ifs.json')]);if(!r.ok||!s.ok)throw Error();const [d,q]=await Promise.all([r.json(),s.json()]);if(q.valid!==d.valid||q.run!==d.run||q.wind?.length!==108||!q.wind.every(Number.isFinite)||d.preview!==true||d.valid!==1798048800||d.run!==1797984000||state.mode!=='0')return;inspectionFrame=d;inspectionValues=q;paintPoint();paintLegend();const slot=Math.round((d.valid*1000-start)/3600000);if(slot>=0&&slot<72){$('hour').value=slot;hourUpdate();}text('caption','23 dic · 18:00 UTC');text('source','ECMWF Open Data · CC BY 4.0');$('hour').disabled=true;$('play').disabled=true;$('model').disabled=true;for(const b of $('dates').children)b.disabled=true;text('selected-hour','18:00 UTC');send(d);}catch{ text('status','Muestra local no disponible.');}}
async function loadHourPreview(){try{const {requestUrl,toPack,CELLS,gridPoints}=await import('/forecast-source.js');const grid=gridPoints(gridCenter.lat,gridCenter.lon,gridCenter.span);const url=requestUrl('ecmwf_ifs025',16,grid);const fresh=hourCache&&hourCache.url===url&&Date.now()-hourCache.at<900000?hourCache:null;let d=null,stale=false;if(fresh)d=fresh.pack;else{const r=await fetch(url);if(!r.ok){if(hourCache){d=hourCache.pack;stale=true;}else throw Error('open-meteo '+r.status);}else d=toPack(await r.json(),'ecmwf_ifs025',grid);if(!stale)hourCache={url,at:Date.now(),pack:d};}if(d.model!=='ecmwf_ifs025'||d.frames.length<96||d.frames.some((x,i)=>!Number.isSafeInteger(x.valid)||x.valid!==d.frames[0].valid+i*3600||[x.wind,x.gust,x.east,x.north].some(y=>y?.length!==CELLS||!y.every(n=>n===null||Number.isFinite(n)))))throw Error();hourPack=d;start=d.frames[0].valid*1000;d.frames.forEach(f=>{f.grid=d.grid;});attachWaves(d);$('hour').max=String(d.frames.length-1);$('hour').value=release?String(Math.max(0,Math.min(d.frames.length-1,Math.floor((Date.now()-start)/3600000)))):'0';$('dates').replaceChildren();makeDays();showLayer(state.mode);mountWheel();const hh=String(new Date(d.frames[0].valid*1000).getUTCHours()).padStart(2,'0')+':00';text('status',stale?'Servicio ocupado · último dato bueno de '+hh+' UTC':(fresh?'Datos guardados de '+hh+' UTC':'Previsión al día · '+hh+' UTC'));}catch{ text('status',release?'Previsión no disponible en este momento.':'No está disponible la muestra horaria.');}}
let wheel=null,wheelCanvas=null,hourCache=null;let waveCache=null,waveLoading=null;
// Si la fuente ya nombra OpenStreetMap, se oculta el enlace fijo para no repetirlo.
const osmCredit=$('osm-credit');
function syncCredits(){const hide=/openstreetmap/i.test($('source').textContent||'');if(osmCredit)osmCredit.style.display=hide?'none':'';const sep=$('osm-sep');if(sep)sep.style.display=hide?'none':'';const omHide=/open-?meteo/i.test($('source').textContent||'');const om=$('om-credit'),oms=$('om-sep');if(om)om.style.display=omHide?'none':'';if(oms)oms.style.display=omHide?'none':'';}
new MutationObserver(syncCredits).observe($('source'),{childList:true,characterData:true,subtree:true});let gridCenter={lat:28.4,lon:-15.6,span:6};
/** Rueda de cápsula de la app en lugar del deslizador, con el mismo valor de hora. */
function mountWheel(){
 const input=$('hour');if(!input||!hourPack)return;if(wheel){wheelCanvas?.remove();wheel=null;}
 const canvas=document.createElement('canvas');canvas.className='hour-wheel';canvas.setAttribute('aria-label','Hora del pronóstico');
 input.style.display='none';wheelCanvas=canvas;const dup=$('selected');if(dup)dup.style.display='none';input.parentNode.insertBefore(canvas,input.nextSibling);
 import('/capsule-wheel.js').then(({createWheel})=>{
  wheel=createWheel(canvas,{start:hourPack.frames[0].valid,count:hourPack.frames.length,value:Number(input.value),
   onChange:i=>{input.value=String(i);hourUpdate();}});
 }).catch(()=>{input.style.display='';const d=$('selected');if(d)d.style.display='';canvas.remove();});
}
let layerPromise=null;
function fetchIfsScalars(){return Promise.resolve();}function fetchIfsScalarsUnused(){return layerPromise??=(async()=>{const r=await fetch('/hourly_ifs_layers.json');if(!r.ok)throw Error();const d=await r.json(),fields=['cloud','pressure','precipitation','snowfall','cape'];if(d.model!==hourPack.model||d.latestDatasetRun!==hourPack.latestDatasetRun||d.frames.length!==hourPack.frames.length||d.frames.some((f,i)=>f.valid!==hourPack.frames[i].valid||fields.some(k=>!Array.isArray(f[k])||f[k].length!==108||f[k].some(x=>x!==null&&!Number.isFinite(x)))))throw Error();for(const [i,f] of hourPack.frames.entries())for(const k of fields)f[k]=d.frames[i][k];})().catch(e=>{layerPromise=null;throw e;});}
let regionalPack=null,regionalLoading=null,regionalNext=0;
function prepareCanaryLayer(){if(!release||!hourPack||!isCanaryField(layerFields[state.mode])||state.air!=='IFS'||!viewMayNeedCanary(state.point,state.camera)||regionalLoading||Date.now()<regionalNext||regionalPack?.run===hourPack.latestDatasetRun&&Date.now()/1000-regionalPack.start<13*3600)return;regionalNext=Date.now()+300000;
 regionalLoading=getCanaryPack().then(pack=>{regionalPack=pack;const frame=hourPack.frames[Number($('hour').value)];if(state.air==='IFS'&&frame&&canaryLayerFrame(pack,hourPack.model,hourPack.latestDatasetRun,frame.valid,layerFields[state.mode]))requestHour();}).catch(()=>{}).finally(()=>{regionalLoading=null;});}
function requestHour(skipRegional=false){if(!hourPack||!useMode(state.mode))return;const p=selectedPack();if(!p)return;const index=Number($('hour').value),frame=p.frames[index];if(!frame)return;const mode=state.mode,field=layerFields[mode];if(!skipRegional)prepareCanaryLayer();const regional=!skipRegional&&isCanaryField(field)&&p.model==='ecmwf_ifs025'&&regionalPack&&Date.now()/1000-regionalPack.start<13*3600?canaryLayerFrame(regionalPack,p.model,p.latestDatasetRun,frame.valid,field):null;if(mode==='8'&&!frame.vorticity)frame.vorticity=vorticity(frame);if(!frame[field]){if(p.model!=='ecmwf_ifs025'){text('status','Capa sin datos verificados para el modelo elegido.');return;}text('status','Cargando datos de la capa local…');fetchIfsScalars().then(()=>{if(state.mode===mode)requestHour();}).catch(()=>{if(state.mode===mode)text('status','No están disponibles los datos de esta capa.');});return;}const zone=mode==='9', id=1+index+(zone?24:0), g=localCompute?++hourSequence:(++hourSequence)*100+id; if(localCompute){const prev=pendingHour?.g;send({type:'texture-wait',g});if(prev)revoke(prev);}
 pendingHour={g,frame,mode,model:p.model,run:p.latestDatasetRun,regional};hourFrame=null;reading('—');text('caption','Preparando '+fHour.format(frame.valid*1000)+' UTC');text('status',release?'Cargando previsión…':'Cargando hora de la muestra local…');
 if(localCompute){if(!clientFrames){text('status','Capa de previsión no disponible en este navegador.');return;}const key=['wind','precipitation'].includes(field)?[packToken(p),frame.valid,field,regional?packToken(regionalPack):0].join('/'):null;const q={frame,g,mode:field,regional,key,grid:hourPack.grid};if(inFlightFrame)renderQueued=q;else{inFlightFrame=q;clientFrames.postMessage(q);}return;}
 send({type:'texture',mode:Number(mode),g,parts:[[0,-180,0],[1,0,180]].map(([i,w,e])=>({i,w,e,n:85.05,s:-85.05,wind:!zone,coast:false}))});}
function showHourResult(){const {frame,mode,model}=hourFrame;text('caption',new Intl.DateTimeFormat('es-ES',{timeZone:'UTC',day:'numeric',month:'short'}).format(frame.valid*1000)+' · '+fHour.format(frame.valid*1000)+' UTC');text('status',worldStatus(frame));text('source','Open-Meteo · '+({ecmwf_ifs025:'ECMWF IFS',ecmwf_wam:'ECMWF WAM',ncep_gfswave025:'NOAA GFS Wave',gfs_global:'NOAA GFS',dwd_icon_global_native:'DWD ICON'}[model])+' · CC BY 4.0');paintPoint();paintLegend(layerFields[mode]);}
function stop(){if(timer){clearInterval(timer);timer=null;text('play','▶');}}
/** Ola: se pide solo cuando hace falta (capa de ola o tarjeta del punto) y se guarda 15 minutos. */
async function ensureWaves(){
 if(waveCache&&Date.now()-waveCache.at<900000){return waveCache.pack;}
 if(waveLoading)return waveLoading;
 waveLoading=(async()=>{
  const m=await import('/forecast-source.js');
  const grid=m.gridPoints(gridCenter.lat,gridCenter.lon,gridCenter.span);
  const r=await fetch(m.waveUrl('ecmwf_wam025',16,grid));
  if(!r.ok)throw Error('ola '+r.status);
  const pack=m.toWavePack(await r.json(),'ecmwf_wam025',grid);
  waveCache={at:Date.now(),pack};return pack;
 })();
 try{return await waveLoading;}finally{waveLoading=null;}
}
/** Pega la ola guardada a un paquete nuevo: al mover la cámara el paquete se recarga y perdía el mar. */
function attachWaves(pack){
 if(!pack||!waveCache)return pack;
 const byValid=new Map(waveCache.pack.frames.map(f=>[f.valid,f]));
 for(const f of pack.frames){const w=byValid.get(f.valid);if(w){f.waves=w.waves;f.direction=w.direction;}}
 return pack;
}
/** Elige capa; si es la ola, se asegura antes de tener el dato marino. */
/** Filas del punto desde la rejilla de la capa: sin peticiones ni ficheros extra. */
async function liveRows(pos){
 if(!hourPack){try{await loadHourPreview();}catch{return null;}}
 if(!hourPack)return null;
 const p=livePoint(hourPack,pos.a,pos.b,96);
 if(!p||!p.rows.length)return null;
 return {a:pos.a,b:pos.b,start:p.rows[0].valid,rows:p.rows.map(r=>[r.wind,r.gust,r.bearing,r.temperatureUncorrected,r.pressure,r.cloud,r.precipitation])};
}
/** Filas del bloque de condiciones para la hora elegida, de la misma rejilla. */
const COMPASS_ES=['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSO','SO','OSO','O','ONO','NO','NNO'];
function compassOf(deg){return Number.isFinite(deg)?COMPASS_ES[Math.round(deg/22.5)%16]:'';}
/** Valor interpolado de un campo de la rejilla en un punto. */
function blendAt(values,lat,lon,grid){
 if(!values||!grid)return null;
 const w=cellWeights(grid,lat,lon);if(!w)return null;
 let sum=0,sup=0;for(const {cell,w:p} of w){const v=values[cell];if(!Number.isFinite(v))continue;sum+=p*v;sup+=p;}
 return sup>0?sum/sup:null;
}
function liveDetail(index){
 if(!hourPack)return null;
 try{return conditionRows(hourPack,index,state.point.a,state.point.b);}catch{return null;}
}
/** 4.1.17: al volver a la pestaña, Viento y la hora de ahora, igual que la app. */
function resetToNowWeb(){
 try{if(state.mode!=='0')showLayer('0');}catch{}
 try{
  if(hourPack){
   const i=Math.max(0,Math.min(hourPack.frames.length-1,Math.floor((Date.now()-start)/3600000)));
   $('hour').value=String(i);hourUpdate();if(wheel)wheel.set(i);
  }
 }catch{}
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')resetToNowWeb();});
function selectLayer(mode){showLayer(mode);}
/** El mapa a veces no repinta al recibir la textura: se le pide un resize, con un reintento corto. */
function repaintMap(){
 const fire=()=>{try{send({type:'repaint'});}catch{}try{atlas.contentWindow.dispatchEvent(new Event('resize'));}catch{}};
 fire();setTimeout(fire,250);setTimeout(fire,900);
}
function hourUpdate(){const t=start+Number($('hour').value)*3600000;const h=fHour.format(t)+' UTC';text('selected-hour',h);text('selected-date',fDate.format(t));$('hour').setAttribute('aria-valuetext',fDay.format(t)+' '+fDate.format(t)+', '+h);for(const b of $('dates').children){const sel=b.dataset.day===new Date(t).toISOString().slice(0,10);b.setAttribute('aria-pressed',String(sel));if(sel){const strip=b.parentNode;if(b.offsetLeft<strip.scrollLeft)strip.scrollLeft=b.offsetLeft;else if(b.offsetLeft+b.offsetWidth>strip.scrollLeft+strip.clientWidth)strip.scrollLeft=b.offsetLeft+b.offsetWidth-strip.clientWidth;}}requestHour();}
function makeDays(){let old='';for(let i=0;i<=Number($('hour').max);i++){const t=start+i*3600000,day=new Date(t).toISOString().slice(0,10);if(day!==old){const b=document.createElement('button');const weekday=document.createElement('span'),date=document.createElement('span');weekday.textContent=fDay.format(t);date.textContent=fDate.format(t);b.append(weekday,date);b.dataset.day=day;b.addEventListener('click',()=>{stop();$('hour').value=i;hourUpdate();});$('dates').append(b);old=day;}}}
function showLayer(mode){if(hourPack){pendingHour=null;hourFrame=null;$('legend').hidden=true;send({type:'clear',g:localCompute?++hourSequence:(++hourSequence)*100});if(localCompute){renderQueued=null;discardExcept(hourFrame?hourFrame.g:-1);}$('model').disabled=!localCompute&&['0','9'].includes(mode);$('hour').disabled=$('play').disabled=!useMode(mode);if($('hour').disabled)stop();for(const b of $('dates').children)b.disabled=$('hour').disabled;}if(inspectionFrame){send({type:'clear',g:2});inspectionFrame=null;inspectionValues=null;$('legend').hidden=true;$('hour').disabled=$('play').disabled=$('model').disabled=false;for(const b of $('dates').children)b.disabled=false;hourUpdate();}state.mode=mode;document.querySelector('main').dataset.weatherField=layerFields[mode]??'';delete $('status').dataset.windSource;pointIntro();const sat=mode==='satworld';const name=sat?'Satélite en color natural':names[Number(mode)];text('metric',layerFields[mode]==='precipitation'?'LLUVIA HORARIA ESTIMADA':name.toUpperCase());text('layer','Capas · '+name+' ▾');text('model',sat?'VIIRS ›':(mode==='1'?state.sea:state.air)+' ▾');reading('—');text('caption',sat?'NASA · NOAA-20':release?'Primera versión web':'Comprobación local · 4.1.2');text('source','© OpenStreetMap · Protomaps');if(sat){text('status','Comprobando fecha e imagen de NASA…');send({type:'provider',mode:'satworld'});}else{send({type:'provider',mode:'off'});text('status',release?'Previsión no disponible para esta capa.':'Pronóstico sin conectar en esta prueba.');if(hourPack){if(mode==='1'&&localCompute){const f0=hourPack.frames[Number($('hour').value)];if(f0&&Array.isArray(f0.waves))requestHour();else ensureWaves().then(pack=>{if(pack)hourPack.frames.forEach((f,i)=>{const w=pack.frames[i];if(w){f.waves=w.waves;f.direction=w.direction;}});showLayer('1');}).catch(()=>text('status','Datos de ola no disponibles ahora mismo.'));}else if(localCompute&&state.air!=='IFS'&&useMode(mode))loadAir();else if(state.air==='IFS'){if(localCompute)alignPack(hourPack);hourUpdate();}}}}
function layers(){open('Capas de previsión',p=>{names.forEach((n,i)=>entry(p,n,()=>selectLayer(String(i))));entry(p,'Satélite en color natural',()=>showLayer('satworld'));});}
for(const id of ['layer','layer-head'])$(id).addEventListener('click',layers);for(const b of document.querySelectorAll('.quick'))b.addEventListener('click',()=>selectLayer(b.dataset.mode));
let placeWorker=null,searchId=0;
$('lookup').addEventListener('click',()=>open('Buscar lugar',p=>{
 const f=document.createElement('form');f.className='search';const q=document.createElement('input');q.placeholder='Municipio o 28.12, -15.43';q.setAttribute('aria-label','Municipio o latitud y longitud');q.maxLength=70;q.required=true;const b=document.createElement('button');b.textContent='Buscar';f.append(q,b);p.append(f);
 const list=document.createElement('div');list.id='place-results';p.append(list);const credit=document.createElement('a');credit.href='https://www.geonames.org/about.html';credit.target='_blank';credit.rel='noopener';credit.textContent='Lugares: GeoNames · CC BY 4.0';credit.className='place-credit';p.append(credit);
 f.addEventListener('submit',ev=>{ev.preventDefault();const text=q.value.trim(),m=/^([+-]?\d+(?:\.\d+)?)\s*[,; ]\s*([+-]?\d+(?:\.\d+)?)$/.exec(text);list.replaceChildren();
  if(m){if(Math.abs(Number(m[1]))>85.05||Math.abs(Number(m[2]))>180){q.setCustomValidity('Introduce una latitud y longitud válidas.');q.reportValidity();return;}pane.close();recenter(Number(m[1]),Number(m[2]));return;}
  if(text.length<2){q.setCustomValidity('Escribe un nombre de al menos dos letras.');q.reportValidity();return;}
  note(list,'Buscando en el índice de lugares…');try{placeWorker??=new Worker('/places_worker.mjs',{type:'module'});}catch{list.replaceChildren();note(list,'Búsqueda por nombre no disponible. Puedes usar las coordenadas.');return;}
  const id=++searchId;placeWorker.onmessage=ev=>{if(ev.data.id!==id||id!==searchId||!pane.open||!list.isConnected)return;list.replaceChildren();if(ev.data.unavailable){note(list,'Índice de lugares no disponible. Puedes usar las coordenadas.');return;}
   if(!ev.data.rows?.length){note(list,'No se encontró ese lugar. Prueba otro nombre o las coordenadas.');return;}for(const x of ev.data.rows)entry(list,`${x.name} · ${x.a.toFixed(2)}, ${x.b.toFixed(2)}`,()=>recenter(x.a,x.b,x.name));list.querySelector('button')?.focus();};
  placeWorker.postMessage({id,q:text,lat:state.point.a,lon:state.point.b});
 });q.addEventListener('input',()=>{searchId++;q.setCustomValidity('');list.replaceChildren();});q.focus();
}));
$('info').addEventListener('click',()=>open('Ajustes',p=>{entry(p,'Guardadas',savedPanel);entry(p,'Guardar este punto',savePoint);entry(p,'Mapa y fuentes',about); }));
function about(){open('Mapa y fuentes',p=>{note(p,release?'Windswell web: previsión mundial, mapa y avisos. El detalle de la zona de Canarias usa únicamente ECMWF IFS, sin ajuste por altitud. Viento, rachas, nubosidad, presión al nivel del mar y lluvia horaria estimada con IFS usan la malla de Canarias cuando la hora y la corrida coinciden. Los otros modelos y capas no usan la malla de Canarias; no se aplica ajuste por relieve.':'Comprobación local del port de Windswell 4.1.2.');note(p,$('status').textContent||$('source').textContent);note(p,'Hora seleccionada: '+new Date(inspectionFrame?inspectionFrame.valid*1000:start+Number($('hour').value)*3600000).toISOString());if(hourFrame){note(p,'Hora '+(hourFrame.frame.interpolated?'interpolada':'nativa')+' del modelo seleccionado.');note(p,'Actualización del archivo: '+new Date(hourFrame.run*1000).toISOString());}if(inspectionFrame){note(p,'Velocidad estimada de la cuadrícula mundial; no es un pronóstico local de alta resolución.');note(p,'Salida del modelo: '+new Date(inspectionFrame.run*1000).toISOString());}});}
function node(tag,txt,into,css){const n=document.createElement(tag);if(txt!==null)n.textContent=txt;if(css)n.className=css;if(into)into.append(n);return n;}
const pointCache=new Map();
const savedKey='windswell.saved.v1';
function savedRows(){const data=JSON.parse(localStorage.getItem(savedKey)||'[]');return Array.isArray(data)?data.filter(x=>x&&typeof x.name==='string'&&x.name.length<=70&&Number.isFinite(x.a)&&Number.isFinite(x.b)&&Math.abs(x.a)<=85.05&&Math.abs(x.b)<=180).slice(0,20):[];}
function savedPanel(){open('Guardadas',p=>{note(p,'Guardadas en este navegador. No se sincronizan con Android.');let rows;try{rows=savedRows();}catch{note(p,'El navegador no permite leer las ubicaciones guardadas.');return;}if(!rows.length)note(p,'Aún no hay puntos guardados.');
 for(const [i,x] of rows.entries()){const line=node('div',null,p,'saved-row');entry(line,x.name,()=>recenter(x.a,x.b,x.name));entry(line,'Quitar '+x.name,()=>open('¿Quitar este punto?',q=>{note(q,x.name);entry(q,'Cancelar',savedPanel);entry(q,'Quitar',()=>{try{localStorage.setItem(savedKey,JSON.stringify(rows.filter((_,j)=>j!==i)));savedPanel();}catch{open('Guardadas',o=>note(o,'No se pudo quitar el punto.'));}});}));}entry(p,'Guardar este punto',savePoint);
 });}
function savePoint(){const {a,b,name}=state.point;open('Guardar punto',p=>{const f=node('form',null,p,'search');const input=node('input',null,f);input.name='place';input.required=true;input.maxLength=70;input.value=name??`${a.toFixed(2)}, ${b.toFixed(2)}`;input.setAttribute('aria-label','Nombre del punto');node('button','Guardar',f);const message=node('p',null,p);message.setAttribute('role','status');f.addEventListener('submit',e=>{e.preventDefault();const label=input.value.trim();if(!label){message.textContent='Escribe un nombre.';return;}try{const list=savedRows();if(list.some(x=>x.a===a&&x.b===b&&x.name===label)){message.textContent='Este punto ya está guardado.';return;}if(list.length>=20){message.textContent='Ya hay 20 puntos guardados.';return;}localStorage.setItem(savedKey,JSON.stringify([...list,{a,b,name:label}]));savedPanel();}catch{message.textContent='El navegador no permitió guardar el punto.';}});input.focus();});}
function forecastPanel(){const position={...state.point},kind=state.mode==='1'?'sea':'air',fixture=points[kind],valid=(hourFrame?.frame.valid??(start/1000+Number($('hour').value)*3600));
 open('Pronóstico detallado',p=>{
  const headline=node('h3',position.name??`${position.a.toFixed(2)}, ${position.b.toFixed(2)}`,p,'point-title');
  if(release){const menu=node('nav',null,p,'point-tabs point-actions');entry(menu,'AEMET',()=>$('warnings').click());entry(menu,'Guardadas',savedPanel);entry(menu,'Guardar este punto',savePoint);
   if(kind==='sea'){const pack=hourPack;const f=pack?.frames?.[Number($('hour').value)];if(!f||!Array.isArray(f.waves))attachWaves(pack);
 if(!f||!Array.isArray(f.waves)){note(p,'Cargando datos marinos… elige la capa de ola y vuelve a abrir este panel.');return;}const w=livePoint(pack,position.a,position.b,96);if(!w){note(p,'Este punto queda fuera de la malla marina. La lectura del mapa de oleaje es una estimación de la malla.');return;}note(p,'Altura y dirección de ola · ECMWF WAM · rejilla de la capa (5×5).');const list=node('div',null,p,'point-table-scroll');const t=node('table',null,list,'point-table');const head=node('thead',null,t);const hr=node('tr',null,head);for(const h of ['Hora canaria','Altura','Dirección'])node('th',h,hr);const body=node('tbody',null,t);const startS=w.rows[0].valid;const sel=pack.frames[Number($('hour').value)]?.valid;const conDato=pack.frames.map((f,i)=>Number.isFinite(f.waves?.[0])?i:-1).filter(i=>i>=0);let from=Math.max(0,w.rows.findIndex(r=>r.valid===sel));const tieneOla=idx=>idx>=0&&idx<pack.frames.length&&Array.isArray(pack.frames[idx].waves)&&pack.frames[idx].waves.some(Number.isFinite);if(!tieneOla(from)&&conDato.length){from=conDato[0];note(p,'La ola del modelo marino llega hasta la hora '+fHour.format(new Date(pack.frames[conDato[conDato.length-1]].valid*1000))+' UTC; se muestra desde la primera con dato.');}
 for(const r of w.rows.slice(from,from+24)){const row=node('tr',null,body);node('th',fHour.format(new Date(r.valid*1000)),row).scope='row';const wave=pack.frames.find(x=>x.valid===r.valid);const cellW=wave?blendAt(wave.waves,position.a,position.b,pack.grid):null;node('td',Number.isFinite(cellW)?new Intl.NumberFormat('es-ES',{maximumFractionDigits:1}).format(cellW)+' m':'Sin dato',row);const d=wave?blendAt(wave.direction,position.a,position.b,pack.grid):null;node('td',Number.isFinite(d)?Math.round(d)+'° '+compassOf(d):'Sin dato',row);}return;}
   if(layerFields[state.mode]==='precipitation'&&hourFrame&&inCanaryGrid(position.a,position.b)){
    const r=regionalSample(hourFrame.frame,hourFrame.regional,'precipitation',position.a,position.b);
    if(r.source!=='canary')note(p,'Lluvia en el mapa a las '+fHour.format(valid*1000)+' UTC: '+(r.value===null?'sin datos':new Intl.NumberFormat('es-ES',{maximumFractionDigits:2}).format(r.value)+' mm')+' ('+(r.source==='transition'?'transición IFS':'malla mundial')+'). El detalle de abajo usa la celda de Canarias.');
   }
   const canary=node('section',null,p,'canary-detail');showCanaryPoint(canary,position,valid,layerFields[state.mode],liveRows,liveDetail).catch(()=>{if(canary.isConnected){canary.replaceChildren();note(canary,'No se pudo presentar el detalle de la previsión.');}});return;
  }
  const status=node('p',null,p,'point-status');status.setAttribute('role','status');
  if(!pointInspection||!pointMatches(position,fixture)){status.textContent=release?'El pronóstico detallado por ubicación todavía no está disponible en esta versión web. La lectura del mapa es una estimación de la malla mundial.':'No hay una serie puntual conectada para estas coordenadas en la prueba local. La lectura del mapa no la sustituye.';if(pointInspection)entry(p,'Abrir la muestra local: '+fixture.label,()=>{recenter(fixture.a,fixture.b,fixture.label);forecastPanel();});return;}
  status.textContent='Abriendo serie puntual registrada…';
  (async()=>{if(!pointCache.has(kind))pointCache.set(kind,(async()=>{const r=await fetch(fixture.fixture);if(!r.ok)throw Error('point unavailable');const data=parsePoint(await r.json(),kind);if(!pointMatches({a:data.latitude,b:data.longitude},fixture))throw Error('incorrect point fixture');return data;})().catch(e=>{pointCache.delete(kind);throw e;}));
   const point=await pointCache.get(kind);if(!pane.open||!headline.isConnected)return;
   status.textContent='Muestra registrada · '+fixture.label+' · Open-Meteo · CC BY 4.0';
   const tablist=node('nav',null,p,'point-tabs');tablist.setAttribute('aria-label','Vista de la previsión');let view='condiciones';
   const selection=node('div',null,p,'point-pick');const dates=node('div',null,selection,'dates point-dates');dates.setAttribute('aria-label','Días disponibles');const wheel=node('label','Hora en Canarias ',selection,'point-wheel');const time=node('select',null,wheel);time.setAttribute('aria-label','Hora en Canarias');
   const body=node('div',null,p,'point-body');let chosen=point.times.indexOf(valid),buttons=[];
   const tabs=[['condiciones','Condiciones'],['modelos','Modelos'],['tabla','Tabla por horas']].map(([k,v])=>{const n=node('button',v,tablist);n.type='button';n.addEventListener('click',()=>{view=k;render();});return [k,n];});
   function render(){
    body.replaceChildren();for(const [k,n] of tabs)n.setAttribute('aria-pressed',String(k===view));if(chosen<0){note(body,'Esa hora del mapa no está en esta serie puntual. Elige un día y una hora de la muestra.');return;}
    const stamp=point.times[chosen];node('p',pointTime(stamp,{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+' · hora canaria',body,'point-stamp');
    if(view==='condiciones'){const readings=readPoint(point,stamp),pairs=node('dl',null,body,'point-metrics');for(const k of point.cols.filter(k=>pointField(k)[1]!=='°')){const row=node('div',null,pairs);node('dt',pointField(k)[0],row);node('dd',detailText(readings[k],k),row);}note(body,'Mediana de los modelos con datos válidos para esa hora. No procede de la malla del mapa.');return;}
    if(view==='modelos'){const cards=node('div',null,body,'point-models');for(const m of point.models){const details=node('details',null,cards),field=point.cols[0];node('summary',m.label+' · '+detailText(m.data[field][chosen],field),details);for(const k of point.cols)note(details,pointField(k)[0]+': '+detailText(m.data[k][chosen],k));}return;}
    const table=node('table',null,body,'point-table'),head=node('tr',null,node('thead',null,table));for(const k of ['Hora',...point.cols.slice(0,5).map(x=>pointField(x)[0])])node('th',k,head).scope='col';const rows=node('tbody',null,table),d=buttons.find(x=>x.indices.includes(chosen));
    for(const i of d.indices){const tr=node('tr',null,rows);if(i===chosen)tr.classList.add('chosen');node('th',pointTime(point.times[i],{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}),tr).scope='row';const r=readPoint(point,point.times[i]);for(const k of point.cols.slice(0,5))node('td',detailText(r[k],k),tr);}
   }
   function choose(day,keep){for(const d of buttons)d.button.setAttribute('aria-pressed',String(d===day));time.replaceChildren();for(const i of day.indices)node('option',pointTime(point.times[i],{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}),time).value=i;if(keep&&day.indices.includes(chosen)){time.value=chosen;}else{chosen=day.indices[0];time.value=chosen;}render();}
   for(const [day,indices] of groupDays(point)){const button=node('button',day,dates),d={button,indices};buttons.push(d);button.type='button';button.setAttribute('aria-pressed','false');button.addEventListener('click',()=>choose(d,true));}
   time.addEventListener('change',()=>{chosen=Number(time.value);render();});
   if(chosen>=0){const day=buttons.find(x=>x.indices.includes(chosen));choose(day,true);}else{time.disabled=true;for(const d of buttons)d.button.addEventListener('click',()=>{time.disabled=false;},{once:true});render();}
  })().catch(()=>{if(headline.isConnected)status.textContent='No se pudo comprobar la serie puntual. No se usarán datos de otra ubicación.';});
 });
}
for(const from of ['detail','forecast'])$(from).addEventListener('click',forecastPanel);
if(warningInspection){$('warnings').hidden=false;$('warnings').addEventListener('click',()=>{
 open(responsiveWarningTitle,p=>note(p,'Comprobando la fuente…'));
 (async()=>{const r=await fetch('/fuentes/avisos-cap-es',{cache:'no-store'});if(!r.ok)throw Error();const a=await r.json();if(a.source!=='AEMET vía EUMETNET MeteoAlarm'||!Array.isArray(a.warnings))throw Error();
  if(!pane.open||$('dialog-title').textContent!==responsiveWarningTitle)return;
  content.replaceChildren();note(content,(release?'AEMET vía EUMETNET MeteoAlarm · CC BY 4.0. Última emisión en la respuesta: ':'Vista local. AEMET vía EUMETNET MeteoAlarm · CC BY 4.0. Última emisión en la muestra: ')+fHour.format(new Date(a.latestSent))+' UTC.');
  if(!a.warnings.length){note(content,'Sin avisos publicados en esta respuesta. Consulta AEMET para confirmar.');return;}
  for(const w of a.warnings){const row=document.createElement('details'),title=document.createElement('summary');const sev=['','','Amarillo','Naranja','Rojo'][w.severity];title.textContent=sev+' · '+w.event+' · '+w.areas.map(x=>x.name).join(', ');row.append(title);
   note(row,(w.phase==='previsto'?'Previsto':'En vigor')+' · '+new Date(w.onset).toISOString().slice(0,16).replace('T',' ')+' a '+new Date(w.expires).toISOString().slice(0,16).replace('T',' ')+' UTC');
   if(w.description)note(row,w.description);if(w.instruction)note(row,w.instruction);content.append(row);
  }
 })().catch(()=>{if(!pane.open||$('dialog-title').textContent!==responsiveWarningTitle)return;content.replaceChildren();note(content,'No se pueden comprobar los avisos ahora. No significa que no haya avisos.');});
 });}
$('model').addEventListener('click',()=>{if(state.mode==='satworld'){open('Fuente del satélite',p=>note(p,'NASA EOSDIS GIBS · NOAA-20 VIIRS. '+$('caption').textContent));return;}const sea=state.mode==='1';open('Modelo del mapa',p=>{for(const [label,value] of (sea?[['ECMWF WAM','WAM'],['NOAA GFS Wave','GFS Wave']]:[['ECMWF IFS','IFS'],['NOAA GFS','GFS'],['DWD ICON','ICON']]))entry(p,label,()=>{state[sea?'sea':'air']=value;showLayer(state.mode);});});});
for(const [id,d] of [['zoomin',true],['zoomout',false]])$(id).addEventListener('click',()=>send({type:'zoom',in:d}));
$('relief').addEventListener('click',()=>{state.relief=!state.relief;$('relief').setAttribute('aria-pressed',String(state.relief));send({type:'relief',on:state.relief});});
$('expand').addEventListener('click',()=>{const on=document.querySelector('main').classList.toggle('focus');$('expand').setAttribute('aria-label',on?'Mostrar hora y detalles':'Ampliar vista del mapa');});
$('hour').addEventListener('input',()=>{stop();hourUpdate();});$('play').addEventListener('click',()=>{if(timer){stop();return;}text('play','Ⅱ');timer=setInterval(()=>{$('hour').value=(Number($('hour').value)+1)%(Number($('hour').max)+1);hourUpdate();},hourPack?1100:650);});makeDays();hourUpdate();
