import {pixels,vectors,layerFields,isScalarMotion,meshVorticity,gridSample,band} from '/stable_weather.mjs';
const regular=(x,nullable=false,grid=null)=>{const size=grid&&Array.isArray(grid.lat)?grid.lat.length*grid.lon.length:108;return Array.isArray(x)&&x.length===size&&x.every(n=>Number.isFinite(n)||(nullable&&n===null));};
const masks=new Map();
async function oceanMask(i){if(!masks.has(i))masks.set(i,fetch('/masks/'+i+'.png').then(r=>{if(!r.ok)throw Error('coast mask');return r.blob();}).then(createImageBitmap));return await masks.get(i);}
function oceanVector(frame,w,e,pixels,width,height){
 const angle=frame.direction.map((d,i)=>d===null||frame.waves[i]===null||frame.waves[i]<.12?null:d*Math.PI/180),east=angle.map((r,i)=>r===null?null:-Math.sin(r)*frame.waves[i]),north=angle.map((r,i)=>r===null?null:-Math.cos(r)*frame.waves[i]);
 const trail=vectors({east,north,grid:frame.grid},w,e,true);if(!trail)return null;
 const n=256,out=new Uint8Array(trail.length+n*n/8);out.set(trail);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){
  const x0=Math.max(0,Math.floor(x*width/n)-1),x1=Math.min(width-1,Math.ceil((x+1)*width/n)),y0=Math.max(0,Math.floor(y*height/n)-1),y1=Math.min(height-1,Math.ceil((y+1)*height/n));let good=true;
  outer:for(let j=y0;j<=y1;j++)for(let i=x0;i<=x1;i++)if(pixels[(j*width+i)*4+3]<250){good=false;break outer;}
  if(good){const bit=y*n+x;out[trail.length+(bit>>3)]|=1<<(bit&7);}
 }return out;
}
self.onmessage=async e=>{
 const {g,mode,frame,grid,regional}=e.data;if(frame&&grid){frame.grid=grid;if(mode==='vorticity'&&Array.isArray(grid.lat)&&!Array.isArray(frame.vorticity))frame.vorticity=meshVorticity(frame,grid);}
 try{
  const sea=mode==='waves',flow=mode==='wind'||mode==='gust';if(!Number.isSafeInteger(g)||!Object.values(layerFields).includes(mode)||!frame||!regular(frame[mode],true,grid)||(sea&&!regular(frame.direction,true,grid))||(flow&&(!regular(frame.east,true,grid)||!regular(frame.north,true,grid))))throw Error('invalid worker frame g='+g+' mode='+mode+' grid='+(grid?grid.lat.length+'x'+grid.lon.length:'none')+' len='+(frame&&frame[mode]?frame[mode].length:'?')+' east='+(frame&&frame.east?frame.east.length:'?')+' north='+(frame&&frame.north?frame.north.length:'?'));
  // Malla regional de Canarias: dentro de su caja el color se recalcula con el dato de
 // 0,25° mezclado con el mundial, con el mismo peso que usa la app. Autocontenido a
 // propósito: el worker no puede cargar canary-wind.mjs (falla al importar).
 const CANARY={north:30,west:-18.5,south:27,east:-13,step:.25,rows:13,cols:23};
 const CANARY_COL={wind:0,gust:1,pressure:4,cloud:5,precipitation:6};
 const LIM=85.0511287798;
 const unmerc=v=>180/Math.PI*(2*Math.atan(Math.exp(v*Math.PI/180))-Math.PI/2);
 const mercLat=l=>180/Math.PI*Math.log(Math.tan(Math.PI/4+l*Math.PI/360));
 function canaryWeight(lat,lon){
  if(!(lat>=CANARY.south&&lat<=CANARY.north&&lon>=CANARY.west&&lon<=CANARY.east))return 0;
  const y=(2*lat-CANARY.north-CANARY.south)/(CANARY.north-CANARY.south),x=(2*lon-CANARY.east-CANARY.west)/(CANARY.east-CANARY.west);
  const r=Math.cbrt(Math.abs(y)**3+Math.abs(x)**3),t=Math.max(0,Math.min(1,(1-r)/.29));
  return t*t*t*(10+t*(-15+6*t));
 }
 function fineValue(local,field,lat,lon){
  const col=CANARY_COL[field];if(col===undefined||!local||local.field!==field)return null;
  const y=(lat-CANARY.south)/CANARY.step,x=(lon-CANARY.west)/CANARY.step;
  if(y<0||x<0||y>CANARY.rows-1||x>CANARY.cols-1)return null;
  const y0=Math.floor(y),x0=Math.floor(x),y1=Math.min(y0+1,CANARY.rows-1),x1=Math.min(x0+1,CANARY.cols-1),fy=y-y0,fx=x-x0;
  const at=(yy,xx)=>{const row=local.data[yy*CANARY.cols+xx];return row&&Number.isFinite(row[0])?row[0]:null;};
  const a=at(y0,x0),b=at(y0,x1),c=at(y1,x0),d=at(y1,x1);
  const top=a===null||b===null?null:a+(b-a)*fx,bot=c===null||d===null?null:c+(d-c)*fx;
  return top===null||bot===null?null:top+(bot-top)*fy;
 }
 function paintRegional(d,w,e,world,local,field){
  if(!local||local.field!==field)return;
  const n=mercLat(LIM),span=e-w;
  const x0=Math.max(0,Math.floor((CANARY.west-w)/span*d.width)),x1=Math.min(d.width,Math.ceil((CANARY.east-w)/span*d.width));
  const y0=Math.max(0,Math.floor((n-mercLat(CANARY.north))/(2*n)*d.height)),y1=Math.min(d.height,Math.ceil((n-mercLat(CANARY.south))/(2*n)*d.height));
  for(let y=y0;y<y1;y++){const lat=unmerc(n-2*n*(y+.5)/d.height);
   for(let x=x0;x<x1;x++){const lon=w+span*(x+.5)/d.width,weight=canaryWeight(lat,lon);
    if(weight<=0)continue;
    const fine=fineValue(local,field,lat,lon),coarse=gridSample(world[field],lat,lon,false,false,world.grid);
    const value=weight>=1?fine:!Number.isFinite(coarse)||!Number.isFinite(fine)?null:coarse*(1-weight)+fine*weight;
    const color=band(field,value),i=4*(y*d.width+x);
    if(color===null||color===0){d.rgba[i]=0;d.rgba[i+1]=0;d.rgba[i+2]=0;d.rgba[i+3]=0;continue;}
    d.rgba[i]=color>>16;d.rgba[i+1]=(color>>8)&255;d.rgba[i+2]=color&255;d.rgba[i+3]=255;}}
 }
 const parts=await Promise.all([[0,-180,0],[1,0,180]].map(async([i,w,a])=>{
   const d=pixels(frame,mode,w,a);if(regional)paintRegional(d,w,a,frame,regional,mode);
   const canvas=new OffscreenCanvas(d.width,d.height),ctx=canvas.getContext('2d',{willReadFrequently:sea});ctx.putImageData(new ImageData(d.rgba,d.width,d.height),0,0);
   let v=null;if(sea){const mask=await oceanMask(i);if(mask.width!==d.width||mask.height!==d.height)throw Error('coast geometry');ctx.globalCompositeOperation='destination-in';ctx.drawImage(mask,0,0);v=oceanVector(frame,w,a,ctx.getImageData(0,0,d.width,d.height).data,d.width,d.height);}else if(flow)v=vectors(frame,w,a);else if(isScalarMotion(mode))v=vectors({east:frame[mode],north:new Array(108).fill(0)},w,a);
   const png=await canvas.convertToBlob({type:'image/png'});const vec=v?new Blob([v],{type:'application/octet-stream'}):null;
   return {i,w,e:a,n:85.05,s:-85.05,wind:!!vec,coast:false,png,vec};
  }));self.postMessage({g,parts,regionalUsed:!!(regional&&CANARY_COL[mode]!==undefined)});
 }catch(e){self.postMessage({g,error:true,message:String((e&&e.message)||e)});}
};
