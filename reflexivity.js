// Reflexivity — how a price shock reverberates.
//
// A shock does not stop at the first price. Oil lifts fertilizer,
// diesel and freight; those lift corn and wheat months later; food and
// energy lift inflation; inflation lifts wage demands and policy rates;
// wages feed back into prices, rates feed back into demand — and the
// wave returns to the good it started in. This is a small linear
// propagation model with estimated + declared coefficients and lags, drawn as
// soft, irregular translucent nebula-blobs sized by economic
// importance, suspended in a point cloud and joined by curved,
// tapered currents — thicker where the channel matters more, with
// faint pulses drifting the way the push runs. The point cloud is
// NOT there at stasis: it appears only when the user plays the
// shock, as a Regal Labs-style water drop landing on the shocked
// blob — expanding concentric rings displace and brighten the
// points as the wavefront passes, and when the ripple reaches
// another blob, that blob brightens, changes and sends its own
// secondary ripple back out toward the others.
// Illustrative arithmetic, not a
// forecast: 16 of 40 coefficients are estimated from data by local
// projections, the rest are declared assumptions where the data cannot
// identify the channel (see page methodology + coefficient table).
(function(){
"use strict";
// weight: rough annual flow / channel size, $ trillions — globe size is
// log-scaled from it, so inflation (the whole consumption basket) is
// biggest and a single grain market is small. Declared approximations.
const NODES=[
 {id:"oil",label:"Oil",x:.145,y:.40,weight:2.8,unit:"%",tau:9,rho:.55,
  note:"≈85 Mbbl/d burned; ~$2.8T/yr at recent prices"},
 {id:"gas",label:"Natural gas",x:.145,y:.72,weight:1.1,unit:"%",tau:7,rho:.55,
  note:"heating, power and fertilizer feedstock"},
 {id:"freight",label:"Freight",x:.355,y:.17,weight:.8,unit:"%",tau:6,rho:.55,
  note:"shipping and trucking — everything travels"},
 {id:"fertilizer",label:"Fertilizer",x:.355,y:.84,weight:.25,unit:"%",tau:8,rho:.55,
  note:"gas + oil in, harvests out"},
 {id:"wheat",label:"Wheat",x:.52,y:.40,weight:.23,unit:"%",tau:12,rho:.55,
  note:"≈829 MMT/yr; bread is politically loud"},
 {id:"corn",label:"Corn",x:.52,y:.72,weight:.25,unit:"%",tau:12,rho:.55,
  note:"≈1,282 MMT/yr; feed, fuel and food"},
 {id:"chips",label:"Chips",x:.695,y:.20,weight:.65,unit:"%",tau:10,rho:.55,
  note:"≈$2.1T/yr run-rate (WSTS Oct 2026 ×12); inside everything"},
 {id:"copper",label:"Copper",x:.695,y:.84,weight:.35,unit:"%",tau:12,rho:.55,
  note:"≈28.6 Mt/yr refined; grid and building"},
 {id:"wages",label:"Wages",x:.865,y:.15,weight:55,unit:"pp",tau:18,rho:.85,
  note:"labour income — the slow, sticky channel"},
 {id:"inflation",label:"Inflation",x:.865,y:.50,weight:70,unit:"pp",tau:18,rho:.60,
  note:"the whole consumption basket repricing"},
 {id:"rates",label:"Policy rates",x:.865,y:.85,weight:30,unit:"pp",tau:18,rho:.80,
  note:"central banks lean against the wave"},
];
const byId={};NODES.forEach(n=>byId[n.id]=n);
// Edges: [from,to,coefficient,lagMonths,channel,sigma,source].
// Commodity->commodity coefficients are % per %; commodity->inflation
// are pp per % (basket weight x pass-through); macro->commodity are
// % per pp. sigma = Monte Carlo lognormal sigma for that coefficient,
// from estimation uncertainty where estimated, wider where declared.
// source: "estimated" = local-projection calibrated (see
// build_reflexivity_coefs.py / monitors/data/reflexivity_coefs.json),
// "declared" = LP could not identify it (null, wrong sign, or common-
// factor/demand contamination), so the round assumption stays, labelled.
const EDGES=[
 ["oil","gas",0.6833,2,"substitution, power burn",0.35,"estimated"],
 ["gas","oil",0.1916,2,"fuel switching",0.45,"estimated"],
 ["oil","fertilizer",0.2454,1,"diesel, ammonia energy",0.45,"estimated"],
 ["gas","fertilizer",0.2405,2,"ammonia feedstock",0.25,"estimated"],
 ["oil","freight",0.2293,1,"bunker fuel, diesel",0.22,"estimated"],
 ["fertilizer","corn",0.3599,4,"next planting",0.5,"estimated"],
 ["fertilizer","wheat",0.3599,4,"next planting",0.5,"estimated"],
 ["freight","corn",0.05,2,"delivered cost",0.5,"declared"],
 ["freight","wheat",0.05,2,"delivered cost",0.5,"declared"],
 ["freight","chips",0.04,2,"delivered cost",0.5,"declared"],
 ["freight","copper",0.05,2,"delivered cost",0.6,"declared"],
 ["oil","corn",0.09,2,"diesel & freight (site cross-feed)",0.45,"declared"],
 ["oil","wheat",0.0946,2,"diesel & freight (site cross-feed)",0.45,"estimated"],
 ["oil","chips",0.014,2,"fab power & freight",0.5,"estimated"],
 ["oil","copper",0.055,2,"mine diesel & power",0.5,"declared"],
 ["copper","chips",0.0528,3,"boards, wiring, cooling",0.5,"estimated"],
 ["chips","copper",0.06,4,"data centres, grid gear",0.6,"declared"],
 ["corn","wheat",0.1,3,"feed & acreage substitution",0.5,"declared"],
 ["wheat","corn",0.08,3,"acreage substitution",0.5,"declared"],
 ["oil","inflation",0.0354,1,"energy basket, fast",0.28,"estimated"],
 ["gas","inflation",0.0147,2,"heating & power bills",0.34,"estimated"],
 ["corn","inflation",0.0084,8,"feed → meat, dairy, processed food",0.23,"estimated"],
 ["wheat","inflation",0.0078,8,"bread & flour",0.23,"estimated"],
 ["chips","inflation",0.003,4,"electronics & goods",0.6,"declared"],
 ["copper","inflation",0.002,5,"building & durables",0.6,"declared"],
 ["freight","inflation",0.004,3,"delivered everything",0.6,"declared"],
 ["fertilizer","inflation",0.002,6,"via food, slow",0.5,"declared"],
 ["inflation","wages",0.4509,8,"catch-up demands, contracts",0.5,"estimated"],
 ["wages","inflation",0.35,3,"unit labour costs, services",0.5,"declared"],
 ["inflation","rates",0.3699,4,"central-bank reaction",0.5,"estimated"],
 ["rates","inflation",-0.18,6,"demand cooling",0.6,"declared"],
 ["rates","oil",-3.5,6,"demand destruction",0.6,"declared"],
 ["rates","corn",-2,6,"demand & dollar",0.6,"declared"],
 ["rates","wheat",-2,6,"demand & dollar",0.6,"declared"],
 ["rates","chips",-5,6,"capex & consumer credit",0.6,"declared"],
 ["rates","copper",-6,6,"construction & grid finance",0.6,"declared"],
 ["wages","oil",2,6,"household demand",0.6,"declared"],
 ["wages","corn",1.5,6,"food demand",0.6,"declared"],
 ["inflation","oil",1.5,3,"expectations, hoarding, nominal drift",0.6,"declared"],
 ["inflation","copper",2,3,"real-asset demand",0.6,"declared"],
];
const MONTHS=24; // two years — a year truncates the wage/rate tail
// Simulate monthly deviations from baseline. impulses: {nodeId: % price
// jump at month 0} for physical nodes (pp for wages/inflation/rates).
// Duration: the fundamental shock is held at full strength through
// month `duration`, then reverts exponentially with the node's tau
// (spare capacity, rerouting, next harvest eroding it). Each month
// every node moves partway (1-rho) toward fundamental + sum of
// lagged channel contributions.
function simulate(impulses,duration=3,perturb=null){
  const d=[];
  for(let t=0;t<=MONTHS;t++){
    const row={};
    NODES.forEach(n=>{
      const tau=perturb&&perturb.tau[n.id]?perturb.tau[n.id]:n.tau;
      const fund=(impulses[n.id]||0)*(t<=duration?1:Math.exp(-(t-duration)/tau));
      if(t===0){
        // Inflation prints immediately: fast energy pass-through only.
        row[n.id]=n.id==="inflation"
          ? .013*(impulses.oil||0)+.003*(impulses.gas||0)+(impulses.inflation||0)
          : (impulses[n.id]||0);
        return;
      }
      let target=fund;
      EDGES.forEach(([from,to,coef,lag],ei)=>{
        if(to!==n.id)return;
        const src=t>=lag?(d[t-lag][from]||0):0; // pre-shock deviation is 0
        target+=coef*(perturb?perturb.coef[ei]:1)*src;
      });
      const rho=perturb&&perturb.rho[n.id]!=null?perturb.rho[n.id]:n.rho;
      row[n.id]=rho*d[t-1][n.id]+(1-rho)*target;
    });
    d.push(row);
  }
  return d;
}
// Monte Carlo bands: seeded paths perturbing channel coefficients
// (lognormal, per-edge sigma from estimation uncertainty -- tight for
// estimated oil/gas/food channels, wide for declared ones -- sign
// preserved), revert taus (sigma 0.20)
// and stickiness rho (+-0.05). Same duration shape every path, so a
// longer-held shock widens and lifts the band. Middle 80% shown.
function monteCarlo(impulses,duration=3,paths=240){
  let seed=1234567;
  const rnd=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648;};
  const gauss=()=>{let u=0,v=0;while(!u)u=rnd();while(!v)v=rnd();
    return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);};
  const runs=[];
  for(let i=0;i<paths;i++){
    const perturb={coef:EDGES.map(e=>Math.exp(gauss()*(e[5]||.35))),tau:{},rho:{}};
    NODES.forEach(n=>{perturb.tau[n.id]=n.tau*Math.exp(gauss()*.20);
      perturb.rho[n.id]=Math.min(.95,Math.max(.2,n.rho+gauss()*.05));});
    runs.push(simulate(impulses,duration,perturb));
  }
  const band={};
  NODES.forEach(n=>{band[n.id]=[];
    for(let t=0;t<=MONTHS;t++){
      const vals=runs.map(r=>r[t][n.id]).sort((a,b)=>a-b);
      band[n.id].push({lo:vals[Math.floor(.1*paths)],hi:vals[Math.floor(.9*paths)-1]});
    }});
  const infPeaks=runs.map(r=>Math.max(...r.map(row=>row.inflation))).sort((a,b)=>a-b);
  band.inflationPeak={lo:infPeaks[Math.floor(.1*paths)],hi:infPeaks[Math.floor(.9*paths)-1]};
  return band;
}
function peaks(d){
  const out={};
  NODES.forEach(n=>{
    let peak=0,at=0;
    d.forEach((row,t)=>{if(Math.abs(row[n.id])>Math.abs(peak)){peak=row[n.id];at=t;}});
    out[n.id]={peak,at,final:d[MONTHS][n.id]};
  });
  return out;
}
if(typeof module!=="undefined"&&module.exports){
  module.exports={NODES,EDGES,simulate,monteCarlo,peaks,MONTHS};return;
}

