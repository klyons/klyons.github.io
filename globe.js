/* World geography, fetched once per page and shared by globes and detail maps. */
const Geo=(()=>{let w=null;
 return {world:()=>w||(w=fetch('https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json').then(r=>r.json())
  .then(t=>({topo:t,land:topojson.feature(t,t.objects.land)})))};})();

/* THE weather globe. Every page, /weather/ included, paints through here, so they cannot drift apart. */
const WeatherGlobe=(()=>{
 function sunPos(){const now=new Date(),start=Date.UTC(now.getUTCFullYear(),0,0),doy=(now-start)/864e5;
  const decl=-23.44*Math.cos(2*Math.PI*(doy+10)/365);
  const utcH=now.getUTCHours()+now.getUTCMinutes()/60+now.getUTCSeconds()/3600;
  return [180-utcH*15,decl];} // subsolar point: where the sun is overhead
 const SPHERE={type:'Sphere'},GRAT=d3.geoGraticule10();
 /* overlay: optional painter between the land and the graticule (weather radar). */
 function paint(ctx,path,size,land,overlay){
  ctx.clearRect(0,0,size,size);ctx.lineWidth=1;
  const g=ctx.createRadialGradient(size*.38,size*.35,10,size/2,size/2,size/2);
  g.addColorStop(0,'#2a5a7f');g.addColorStop(1,'#12314d');
  ctx.beginPath();path(SPHERE);ctx.fillStyle=g;ctx.fill();
  if(land){ctx.beginPath();path(land);ctx.fillStyle='#4d7fa8';ctx.fill();ctx.strokeStyle='rgba(255,255,255,.25)';ctx.stroke();}
  if(overlay)overlay();
  ctx.beginPath();path(GRAT);ctx.strokeStyle='rgba(255,255,255,.10)';ctx.stroke();
  // Night is the hemisphere centred on the ANTIPODE of the subsolar point.
  const sun=sunPos(),nightCentre=[sun[0]+180,-sun[1]];
  for(const [radius,alpha] of [[102,.16],[96,.30],[90,.55]]){ // twilight bands, then night
   ctx.beginPath();path(d3.geoCircle().center(nightCentre).radius(radius)());
   ctx.fillStyle=`rgba(2,4,16,${alpha})`;ctx.fill();}
  ctx.beginPath();path(SPHERE);ctx.strokeStyle='rgba(255,255,255,.35)';ctx.stroke();}
 /* Size a canvas for sharp rendering; drawing stays in CSS pixels. */
 function fit(c,ctx,size){const dpr=Math.min(2,devicePixelRatio||1);
  c.width=size*dpr;c.height=size*dpr;c.style.width=c.style.height=size+'px';ctx.setTransform(dpr,0,0,dpr,0,0);
  const proj=d3.geoOrthographic().scale(size/2-6).translate([size/2,size/2]).clipAngle(90);
  return {proj,path:d3.geoPath(proj,ctx)};}
 return {paint,fit,sunPos};})();

/* Shared hover card for a point. */
function pointHtml(p){let h='<b style="font-size:15px">'+(p.label||'')+'</b>';
 if(p.kind)h+='<div style="color:'+p.color+';font-size:11px;letter-spacing:.16em;text-transform:uppercase;margin-bottom:4px">'+p.kind+'</div>';
 if(p.rows)h+='<table style="border-collapse:collapse;margin-top:2px">'+p.rows.map(([k,v])=>'<tr><td style="color:#8a8f96;padding:1px 12px 1px 0;vertical-align:top;white-space:nowrap">'+k+'</td><td style="padding:1px 0">'+v+'</td></tr>').join('')+'</table>';
 if(p.info)h+=(p.rows?'':'<br>')+p.info;
 return h;}

/* Hover-only globe: nothing labelled until the pointer finds it.
   points: {lon,lat,color,r,label,rows:[[k,v],...]|info:html,kind}
   opts.webgl (Ships/Energy/Agriculture): raw-WebGL 3D globe with
   tanker lights / NDVI crop-health glow (makeGlobeGL below);
   phones, ?gl=0, no WebGL and context
   loss all fall back to the original Canvas globe, untouched. */
function makeGlobe(el,points,opts={}){
 const glWanted=opts.webgl&&new URLSearchParams(location.search).get('gl')!=='0';
 const mobile=matchMedia('(max-width:639px)').matches;
 if(glWanted&&!mobile){
  let fellBack=false;
  const fallback=reason=>{if(fellBack)return;fellBack=true;
   el.dataset.globeMode='canvas';window.__shipGlobe={active:false,fallback:reason};
   if(opts.ndvi)window.__ndviGlobe={active:false,regions:opts.ndvi.length,fallback:reason};
   makeGlobeCanvas(el,points,opts);};
  try{if(makeGlobeGL(el,points,opts,fallback))return;}
  catch(e){console.error(e);}
  fallback('no-webgl');return;}
 el.dataset.globeMode='canvas';
 if(glWanted){window.__shipGlobe={active:false,fallback:mobile?'mobile':'gl=0'};
  if(opts.ndvi)window.__ndviGlobe={active:false,regions:opts.ndvi.length,
   fallback:mobile?'mobile':'gl=0'};}
 makeGlobeCanvas(el,points,opts);}
