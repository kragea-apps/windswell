/** Windswell 4.1.2 world map sample grid and paletted renderer, Wind + Gusts. */
const LIMIT=85.05,LAT=Object.freeze([-LIMIT,-65,-45,-22,0,22,45,65,LIMIT]), N=12, W=48,H=36;
const MODELS=new Set(['ecmwf_ifs025','gfs_global','dwd_icon_global_native']);
const getFields='wind_speed_10m,wind_direction_10m,wind_gusts_10m';
const longitude=i=>-180+30*i;
function mod(x,m=360){return ((x%m)+m)%m;}
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
const edges=Object.freeze({dew:[-10,0,5,10,15,20,25],temperature:[-15,0,10,20,25,32,45],apparent:[-15,0,10,20,25,32,45],humidity:[0,20,40,60,80,100],radiation:[0,50,150,300,500,700,900],cloudLow:[0,25,50,75,100],cloud:[0,25,50,75,100],pressure:[980,995,1010,1025,1040],precipitation:[0,.07,.2,1,4,10],snowfall:[0,.07,.2,1,4,10],cape:[0,.07,250,750,1500,2500],vorticity:[-12,-6,0,6,12],waves:[0,.5,1,2,3,5,8],wind:[0,10,20,21,25,35,50,70,100],gust:[0,20,35,50,65,90,120]});
const colors=Object.freeze({dew:[0x8c5a2b,0xc98b4b,0xe8c07a,0xf2e6b8,0xa8d8a0,0x5fb0a8,0x2f6f9e],humidity:[0xf6f0d8,0xdcecc0,0xa8d8a0,0x5fb0a8,0x2f7f9e,0x1d3f6e],radiation:[0x1b2340,0x2c4a6e,0x3f7f9e,0x6fbf9a,0xd9d66a,0xf2a23c,0xe35b2f],cloudLow:[0x2b3446,0x4c5c72,0x77899b,0xa8b7c2,0xdde5e8],cloud:[0xf8faf5,0xcedcd7,0x8da9bd,0x52689a,0x273467],pressure:[0x892748,0xde8e81,0xf8f0c9,0x6bc4ba,0x3156a5],precipitation:[0,0xf1f9f4,0xaef3c4,0x159bba,0x3f4cb9,0x6b145c],snowfall:[0,0xf4fcff,0x92e7fa,0x4897db,0x5348b1,0x34146e],cape:[0,0xfff3c9,0xffcf5f,0xed8b33,0xbd4a2f,0x6a1d59],vorticity:[0x3845a6,0x78b5df,0xf8faf1,0xeeaa5f,0xa32e36],waves:[0xfff4d6,0xffdc89,0xffa44e,0xdc6827,0xad3b29,0x7d1743,0x40103a],apparent:[0x2b2f7a,0x2f6f9e,0x5fb0a8,0xe8e29a,0xf0a44e,0xd8532f,0x7b1538],temperature:[0x382881,0x1b65b3,0x49cae6,0xf5ec94,0xf4aa3a,0xdc472d,0x7b1538],wind:[0x393c86,0x276dac,0x30afd8,0x31c8c6,0x2bdfb0,0xcbe664,0xffbc49,0xeb5962,0x912781],gust:[0xf5eeee,0xffd89e,0xf3a45b,0xdf6c50,0xa83969,0x752685,0x371139]});
export function legendFor(name){if(!Object.hasOwn(edges,name))return [];return edges[name].map((min,i)=>({min,max:edges[name][i+1]??null,color:colors[name][i]===0?'transparent':'#'+colors[name][i].toString(16).padStart(6,'0')}));}
export function band(name,v){if(!Number.isFinite(v)||!Object.hasOwn(edges,name))return null;let i=0;for(let j=1;j<edges[name].length&&v>=edges[name][j];j++)i=j;return colors[name][i];}
export function worldWindRequest(model){if(!MODELS.has(model))throw Error('unsupported stable model');const a=[],o=[];for(const y of LAT)for(let x=0;x<N;x++){a.push(y.toFixed(4));o.push(longitude(x).toFixed(4));}const u=new URL('https://api.open-meteo.com/v1/forecast');u.search=new URLSearchParams({latitude:a.join(','),longitude:o.join(','),hourly:getFields,models:model,forecast_days:'4',timeformat:'unixtime',cell_selection:'nearest'});return u;}
function checkGrid(rows){if(!Array.isArray(rows)||rows.length!==LAT.length*N)throw Error('incomplete grid');
 for(let j=0;j<rows.length;j++){const r=rows[j],t=r?.hourly?.time;if(!Number.isFinite(r?.latitude)||!Number.isFinite(r.longitude)||Math.abs(r.latitude-LAT[Math.floor(j/N)])>2||Math.abs(mod(r.longitude-longitude(j%N)+180)-180)>2)throw Error('grid order/location');
  if(!Array.isArray(t)||t.length<1||t.length>120||t.some((v,i)=>!Number.isSafeInteger(v)||v%3600!==0||(i>0&&v!==t[i-1]+3600)))throw Error('unverified valid times');
  for(const k of getFields.split(',')){const unit=r?.hourly_units?.[k];if(k.includes('direction')?unit!=='°':unit!=='km/h')throw Error('unexpected units');if(!Array.isArray(r.hourly[k])||r.hourly[k].length!==t.length)throw Error('incomplete variable');}
 }}