// ---- Page ----
const $=id=>document.getElementById(id);
const fmt=(v,unit)=>((v>=0?"+":"")+v.toFixed(Math.abs(v)>=10?0:1)+
  (unit==="pp"?" pp":"%"));
let localImpulses={oil:50};
let localLabel="Starting example: oil +50%";
let currentImpulses={...localImpulses};
let duration=3;
try{const qd=parseInt(new URLSearchParams(location.search).get("duration"));
  if([1,3,6,12,24].includes(qd))duration=qd;
  else{const sd=parseInt(localStorage.getItem("ocw-reflexivity-duration"));
    if([1,3,6,12,24].includes(sd))duration=sd;}}catch(e){}
let sim=simulate(localImpulses,duration),pk=peaks(sim),mcBand=monteCarlo(localImpulses,duration);
let monthF=0,playing=false,lastTs=0,hover=null,pinned=null,endHoldUntil=0;
let hoverEdge=null,pinnedEdge=null,edgeGeom=[];
// Ripple emissions: one per globe per month it actually changes.
// Amplitude is that month's change, normalised and soft-capped;
// sign is the sign of the globe's level, so a decaying positive
// shock still sheds a rising (purple) wave, just a weaker one, and
// a collapse sheds salmon. This is what makes the cascade honest:
// oil emits at month 0, fertilizer/freight/gas start emitting at
// month 1 when the wave reaches them, food a month or two later,
// wages much later still — each globe the ripple reaches changes
// and sends ripples of its own back out toward the others.
let emissions=[];
function buildEmissions(){
  emissions=[];
  NODES.forEach(n=>{
    const scale=n.unit==="pp"?.18:6;
    for(let t=0;t<=MONTHS;t++){
      const prev=t===0?0:sim[t-1][n.id];
      const ch=sim[t][n.id]-prev;
      const amp=Math.tanh(Math.abs(ch)/scale);
      if(amp<.10)continue;
      emissions.push({id:n.id,t,amp,
        sign:sim[t][n.id]<0?-1:1});
    }
  });
}
buildEmissions();
// The point cloud itself: a sparse jittered grid filling the stage,
// cached per size. Points are the medium the ripples travel through;
// fewer, brighter points make each crest easier to follow by eye.
let cloudCache={key:"",pts:[]};
function pointCloud(W,H){
  const spacing=W<560?15:17;
  const key=W+"x"+H+"x"+spacing;
  if(cloudCache.key===key)return cloudCache.pts;
  const hash=(a,b)=>{const s=Math.sin(a*127.1+b*311.7)*43758.5453;
    return s-Math.floor(s);};
  const pts=[];
  for(let gy=spacing*.5,i=0;gy<H;gy+=spacing,i++)
    for(let gx=spacing*.5,j=0;gx<W;gx+=spacing,j++){
      const x=gx+(hash(i,j)-.5)*spacing*.85;
      const y=gy+(hash(j,i+40)-.5)*spacing*.85;
      // Gentle vignette: the field thins toward the edges.
      const ex=Math.min(x,W-x)/W,ey=Math.min(y,H-y)/H;
      const edge=Math.min(1,Math.min(ex,ey)*7);
      pts.push({x,y,seed:hash(i+90,j+7),
        base:.14+.20*hash(j+13,i+71)*edge,
        r:.45+.4*hash(i+31,j+57)});
    }
  cloudCache={key,pts};
  return pts;
}
const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
// Mouse wake: moving across the cloud stirs it like water — the
// cursor sheds slow ripples that travel through the same point
// field the shock does, and points near the cursor drift aside.
// (Kelly pointed at the peptide-shopify-theme homepage effect;
// that repo contains no canvas code, so this is the same idea
// built into this cloud.)
let mouseRipples=[],mousePos=null,lastRipple={x:-999,y:-999,t:0};
// Pond visibility (Kelly): no point cloud before/at stasis. It fades
// in only when Play triggers the shock; moving a lever or changing
// duration resets to stasis and the cloud goes away until Play again.
let pondOn=false,pondFade=0,dropWaves=[];
function triggerDrops(now){
  dropWaves=[];
  Object.entries(currentImpulses).forEach(([id,v])=>{
    if(!byId[id]||!v)return;
    const scale=byId[id].unit==="pp"?.5:25;
    dropWaves.push({id,t0:now,amp:.9+.6*Math.tanh(Math.abs(v)/scale),
      sign:v<0?-1:1});
  });
  if(!dropWaves.length)dropWaves.push({id:"oil",t0:now,amp:1.4,sign:1});
}
let mx=.5,my=.42,smx=.5,smy=.42; // hero cloud, verbatim follow