function makeGlobeCanvas(el,points,opts={}){
 const c=document.createElement('canvas'),ctx=c.getContext('2d');let size=0,proj,path,visible=true;
 function resize(){const n=Math.floor(Math.max(280,Math.min(opts.size||600,el.clientWidth||innerWidth-40)));
  if(n!==size){size=n;({proj,path}=WeatherGlobe.fit(c,ctx,size));}}
 resize();el.appendChild(c);addEventListener('resize',resize);
 new IntersectionObserver(es=>{visible=es.at(-1).isIntersecting;}).observe(c); // no spinning off screen
 let land=null,cities=[],rot=opts.rotate||[-30,-20],drag=false,last=null,spin=true,hover=null,moved=0;
 Geo.world().then(w=>land=w.land).catch(()=>{});
 fetch('/maps/detail.json').then(r=>r.json()).then(d=>{cities=d.cities.slice(0,900);}).catch(()=>{});
 const tip=document.createElement('div');
 tip.style.cssText='position:fixed;pointer-events:none;background:rgba(5,8,14,.95);border:1px solid #233243;border-radius:12px;padding:12px 16px;font-family:"Avenir Next",Avenir,system-ui,sans-serif;font-size:13px;line-height:1.55;color:#e8e6e1;display:none;z-index:99;max-width:340px;text-align:left;font-variant-numeric:tabular-nums';
 document.body.appendChild(tip);
 let cityPts=[];
 function pick(e){const r=c.getBoundingClientRect(),mx=e.clientX-r.left,my=e.clientY-r.top;
  let best=null,bd=e.pointerType==='touch'?900:300;
  for(const p of [...points,...cityPts]){if(p._x==null)continue;const d=(p._x-mx)**2+(p._y-my)**2;if(d<bd){bd=d;best=p;}}
  return best;}
 function place(e){tip.style.display='block';const w=tip.offsetWidth,h=tip.offsetHeight;
  tip.style.left=Math.max(6,Math.min(e.clientX+16,innerWidth-w-8))+'px';tip.style.top=Math.max(6,Math.min(e.clientY+16,innerHeight-h-8))+'px';}
 c.addEventListener('pointerdown',e=>{drag=true;moved=0;last=[e.clientX,e.clientY];c.setPointerCapture?.(e.pointerId);});
 c.addEventListener('pointerup',e=>{drag=false;if(moved<6){hover=pick(e);if(hover){tip.innerHTML=pointHtml(hover);place(e);}else tip.style.display='none';}});
 c.addEventListener('pointercancel',()=>{drag=false;});
 c.addEventListener('pointerleave',()=>{if(!drag){hover=null;tip.style.display='none';}});
 c.addEventListener('pointermove',e=>{
  if(drag){moved+=Math.abs(e.clientX-last[0])+Math.abs(e.clientY-last[1]);
   if(moved>=6){spin=false;tip.style.display='none';hover=null;
    rot[0]+=(e.clientX-last[0])*.35;rot[1]=Math.max(-75,Math.min(75,rot[1]-(e.clientY-last[1])*.35));}
   last=[e.clientX,e.clientY];return;}
  const b=pick(e);hover=b;
  if(b){if(tip._p!==b){tip.innerHTML=pointHtml(b);tip._p=b;}place(e);}else{tip.style.display='none';tip._p=null;}});
 (function draw(){requestAnimationFrame(draw);if(!visible)return;
  if(spin&&!hover&&!drag)rot[0]+=.06;proj.rotate(rot);
  WeatherGlobe.paint(ctx,path,size,land);
  const centre=[-rot[0],-rot[1]];
  if(opts.ndvi)for(const r of opts.ndvi){ // crop-health glow, Canvas version
   const dist=d3.geoDistance([r.lon,r.lat],centre);if(dist>Math.PI/2-.05)continue;
   const xy=proj([r.lon,r.lat]);if(!xy)continue;
   const inten=Math.max(0,Math.min(1,((r.ndvi??0)-0.08)/0.72));if(inten<=0)continue;
   const health=Math.max(0,Math.min(1,0.5+(r.anomaly||0)*3.5));
   const rad=Math.max(8,(size/2-6)*Math.sin((r.radiusKm||400)*1.2/111.2*Math.PI/180));
   const cr=Math.round(40+50*health),cg=Math.round(70+155*health);
   const g=ctx.createRadialGradient(xy[0],xy[1],0,xy[0],xy[1],rad);
   const a=0.42*inten*Math.cos(dist);
   g.addColorStop(0,`rgba(${cr},${cg},255,${a})`);
   g.addColorStop(0.5,`rgba(${cr},${cg},255,${a*0.35})`);
   g.addColorStop(1,`rgba(${cr},${cg},255,0)`);
   ctx.beginPath();ctx.arc(xy[0],xy[1],rad,0,7);ctx.fillStyle=g;ctx.fill();}
  // City layer: largest visible cities, collision-aware labels, hover for detail.
  cityPts=[];const placed=[];
  ctx.font='10px "Avenir Next",Avenir,system-ui,sans-serif';ctx.textBaseline='middle';
  for(const [name,lon,lat,pop,cap,country] of cities){
   if(placed.length>=22)break;
   const dist=d3.geoDistance([lon,lat],centre);if(dist>Math.PI/2-.12)continue;
   const xy=proj([lon,lat]);if(!xy)continue;
   if(placed.some(q=>Math.abs(q[0]-xy[0])<52&&Math.abs(q[1]-xy[1])<13))continue;
   placed.push(xy);
   const a=.35+.55*Math.cos(dist);
   ctx.beginPath();ctx.arc(xy[0],xy[1],cap?2:1.5,0,7);ctx.fillStyle=`rgba(214,236,255,${a})`;ctx.fill();
   ctx.fillStyle=`rgba(220,238,255,${a})`;ctx.fillText(name,xy[0]+4,xy[1]);
   cityPts.push({lon,lat,_x:xy[0],_y:xy[1],label:name,kind:cap?'Capital city':'City',
    rows:[['Country',country],['Population',(pop*1000).toLocaleString()],
     ['Position',Math.abs(lat).toFixed(2)+'°'+(lat>=0?'N':'S')+' '+Math.abs(lon).toFixed(2)+'°'+(lon>=0?'E':'W')]]});
  }
  for(const p of points){p._x=null;p._y=null;
   if(d3.geoDistance([p.lon,p.lat],centre)>Math.PI/2-.02)continue;
   const xy=proj([p.lon,p.lat]);if(!xy)continue;
   const pr=(p.r||4)*Math.min(1,size/560); // big region dots shrink on phones
   ctx.beginPath();ctx.arc(xy[0],xy[1],pr,0,7);ctx.fillStyle=p.color;ctx.globalAlpha=p===hover?1:.85;ctx.fill();ctx.globalAlpha=1;
   if(p===hover){ctx.beginPath();ctx.arc(xy[0],xy[1],pr+5,0,7);ctx.strokeStyle='rgba(255,255,255,.85)';ctx.lineWidth=1.2;ctx.stroke();}
   p._x=xy[0];p._y=xy[1];}})();}

/* AIS vessel -> globe point with full hover detail. */
const HUB_BLUE={singapore_lane:'#7fd4ff',malacca_approach:'#a8c8ec',panama_canal:'#8fb3ff',bosporus:'#b8d4ff',rotterdam_approach:'#4aa8ff',cape_of_good_hope:'#6fe3ff',fujairah:'#2f9bff',hormuz_narrows:'#d6ecff',houston_channel:'#5b8def'};
const NAV_STATUS={0:'under way (engine)',1:'at anchor',2:'not under command',3:'restricted manoeuvrability',5:'moored',7:'fishing',8:'under way (sail)',15:'undefined'};
function shipPoint(s,o={}){const dirs=['N','NE','E','SE','S','SW','W','NW'];
 const age=s.ts?Math.round((Date.now()-new Date(s.ts))/36e5):null;
 return {lon:s.lon,lat:s.lat,ship:true,sog:s.sog,cog:s.cog,color:o.color||HUB_BLUE[s.hub]||'#7fd4ff',r:s.sog>1?3.6:2.6,label:s.name||'Vessel',kind:o.kind||('Vessel · '+s.cargo),
  rows:[...(o.rows||[]),['Hub',s.hub.replaceAll('_',' ')],['Speed',(s.sog??0)+' kn'+(s.sog>1?'':' (stationary)')],
   ['Course',s.cog!=null?Math.round(s.cog)+'° '+dirs[Math.round(s.cog/45)%8]:'—'],
   ['Status',NAV_STATUS[s.nav_status]??'—'],['MMSI',s.mmsi],
   ['Position',Math.abs(s.lat).toFixed(2)+'°'+(s.lat>=0?'N':'S')+' '+Math.abs(s.lon).toFixed(2)+'°'+(s.lon>=0?'E':'W')],
   ['Seen',s.ts?s.ts.slice(0,16).replace('T',' ')+' UTC'+(age!=null?' ('+age+'h ago)':''):'—'],
   ...(o.rows?[]:[['Cargo','<i>inferred from hub, not manifest</i>']])]};}

