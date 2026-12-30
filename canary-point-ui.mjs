import {inCanaryGrid,canaryLookup,getCanaryPack} from './canary-point.mjs';
const H=3600;
const FIELDS=[['Viento','km/h'],['Rachas','km/h'],['Viento de','°'],['Temperatura de la malla','°C'],['Presión al nivel del mar','hPa'],['Nubosidad','%'],['Lluvia horaria estimada','mm']];
const fmt=(opts)=>new Intl.DateTimeFormat('es-ES',{timeZone:'Atlantic/Canary',...opts});
const hm=fmt({hour:'2-digit',minute:'2-digit',hourCycle:'h23'}), date=fmt({weekday:'long',day:'numeric',month:'long'}), key=fmt({day:'2-digit',month:'2-digit',year:'numeric'}), chipDay=fmt({weekday:'long'}),chipDate=fmt({day:'numeric',month:'short'});
function el(tag,text,parent,css){const n=document.createElement(tag);if(text!==null)n.textContent=text;if(css)n.className=css;if(parent)parent.append(n);return n;}
function btn(text,parent,fn){const n=el('button',text,parent);n.type='button';n.addEventListener('click',fn);return n;}
const value=(r,i)=>r[i]===null?'Sin dato':new Intl.NumberFormat('es-ES',{maximumFractionDigits:i===6?2:[2,5].includes(i)?0:1}).format(r[i])+' '+FIELDS[i][1];
export async function getForecast(pos,live=null,fetcher=fetch,clock=Date.now){
 if(!inCanaryGrid(pos.a,pos.b))return null;
 if(live){const l=await live(pos);if(l)return l;}
 return canaryLookup(await getCanaryPack(fetcher,clock),pos.a,pos.b);
}
export async function showCanaryPoint(section,pos,selected,activeField,live=null,detail=null){
 const status=el('p','Consultando la serie IFS de la zona de Canarias…',section,'point-status');status.setAttribute('role','status');
 let data;try{data=await getForecast(pos,live);}catch{if(section.isConnected)status.textContent='La serie IFS para este punto no está disponible ahora. El mapa no sustituye este detalle.';return;}
 if(!section.isConnected)return;
 if(!data){status.textContent='El detalle IFS está disponible de momento en la zona de Canarias. La lectura del mapa fuera de esa zona sigue siendo una estimación de la malla mundial.';return;}
 status.textContent=live?'Open-Meteo · hora canaria · rejilla de la capa (5×5)':'ECMWF IFS · hora canaria · malla de 0,25°';
 const y=Math.abs(data.a).toFixed(2).replace('.',','),x=Math.abs(data.b).toFixed(2).replace('.',',');
 el('p',`Celda usada: ${y}° N, ${x}° O. Puede diferir del mapa si indica transición o malla mundial. Temperatura sin ajuste por altitud.`,section,'point-stamp');
 const attribution=el('a','Datos: Open-Meteo en AWS · CC BY 4.0',section,'point-credit');attribution.href='https://registry.opendata.aws/open-meteo/';attribution.target='_blank';attribution.rel='noopener noreferrer';
 const tabs=el('nav',null,section,'point-tabs');tabs.setAttribute('aria-label','Vista de la previsión');
 const pick=el('div',null,section,'point-pick');const strip=el('div',null,pick,'dates point-dates');strip.setAttribute('aria-label','Días con previsión por punto');
 const label=el('label','Hora canaria',pick,'point-wheel');const hours=el('select',null,label);hours.setAttribute('aria-label','Hora de la previsión por punto');
 const info=el('p',null,section,'point-stamp');const body=el('div',null,section,'point-body');const caption=el('p',null,section,'point-stamp');
 const times=data.rows.map((_,i)=>new Date((data.start+i*H)*1000));const days=new Map();times.forEach((d,i)=>{const k=key.format(d);if(!days.has(k))days.set(k,[]);days.get(k).push(i);});
 const raw=(selected-data.start)/H, initial=Number.isSafeInteger(raw)&&raw>=0&&raw<times.length;let index=initial?raw:0, view='conditions';
 if(!initial)caption.textContent='La hora elegida en el mapa no está en esta serie; se muestra la primera disponible.';
 const conditions=btn('Condiciones',tabs,()=>{view='conditions';render();});const table=btn('Tabla por horas',tabs,()=>{view='hourly';render();});
 const controls=new Map();for(const [k,a] of days){const b=btn(null,strip,()=>{index=a.includes(index)?index:a[0];align();});el('span',chipDay.format(times[a[0]]),b);el('span',chipDate.format(times[a[0]]),b);controls.set(k,b);}
 function align(){const selectedDay=key.format(times[index]);for(const [k,b] of controls)b.setAttribute('aria-pressed',String(k===selectedDay));hours.replaceChildren();for(const i of days.get(selectedDay)){const ch=el('option',hm.format(times[i]),hours);ch.value=String(i);}hours.value=String(index);render();}
 function render(){const at=times[index],native=at.getTime()/1000%(3*H)===0;info.textContent=date.format(at)+' · '+hm.format(at)+' · '+(native?'hora del modelo':'hora interpolada');conditions.setAttribute('aria-pressed',String(view==='conditions'));table.setAttribute('aria-pressed',String(view==='hourly'));body.replaceChildren();
  if(view==='conditions'){const pairs=el('dl',null,body,'point-metrics');for(const i of activeField==='precipitation'?[6,0,1,2,3,4,5]:[0,1,2,3,4,5,6]){const item=el('div',null,pairs);el('dt',FIELDS[i][0],item);el('dd',value(data.rows[index],i),item);}
  const extra=detail?detail(index):null;
  if(Array.isArray(extra)&&extra.length){el('h3','Condiciones de la capa',body,'point-subhead');const more=el('dl',null,body,'point-metrics point-metrics-more');for(const r of extra){const item=el('div',null,more);el('dt',r.label,item);el('dd',r.value,item);}}
  return;}
  el('p','Desliza la tabla para ver todas las columnas.',body,'point-table-hint');const scroller=el('div',null,body,'point-table-scroll');scroller.tabIndex=0;scroller.setAttribute('aria-label','Tabla de previsión con desplazamiento horizontal');const t=el('table',null,scroller,'point-table'), head=el('tr',null,el('thead',null,t));const indices=[0,1,3,5,6];for(const name of ['Hora',...indices.map(i=>FIELDS[i][0])])el('th',name,head).scope='col';
  const rows=el('tbody',null,t);for(const i of days.get(key.format(at))){const row=el('tr',null,rows,i===index?'chosen':null);el('th',hm.format(times[i]),row).scope='row';for(const v of indices)el('td',value(data.rows[i],v),row);}
 }
 hours.addEventListener('change',()=>{index=Number(hours.value);render();});align();
}
