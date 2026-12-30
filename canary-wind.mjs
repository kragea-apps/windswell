/** Shared numeric map sampler and palette source for a bounded regional extract of global IFS. */
import {canaryArea as box,checkPointPack,validRow,inCanaryGrid} from './canary-point.mjs';
import {gridSample,band,merc} from './stable_weather.mjs';
const W=48,H=36,columns=Object.freeze({wind:0,gust:1,pressure:4,cloud:5,precipitation:6});
export const isCanaryField=field=>Object.hasOwn(columns,field);
export const displayDigits=field=>field==='cloud'?0:field==='precipitation'?2:isCanaryField(field)?1:null;
export function measured(field,v){const digits=displayDigits(field);return v===null||digits===null?v:field==='precipitation'?Math.round((v+Number.EPSILON*Math.max(1,v))*100)/100:Math.round(v*(10**digits))/(10**digits);}
function clamp(v){return Math.max(0,Math.min(1,v));}
const unmerc=x=>180/Math.PI*(2*Math.atan(Math.exp(x*Math.PI/180))-Math.PI/2);
export function canaryWeight(lat,lon){
 if(!inCanaryGrid(lat,lon))return 0;
 const y=(2*lat-box.north-box.south)/(box.north-box.south),x=(2*lon-box.east-box.west)/(box.east-box.west);
 // A rounded skirt avoids projecting the rectangular download footprint onto the weather.
 // It is fixed on the Earth and weights numbers before applying an unchanged hard palette.
 const r=Math.cbrt(Math.abs(y)**3+Math.abs(x)**3),t=clamp((1-r)/.29);
 return t*t*t*(10+t*(-15+6*t));
}
export function viewMayNeedCanary(point,camera){
 if(inCanaryGrid(point?.a,point?.b))return true;
 if(!camera||![camera.w,camera.e,camera.south,camera.north].every(Number.isFinite)||camera.south>=box.north||camera.north<=box.south)return false;
 return [-360,0,360].some(k=>camera.w<box.east+k&&camera.e>box.west+k);
}
export function canaryLayerFrame(pack,worldModel,worldRun,valid,field){
 if(!isCanaryField(field)||!pack||worldModel!=='ecmwf_ifs025'||pack.run!==worldRun)return null;
 try{checkPointPack(pack);const j=(valid-pack.start)/3600;if(!Number.isSafeInteger(j)||j<0||j>=pack.n)return null;
 const data=pack.points.map(row=>row[j]);if(data.length!==box.rows*box.cols||!data.every(validRow))return null;
 return {valid,run:pack.run,field,data:data.map(row=>{const angle=row[2]===null?null:row[2]*Math.PI/180;return [row[columns[field]],angle===null?0:-Math.sin(angle)*row[0]/3.6,angle===null?0:-Math.cos(angle)*row[0]/3.6];})};}catch{return null;}
}
function cell(local,lat,lon){return local.data[Math.round((lat-box.south)/box.step)*box.cols+Math.round((lon-box.west)/box.step)];}
export function regionalSample(world,local,field,lat,lon,vector=false){
 if(local?.field!==field)local=null;
 const weight=local?canaryWeight(lat,lon):0, row=weight>0?cell(local,lat,lon):null;
 const v=weight<1?gridSample(world[field],lat,lon,false,false,world.grid):null;
 const mix=(fine,coarse)=>weight===0?coarse:weight===1?fine:!Number.isFinite(coarse)||!Number.isFinite(fine)?null:coarse*(1-weight)+fine*weight;
 const value=mix(row?.[0],v),source=weight===0?'world':weight===1?'canary':'transition';
 const result={value:measured(field,value),source};
 if(vector){result.east=mix(row?.[1],weight<1?gridSample(world.east,lat,lon):null);result.north=mix(row?.[2],weight<1?gridSample(world.north,lat,lon):null);}
 return result;
}
export function regionalBand(world,local,field,lat,lon){const {value,source}=regionalSample(world,local,field,lat,lon);return {value,source,color:band(field,value)};}
export function canaryPatch(world,local,field){
 if(!isCanaryField(field)||local?.field!==field||local.valid!==world.valid)return null;
 const w=box.west,e=box.east,n=box.north,s=box.south,hi=merc(n),lo=merc(s),width=792,height=Math.ceil(width*(hi-lo)/(e-w));
 const rgba=new Uint8ClampedArray(width*height*4);
 for(let y=0;y<height;y++){
  const lat=unmerc(hi-(hi-lo)*(y+.5)/height);
  for(let x=0;x<width;x++){
   const lon=w+(e-w)*(x+.5)/width,{color,source}=regionalBand(world,local,field,lat,lon);if(color===null||color===0||(field!=='precipitation'&&source==='world'))continue;
   const p=(y*width+x)*4;rgba[p]=(color>>16)&255;rgba[p+1]=(color>>8)&255;rgba[p+2]=color&255;rgba[p+3]=255;
  }
 }
 if(field==='pressure')return {w,e,n,s,width,height,rgba,vec:null};
 const vec=new Uint8Array(W*H*4),v=new DataView(vec.buffer);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const lon=w+(e-w)*x/(W-1),lat=unmerc(hi-(hi-lo)*y/(H-1)),scalar=field==='cloud'||field==='precipitation',a=regionalSample(world,local,field,lat,lon,!scalar),i=(y*W+x)*4;
  const east=scalar?a.value:a.east,north=scalar?0:a.north;
  v.setInt16(i,Number.isFinite(east)?Math.round(east*10):-32768,true);v.setInt16(i+2,Number.isFinite(north)?Math.round(north*10):-32768,true);
 }
 return {w,e,n,s,width,height,rgba,vec};
}

// Replace texels in the western hemisphere itself: neighboring ImageSources
// can expose a one-pixel gap when their geographic corners are quantized.
export function canaryRainRect(width,height,west,east,limit){
 const n=merc(limit),span=east-west;
 const x=Math.max(0,Math.floor((box.west-west)*width/span)),endX=Math.min(width,Math.ceil((box.east-west)*width/span));
 const y=Math.max(0,Math.floor((n-merc(box.north))*height/(2*n))),endY=Math.min(height,Math.ceil((n-merc(box.south))*height/(2*n)));
 return {x,y,w:endX-x,h:endY-y};
}
export function paintCanaryRain(world,local,rgba,width,height,west,east,limit,rect=null){
 const n=merc(limit),span=east-west,q=rect??canaryRainRect(width,height,west,east,limit);
 for(let y=q.y;y<q.y+q.h;y++){
  const lat=unmerc(n-2*n*(y+.5)/height);
  for(let x=q.x;x<q.x+q.w;x++){
   const lon=west+span*(x+.5)/width;
   const {color,source}=regionalBand(world,local,'precipitation',lat,lon);
   if(source==='world')continue;
   const i=rect?4*((y-q.y)*q.w+x-q.x):4*(y*width+x);
   if(color===null||color===0){rgba.fill(0,i,i+4);continue;}
   rgba[i]=color>>16;rgba[i+1]=(color>>8)&255;rgba[i+2]=color&255;rgba[i+3]=255;
  }
 }
}
