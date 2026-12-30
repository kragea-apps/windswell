#!/usr/bin/env node
/**
 * Genera /ifs-canarias-punto.json: la malla regional de Canarias (0,25°) que usa la web.
 * Pensado para ejecutarse solo con Node 18 o superior (fetch y AbortSignal incluidos),
 * por ejemplo desde un cron de GitHub Actions. Sin dependencias ni servicios externos.
 *
 * Uso:  node canary-pack.mjs [ruta_de_salida]
 *       por defecto escribe ./ifs-canarias-punto.json
 *
 * Coste Open-Meteo: una petición, 299 unidades (X-RateLimit-Cost lo confirma en cada
 * ejecución). Límite gratuito: 600/minuto, 5.000/hora, 10.000/día por IP.
 */
import {writeFileSync} from 'node:fs';

const AREA={north:30,west:-18.5,south:27,east:-13,step:.25,rows:13,cols:23};
const COLUMNS=['wind','gust','bearing','temperatureUncorrected','pressure','cloud','precipitation'];
const HOURLY='wind_speed_10m,wind_gusts_10m,wind_direction_10m,temperature_2m,surface_pressure,cloud_cover,precipitation';
const HOURS=96, HOUR=3600, OUT=process.argv[2]||'ifs-canarias-punto.json';

const num=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi;
function validRow(r){
 return Array.isArray(r)&&r.length===7&&num(r[0],0,420)&&num(r[1],0,500)&&
  (r[2]===null||(Number.isInteger(r[2])&&num(r[2],0,359)))&&num(r[3],-90,80)&&
  num(r[4],750,1150)&&num(r[5],0,100)&&(r[6]===null||num(r[6],0,500));
}
function check(pack,deep){
 if(pack.format!=='windswell-point-grid-ifs-1')throw Error('formato');
 if(pack.model!=='ecmwf_ifs025')throw Error('modelo');
 if(pack.source!=='Open-Meteo AWS Open Data distribution')throw Error('fuente');
 if(pack.licence!=='CC BY 4.0')throw Error('licencia');
 if(!pack.area||Object.keys(AREA).some(k=>pack.area[k]!==AREA[k]))throw Error('área');
 if(pack.columns.join(',')!==COLUMNS.join(','))throw Error('columnas');
 if(pack.n!==HOURS)throw Error('n');
 if(!Number.isSafeInteger(pack.start)||pack.start%HOUR)throw Error('start');
 if(!Number.isSafeInteger(pack.run)||pack.run>pack.start||pack.start-pack.run>48*HOUR)throw Error('run');
 if(!Array.isArray(pack.points)||pack.points.length!==AREA.rows*AREA.cols)throw Error('puntos');
 if(deep&&pack.points.some(p=>!Array.isArray(p)||p.length!==HOURS||p.some(r=>!validRow(r))))throw Error('filas');
 return pack;
}

const lat=[],lon=[];
for(let y=0;y<AREA.rows;y++)for(let x=0;x<AREA.cols;x++){lat.push((AREA.south+y*AREA.step).toFixed(2));lon.push((AREA.west+x*AREA.step).toFixed(2));}

// 5 días: desde la hora actual solo quedan 81 horas del día en curso, así que 4 no bastan
// para tener 96 horas por delante.
const url=new URL('https://api.open-meteo.com/v1/forecast');
url.search=new URLSearchParams({latitude:lat.join(','),longitude:lon.join(','),hourly:HOURLY,models:'ecmwf_ifs025',forecast_days:'5',timeformat:'unixtime',cell_selection:'nearest'});

const response=await fetch(url,{signal:AbortSignal.timeout(60000)});
const cost=response.headers.get('x-ratelimit-cost'),limit=response.headers.get('x-ratelimit-limit');
console.log('Open-Meteo',response.status,'coste',cost,'límite',limit);
if(!response.ok){console.error((await response.text()).slice(0,400));process.exit(1);}

const raw=await response.json();
const list=Array.isArray(raw)?raw:[raw];
if(list.length!==AREA.rows*AREA.cols)throw Error('ubicaciones '+list.length);
const times=list[0].hourly.time;
const nowHour=Math.floor(Date.now()/3600000)*HOUR;
const i0=times.findIndex(t=>t>=nowHour);
if(i0<0||i0+HOURS>times.length)throw Error('horas insuficientes desde la hora actual');

const points=list.map(p=>{
 const h=p.hourly,rows=[];
 for(let i=i0;i<i0+HOURS;i++){
  const dir=h.wind_direction_10m[i];
  rows.push([h.wind_speed_10m[i],h.wind_gusts_10m[i],Number.isFinite(dir)?Math.round(dir)%360:null,
   h.temperature_2m[i],h.surface_pressure[i],h.cloud_cover[i],
   Number.isFinite(h.precipitation[i])?Math.max(0,h.precipitation[i]):null]);
 }
 return rows;
});

// start = hora actual (si empezara a las 00:00, la web lo rechaza a las 13 horas).
// run = primera hora del día, que es la convención del paquete mundial con el que se cruza.
const pack={format:'windswell-point-grid-ifs-1',model:'ecmwf_ifs025',source:'Open-Meteo AWS Open Data distribution',
 licence:'CC BY 4.0',area:AREA,columns:COLUMNS,n:HOURS,start:times[i0],run:times[0],points};

check(pack,true);
writeFileSync(OUT,JSON.stringify(pack));
console.log('escrito',OUT,'puntos',points.length,'horas',HOURS,'inicio',new Date(pack.start*1000).toISOString(),'corrida',new Date(pack.run*1000).toISOString());