// ---- WebGL pond (upgrade #1) ----
// Raw WebGL, no libraries. A GPU canvas sits behind the 2D stage
// canvas and draws only the medium: thousands of point sprites
// displaced and brightened by the very same wave list the CPU cloud
// used (model emissions, idle ripples, mouse wake), plus a soft
// radial glow under each nebula blob. Blobs, currents, labels and
// all picking stay on the 2D layer above, untouched, so the model,
// tinker, Play/Save, charts, table and hover explanations behave
// exactly as before. If WebGL is unavailable, fails to compile, or
// the context is lost, glOK stays/goes false, the GL canvas hides,
// and draw() runs the original CPU point cloud — the fallback is
// the previous page, not a degraded sketch. ?gl=0 forces it.
let glOK=false,glCtx=null,glPts=null,glGlow=null,glFrame=null,glBlobs=[];
let glPtBuf=null,glQuadBuf=null,glPointCount=0,glPointKey="";
let glSpacingMul=1,glSlowRun=0,glLastRender=0,glRenderCount=0;
const GL_MAX_WAVES=28;
const GL_PTS_VS=`
attribute vec2 a_pos;
attribute vec3 a_misc;
uniform vec2 u_res;
uniform float u_time,u_dpr,u_packetW,u_reduced,u_sway,u_mouseOn,u_pond;
uniform vec2 u_mouse;
uniform vec4 u_waves[${GL_MAX_WAVES}];
varying vec3 v_c;
varying float v_a;
void main(){
  vec2 p=a_pos*u_res;
  float seed=a_misc.x;
  float t=u_time;
  vec2 d=vec2(0.0);
  if(u_reduced<0.5){
    d.x=u_sway+sin(t/1.6+seed*39.0)*1.4
      +sin(t/11.0+p.y*0.0075+p.x*0.0022)*0.85;
    d.y=cos(t/6.2+seed*53.0)*0.8
      +cos(t/13.0+p.x*0.0063-p.y*0.0018)*0.75;
  }
  float energy=0.0;
  float signedE=0.0;
  for(int i=0;i<${GL_MAX_WAVES};i++){
    vec4 w=u_waves[i];
    float amp=abs(w.w);
    if(amp<0.003)continue;
    vec2 v=p-w.xy;
    float dist=length(v)+0.001;
    float z=(dist-w.z)/u_packetW;
    if(z<-3.4||z>3.0)continue;
    // Regal water-drop: concentric rings trailing the front, like a
    // real drop on a pond (homepage splash shader, same constants:
    // ring spacing ~60px, displacement ring*decay*9).
    float ring=sin((dist-w.z)*0.105);
    float decay=amp*exp(-1.15*z*z);
    float a=decay*(0.38+0.62*ring);
    if(a<0.004&&abs(ring*decay)<0.01)continue;
    energy+=max(a,0.0);
    signedE+=sign(w.w)*max(a,0.0);
    d+=v/dist*(ring*decay*9.0*sign(w.w));
  }
  if(u_mouseOn>0.5&&u_reduced<0.5){
    vec2 v=p-u_mouse;
    float dist=length(v)+0.001;
    if(dist<150.0){
      d+=v/dist*(exp(-dist/62.0)*3.5);
      energy+=exp(-dist/70.0)*0.18;
    }
  }
  float dm=length(d);
  if(dm>13.0)d*=13.0/dm;
  vec2 q=p+d;
  gl_Position=vec4(q.x/u_res.x*2.0-1.0,1.0-q.y/u_res.y*2.0,0.0,1.0);
  float tw=u_reduced>0.5?1.0:0.92+0.16*sin(t/1.9+seed*47.0);
  v_a=u_pond*min(0.95,(a_misc.y+min(0.8,energy*1.25))*tw);
  float lift=min(1.0,energy*1.45);
  // White dots only (Kelly) — no purple/blue hue shift.
  v_c=vec3(1.0);
  float size=a_misc.z*(1.0+min(1.3,energy))*2.0;
  gl_PointSize=max(1.0,size*1.55*u_dpr);
}`;
const GL_PTS_FS=`
precision mediump float;
varying vec3 v_c;
varying float v_a;
void main(){
  vec2 c=gl_PointCoord-0.5;
  float d2=dot(c,c)*4.0;
  float a=v_a*(exp(-d2*9.0)+0.28*exp(-d2*2.6));
  if(a<0.003)discard;
  gl_FragColor=vec4(v_c*a,a);
}`;
const GL_GLOW_VS=`
attribute vec2 a_corner;
uniform vec2 u_res;
varying vec2 v_px;
void main(){
  v_px=vec2((a_corner.x*0.5+0.5)*u_res.x,
            (0.5-a_corner.y*0.5)*u_res.y);
  gl_Position=vec4(a_corner,0.0,1.0);
}`;
const GL_GLOW_FS=`
precision mediump float;
uniform vec2 u_res;
uniform float u_pond;
uniform vec4 u_blobs[11];
varying vec2 v_px;
void main(){
  vec3 col=vec3(0.0);
  float a=0.0;
  vec2 ctr=u_res*vec2(0.5,0.48);
  vec2 cv=v_px-ctr;
  float pond=exp(-dot(cv,cv)/pow(0.58*max(u_res.x,u_res.y),2.0));
  col+=vec3(0.10,0.20,0.36)*pond*0.05*u_pond;
  a+=pond*0.05*u_pond;
  for(int i=0;i<11;i++){
    vec4 b=u_blobs[i];
    if(b.z<1.0)continue;
    vec2 v=v_px-b.xy;
    float fall=exp(-dot(v,v)/pow(1.55*b.z,2.0));
    float depth=clamp(b.w,0.0,1.0);
    float ga=fall*(0.045+0.11*depth);
    col+=mix(vec3(0.10,0.22,0.38),vec3(0.32,0.50,0.74),depth)*ga;
    a+=ga;
  }
  a=min(a,0.4);
  gl_FragColor=vec4(col,a);
}`;
function glCompile(gl,type,src){
  const s=gl.createShader(type);
  gl.shaderSource(s,src);gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){
    gl.deleteShader(s);return null;
  }
  return s;
}
function glProgram(gl,vs,fs){
  const v=glCompile(gl,gl.VERTEX_SHADER,vs);
  const f=glCompile(gl,gl.FRAGMENT_SHADER,fs);
  if(!v||!f)return null;
  const p=gl.createProgram();
  gl.attachShader(p,v);gl.attachShader(p,f);gl.linkProgram(p);
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))return null;
  const out={p};
  const nA=gl.getProgramParameter(p,gl.ACTIVE_ATTRIBUTES);
  for(let i=0;i<nA;i++){
    const info=gl.getActiveAttrib(p,i);
    out[info.name]=gl.getAttribLocation(p,info.name);
  }
  const nU=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);
  for(let i=0;i<nU;i++){
    const info=gl.getActiveUniform(p,i);
    out[info.name.replace(/\[0\]$/,"")]=
      gl.getUniformLocation(p,info.name);
  }
  return out;
}
function initGL(){
  try{
    if(new URLSearchParams(location.search).get("gl")==="0")return;
    const cv=$("waves-gl");
    if(!cv)return;
    const opts={alpha:true,antialias:false,depth:false,stencil:false,
      powerPreference:"low-power"};
    const gl=cv.getContext("webgl",opts)||
      cv.getContext("experimental-webgl",opts);
    if(!gl)return;
    glPts=glProgram(gl,GL_PTS_VS,GL_PTS_FS);
    glGlow=glProgram(gl,GL_GLOW_VS,GL_GLOW_FS);
    if(!glPts||!glGlow){cv.style.display="none";return;}
    glCtx=gl;
    glPtBuf=gl.createBuffer();
    glQuadBuf=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,glQuadBuf);
    gl.bufferData(gl.ARRAY_BUFFER,
      new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
    cv.addEventListener("webglcontextlost",e=>{
      e.preventDefault();
      glOK=false;cv.style.display="none";
      window.__reflexivityGL={active:false,points:0,
        fallback:"context-lost"};
    });
    glOK=true;
    window.__reflexivityGL={active:true,points:0};
  }catch(e){glOK=false;}
}
function ensureGLPoints(gl,W,H){
  const mobile=W<560;
  let spacing=(mobile?7.5:7)*glSpacingMul;
  // Cap the field so a huge stage cannot ask for unbounded points.
  const cap=mobile?9000:24000;
  while((W/spacing)*(H/spacing)>cap)spacing*=1.12;
  const key=Math.round(W/40)+"x"+Math.round(H/40)+"x"+
    spacing.toFixed(2);
  if(key===glPointKey&&glPointCount)return;
  const hash=(a,b)=>{const s=Math.sin(a*127.1+b*311.7)*43758.5453;
    return s-Math.floor(s);};
  const data=[];
  for(let gy=spacing*.5,i=0;gy<H;gy+=spacing,i++)
    for(let gx=spacing*.5,j=0;gx<W;gx+=spacing,j++){
      const x=gx+(hash(i,j)-.5)*spacing*.9;
      const y=gy+(hash(j,i+40)-.5)*spacing*.9;
      const ex=Math.min(x,W-x)/W,ey=Math.min(y,H-y)/H;
      const edge=Math.min(1,Math.min(ex,ey)*7);
      data.push(x/W,y/H,hash(i+90,j+7),
        .055+.085*hash(j+13,i+71)*edge,
        .42+.36*hash(i+31,j+57));
    }
  gl.bindBuffer(gl.ARRAY_BUFFER,glPtBuf);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),
    gl.STATIC_DRAW);
  glPointCount=data.length/5;
  glPointKey=key;
  if(window.__reflexivityGL)
    window.__reflexivityGL.points=glPointCount;
}
function renderGL(){
  const cv=$("waves-gl");
  if(!cv||!glCtx||!glFrame)return;
  const gl=glCtx,W=glFrame.W,H=glFrame.H;
  // Adaptive density: if frames run slow for a sustained stretch
  // (weak phone GPU), thin the field a step at a time rather than
  // janking the page. Two steps max; the pond stays a pond.
  const nowMs=performance.now();
  if(glLastRender&&++glRenderCount>40&&glSpacingMul<2){
    if(nowMs-glLastRender>26){
      if(++glSlowRun>70){glSpacingMul*=1.45;glSlowRun=0;
        glPointKey="";}
    }else glSlowRun=0;
  }
  glLastRender=nowMs;
  const dpr=Math.min(W<560?1.5:2,window.devicePixelRatio||1);
  const pw=Math.round(W*dpr),ph=Math.round(H*dpr);
  if(cv.width!==pw||cv.height!==ph){cv.width=pw;cv.height=ph;}
  gl.viewport(0,0,pw,ph);
  gl.clearColor(0,0,0,0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE,gl.ONE); // premultiplied additive glow
  ensureGLPoints(gl,W,H);
  // Soft nebula glow under the blobs.
  gl.useProgram(glGlow.p);
  gl.uniform2f(glGlow.u_res,W,H);
  gl.uniform1f(glGlow.u_pond,glFrame.pondFade);
  const blobData=new Float32Array(44);
  glBlobs.slice(0,11).forEach((b,i)=>{
    blobData[i*4]=b.x;blobData[i*4+1]=b.y;
    blobData[i*4+2]=b.r;blobData[i*4+3]=b.depth*b.dim;
  });
  gl.uniform4fv(glGlow.u_blobs,blobData);
  gl.bindBuffer(gl.ARRAY_BUFFER,glQuadBuf);
  gl.enableVertexAttribArray(glGlow.a_corner);
  gl.vertexAttribPointer(glGlow.a_corner,2,gl.FLOAT,false,0,0);
  gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  gl.disableVertexAttribArray(glGlow.a_corner);
  // The point cloud and its ripples. The CPU wave list can hold
  // more fronts than the shader takes; the strongest carry the
  // picture, so keep those (idle ripples yield to shock ripples).
  const waves=glFrame.waves.slice()
    .sort((a,b)=>Math.abs(b.amp)-Math.abs(a.amp))
    .slice(0,GL_MAX_WAVES);
  const waveData=new Float32Array(GL_MAX_WAVES*4);
  waves.forEach((w,i)=>{
    waveData[i*4]=w.x;waveData[i*4+1]=w.y;
    waveData[i*4+2]=w.R;waveData[i*4+3]=w.amp*w.sign;
  });
  gl.useProgram(glPts.p);
  gl.uniform2f(glPts.u_res,W,H);
  gl.uniform1f(glPts.u_time,glFrame.nowEff/1000);
  gl.uniform1f(glPts.u_dpr,dpr);
  gl.uniform1f(glPts.u_packetW,glFrame.packetW);
  gl.uniform1f(glPts.u_reduced,reduced?1:0);
  gl.uniform1f(glPts.u_sway,reduced?0:(smx-.5)*W*.045);
  gl.uniform1f(glPts.u_mouseOn,glFrame.mouse?1:0);
  gl.uniform1f(glPts.u_pond,glFrame.pondFade);
  gl.uniform2f(glPts.u_mouse,
    glFrame.mouse?glFrame.mouse.x:0,glFrame.mouse?glFrame.mouse.y:0);
  gl.uniform4fv(glPts.u_waves,waveData);
  gl.bindBuffer(gl.ARRAY_BUFFER,glPtBuf);
  gl.enableVertexAttribArray(glPts.a_pos);
  gl.vertexAttribPointer(glPts.a_pos,2,gl.FLOAT,false,20,0);
  gl.enableVertexAttribArray(glPts.a_misc);
  gl.vertexAttribPointer(glPts.a_misc,3,gl.FLOAT,false,20,8);
  gl.drawArrays(gl.POINTS,0,glPointCount);
  gl.disableVertexAttribArray(glPts.a_pos);
  gl.disableVertexAttribArray(glPts.a_misc);
}

