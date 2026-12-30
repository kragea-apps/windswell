const HOUR=3600;
export const PATH='/ifs-canarias-punto.json';
const FIELDS=['wind','gust','bearing','temperatureUncorrected','pressure','cloud','precipitation'];
const number=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi;
export const canaryArea=Object.freeze({north:30,west:-18.5,south:27,east:-13,step:.25,rows:13,cols:23});
export function checkPointPack(d,deep=false){
 if(!d||d.format!=='windswell-point-grid-ifs-1'||d.model!=='ecmwf_ifs025'||d.source!=='Open-Meteo AWS Open Data distribution'||d.licence!=='CC BY 4.0'||!d.area||Object.keys(canaryArea).some(k=>d.area[k]!==canaryArea[k])||d.columns?.join(',')!==FIELDS.join(',')||d.n!==96||!Number.isSafeInteger(d.start)||d.start%HOUR||!Number.isSafeInteger(d.run)||d.run>d.start||d.start-d.run>48*HOUR||!Array.isArray(d.points)||d.points.length!==canaryArea.rows*canaryArea.cols)throw Error('invalid Canary point packet');
 if(deep&&d.points.some(p=>!Array.isArray(p)||p.length!==96||p.some(r=>!validRow(r))))throw Error('invalid Canary point rows');return d;
}
export function validRow(r){return Array.isArray(r)&&r.length===7&&number(r[0],0,420)&&number(r[1],0,500)&&(r[2]===null||Number.isInteger(r[2])&&number(r[2],0,359))&&number(r[3],-90,80)&&number(r[4],750,1150)&&number(r[5],0,100)&&(r[6]===null||number(r[6],0,500));}
export function inCanaryGrid(a,b){return Number.isFinite(a)&&Number.isFinite(b)&&a>=canaryArea.south&&a<=canaryArea.north&&b>=canaryArea.west&&b<=canaryArea.east;}
export function canaryLookup(d,a,b){
 if(!inCanaryGrid(a,b))return null;
 checkPointPack(d);const y=Math.round((a-canaryArea.south)/canaryArea.step),x=Math.round((b-canaryArea.west)/canaryArea.step),rows=d.points[y*canaryArea.cols+x];if(!Array.isArray(rows)||rows.length!==96||!rows.every(validRow))throw Error('invalid selected IFS data');
 return {a:canaryArea.south+y*canaryArea.step,b:canaryArea.west+x*canaryArea.step,run:d.run,start:d.start,rows};
}

let cachedCanary=null;
// Shared by the map and the detail sheet. The chosen coordinates are kept here in the browser.
export async function getCanaryPack(fetcher=fetch,clock=Date.now){
 const now=clock();if(!cachedCanary||now-cachedCanary.at>300000){const entry={at:now,promise:null};cachedCanary=entry;entry.promise=(async()=>{const response=await fetcher(PATH,{signal:AbortSignal.timeout(8500)});if(!response.ok)throw Error('forecast missing');return checkPointPack(await response.json());})().catch(e=>{if(cachedCanary===entry)cachedCanary=null;throw e;});}
 const pack=await cachedCanary.promise,seconds=Math.floor(clock()/1000);if(pack.start>seconds||seconds-pack.start>13*HOUR){cachedCanary=null;throw Error('forecast stale');}return pack;
}