/* ---- WebGL globe (upgrade #2 Ships/Energy tanker lights;
   #4 Agriculture NDVI crop-health glow via opts.ndvi) ----
   Raw WebGL, no libraries (the globe-prototype/ approach, fitted to
   this page's data). A textured sphere — the same Natural Earth land
   the Canvas globe paints, rendered once into an equirectangular
   texture — with terminator shading and a soft atmosphere rim.
   Every point is a GPU sprite; vessels (shipPoint's ship flag) glow
   brighter, pulse gently, and drift a degree or so along their
   reported course from the AIS snapshot position, trailing a short
   fading wake, then fade out and restart — moving lights, not live
   tracking (hover still shows the exact snapshot position, speed,
   course and time). Fields, refineries, terminals and chokepoints
   keep their colours and sizes. City labels, hover picking, drag
   and spin live on a transparent 2D overlay using the same rotation
   maths, so behaviour matches the Canvas globe. Returns false (and
   leaves no DOM behind) if WebGL or shader setup fails; context
   loss tears down and calls fallback() — either way the original
   Canvas globe takes over exactly as before. */
function makeGlobeGL(el,points,opts,fallback){
 const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
 const wrap=document.createElement('div');
 wrap.style.cssText='position:relative;margin:0 auto;'+
  'background:radial-gradient(circle at 50% 50%,rgba(60,140,220,.14),rgba(60,140,220,0) 68%)';
 const glc=document.createElement('canvas'),ovc=document.createElement('canvas');
 glc.style.cssText='position:absolute;inset:0;filter:none';
 ovc.style.cssText='position:absolute;inset:0;filter:none';
 const gl=glc.getContext('webgl',{alpha:true,antialias:true,depth:false,
   stencil:false,powerPreference:'low-power'})||
  glc.getContext('experimental-webgl',{alpha:true,antialias:true,depth:false,stencil:false});
 if(!gl)return false;

 function shader(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);
  gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){gl.deleteShader(s);return null;}
  return s;}
 function program(vs,fs){const v=shader(gl.VERTEX_SHADER,vs),f=shader(gl.FRAGMENT_SHADER,fs);
  if(!v||!f)return null;
  const p=gl.createProgram();gl.attachShader(p,v);gl.attachShader(p,f);gl.linkProgram(p);
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))return null;
  const out={p};
  for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_ATTRIBUTES);i++){
   const a=gl.getActiveAttrib(p,i);out[a.name]=gl.getAttribLocation(p,a.name);}
  for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i++){
   const u=gl.getActiveUniform(p,i);out[u.name]=gl.getUniformLocation(p,u.name);}
  return out;}

 const SPHERE=program(`
  attribute vec3 aPos;attribute vec2 aUv;
  uniform mat3 uRot;uniform float uScale;
  varying vec2 vUv;varying vec3 vN;
  void main(){vUv=aUv;vN=uRot*aPos;
   gl_Position=vec4(vN.xy*uScale,0.0,1.0);}`,`
  precision mediump float;
  uniform sampler2D uTex;uniform sampler2D uNdviTex;uniform vec3 uSun;
  uniform float uTime;uniform float uMotion;
  varying vec2 vUv;varying vec3 vN;
  void main(){
   vec3 n=normalize(vN);
   if(n.z<0.0)discard; // no depth buffer: drop the far hemisphere
   vec3 col=texture2D(uTex,vUv).rgb;
   float day=smoothstep(-0.28,0.38,dot(n,uSun));
   col*=mix(0.34,1.0,day);
   col=mix(col,col*vec3(0.72,0.84,1.18),1.0-day);
   col*=0.94+0.10*max(n.z,0.0);
   // NDVI crop-health layer (Agriculture only; black texture elsewhere):
   // R=greenness intensity, G=southern-hemisphere share of it,
   // B=intensity*health (health 0..1 vs the 2021-25 mean, 0.5=average).
   // Brighter cyan = greener/healthier, deep indigo = stressed; the
   // gentle pulse runs in opposite phase north vs south, like seasons.
   vec3 nd=texture2D(uNdviTex,vUv).rgb;
   if(nd.r>0.004){
    float health=clamp(nd.b/max(nd.r,0.001),0.0,1.0);
    float phase=clamp(nd.g/max(nd.r,0.001),0.0,1.0);
    float pulse=1.0+uMotion*0.13*sin(uTime*0.55+phase*3.14159);
    vec3 glow=mix(vec3(0.16,0.28,0.62),vec3(0.35,0.88,1.0),health);
    col+=glow*pow(nd.r,0.8)*pulse*(0.55+0.45*day)*1.05;}
   float rim=pow(1.0-max(n.z,0.0),3.0);
   col+=vec3(0.25,0.50,0.85)*rim*0.34*(0.35+0.65*day);
   gl_FragColor=vec4(col,1.0);}`);
 const HALO=program(`
  attribute vec2 aP;varying vec2 vP;
  void main(){vP=aP;gl_Position=vec4(aP,0.0,1.0);}`,`
  precision mediump float;varying vec2 vP;uniform float uScale;
  void main(){float r=length(vP)/uScale;
   float a=pow(max(0.0,1.0-r/1.22),3.0)*0.30;
   gl_FragColor=vec4(vec3(0.16,0.38,0.75)*a,a);}`);
 const PTS=program(`
  attribute vec3 aPos;attribute vec3 aTan;attribute vec3 aCol;
  attribute vec4 aMisc;attribute vec3 aDrift;
  uniform mat3 uRot;uniform float uScale,uTime,uDpr,uMotion;
  varying vec3 vCol;varying float vA;varying float vShip;
  void main(){
   float ship=aMisc.y,seed=aMisc.z,wake=aMisc.w;
   float cyc=fract(uTime/aDrift.y+seed);
   float raw=cyc-wake*0.055;
   float phase=max(raw,0.0);
   float disp=(phase-0.5)*aDrift.x*uMotion;
   vec3 p=normalize(aPos+aTan*tan(disp))*1.012;
   vec3 rp=uRot*p;
   gl_Position=vec4(rp.xy*uScale,0.0,1.0);
   float front=smoothstep(-0.04,0.22,rp.z);
   float fade=ship>0.5&&ship<1.5?pow(sin(3.14159*phase),0.6):1.0;
   if(raw<0.0)fade=0.0;
   fade=mix(1.0,fade,uMotion);
   float pulse=ship>0.5?0.86+0.22*sin(uTime*1.6+seed*43.0):1.0;
   if(ship>1.5)pulse=0.82+0.30*sin(uTime*1.1+seed*43.0);
   pulse=mix(1.0,pulse,uMotion);
   vA=front*fade*pulse*(ship>1.5?0.95:ship>0.5?0.62:0.88)*
      (wake>0.0?aDrift.z*(1.0-wake*0.78):1.0);
   vCol=aCol;vShip=ship;
   float base=ship>1.5?aMisc.x*5.2:ship>0.5?aMisc.x*4.6:aMisc.x*2.5;
   gl_PointSize=base*(1.0-wake*0.42)*uDpr*(0.72+0.38*max(rp.z,0.0));
   if(vA<0.004)gl_PointSize=0.0;}`,`
  precision mediump float;
  varying vec3 vCol;varying float vA;varying float vShip;
  void main(){
   vec2 q=gl_PointCoord-0.5;float d=length(q)*2.0;
   float core=smoothstep(1.0,0.0,d);
   float a=vA*(pow(core,3.2)*0.95+pow(core,1.4)*0.22);
   vec3 col=mix(vCol,vec3(0.92,0.97,1.0),
                pow(core,4.0)*(vShip>0.5?0.75:0.35));
   gl_FragColor=vec4(col*a,a);}`);
 const ARC=program(`
  attribute vec3 aPos;attribute float aT;attribute vec3 aCol;
  uniform mat3 uRot;uniform float uScale,uTime,uMotion;
  varying vec3 vCol;varying float vA;
  void main(){vec3 rp=uRot*aPos;
   gl_Position=vec4(rp.xy*uScale,0.0,1.0);
   float front=smoothstep(-0.05,0.25,rp.z);
   float ends=sin(3.14159*aT);
   float flow=0.55+0.45*sin((aT*3.0-uTime*0.25)*6.28318);
   vA=front*pow(ends,0.7)*mix(0.8,flow,uMotion)*0.5;
   vCol=aCol;}`,`
  precision mediump float;varying vec3 vCol;varying float vA;
  void main(){gl_FragColor=vec4(vCol*vA,vA);}`);
 const LANDP=program(`
  attribute vec3 aPos;attribute float aSeed;
  uniform mat3 uRot;uniform float uScale,uDpr,uTime,uMotion;
  varying float vA;
  void main(){vec3 rp=uRot*aPos;
   gl_Position=vec4(rp.xy*uScale,0.0,1.0);
   float front=smoothstep(-0.02,0.3,rp.z);
   vA=front*(0.35+0.4*aSeed)*(1.0+uMotion*0.12*sin(uTime*0.7+aSeed*40.0));
   gl_PointSize=(1.1+1.3*aSeed)*uDpr*(0.7+0.4*max(rp.z,0.0));
   if(vA<0.004)gl_PointSize=0.0;}`,`
  precision mediump float;varying float vA;
  void main(){vec2 q=gl_PointCoord-0.5;float d=length(q)*2.0;
   float a=vA*pow(smoothstep(1.0,0.0,d),1.6);
   gl_FragColor=vec4(vec3(0.45,0.72,1.0)*a,a);}`);
 if(!SPHERE||!HALO||!PTS||!ARC||!LANDP)return false;

 const D2R=Math.PI/180;
 const llVec=(lon,lat,r=1)=>{const lo=lon*D2R,la=lat*D2R;
  return [r*Math.cos(la)*Math.sin(lo),r*Math.sin(la),r*Math.cos(la)*Math.cos(lo)];};
 const hexRgb=h=>{const n=parseInt(String(h).replace('#',''),16);
  return [((n>>16)&255)/255,((n>>8)&255)/255,(n&255)/255];};
 function buf(data,target=gl.ARRAY_BUFFER){const b=gl.createBuffer();
  gl.bindBuffer(target,b);gl.bufferData(target,data,gl.STATIC_DRAW);return b;}

 // Sphere mesh with equirectangular UVs (seam duplicated at ±180°).
 const NLON=96,NLAT=64,sph=[],idx=[];
 for(let j=0;j<=NLAT;j++){const lat=90-180*j/NLAT;
  for(let i=0;i<=NLON;i++){const lon=-180+360*i/NLON;
   sph.push(...llVec(lon,lat),i/NLON,j/NLAT);}}
 for(let j=0;j<NLAT;j++)for(let i=0;i<NLON;i++){
  const a=j*(NLON+1)+i,b=a+1,c=a+NLON+1,d=c+1;idx.push(a,c,b,b,c,d);}
 const sphBuf=buf(new Float32Array(sph));
 const idxBuf=buf(new Uint16Array(idx),gl.ELEMENT_ARRAY_BUFFER);
 const quadBuf=buf(new Float32Array([-1,-1,1,-1,-1,1,1,1]));

 // Point sprites: one per point, plus fading wake copies for vessels
 // under way. Drift arc/period come from reported speed (capped, so
 // a fast ferry does not streak); stationary vessels barely bob.
 const pdata=[];let shipCount=0;
 points.forEach((p,i)=>{
  const pos=llVec(p.lon,p.lat),col=hexRgb(p.color||'#7fd4ff');
  const seed=((Math.sin(i*127.1+p.lon*311.7+p.lat*74.7)*43758.5453)%1+1)%1;
  if(p.ship)shipCount++;
  const cog=(p.cog??90)*D2R,lo=p.lon*D2R,la=p.lat*D2R;
  const east=[Math.cos(lo),0,-Math.sin(lo)];
  const north=[-Math.sin(la)*Math.sin(lo),Math.cos(la),-Math.sin(la)*Math.cos(lo)];
  const tan=north.map((v,k)=>v*Math.cos(cog)+east[k]*Math.sin(cog));
  const sog=Math.min(Math.abs(p.sog||0),16),moving=p.ship&&(p.sog||0)>1;
  const arc=(moving?0.7+sog/16*1.7:0.12)*D2R;
  const period=moving?26-sog*0.7:30;
  const wakeAmp=moving?0.25+0.75*sog/16:0;
  for(const wake of p.ship?[0,0.18,0.36,0.54,0.72]:[0])
   pdata.push(...pos,...tan,...col,p.r||4,p.glow?2:p.ship?1:0,seed,wake,arc,period,wakeAmp);
  p._seed=seed;p._arc=arc;p._period=period;});
 const ptBuf=buf(new Float32Array(pdata)),ptCount=pdata.length/16;
 // Supply-chain arcs (opts.arcs, Chips): great circles lifted off the
 // surface, additive, gentle flow pulse toward the destination.
 const arcSegs=[];
 for(const a of opts.arcs||[]){
  const va=llVec(a.a[0],a.a[1]),vb=llVec(a.b[0],a.b[1]);
  const col=hexRgb(a.color||'#7fd4ff'),N=64,verts=[];
  const dot=Math.max(-1,Math.min(1,va[0]*vb[0]+va[1]*vb[1]+va[2]*vb[2]));
  const ang=Math.acos(dot),lift=0.03+0.10*ang/Math.PI;
  for(let i=0;i<=N;i++){const t=i/N;
   const s1=Math.sin((1-t)*ang),s2=Math.sin(t*ang),sd=Math.sin(ang)||1;
   const r=1.012+lift*Math.sin(Math.PI*t);
   verts.push(r*(s1*va[0]+s2*vb[0])/sd,r*(s1*va[1]+s2*vb[1])/sd,
    r*(s1*va[2]+s2*vb[2])/sd,t,...col);}
  arcSegs.push({buf:buf(new Float32Array(verts)),n:N+1,arc:a,verts});}
 // Land particles (opts.landParticles, Chips): rejection-sample the
 // sphere against Natural Earth land once it loads (~9k dots).
 let landPtBuf=null,landPtCount=0;
 if(opts.landParticles)Geo.world().then(w=>{
  // Fast land test: paint land equirectangular once, sample pixels.
  const W=720,H=360,c=document.createElement('canvas');c.width=W;c.height=H;
  const x=c.getContext('2d');
  const proj=d3.geoEquirectangular().scale(W/(2*Math.PI)).translate([W/2,H/2]);
  x.beginPath();d3.geoPath(proj,x)(w.land);x.fillStyle='#fff';x.fill();
  const px=x.getImageData(0,0,W,H).data,pts=[];let guard=0;
  while(pts.length/4<9000&&guard++<120000){
   const u=Math.random()*2-1,lon=Math.random()*360-180;
   const lat=Math.asin(u)/D2R;
   const ix=Math.min(W-1,Math.floor((lon+180)/360*W));
   const iy=Math.min(H-1,Math.floor((90-lat)/180*H));
   if(px[(iy*W+ix)*4+3]<128)continue;
   pts.push(...llVec(lon,lat,1.004),Math.random());}
  landPtBuf=buf(new Float32Array(pts));landPtCount=pts.length/4;
  el.dataset.landParticles=landPtCount;}).catch(()=>{});

 // Land texture: ocean, graticule and (once loaded) Natural Earth
 // land in the Canvas globe's colours, painted equirectangular.
 const texC=document.createElement('canvas');texC.width=2048;texC.height=1024;
 const tex=gl.createTexture();
 function paintTexture(land){
  const x=texC.getContext('2d'),W=texC.width,H=texC.height;
  const g=x.createLinearGradient(0,0,0,H);
  g.addColorStop(0,'#0f2a44');g.addColorStop(0.5,'#1c4769');g.addColorStop(1,'#0f2a44');
  x.fillStyle=g;x.fillRect(0,0,W,H);
  if(land&&window.d3){
   const proj=d3.geoEquirectangular().scale(W/(2*Math.PI)).translate([W/2,H/2]);
   const path=d3.geoPath(proj,x);
   x.beginPath();path(land);x.fillStyle='#5583ad';x.fill();
   x.strokeStyle='rgba(255,255,255,.35)';x.lineWidth=1.2;x.stroke();}
  x.strokeStyle='rgba(255,255,255,.09)';x.lineWidth=1;x.beginPath();
  for(let lon=-180;lon<180;lon+=10){const px=(lon+180)/360*W;x.moveTo(px,0);x.lineTo(px,H);}
  for(let lat=-80;lat<=80;lat+=10){const py=(90-lat)/180*H;x.moveTo(0,py);x.lineTo(W,py);}
  x.stroke();
  gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,texC);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);}
 paintTexture(null);
 Geo.world().then(w=>paintTexture(w.land)).catch(()=>{});

 // NDVI texture (opts.ndvi, Agriculture): one soft equirectangular
 // blob per growing region, channels as read by the sphere shader.
 // Black (no glow) when the page passes no NDVI regions.
 const ndviTex=gl.createTexture();
 (function paintNdvi(){
  const c=document.createElement('canvas');c.width=1024;c.height=512;
  const x=c.getContext('2d'),W=c.width,H=c.height;
  x.fillStyle='#000';x.fillRect(0,0,W,H);
  x.globalCompositeOperation='lighter';
  for(const r of opts.ndvi||[]){
   const inten=Math.max(0,Math.min(1,((r.ndvi??0)-0.08)/0.72));
   if(inten<=0)continue;
   const health=Math.max(0,Math.min(1,0.5+(r.anomaly||0)*3.5));
   const south=r.lat<0?255:0;
   const deg=(r.radiusKm||400)/111.2*1.5; // painted footprint > climate circle
   const ry=Math.max(6,deg/180*H);
   const rx=Math.max(6,deg/Math.max(0.3,Math.cos(r.lat*D2R))/360*W);
   const cx=(r.lon+180)/360*W,cy=(90-r.lat)/180*H;
   for(const ox of [-W,0,W]){ // wrap the seam
    x.save();x.translate(cx+ox,cy);x.scale(rx/ry,1);
    const g=x.createRadialGradient(0,0,0,0,0,ry);
    const a=0.9*inten;
    g.addColorStop(0,`rgba(255,${south},${Math.round(health*255)},${a})`);
    g.addColorStop(0.55,`rgba(255,${south},${Math.round(health*255)},${a*0.45})`);
    g.addColorStop(1,`rgba(255,${south},${Math.round(health*255)},0)`);
    x.fillStyle=g;x.beginPath();x.arc(0,0,ry,0,7);x.fill();x.restore();}}
  gl.bindTexture(gl.TEXTURE_2D,ndviTex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,c);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);})();

 // Overlay (city labels + hover ring) and interaction, mirroring
 // makeGlobeCanvas: same initial rotation, drag, spin and tooltip.
 const ctx=ovc.getContext('2d');
 let size=0,dpr=1,visible=true,land2=null,cities=[];
 let rot=opts.rotate?[...opts.rotate]:[-30,-20];
 let drag=false,last=null,spin=!reduced,hover=null,moved=0,lastT=0,tSec=0,raf=0,dead=false;
 Geo.world().then(w=>land2=w.land).catch(()=>{});
 fetch('/maps/detail.json').then(r=>r.json()).then(d=>{cities=d.cities.slice(0,900);}).catch(()=>{});
 const tip=document.createElement('div');
 tip.style.cssText='position:fixed;pointer-events:none;background:rgba(5,8,14,.95);border:1px solid #233243;border-radius:12px;padding:12px 16px;font-family:"Avenir Next",Avenir,system-ui,sans-serif;font-size:13px;line-height:1.55;color:#e8e6e1;display:none;z-index:99;max-width:340px;text-align:left;font-variant-numeric:tabular-nums';
 function resize(){
  const n=Math.floor(Math.max(280,Math.min(opts.size||600,el.clientWidth||innerWidth-40)));
  if(n===size)return;size=n;dpr=Math.min(2,devicePixelRatio||1);
  wrap.style.width=wrap.style.height=size+'px';
  for(const c of [glc,ovc]){c.width=size*dpr;c.height=size*dpr;
   c.style.width=c.style.height=size+'px';}
  gl.viewport(0,0,size*dpr,size*dpr);
  ctx.setTransform(dpr,0,0,dpr,0,0);}
 // Rotation: centre lon/lat = -rot, as in d3's orthographic rotate.
 // M = Rx(centreLat) * Ry(-centreLon), column-major for WebGL; the
 // same maths in JS projects points for labels and picking.
 function rotMat(){
  const th=rot[0]*D2R,al=-rot[1]*D2R; // th=-centreLon, al=centreLat
  const c=Math.cos(th),s=Math.sin(th),ca=Math.cos(al),sa=Math.sin(al);
  return {m:new Float32Array([c,sa*s,-ca*s, 0,ca,sa, s,-sa*c,ca*c]),
          c,s,ca,sa};}
 function project(lon,lat,R){
  const v=llVec(lon,lat);
  const x1=R.c*v[0]+R.s*v[2],z1=-R.s*v[0]+R.c*v[2];
  const y2=R.ca*v[1]-R.sa*z1,z2=R.sa*v[1]+R.ca*z1;
  const rad=size/2-6;
  return {x:size/2+rad*x1,y:size/2-rad*y2,z:z2};}
 let cityPts=[];
 let arcPts=[];
 function pick(e){const r=ovc.getBoundingClientRect(),mx=e.clientX-r.left,my=e.clientY-r.top;
  let best=null,bd=e.pointerType==='touch'?900:300;
  for(const p of [...points,...cityPts]){if(p._x==null)continue;
   const d=(p._x-mx)**2+(p._y-my)**2;if(d<bd){bd=d;best=p;}}
  if(best)return best;
  let ba=null,ad=196; // within 14px of an arc line
  for(const ap of arcPts){const d=(ap.x-mx)**2+(ap.y-my)**2;
   if(d<ad){ad=d;ba=ap.arc;}}
  return ba?{label:ba.arc.label,kind:ba.arc.kind||'Supply-chain link',
   color:ba.arc.color||'#7fd4ff',rows:ba.arc.rows||[]}:null;}
 function place(e){tip.style.display='block';const w=tip.offsetWidth,h=tip.offsetHeight;
  tip.style.left=Math.max(6,Math.min(e.clientX+16,innerWidth-w-8))+'px';
  tip.style.top=Math.max(6,Math.min(e.clientY+16,innerHeight-h-8))+'px';}
 ovc.addEventListener('pointerdown',e=>{drag=true;moved=0;last=[e.clientX,e.clientY];
  ovc.setPointerCapture?.(e.pointerId);});
 ovc.addEventListener('pointerup',e=>{drag=false;
  if(moved<6){hover=pick(e);if(hover){tip.innerHTML=pointHtml(hover);place(e);}
   else tip.style.display='none';}});
 ovc.addEventListener('pointercancel',()=>{drag=false;});
 ovc.addEventListener('pointerleave',()=>{if(!drag){hover=null;tip.style.display='none';}});
 ovc.addEventListener('pointermove',e=>{
  if(drag){moved+=Math.abs(e.clientX-last[0])+Math.abs(e.clientY-last[1]);
   if(moved>=6){spin=false;tip.style.display='none';hover=null;
    rot[0]+=(e.clientX-last[0])*.35;
    rot[1]=Math.max(-75,Math.min(75,rot[1]-(e.clientY-last[1])*.35));}
   last=[e.clientX,e.clientY];return;}
  const b=pick(e);hover=b;
  if(b){if(tip._p!==b){tip.innerHTML=pointHtml(b);tip._p=b;}place(e);}
  else{tip.style.display='none';tip._p=null;}});

 function attr(prog,name,b,n,stride=0,off=0){const loc=prog[name];if(loc==null||loc<0)return;
  gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc,n,gl.FLOAT,false,stride,off);}
 function draw(now){
  raf=requestAnimationFrame(draw);if(!visible||dead)return;
  const dt=Math.min(0.05,lastT?(now-lastT)/1000:0.016);lastT=now;tSec+=dt;
  if(spin&&!hover&&!drag)rot[0]+=dt*3.6; // Canvas globe: .06°/frame
  const R=rotMat(),scale=(size-12)/size;
  const sun=WeatherGlobe.sunPos(),sv=llVec(sun[0],sun[1]);
  const sunR=[R.m[0]*sv[0]+R.m[3]*sv[1]+R.m[6]*sv[2],
              R.m[1]*sv[0]+R.m[4]*sv[1]+R.m[7]*sv[2],
              R.m[2]*sv[0]+R.m[5]*sv[1]+R.m[8]*sv[2]];
  gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
  gl.disable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);
  gl.useProgram(HALO.p);attr(HALO,'aP',quadBuf,2);
  gl.uniform1f(HALO.uScale,scale);
  gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  gl.blendFunc(gl.ONE,gl.ZERO);
  gl.useProgram(SPHERE.p);
  attr(SPHERE,'aPos',sphBuf,3,20,0);attr(SPHERE,'aUv',sphBuf,2,20,12);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,idxBuf);
  gl.uniformMatrix3fv(SPHERE.uRot,false,R.m);
  gl.uniform1f(SPHERE.uScale,scale);
  gl.uniform3fv(SPHERE.uSun,sunR);
  gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.uniform1i(SPHERE.uTex,0);
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,ndviTex);
  gl.uniform1i(SPHERE.uNdviTex,1);
  gl.uniform1f(SPHERE.uTime,tSec);
  gl.uniform1f(SPHERE.uMotion,reduced?0:1);
  gl.drawElements(gl.TRIANGLES,idx.length,gl.UNSIGNED_SHORT,0);
  gl.blendFunc(gl.ONE,gl.ONE);
  gl.useProgram(PTS.p);
  const S=64; // 16 floats per sprite
  attr(PTS,'aPos',ptBuf,3,S,0);attr(PTS,'aTan',ptBuf,3,S,12);
  attr(PTS,'aCol',ptBuf,3,S,24);attr(PTS,'aMisc',ptBuf,4,S,36);
  attr(PTS,'aDrift',ptBuf,3,S,52);
  gl.uniformMatrix3fv(PTS.uRot,false,R.m);
  gl.uniform1f(PTS.uScale,scale);gl.uniform1f(PTS.uTime,tSec);
  gl.uniform1f(PTS.uDpr,dpr);gl.uniform1f(PTS.uMotion,reduced?0:1);
  gl.drawArrays(gl.POINTS,0,ptCount);
  if(landPtBuf){gl.useProgram(LANDP.p);
   attr(LANDP,'aPos',landPtBuf,3,16,0);attr(LANDP,'aSeed',landPtBuf,1,16,12);
   gl.uniformMatrix3fv(LANDP.uRot,false,R.m);
   gl.uniform1f(LANDP.uScale,scale);gl.uniform1f(LANDP.uDpr,dpr);
   gl.uniform1f(LANDP.uTime,tSec);gl.uniform1f(LANDP.uMotion,reduced?0:1);
   gl.drawArrays(gl.POINTS,0,landPtCount);}
  if(arcSegs.length){gl.useProgram(ARC.p);
   gl.uniformMatrix3fv(ARC.uRot,false,R.m);
   gl.uniform1f(ARC.uScale,scale);gl.uniform1f(ARC.uTime,tSec);
   gl.uniform1f(ARC.uMotion,reduced?0:1);
   for(const sg of arcSegs){
    attr(ARC,'aPos',sg.buf,3,28,0);attr(ARC,'aT',sg.buf,1,28,12);
    attr(ARC,'aCol',sg.buf,3,28,16);
    gl.drawArrays(gl.LINE_STRIP,0,sg.n);}}

  // Overlay: city labels (collision-aware, as Canvas) + hover ring.
  ctx.clearRect(0,0,size,size);
  const centre=[-rot[0],-rot[1]];
  cityPts=[];const placed=[];
  ctx.font='10px "Avenir Next",Avenir,system-ui,sans-serif';ctx.textBaseline='middle';
  for(const [name,lon,lat,pop,cap,country] of cities){
   if(placed.length>=22)break;
   const dist=d3.geoDistance([lon,lat],centre);if(dist>Math.PI/2-.12)continue;
   const xy=project(lon,lat,R);if(xy.z<=0)continue;
   if(placed.some(q=>Math.abs(q[0]-xy.x)<52&&Math.abs(q[1]-xy.y)<13))continue;
   placed.push([xy.x,xy.y]);
   const a=.35+.55*Math.cos(dist);
   ctx.beginPath();ctx.arc(xy.x,xy.y,cap?2:1.5,0,7);
   ctx.fillStyle=`rgba(214,236,255,${a})`;ctx.fill();
   ctx.fillStyle=`rgba(220,238,255,${a})`;ctx.fillText(name,xy.x+4,xy.y);
   cityPts.push({lon,lat,_x:xy.x,_y:xy.y,label:name,kind:cap?'Capital city':'City',
    rows:[['Country',country],['Population',(pop*1000).toLocaleString()],
     ['Position',Math.abs(lat).toFixed(2)+'°'+(lat>=0?'N':'S')+' '+
      Math.abs(lon).toFixed(2)+'°'+(lon>=0?'E':'W')]]});}
  for(const p of points){p._x=null;p._y=null;
   let lon=p.lon,lat=p.lat;
   if(p.ship&&!reduced){ // picking follows the drifting light
    const phase=((tSec/p._period+p._seed)%1+1)%1;
    const disp=(phase-0.5)*p._arc/D2R,cog=(p.cog??90)*D2R;
    lat+=disp*Math.cos(cog);
    lon+=disp*Math.sin(cog)/Math.max(0.25,Math.cos(p.lat*D2R));}
   const xy=project(lon,lat,R);if(xy.z<=0.02)continue;
   p._x=xy.x;p._y=xy.y;
   if(p===hover){ctx.beginPath();ctx.arc(xy.x,xy.y,(p.r||4)+5,0,7);
    ctx.strokeStyle='rgba(255,255,255,.85)';ctx.lineWidth=1.2;ctx.stroke();}}
  arcPts=[];
  for(const sg of arcSegs)for(let i=0;i<sg.n;i+=2){
   const v=sg.verts.slice(i*7,i*7+3);
   const x1=R.c*v[0]+R.s*v[2],z1=-R.s*v[0]+R.c*v[2];
   const y2=R.ca*v[1]-R.sa*z1,z2=R.sa*v[1]+R.ca*z1;
   if(z2<=0.05)continue;const rad=size/2-6;
   arcPts.push({x:size/2+rad*x1,y:size/2-rad*y2,arc:sg});}}

 wrap.append(glc,ovc);el.appendChild(wrap);document.body.appendChild(tip);
 resize();addEventListener('resize',resize);
 const io=new IntersectionObserver(es=>{visible=es.at(-1).isIntersecting;});
 io.observe(wrap);
 glc.addEventListener('webglcontextlost',e=>{e.preventDefault();
  if(dead)return;dead=true;cancelAnimationFrame(raf);
  removeEventListener('resize',resize);io.disconnect();
  wrap.remove();tip.remove();fallback('context-lost');});
 el.dataset.globeMode='webgl';el.dataset.shipLights=shipCount;
 el.dataset.ndviRegions=(opts.ndvi||[]).length;
 window.__shipGlobe={active:true,ships:shipCount,points:points.length,
  ndvi:(opts.ndvi||[]).length,fallback:null};
 if(opts.ndvi)window.__ndviGlobe={active:true,regions:opts.ndvi.length,fallback:null};
 raf=requestAnimationFrame(draw);
 return true;}