function tinkerImpulses(){
  if(!window.Tinker||!Tinker.active())return null;
  const imp={};
  ["oil","corn","wheat","chips","copper"].forEach(k=>{
    const e=Tinker.effectivePrice(k);
    if(e)imp[k]=e.mid;
  });
  if(imp.oil)imp.gas=imp.gas||imp.oil*.45;
  if(Tinker.state.wages)imp.wages=Tinker.state.wages;
  if(Tinker.state.shelter)imp.inflation=(imp.inflation||0)+Tinker.state.shelter*.33;
  return Object.keys(imp).length?imp:null;
}
function recompute(){
  const ti=tinkerImpulses();
  const imp=ti||localImpulses;
  currentImpulses={...imp};
  sim=simulate(imp,duration);pk=peaks(sim);mcBand=monteCarlo(imp,duration);buildEmissions();
  document.querySelectorAll("[data-duration]").forEach(b=>{
    const on=parseInt(b.dataset.duration)===duration;
    b.classList.toggle("on",on);b.setAttribute("aria-pressed",on);});
  $("shock-note").innerHTML=ti
    ?"<b>Your shock:</b> "+
      Object.entries(imp).map(([k,v])=>byId[k].label+" "+fmt(v,byId[k].unit)).join(" · ")+
      " · held "+duration+" month"+(duration===1?"":"s")+", then fading"
    :"<b>"+localLabel+"</b>, held "+duration+" month"+(duration===1?"":"s")+
      " then fading — move a lever or pick a shock to make it yours.";
  drawChart();drawMacro();drawTable();
  $("scrub").value=Math.round(monthF);
}
function radius(n,W){
  const base=17+15*Math.log10(n.weight+1);
  return base*Math.min(1.15,Math.max(.62,W/980));
}
function levelAt(id,t){
  const t0=Math.floor(t),t1=Math.min(MONTHS,t0+1),f=t-t0;
  return sim[t0][id]*(1-f)+sim[t1][id]*f;
}
function draw(now){
  const cv=$("waves");if(!cv)return;
  const W=cv.clientWidth,H=cv.clientHeight;
  if(!W)return;
  const dpr=Math.min(2,window.devicePixelRatio||1);
  if(cv.width!==W*dpr){cv.width=W*dpr;cv.height=H*dpr;}
  const ctx=cv.getContext("2d");ctx.setTransform(dpr,0,0,dpr,0,0);
  ctx.clearRect(0,0,W,H);
  const t=monthF;
  const nowEff=reduced?0:now;
  // Blobs drift almost imperceptibly, each on its own slow cycle, as
  // if suspended in the cloud rather than pinned to a grid. The
  // currents and ripples use the same drifted positions, so nothing
  // detaches. Reduced motion pins them.
  const pos={};NODES.forEach((n,i)=>{
    const drift=reduced?0:1;
    pos[n.id]={x:n.x*W+drift*Math.sin(nowEff/7400+i*2.39)*3.2,
      y:n.y*H+drift*Math.cos(nowEff/9100+i*1.71)*2.6,
      r:radius(n,W),seed:i*1.618+0.7};
  });
  // Hover adjacency: the active globe (hovered, or pinned by tap)
  // lights its neighbourhood — outgoing pushes purple, incoming
  // pushes cyan — and dims the rest of the graph.
  const active=pinned||hover;
  const activeEdge=pinnedEdge||hoverEdge;
  const neighbours=new Set();
  if(active)EDGES.forEach(([f,to])=>{
    if(f===active)neighbours.add(to);
    if(to===active)neighbours.add(f);
  });
  if(activeEdge){neighbours.add(activeEdge[0]);neighbours.add(activeEdge[1]);}
  // Deterministic pseudo-random in [0,1) so each particle keeps its
  // identity frame to frame — the cloud drifts, it does not flicker.
  const hash=(a,b)=>{const s=Math.sin(a*127.1+b*311.7)*43758.5453;
    return s-Math.floor(s);};
  // The point cloud, and the ripples travelling through it. Each
  // emission is a wavefront expanding from its sphere at a fixed
  // speed (in model months, so scrubbing replays the cascade);
  // points near the crest are displaced outward (inward for a
  // cooling wave), brightened and swollen, with a fainter wake
  // trailing behind the crest. Waves from different spheres
  // superpose, so
  // where they cross the field brightens — interference. The
  // shocked globe ripples first; as its wavefront reaches the next
  // globe, that globe has started changing in the model and emits
  // waves of its own, back out toward the others.
  const speed=Math.hypot(W,H)*.15;      // px per model month
  const packetW=Math.max(38,speed*.16); // broad packet: several concentric rings
  const waves=[];
  emissions.forEach(e=>{
    const age=t-e.t;
    if(age<0||age>8)return;
    const dim=((active||activeEdge)&&e.id!==active&&!neighbours.has(e.id))?.30:1;
    waves.push({id:e.id,x:pos[e.id].x,y:pos[e.id].y,R:age*speed,
      amp:e.amp*Math.exp(-age/3.4)*dim,sign:e.sign});
  });
  // Ambient idle: the cloud is always there and ever so slightly
  // moving, even paused or after the cascade finishes. Each blob
  // sheds a very faint, slow ripple on its own long cycle, staggered
  // so the field is never quite still and there is always a wave to
  // watch. These are atmosphere, not model — an order of magnitude
  // fainter than a shock ripple, and they stop while the cascade
  // itself is playing so the model's sequence stays legible.
  // The drop itself: real-time Regal ripple from the shocked blob,
  // 150px/s front, exp decay, gone in ~3.2s (splash constants).
  if(pondOn&&!reduced){
    dropWaves=dropWaves.filter(dr=>nowEff-dr.t0<3200);
    dropWaves.forEach(dr=>{
      const age=(nowEff-dr.t0)/1000;
      waves.push({id:dr.id,x:pos[dr.id].x,y:pos[dr.id].y,R:age*150,
        amp:dr.amp*Math.exp(-age*.6),sign:dr.sign});
    });
  }
  if(pondOn&&!playing&&!reduced){
    NODES.forEach((n,i)=>{
      const cycle=17;                       // seconds per idle ripple
      const age=((nowEff/1000)+i*2.63)%cycle;
      const fade=Math.sin(Math.PI*age/cycle);
      const dim=((active||activeEdge)&&n.id!==active&&!neighbours.has(n.id))?.30:1;
      waves.push({id:n.id,x:pos[n.id].x,y:pos[n.id].y,
        R:age*speed*.16,amp:.11*fade*dim,sign:1});
    });
  }
  if(pondOn&&!reduced&&mouseRipples.length){
    mouseRipples=mouseRipples.filter(r=>nowEff-r.t<6500);
    mouseRipples.forEach(r=>{
      const age=(nowEff-r.t)/1000;
      waves.push({id:"__mouse",x:r.x,y:r.y,R:age*42,
        amp:r.amp*Math.exp(-age/3.2),sign:1});
    });
  }
  smx+=(mx-smx)*.012;smy+=(my-smy)*.012; // cloud follows the mouse, slowly
  // Hand the same wave list to the GPU pond; when it is live the
  // CPU cloud below is skipped entirely (that is the fallback).
  // Pond spans the whole page (Kelly): GL canvas is fixed full-
  // viewport behind the content; wave/blob centres are stage
  // positions translated into viewport coordinates, so rings
  // spread across the entire page from the shocked blob.
  const rect=cv.getBoundingClientRect();
  glFrame={waves:waves.map(w=>({...w,x:w.x+rect.left,y:w.y+rect.top})),
    packetW,W:innerWidth,H:innerHeight,nowEff,pondFade,
    mouse:mousePos?{x:mousePos.x+rect.left,y:mousePos.y+rect.top}:null,
    ox:rect.left,oy:rect.top};
  glBlobs=[];
  if(!glOK&&pondFade>0.01){
  ctx.globalCompositeOperation="lighter";
  pointCloud(W,H).forEach(p=>{
    // Ambient drift: a slow coherent sway through the whole field,
    // plus each point's own small wander — alive at rest, never busy.
    let dx=(reduced?0:(smx-.5)*W*.045)+Math.sin(nowEff/1600+p.seed*39)*1.4+
      Math.sin(nowEff/11000+p.y*.0075+p.x*.0022)*.85;
    let dy=reduced?0:Math.cos(nowEff/6200+p.seed*53)*.8+
      Math.cos(nowEff/13000+p.x*.0063-p.y*.0018)*.75;
    let energy=0,signed=0;
    for(let wi=0;wi<waves.length;wi++){
      const w=waves[wi];
      const vx=p.x-w.x,vy=p.y-w.y;
      // Squared-distance annulus reject: most points are nowhere
      // near a given crest, and this keeps the field at 60fps.
      const d2=vx*vx+vy*vy,outer=w.R+3*packetW;
      if(d2>outer*outer)continue;
      const inner=w.R-3.4*packetW;
      if(inner>0&&d2<inner*inner)continue;
      const d=Math.sqrt(d2)||1;
      const z=(d-w.R)/packetW;
      // Concentric water-drop rings trailing the front (Regal).
      const ring=Math.sin((d-w.R)*.105);
      const decay=w.amp*Math.exp(-1.15*z*z);
      const a=decay*(.38+.62*ring);
      if(a<.004&&Math.abs(ring*decay)<.01)continue;
      energy+=Math.max(a,0);signed+=w.sign*Math.max(a,0);
      const push=ring*decay*9*w.sign;
      dx+=vx/d*push;dy+=vy/d*push;
    }
    if(mousePos&&!reduced){
      const vx=p.x-mousePos.x,vy=p.y-mousePos.y,d=Math.hypot(vx,vy);
      if(d<150&&d>1){const f=Math.exp(-d/62)*3.5;dx+=vx/d*f;dy+=vy/d*f;
        energy+=Math.exp(-d/70)*.18;}
    }
    const dm=Math.hypot(dx,dy);
    if(dm>13){dx*=13/dm;dy*=13/dm;}
    const twinkle=reduced?1:.92+.16*Math.sin(nowEff/1900+p.seed*47);
    const alpha=pondFade*Math.min(.98,(p.base+Math.min(.9,energy*1.25))*twinkle);
    // Pale white dots with a touch of blue; a rising wave tints
    // them pale blue-violet, a cooling wave pale peach.
    const lift=Math.min(1,energy*1.45);
    const cr=255,cg=255,cb=255; // white dots only
    ctx.beginPath();
    ctx.arc(p.x+dx,p.y+dy,p.r*.62*(1+Math.min(1.3,energy)*.8),0,7);
    ctx.fillStyle="rgba("+cr+","+cg+","+cb+","+alpha.toFixed(3)+")";
    ctx.fill();
  });
  ctx.globalCompositeOperation="source-over";
  } // end CPU-cloud fallback
  // Channel importance, dimensionless: how much a typical move in the
  // source (10% for a goods price, 1pp for a macro rate) moves the
  // target, relative to a typical move there. This puts %->%, %->pp
  // and pp->% coefficients on one scale, so a current's thickness can
  // honestly mean "this connection matters more".
  const scaleOf=id=>byId[id].unit==="pp"?1:10;
  const importance=([from,to,coef])=>
    Math.abs(coef)*scaleOf(from)/scaleOf(to);
  const maxImp=Math.max(...EDGES.map(importance));
  // Channels are currents, not lines. Each directed push is a curved,
  // tapered ribbon bowing away from the centreline — the return push,
  // where one exists, bows the other way, so the two directions form
  // a soft lens between the blobs and their asymmetry reads in their
  // thickness (oil pushes gas far harder than gas pushes oil; no
  // channel that way means no current at all). The ribbon is narrow
  // where it leaves the source, swells mid-stream, and tapers to a
  // point as it arrives — direction without arrowheads, reinforced
  // by faint pulses drifting from source to target. Brightness is
  // the wave actually flowing that way right now.
  const pairBow={};
  EDGES.forEach(edge=>{
    const key=[edge[0],edge[1]].sort().join("|");
    if(!(key in pairBow)){
      // Each pair gets its own gentle curvature so the web feels
      // grown rather than ruled; long spans bow a little more.
      const [a,b]=key.split("|");
      const span=Math.hypot(pos[b].x-pos[a].x,pos[b].y-pos[a].y);
      pairBow[key]=(.10+.14*hash(a.length*7+b.length,a.charCodeAt(0)))*
        Math.min(1.25,span/340);
    }
  });
  edgeGeom=[];
  EDGES.forEach(edge=>{
    const [from,to,coef,lag]=edge;
    const A=pos[from],B=pos[to];
    const dx=B.x-A.x,dy=B.y-A.y,len=Math.hypot(dx,dy)||1;
    const ux=dx/len,uy=dy/len;
    // Start and end just inside the blob rims so currents emerge
    // from and dissolve into the nebulae.
    const x1=A.x+ux*A.r*.55,y1=A.y+uy*A.r*.55;
    const x2=B.x-ux*B.r*.62,y2=B.y-uy*B.r*.62;
    // Control point: bowed to the left of travel by the pair's own
    // amount, and nudged along-stream so no two curves are alike.
    // Travelling back the other way flips the bow to the other side.
    const key=[from,to].sort().join("|");
    const bow=pairBow[key]*len;
    const along=(hash(from.length*3,to.length*5)-.5)*len*.16;
    const cx=(x1+x2)/2-uy*bow+ux*along;
    const cy=(y1+y2)/2+ux*bow+uy*along;
    const isSel=activeEdge&&activeEdge[0]===from&&activeEdge[1]===to;
    const flow=Math.abs(coef*levelAt(from,Math.max(0,t-lag)));
    const imp=importance(edge)/maxImp;
    let alpha=Math.min(.22,.025+.065*imp+flow*.016);
    const maxW=(W<560?2.0:2.7)*(.35+Math.sqrt(imp))*(isSel?1.9:1);
    let rgb="111,208,255";
    if(isSel){rgb="184,169,232";alpha=.85;}
    else if(activeEdge)alpha*=.10;
    else if(active){
      if(from===active){rgb="184,169,232";alpha=Math.min(.55,alpha+.26);}
      else if(to===active){rgb="111,208,255";alpha=Math.min(.55,alpha+.26);}
      else alpha*=.14;
    }
    // Sample the quadratic curve once; ribbon edges and pulses
    // both ride these points.
    const SEG=26,pts=[];
    for(let i=0;i<=SEG;i++){
      const u=i/SEG,v=1-u;
      pts.push({x:v*v*x1+2*v*u*cx+u*u*x2,
                y:v*v*y1+2*v*u*cy+u*u*y2,u});
    }
    edgeGeom.push({edge,pts});
    const ribbon=(scale,a)=>{
      ctx.beginPath();
      pts.forEach((q,i)=>{
        const q2=pts[Math.min(SEG,i+1)],q0=pts[Math.max(0,i-1)];
        let tx=q2.x-q0.x,ty=q2.y-q0.y;
        const tl=Math.hypot(tx,ty)||1;tx/=tl;ty/=tl;
        // Taper: pinched at the source, fullest a third of the way
        // along, dissolving to a point at the target.
        const w=maxW*scale*Math.pow(Math.sin(Math.PI*Math.pow(q.u,.72)),1.15);
        const px=q.x-ty*w,py=q.y+tx*w;
        i?ctx.lineTo(px,py):ctx.moveTo(px,py);
      });
      for(let i=SEG;i>=0;i--){
        const q=pts[i];
        const q2=pts[Math.min(SEG,i+1)],q0=pts[Math.max(0,i-1)];
        let tx=q2.x-q0.x,ty=q2.y-q0.y;
        const tl=Math.hypot(tx,ty)||1;tx/=tl;ty/=tl;
        const w=maxW*scale*Math.pow(Math.sin(Math.PI*Math.pow(q.u,.72)),1.15);
        ctx.lineTo(q.x+ty*w,q.y-tx*w);
      }
      ctx.closePath();
      const grad=ctx.createLinearGradient(x1,y1,x2,y2);
      grad.addColorStop(0,"rgba("+rgb+","+(a*.25).toFixed(3)+")");
      grad.addColorStop(.35,"rgba("+rgb+","+a.toFixed(3)+")");
      grad.addColorStop(1,"rgba("+rgb+","+(a*.55).toFixed(3)+")");
      ctx.fillStyle=grad;ctx.fill();
    };
    ribbon(2.6,alpha*.16);   // soft under-glow, like lit water
    ribbon(1,alpha);         // the current itself
    // Pulses: two or three motes drifting source -> target, faster
    // and brighter when more is actually flowing. This is the only
    // direction cue — no arrowheads.
    if(!reduced){
      const motes=imp>.25?3:2;
      const speed=.028+Math.min(.05,flow*.004);
      for(let m=0;m<motes;m++){
        const u=(nowEff/1000*speed+m/motes+
          hash(from.charCodeAt(0),to.charCodeAt(0)))%1;
        const idx=Math.min(SEG,Math.floor(u*SEG));
        const q=pts[idx];
        const fade=Math.sin(Math.PI*u);
        const pr=(1.1+1.5*Math.sqrt(imp))*fade;
        if(pr<.25)continue;
        const g=ctx.createRadialGradient(q.x,q.y,0,q.x,q.y,pr*2.6);
        g.addColorStop(0,"rgba("+rgb+","+
          Math.min(.6,(alpha+.20)*fade).toFixed(3)+")");
        g.addColorStop(1,"rgba("+rgb+",0)");
        ctx.beginPath();ctx.arc(q.x,q.y,pr*2.6,0,7);
        ctx.fillStyle=g;ctx.fill();
      }
    }
  });
  // Blobs suspended in the cloud: soft, irregular nebulae rather
  // than ruled circles. Each outline is a slow harmonic wobble —
  // every blob its own shape, morphing gently — filled in feathered
  // layers so there is no hard edge anywhere, with a denser core
  // drifting inside and a few motes suspended in it. The points show
  // through. Disturbance only deepens the blue a little, so the
  // ripples carry the motion.
  const blobPath=(p,scale,phase)=>{
    ctx.beginPath();
    const STEPS=44;
    for(let i=0;i<=STEPS;i++){
      const th=i/STEPS*Math.PI*2;
      const wob=1+.055*Math.sin(3*th+p.seed+phase)
                 +.038*Math.sin(5*th-p.seed*2.1-phase*.7)
                 +.028*Math.sin(2*th+p.seed*3.7+phase*.45);
      const rr=p.r*scale*wob;
      const x=p.x+Math.cos(th)*rr,y=p.y+Math.sin(th)*rr*.94;
      i?ctx.lineTo(x,y):ctx.moveTo(x,y);
    }
    ctx.closePath();
  };
  NODES.forEach(n=>{
    const p=pos[n.id],v=levelAt(n.id,t),r=p.r;
    ctx.globalAlpha=((active||activeEdge)&&n.id!==active&&!neighbours.has(n.id))?.32:1;
    // Arrival: a wavefront from another blob crossing this one
    // deepens its blue — the moment the ripple reaches a point and
    // that point starts sending ripples of its own.
    let impact=0;
    waves.forEach(w=>{
      if(w.id===n.id)return;
      const d=Math.hypot(p.x-w.x,p.y-w.y);
      const z=(d-w.R)/packetW;
      if(z>-3&&z<3)impact+=w.amp*Math.exp(-z*z);
    });
    const depth=Math.min(1,Math.abs(v)/(n.unit==="pp"?2.5:60)+
      Math.min(.75,impact*.8)+(active===n.id?.25:0));
    glBlobs.push({x:p.x+glFrame.ox,y:p.y+glFrame.oy,r,depth,dim:ctx.globalAlpha});
    const phase=reduced?0:nowEff/6800;
    // Feathered halo layers, outermost first: the blob dissolves
    // into the cloud instead of ending at an edge.
    [[1.38,.028],[1.20,.045],[1.07,.065]].forEach(([scale,a],li)=>{
      blobPath(p,scale,phase*(1-li*.22));
      ctx.fillStyle="rgba(96,150,205,"+
        (a+.05*depth).toFixed(3)+")";
      ctx.fill();
    });
    // Body: one soft translucent gradient, lit from within rather
    // than reflected off a surface.
    blobPath(p,1,phase);
    const g=ctx.createRadialGradient(
      p.x-r*.18,p.y-r*.22,r*.06,p.x,p.y,r*1.12);
    g.addColorStop(0,"rgba(150,196,235,"+(.19+.14*depth).toFixed(3)+")");
    g.addColorStop(.62,"rgba(77,127,168,"+(.18+.14*depth).toFixed(3)+")");
    g.addColorStop(1,"rgba(38,84,128,"+(.22+.14*depth).toFixed(3)+")");
    ctx.fillStyle=g;ctx.fill();
    // Denser core, offset and slowly wandering inside the body.
    const core={x:p.x+(reduced?0:Math.sin(nowEff/8300+p.seed*4)*r*.10),
                y:p.y+(reduced?0:Math.cos(nowEff/9700+p.seed*3)*r*.08),
                r:r*.52,seed:p.seed+9};
    blobPath(core,1,-phase*.8);
    const cg=ctx.createRadialGradient(core.x,core.y,0,core.x,core.y,r*.62);
    cg.addColorStop(0,"rgba(170,212,242,"+(.13+.12*depth).toFixed(3)+")");
    cg.addColorStop(1,"rgba(120,175,220,0)");
    ctx.fillStyle=cg;ctx.fill();
    // Motes suspended inside the nebula.
    for(let m=0;m<13;m++){
      const a=hash(p.seed*10,m)*Math.PI*2+
        (reduced?0:nowEff/26000*(m%2?1:-1));
      const dd=r*(.18+.62*hash(m,p.seed*7));
      const mx=p.x+Math.cos(a)*dd,my=p.y+Math.sin(a)*dd*.92;
      const tw=reduced?1:.7+.5*Math.sin(nowEff/2100+m*1.7+p.seed);
      ctx.beginPath();
      ctx.arc(mx,my,.7+hash(m*3,p.seed)*1.1,0,7);
      ctx.fillStyle="rgba(220,238,252,"+
        Math.min(.8,(.16+.30*depth)*tw).toFixed(3)+")";
      ctx.fill();
    }
    // Text inside the bubble: name, price effect big, peak small.
    ctx.textAlign="center";
    ctx.shadowColor="rgba(2,8,16,.95)";ctx.shadowBlur=5;
    ctx.fillStyle="#ffffff";
    ctx.font="600 "+(W<560?10:12)+"px system-ui";
    ctx.fillText(n.label,p.x,p.y-r*.34);
    ctx.font="700 "+(W<560?13:16)+"px system-ui";
    ctx.fillStyle=Math.abs(v)<.05?"#cfe0f2":(v<0?"#ffb3a0":"#d8ccff");
    ctx.fillText(fmt(v,n.unit),p.x,p.y+5);
    ctx.font=(W<560?8.5:9.5)+"px system-ui";
    ctx.fillStyle="rgba(230,240,250,.85)";
    ctx.fillText("peak "+fmt(pk[n.id].peak,n.unit)+" · mo "+pk[n.id].at,p.x,p.y+r*.42);
    ctx.shadowBlur=0;
  });
  ctx.globalAlpha=1;
  $("month-label").textContent="Month "+Math.round(t)+
    " · inflation "+fmt(levelAt("inflation",t),"pp")+
    " · wages "+fmt(levelAt("wages",t),"pp")+
    " · rates "+fmt(levelAt("rates",t),"pp");
}
function lineChart(cv,ids,unit){
  if(!cv)return;
  const W=cv.clientWidth||560,H=240,dpr=Math.min(2,window.devicePixelRatio||1);
  cv.width=W*dpr;cv.height=H*dpr;
  const ctx=cv.getContext("2d");ctx.setTransform(dpr,0,0,dpr,0,0);
  const colors={oil:"#6fd0ff",gas:"#4d7fa8",corn:"#ffd479",wheat:"#e8c07a",
    chips:"#b8a9e8",copper:"#e08a5a",fertilizer:"#7fd4a8",freight:"#9db8d2",
    inflation:"#ff9d8a",wages:"#b8a9e8",rates:"#6fd0ff"};
  let mn=0,mx=0;
  ids.forEach(id=>sim.forEach(r=>{mn=Math.min(mn,r[id]);mx=Math.max(mx,r[id]);}));
  const bandIds=ids.filter(id=>id==="inflation"||currentImpulses[id]);
  bandIds.forEach(id=>mcBand[id].forEach(b=>{mn=Math.min(mn,b.lo);mx=Math.max(mx,b.hi);}));
  if(mx-mn<1){mx+=.5;mn-=.5;}
  const pad=(mx-mn)*.12;mn-=pad;mx+=pad;
  const L=46,R=W-12,T=14,B=H-28;
  const X=t=>L+(R-L)*t/MONTHS,Y=v=>B-(B-T)*(v-mn)/(mx-mn);
  ctx.clearRect(0,0,W,H);ctx.font="11px system-ui";ctx.fillStyle="#9db8d2";
  [mn+pad,0,mx-pad].forEach(v=>{
    ctx.strokeStyle=v===0?"rgba(214,236,255,.35)":"rgba(120,170,220,.15)";
    ctx.beginPath();ctx.moveTo(L,Y(v));ctx.lineTo(R,Y(v));ctx.stroke();
    ctx.fillText(fmt(v,unit),2,Y(v)+3);});
  [0,6,12,18,24].forEach(t=>ctx.fillText(t+"mo",Math.max(L,Math.min(X(t)-10,W-34)),H-8));
  bandIds.forEach(id=>{ // Monte Carlo middle-80% band
    ctx.fillStyle=colors[id]+"2e";ctx.beginPath();
    mcBand[id].forEach((b,t)=>t?ctx.lineTo(X(t),Y(b.hi)):ctx.moveTo(X(t),Y(b.hi)));
    for(let t=MONTHS;t>=0;t--)ctx.lineTo(X(t),Y(mcBand[id][t].lo));
    ctx.closePath();ctx.fill();});
  // Shock-duration marker: held full until here, then fading.
  if(duration<MONTHS){ctx.strokeStyle="rgba(184,169,232,.45)";ctx.setLineDash([2,4]);
    ctx.beginPath();ctx.moveTo(X(duration),T);ctx.lineTo(X(duration),B);ctx.stroke();ctx.setLineDash([]);
    ctx.fillStyle="#b8a9e8";ctx.fillText("shock ends "+duration+"mo",Math.min(X(duration)+4,W-92),T+10);}
  ids.forEach(id=>{
    ctx.strokeStyle=colors[id];ctx.lineWidth=1.9;ctx.beginPath();
    sim.forEach((r,t)=>t?ctx.lineTo(X(t),Y(r[id])):ctx.moveTo(X(t),Y(r[id])));
    ctx.stroke();
    ctx.fillStyle=colors[id];
    ctx.fillText(byId[id].label,Math.max(L,Math.min(X(pk[id].at)-14,W-74)),Y(pk[id].peak)-6);
  });
  // Scrub marker.
  ctx.strokeStyle="rgba(184,169,232,.6)";ctx.setLineDash([4,3]);
  ctx.beginPath();ctx.moveTo(X(monthF),T);ctx.lineTo(X(monthF),B);ctx.stroke();
  ctx.setLineDash([]);
}
function drawChart(){lineChart($("paths"),
  ["oil","gas","fertilizer","freight","corn","wheat","chips","copper"],"%");}