export function makeFrame(rows,{model,valid,retrieved}){if(!MODELS.has(model)||!Number.isSafeInteger(valid)||valid%3600!==0||!Number.isSafeInteger(retrieved))throw Error('invalid requested frame');checkGrid(rows);const wind=[],gust=[],east=[],north=[];
 for(const r of rows){const h=r.hourly,j=h.time.indexOf(valid);if(j<0)throw Error('exact valid hour missing');const ws=h.wind_speed_10m[j],d=h.wind_direction_10m[j],gs=h.wind_gusts_10m[j];
  const speed=Number.isFinite(ws)&&ws>=0&&ws<=750?ws:null, direction=Number.isFinite(d)&&d>=0&&d<=360?d*Math.PI/180:null;
  wind.push(speed);gust.push(Number.isFinite(gs)&&gs>=0&&gs<=750?gs:null);east.push(speed!==null&&direction!==null?-speed/3.6*Math.sin(direction):null);north.push(speed!==null&&direction!==null?-speed/3.6*Math.cos(direction):null);
 }if(wind.every(v=>v===null))throw Error('no wind data');return {format:'ws-stable-world-v1',provider:'Open-Meteo Forecast API',model,run:null,valid,retrieved,wind,gust,east,north};}
/** Muestreo bilineal de una rejilla local regular (p. ej. 5x5 de Open-Meteo). Fuera de la malla: null. */
export function localSample(c,g,lat,lon,sea=false,alphaOnly=false){
 if(!g||!Array.isArray(g.lat)||!Array.isArray(g.lon)||!Number.isFinite(lat)||!Number.isFinite(lon))return null;
 const n=g.lat.length,m=g.lon.length;if(c.length!==n*m||n<2||m<2)return null;
 const eps=1e-9;if(lat<g.lat[0]-eps||lat>g.lat[n-1]+eps)return null;lat=Math.min(g.lat[n-1],Math.max(g.lat[0],lat));
 let lo=lon;const l0=g.lon[0],l1=g.lon[m-1];
 if(lo<l0-eps||lo>l1+eps){const w=((lo+540)%360)-180;if(w>=l0&&w<=l1)lo=w;else return null;}
 lo=Math.min(l1,Math.max(l0,lo));
 const stepA=(g.lat[n-1]-g.lat[0])/(n-1),stepB=(g.lon[m-1]-g.lon[0])/(m-1);
 const fa=Math.min(n-1-1e-9,Math.max(0,(lat-g.lat[0])/stepA)),fb=Math.min(m-1-1e-9,Math.max(0,(lo-g.lon[0])/stepB));
 const ja=Math.floor(fa),jb=Math.floor(fb),va=fa-ja,vb=fb-jb;
 let sum=0,support=0;
 for(let y=0;y<2;y++)for(let x=0;x<2;x++){
  const w=(x?vb:1-vb)*(y?va:1-va);if(w<=1e-7)continue;
  const value=c[(ja+y)*m+(jb+x)];if(!Number.isFinite(value)){if(!sea)return null;continue;}
  sum+=w*value;support+=w;
 }
 return support<=0?null:sum/support;
}
export function gridSample(c,lat,lon,sea=false,alphaOnly=false,grid=null){
 if(grid)return localSample(c,grid,lat,lon,sea,alphaOnly);if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>LIMIT+1e-6)return null;lat=clamp(lat,-LIMIT,LIMIT);const x=mod(lon+180)/30,i=Math.floor(x),u=x-i;let j=1;while(j<LAT.length-1&&lat>LAT[j])j++;const v=(lat-LAT[j-1])/(LAT[j]-LAT[j-1]);
 let sum=0,support=0,seen=0;for(let y=0;y<2;y++)for(let n=0;n<2;n++){const weight=(n?u:1-u)*(y?v:1-v);if(weight<=1e-7)continue;const value=c[(j-1+y)*N+mod(i+n,N)];if(!Number.isFinite(value)){if(!sea)return null;continue;}sum+=weight*value;support+=weight;seen++;}if(!sea)return sum;if(alphaOnly){const q=clamp((support-.46)/.20,0,1);return q*q*(3-2*q);}return support>=.72||seen>=2&&support>=.39?sum/support:null;}