/* ---- WebGL weather globe (upgrade #3: /weather/) ----
   Raw WebGL, no libraries, same sphere/rotation maths as the Ships
   globe above. The page bakes its live data into one equirectangular
   texture (ocean, Natural Earth land, interpolated temperature field,
   RainViewer radar) and this shader lights it: terminator from the
   real subsolar point (WeatherGlobe.sunPos), gentle blue night tint,
   soft atmosphere rim. Render-on-demand only — no spin, no animation
   loop; the page re-renders on drag, resize, fresh data and its
   existing once-a-minute tick, so the terminator stays honest.
   Returns null (leaving the caller on its Canvas globe) if WebGL or
   shader setup fails; context loss calls onLost() for the same
   fallback. The page's own canvas stays on top as the transparent
   drag/hover surface, so interaction and tooltips are unchanged. */
function makeWeatherGlobeGL(glc,onLost){
 const gl=glc.getContext('webgl',{alpha:true,antialias:true,depth:false,
   stencil:false,powerPreference:'low-power'})||
  glc.getContext('experimental-webgl',{alpha:true,antialias:true,depth:false,stencil:false});
 if(!gl)return null;
 function shader(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);
  gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){gl.deleteShader(s);return null;}
  return s;}
 function program(vs,fs){const v=shader(gl.VERTEX_SHADER,vs),f=shader(gl.FRAGMENT_SHADER,fs);
  if(!v||!f)return null;
  const p=gl.createProgram();gl.attachShader(p,v);gl.attachShader(p,f);gl.linkProgram(p);
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))return null;
  const out={p};
  for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_ATTRIBUTES);i++){
   const a=gl.getActiveAttrib(p,i);out[a.name]=gl.getAttribLocation(p,a.name);}
  for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i++){
   const u=gl.getActiveUniform(p,i);out[u.name]=gl.getUniformLocation(p,u.name);}
  return out;}
 const SPHERE=program(`
  attribute vec3 aPos;attribute vec2 aUv;
  uniform mat3 uRot;uniform float uScale;
  varying vec2 vUv;varying vec3 vN;
  void main(){vUv=aUv;vN=uRot*aPos;
   gl_Position=vec4(vN.xy*uScale,0.0,1.0);}`,`
  precision mediump float;
  uniform sampler2D uTex;uniform vec3 uSun;
  varying vec2 vUv;varying vec3 vN;
  void main(){
   vec3 n=normalize(vN);
   if(n.z<0.0)discard; // no depth buffer: drop the far hemisphere
   vec3 col=texture2D(uTex,vUv).rgb;
   float day=smoothstep(-0.30,0.42,dot(n,uSun));
   col*=mix(0.36,1.0,day);
   col=mix(col,col*vec3(0.70,0.84,1.20),1.0-day);
   col*=0.94+0.10*max(n.z,0.0);
   float rim=pow(1.0-max(n.z,0.0),3.0);
   col+=vec3(0.25,0.50,0.85)*rim*0.32*(0.35+0.65*day);
   gl_FragColor=vec4(col,1.0);}`);
 const HALO=program(`
  attribute vec2 aP;varying vec2 vP;
  void main(){vP=aP;gl_Position=vec4(aP,0.0,1.0);}`,`
  precision mediump float;varying vec2 vP;uniform float uScale;
  void main(){float r=length(vP)/uScale;
   float a=pow(max(0.0,1.0-r/1.22),3.0)*0.28;
   gl_FragColor=vec4(vec3(0.16,0.38,0.75)*a,a);}`);
 if(!SPHERE||!HALO)return null;
 const D2R=Math.PI/180;
 const llVec=(lon,lat)=>{const lo=lon*D2R,la=lat*D2R;
  return [Math.cos(la)*Math.sin(lo),Math.sin(la),Math.cos(la)*Math.cos(lo)];};
 function buf(data,target=gl.ARRAY_BUFFER){const b=gl.createBuffer();
  gl.bindBuffer(target,b);gl.bufferData(target,data,gl.STATIC_DRAW);return b;}
 const NLON=96,NLAT=64,sph=[],idx=[];
 for(let j=0;j<=NLAT;j++){const lat=90-180*j/NLAT;
  for(let i=0;i<=NLON;i++){const lon=-180+360*i/NLON;
   sph.push(...llVec(lon,lat),i/NLON,j/NLAT);}}
 for(let j=0;j<NLAT;j++)for(let i=0;i<NLON;i++){
  const a=j*(NLON+1)+i,b=a+1,c=a+NLON+1,d=c+1;idx.push(a,c,b,b,c,d);}
 const sphBuf=buf(new Float32Array(sph));
 const idxBuf=buf(new Uint16Array(idx),gl.ELEMENT_ARRAY_BUFFER);
 const quadBuf=buf(new Float32Array([-1,-1,1,-1,-1,1,1,1]));
 const tex=gl.createTexture();let size=0,dead=false,lastRot=[100,-25];
 function setTexture(texC){
  if(dead)return;
  gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,texC);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  render(lastRot);}
 function resize(n,dpr){size=n;
  glc.width=n*dpr;glc.height=n*dpr;
  glc.style.width=glc.style.height=n+'px';
  gl.viewport(0,0,n*dpr,n*dpr);render(lastRot);}
 function attr(prog,name,b,n,stride=0,off=0){const loc=prog[name];if(loc==null||loc<0)return;
  gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc,n,gl.FLOAT,false,stride,off);}
 function render(rot){
  if(dead||!size)return;lastRot=rot;
  // Same rotation as makeGlobeGL / d3 orthographic rotate(rot).
  const th=rot[0]*D2R,al=-rot[1]*D2R;
  const c=Math.cos(th),s=Math.sin(th),ca=Math.cos(al),sa=Math.sin(al);
  const m=new Float32Array([c,sa*s,-ca*s, 0,ca,sa, s,-sa*c,ca*c]);
  const scale=(size-12)/size;
  const sun=WeatherGlobe.sunPos(),sv=llVec(sun[0],sun[1]);
  const sunR=[m[0]*sv[0]+m[3]*sv[1]+m[6]*sv[2],
              m[1]*sv[0]+m[4]*sv[1]+m[7]*sv[2],
              m[2]*sv[0]+m[5]*sv[1]+m[8]*sv[2]];
  gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
  gl.disable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE);
  gl.useProgram(HALO.p);attr(HALO,'aP',quadBuf,2);
  gl.uniform1f(HALO.uScale,scale);
  gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  gl.blendFunc(gl.ONE,gl.ZERO);
  gl.useProgram(SPHERE.p);
  attr(SPHERE,'aPos',sphBuf,3,20,0);attr(SPHERE,'aUv',sphBuf,2,20,12);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,idxBuf);
  gl.uniformMatrix3fv(SPHERE.uRot,false,m);
  gl.uniform1f(SPHERE.uScale,scale);
  gl.uniform3fv(SPHERE.uSun,sunR);
  gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.uniform1i(SPHERE.uTex,0);
  gl.drawElements(gl.TRIANGLES,idx.length,gl.UNSIGNED_SHORT,0);}
 glc.addEventListener('webglcontextlost',e=>{e.preventDefault();
  if(dead)return;dead=true;if(onLost)onLost();});
 return {setTexture,resize,render};}