function drawMacro(){lineChart($("macro"),["inflation","wages","rates"],"pp");}
function drawCoefTable(){
  const el=$("coef-table");if(!el)return;
  const rows=EDGES.map(e=>{
    const [from,to,coef,lag,channel,sigma,source]=e;
    const fu=byId[from].unit,tu=byId[to].unit;
    const ct=(fu==="%"&&tu==="%")?coef.toFixed(3)+" %/%":
      (fu==="%"&&tu==="pp")?coef.toFixed(4)+" pp/%":
      (fu==="pp"&&tu==="%")?coef.toFixed(1)+" %/pp":coef.toFixed(2)+" pp/pp";
    return "<tr><td>"+byId[from].label+" → "+byId[to].label+"</td><td>"+ct+
      "</td><td>"+lag+" mo</td><td>±"+Math.round(sigma*100)+"%</td><td>"+
      (source==="estimated"?"<b>estimated</b>":"declared")+"</td><td class='k'>"+
      channel+"</td></tr>";
  }).join("");
  el.innerHTML="<tr><th>Channel</th><th>Coefficient</th><th>Lag</th>"+
    "<th>Uncertainty</th><th>Source</th><th>Mechanism</th></tr>"+rows;
}
function drawTable(){
  const rows=NODES.map(n=>{
    const p=pk[n.id];
    return "<tr><td>"+n.label+"</td><td>"+fmt(sim[0][n.id],n.unit)+
      "</td><td>"+fmt(p.peak,n.unit)+"</td><td>month "+p.at+
      "</td><td>"+fmt(p.final,n.unit)+"</td></tr>";
  }).join("");
  $("peaks").innerHTML="<tr><th>Globe</th><th>Month 0</th><th>Peak</th>"+
    "<th>When</th><th>Month "+MONTHS+"</th></tr>"+rows;
  drawCoefTable();
  const inf=pk.inflation;
  $("verdict").innerHTML="With the shock held <b>"+duration+" month"+
    (duration===1?"":"s")+"</b>"+(duration>=MONTHS?" (the whole window)":" then fading")+
    ", inflation peaks at <b>"+fmt(inf.peak,"pp")+
    "</b> in month "+inf.at+(inf.at>=MONTHS?" — still rising at the window's edge":"")+
    " (Monte Carlo middle 80%: "+
    fmt(mcBand.inflationPeak.lo,"pp")+" to "+fmt(mcBand.inflationPeak.hi,"pp")+
    "); wages peak "+fmt(pk.wages.peak,"pp")+
    " (month "+pk.wages.at+"), policy rates "+fmt(pk.rates.peak,"pp")+
    " (month "+pk.rates.at+") within the "+MONTHS+" months.";
}
// Back to the natural state: month 0, cloud gone, blobs at baseline.
// Charts/table/verdict keep the full 24-month results — they always
// draw the whole simulation, only the scrub marker returns to 0.
function resetToStasis(){
  monthF=0;playing=false;pondOn=false;dropWaves=[];endHoldUntil=0;
  $("scrub").value=0;setPlayLabel("▶ Play 24 months");
  drawChart();drawMacro();
}
function frame(ts){
  const dtF=lastTs?Math.min(.1,(ts-lastTs)/1000):0;
  pondFade+=(((pondOn)?1:0)-pondFade)*Math.min(1,dtF*2.6);
  if(Math.abs(pondFade-(pondOn?1:0))<.01)pondFade=pondOn?1:0;
  if(playing&&!reduced){
    // Deliberately slow — 0.8 model months per second, so the full
    // two years plays in about 30 seconds and a ripple can still be
    // watched crossing the cloud, striking the next globe, and
    // setting off its own ripple.
    if(lastTs)monthF=Math.min(MONTHS,monthF+(ts-lastTs)/1000*.8);
    if(monthF>=MONTHS){playing=false;endHoldUntil=ts+1500;
      setPlayLabel("↻ Replay 24 months");}
    $("scrub").value=monthF.toFixed(1);
    drawChart();drawMacro();
  }
  // Play finished: hold the final state briefly, then settle back
  // to stasis (cloud fades out) with chart results left in place.
  if(endHoldUntil&&!playing&&ts>=endHoldUntil)resetToStasis();
  lastTs=ts;draw(ts);
  if(glOK)renderGL();
  requestAnimationFrame(frame);
}
function setPlayLabel(text){
  document.querySelectorAll(".play-btn").forEach(b=>b.textContent=text);
}
document.addEventListener("DOMContentLoaded",()=>{
  initGL();
  if(window.Tinker){
    Tinker.mount($("tinker"),{title:"Supply and demand",
      inputs:["oil","corn","wheat","chips","copper","wages","shelter"]});
    Tinker.onChange(()=>{
      monthF=0;playing=false;pondOn=false;dropWaves=[];endHoldUntil=0;
      setPlayLabel("▶ Play 24 months");
      $("save-status").textContent="";recompute();
    });
  }
  document.querySelectorAll("[data-duration]").forEach(b=>{
    b.addEventListener("click",()=>{
      duration=parseInt(b.dataset.duration);
      try{localStorage.setItem("ocw-reflexivity-duration",duration);}catch(e){}
      monthF=0;playing=false;pondOn=false;dropWaves=[];endHoldUntil=0;
      setPlayLabel("▶ Play 24 months");recompute();
    });
  });
  document.querySelectorAll(".play-btn").forEach(b=>{
    b.addEventListener("click",()=>{
      endHoldUntil=0;
      if(reduced){
        monthF=MONTHS;playing=false;pondOn=false;pondFade=0;dropWaves=[];
        setPlayLabel("↻ Replay 24 months");drawChart();drawMacro();return;
      }
      if(monthF>=MONTHS)monthF=0;
      if(!playing){
        // Trigger: pond appears, drop lands on the shocked blob(s).
        pondOn=true;
        if(monthF===0)triggerDrops(performance.now());
      }
      playing=!playing;
      setPlayLabel(playing?"❚❚ Pause":"▶ Play 24 months");
    });
  });
  $("save").addEventListener("click",async()=>{
    let url=(window.Tinker&&Tinker.active())
      ?Tinker.shareURL()
      :location.origin+location.pathname+"?shock=oil50";
    url+=(url.includes("?")?"&":"?")+"duration="+duration;
    try{localStorage.setItem("ocw-reflexivity-scenario",
      JSON.stringify({savedAt:new Date().toISOString(),url,
        impulses:currentImpulses}));}catch(e){}
    try{
      await navigator.clipboard.writeText(url);
      $("save-status").textContent="Saved — share link copied.";
    }catch(e){
      $("save-status").textContent="Saved in this browser: "+url;
    }
  });
  $("scrub").addEventListener("input",e=>{
    monthF=parseFloat(e.target.value);playing=false;endHoldUntil=0;
    setPlayLabel(monthF>=MONTHS?"↻ Replay 24 months":"▶ Play 24 months");
    drawChart();drawMacro();
  });
  const cv=$("waves"),tip=$("tip");
  const importanceOf=edge=>{
    const sc=id=>byId[id].unit==="pp"?1:10;
    return Math.abs(edge[2])*sc(edge[0])/sc(edge[1]);
  };
  const coefText=edge=>{
    const [from,to,coef]=edge;
    const fu=byId[from].unit,tu=byId[to].unit;
    if(fu==="%"&&tu==="%")return coef.toFixed(2)+" % per %";
    if(fu==="%"&&tu==="pp")return coef.toFixed(3)+" pp per %";
    if(fu==="pp"&&tu==="%")return coef.toFixed(1)+" % per pp";
    return coef.toFixed(2)+" pp per pp";
  };
  const edgeTip=(edge,x,y,r)=>{
    const [from,to,coef,lag,channel,sigma,source]=edge;
    const F=byId[from],T=byId[to];
    const tLag=Math.max(0,monthF-lag);
    const srcThen=levelAt(from,tLag);
    const contrib=monthF<lag?0:coef*srcThen; // target units, into target's target level
    // Peak contribution of this channel over the whole simulation.
    let peakC=0,peakAt=0;
    for(let tt=lag;tt<=MONTHS;tt++){
      const c=coef*sim[tt-lag][from];
      if(Math.abs(c)>Math.abs(peakC)){peakC=c;peakAt=tt;}
    }
    const typical=F.unit==="pp"?1:10;
    const example=coef*typical;
    const dir=contrib>0.005?"pushing "+T.label+" up":
      contrib<-0.005?"pushing "+T.label+" down":"barely moving "+T.label+" right now";
    tip.innerHTML="<b>"+F.label+" → "+T.label+"</b>"+
      "<br><span class='k'>"+channel+"</span>"+
      "<br>Model: every "+(F.unit==="pp"?"1 pp":"10%")+" in "+F.label+
      " moves "+T.label+" by <b>"+fmt(example,T.unit)+"</b>, arriving "+
      lag+" month"+(lag===1?"":"s")+" later <span class='k'>("+coefText(edge)+
      ", "+(source==="estimated"?"estimated from data":"declared assumption")+
      ", ±"+Math.round(sigma*100)+"% uncertainty)</span>."+
      "<br><b>In this simulation, month "+Math.round(monthF)+":</b> "+F.label+
      " was "+fmt(srcThen,F.unit)+" in month "+Math.round(tLag)+
      ", so this channel is "+dir+" by <b>"+fmt(contrib,T.unit)+"</b>"+
      " — "+T.label+" overall is "+fmt(levelAt(to,monthF),T.unit)+
      " now, peaking "+fmt(pk[to].peak,T.unit)+" in month "+pk[to].at+"."+
      "<br>Strongest this channel gets: <b>"+fmt(peakC,T.unit)+
      "</b> in month "+peakAt+"."+
      "<br><span class='k'>"+(pinnedEdge===edge?
        "Pinned — tap again to release.":"Tap to pin this channel.")+"</span>";
    tip.hidden=false;
    tip.style.left=Math.max(4,Math.min(x+14,r.width-340))+"px";
    tip.style.top=Math.max(4,Math.min(y-10,r.height-190))+"px";
  };
  const distSeg=(x,y,a,b)=>{
    const vx=b.x-a.x,vy=b.y-a.y,wx=x-a.x,wy=y-a.y;
    const c=Math.max(0,Math.min(1,(wx*vx+wy*vy)/((vx*vx+vy*vy)||1)));
    return Math.hypot(x-(a.x+c*vx),y-(a.y+c*vy));
  };
  const pick=e=>{
    const r=cv.getBoundingClientRect();
    const x=e.clientX-r.left,y=e.clientY-r.top;
    let best=null,bd=1e9;
    NODES.forEach(n=>{
      const dx=x-n.x*r.width,dy=y-n.y*r.height,d=Math.hypot(dx,dy);
      if(d<radius(n,r.width)+8&&d<bd){bd=d;best=n;}
    });
    // Nearest current (sampled curve from last frame), generous
    // tolerance since currents are deliberately faint/thin.
    let bestEdge=null,ed=1e9;
    edgeGeom.forEach(g=>{
      for(let i=0;i<g.pts.length-1;i++){
        const d=distSeg(x,y,g.pts[i],g.pts[i+1]);
        if(d<ed){ed=d;bestEdge=g.edge;}
      }
    });
    if(ed>16)bestEdge=null;
    // Blob wins inside a blob; otherwise the current does.
    if(best&&bd<radius(best,r.width)*.85)bestEdge=null;
    else if(bestEdge)best=null;
    hover=best?best.id:null;
    hoverEdge=bestEdge;
    cv.style.cursor=(best||bestEdge)?"pointer":"";
    if(bestEdge&&!pinned){edgeTip(bestEdge,x,y,r);return {edge:bestEdge};}
    const show=best||(pinned?byId[pinned]:null);
    if(show){
      const outs=EDGES.filter(ed2=>ed2[0]===show.id)
        .sort((a,b)=>importanceOf(b)-importanceOf(a));
      const ins=EDGES.filter(ed2=>ed2[1]===show.id)
        .sort((a,b)=>importanceOf(b)-importanceOf(a));
      const line=(ed2,other,arrow)=>arrow+" "+byId[other].label+
        " <span class='k'>"+coefText(ed2)+", "+ed2[3]+"mo lag · "+ed2[4]+"</span>";
      tip.innerHTML="<b>"+show.label+"</b> "+fmt(levelAt(show.id,monthF),show.unit)+
        " now · peak "+fmt(pk[show.id].peak,show.unit)+" month "+pk[show.id].at+
        "<br><span class='k'>"+show.note+"</span>"+
        (outs.length?"<br><b style='color:#b8a9e8'>Pushes</b><br>"+
          outs.map(ed2=>line(ed2,ed2[1],"\u2192")).join("<br>"):"")+
        (ins.length?"<br><b style='color:#6fd0ff'>Pushed by</b><br>"+
          ins.map(ed2=>line(ed2,ed2[0],"\u2190")).join("<br>"):"")+
        "<br><span class='k'>"+(pinned===show.id?
          "Pinned \u2014 tap again to release.":"Tap to pin this neighbourhood.")+"</span>";
      tip.hidden=false;
      tip.style.left=Math.max(4,Math.min(x+14,r.width-340))+"px";
      tip.style.top=Math.max(4,y-10)+"px";
    }else if(pinnedEdge){
      // Keep pinned channel explanation up, anchored near its middle.
      const g=edgeGeom.find(g2=>g2.edge===pinnedEdge);
      const mid=g?g.pts[Math.floor(g.pts.length/2)]:{x:r.width/2,y:40};
      edgeTip(pinnedEdge,mid.x,mid.y,r);
    }else tip.hidden=true;
    return best?{node:best}:null;
  };
  cv.addEventListener("pointermove",e=>{
    pick(e);
    const r=cv.getBoundingClientRect();
    const x=e.clientX-r.left,y=e.clientY-r.top;
    mousePos={x,y};
    const now=performance.now();
    mx=x/r.width;my=y/r.height;
    if(pondOn&&!reduced&&now-lastRipple.t>700){
      mouseRipples.push({x,y,t:now,amp:.16});
      if(mouseRipples.length>8)mouseRipples.shift();
      lastRipple={x,y,t:now};
    }
  });
  cv.addEventListener("pointerdown",e=>{
    const hit=pick(e);
    if(hit&&hit.edge){
      pinnedEdge=(pinnedEdge===hit.edge)?null:hit.edge;
      pinned=null;
    }else if(hit&&hit.node){
      pinned=(pinned===hit.node.id)?null:hit.node.id;
      pinnedEdge=null;
    }else{pinned=null;pinnedEdge=null;}
    pick(e);
  });
  cv.addEventListener("pointerleave",()=>{
    hover=null;hoverEdge=null;mousePos=null;if(!pinned&&!pinnedEdge)tip.hidden=true;
  });
  addEventListener("resize",()=>{drawChart();drawMacro();});
  const params=new URLSearchParams(location.search);
  const qnode=params.get("node");
  if(qnode&&byId[qnode])pinned=qnode;
  const qedge=(params.get("edge")||"").split("-");
  if(qedge.length===2){
    const found=EDGES.find(ed=>ed[0]===qedge[0]&&ed[1]===qedge[1]);
    if(found){pinnedEdge=found;pinned=null;
      setTimeout(()=>{const r=cv.getBoundingClientRect();
        const g=edgeGeom.find(g2=>g2.edge===found);
        const mid=g?g.pts[Math.floor(g.pts.length/2)]:{x:r.width/2,y:60};
        edgeTip(found,mid.x,mid.y,r);},350);}
  }
  const qmonth=parseFloat(params.get("month"));
  recompute();
  if(Number.isFinite(qmonth)){
    if(qmonth>0){pondOn=true;pondFade=1;}
    monthF=Math.min(MONTHS,Math.max(0,qmonth));
    $("scrub").value=Math.round(monthF);drawChart();drawMacro();
  }
  setPlayLabel(monthF>=MONTHS?"↻ Replay 24 months":"▶ Play 24 months");
  window.__reflexivityDrop=()=>{pondOn=true;triggerDrops(performance.now());};
  // ?drop=ageSeconds stages the drop mid-ripple (demo/screenshot aid).
  if(params.has("drop")){pondOn=true;pondFade=1;
    triggerDrops(performance.now()-(parseFloat(params.get("drop"))||0)*1000);}
  requestAnimationFrame(frame);
});
})();