export const merc=a=>180/Math.PI*Math.log(Math.tan(Math.PI/4+a*Math.PI/360));
export const layerFields={0:'wind',1:'waves',2:'temperature',12:'apparent',3:'precipitation',4:'cloud',5:'snowfall',6:'cape',7:'pressure',8:'vorticity',9:'gust',10:'dew',11:'humidity',13:'radiation',14:'cloudLow'};
export const isScalarMotion=name=>['precipitation','cloud','snowfall','vorticity'].includes(name);
const distance=(a,b,c,d)=>{const rad=Math.PI/180,x=Math.sin((c-a)*rad/2)**2+Math.cos(a*rad)*Math.cos(c*rad)*Math.sin((d-b)*rad/2)**2;return 12742000*Math.asin(Math.sqrt(clamp(x,0,1)));};
export function vorticity(frame){return frame.east.map((_,j)=>{const r=Math.floor(j/N),i=j%N,lo=Math.max(0,r-1),hi=Math.min(LAT.length-1,r+1),a=LAT[r],b=longitude(i),x=distance(a,b-30,a,b+30),y=distance(LAT[lo],b,LAT[hi],b);const f=[frame.north[r*N+mod(i+1,N)],frame.north[r*N+mod(i-1,N)],frame.east[hi*N+i],frame.east[lo*N+i]];return x>0&&y>0&&f.every(Number.isFinite)?100000*((f[0]-f[1])/x-(f[2]-f[3])/y):null;});}
const unmerc=x=>180/Math.PI*(2*Math.atan(Math.exp(x*Math.PI/180))-Math.PI/2);
/** Giro del viento (vorticidad relativa) sobre una malla regular local, misma escala que la app (100000). */
export function meshVorticity(frame,grid){
 const n=grid.lat.length,m=grid.lon.length,out=[];
 for(let r=0;r<n;r++)for(let i=0;i<m;i++){
  const lo=Math.max(0,r-1),hi=Math.min(n-1,r+1),wa=Math.max(0,i-1),ea=Math.min(m-1,i+1);
  const a=grid.lat[r],b=grid.lon[i];
  const x=distance(a,grid.lon[wa],a,grid.lon[ea]),y=distance(grid.lat[lo],b,grid.lat[hi],b);
  const f=[frame.north[r*m+ea],frame.north[r*m+wa],frame.east[hi*m+i],frame.east[lo*m+i]];
  out.push(x>0&&y>0&&f.every(Number.isFinite)?100000*((f[0]-f[1])/x-(f[2]-f[3])/y):null);
 }
 return out;
}
export function vectors(frame,west,east,sea=false){const bytes=new Uint8Array(W*H*4),v=new DataView(bytes.buffer),n=merc(LIMIT);let any=false;
 // Con malla local, el campo de flechas cubre la malla, no media esfera.
 const g=frame.grid&&Array.isArray(frame.grid.lat)&&frame.grid.lat.length>1?frame.grid:null;
 const top=g?Math.max(...g.lat):LIMIT,bot=g?Math.min(...g.lat):-LIMIT;
 if(g){west=Math.min(...g.lon);east=Math.max(...g.lon);}
 for(let j=0;j<H;j++){const y=g?top-(top-bot)*j/(H-1):unmerc(n-2*n*j/(H-1));for(let i=0;i<W;i++){const x=west+(east-west)*i/(W-1),u=gridSample(frame.east,y,x,sea,false,frame.grid),q=gridSample(frame.north,y,x,sea,false,frame.grid),k=4*(j*W+i);any||=u!==null&&q!==null;v.setInt16(k,u===null||q===null?-32768:Math.round(10*clamp(u,-200,200)),true);v.setInt16(k+2,u===null||q===null?-32768:Math.round(10*clamp(q,-200,200)),true);}}
 return any?bytes:null;}
export function pixels(frame,name,west,east){if(!Object.hasOwn(edges,name)||!Number.isFinite(west)||!Number.isFinite(east)||west< -180||east>180||east<=west||east-west>180)throw Error('invalid quad');const sea=name==='waves',n=merc(LIMIT),density=(sea?824:768)/180,width=Math.max(2,Math.ceil((east-west)*density)),height=Math.ceil(n*2*density);const rgba=new Uint8ClampedArray(width*height*4);
 for(let j=0;j<height;j++){const y=unmerc(n-2*n*(j+.5)/height);for(let i=0;i<width;i++){const x=west+(east-west)*(i+.5)/width,k=4*(j*width+i),v=gridSample(frame[name],y,x,sea,false,frame.grid),color=band(name,v);if(color!==null&&color!==0){rgba[k]=color>>16;rgba[k+1]=(color>>8)&255;rgba[k+2]=color&255;rgba[k+3]=sea?Math.round(255*gridSample(frame[name],y,x,true,true,frame.grid)):255;}}}return {width,height,rgba};}
