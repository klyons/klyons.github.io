// Reflexivity — how a price shock reverberates.
//
// A shock does not stop at the first price. Oil lifts fertilizer,
// diesel and freight; those lift corn and wheat months later; food and
// energy lift inflation; inflation lifts wage demands and policy rates;
// wages feed back into prices, rates feed back into demand — and the
// wave returns to the good it started in. This is a small linear
// propagation model with declared coefficients and lags, drawn as
// translucent blue globes sized by economic importance, floating in
// a point cloud. The shock sends a ripple through that cloud — the
// points are displaced and brightened as the wavefront passes — and
// when the wave reaches another globe, that globe changes and sends
// its own ripple back out toward the others. The connecting lines
// are thicker where the channel matters more.
// Illustrative arithmetic, not a
// forecast: coefficients are round, declared assumptions (see page).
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
  note:"≈$650B/yr delivered; inside everything"},
 {id:"copper",label:"Copper",x:.695,y:.84,weight:.35,unit:"%",tau:12,rho:.55,
  note:"≈28.6 Mt/yr refined; grid and building"},
 {id:"wages",label:"Wages",x:.865,y:.15,weight:55,unit:"pp",tau:18,rho:.85,
  note:"labour income — the slow, sticky channel"},
 {id:"inflation",label:"Inflation",x:.865,y:.50,weight:70,unit:"pp",tau:18,rho:.72,
  note:"the whole consumption basket repricing"},
 {id:"rates",label:"Policy rates",x:.865,y:.85,weight:30,unit:"pp",tau:18,rho:.80,
  note:"central banks lean against the wave"},
];
const byId={};NODES.forEach(n=>byId[n.id]=n);
// Edges: [from,to,coefficient,lagMonths,channel]. Commodity->commodity
// coefficients are % per %; commodity->inflation are pp per % (basket
// weight × pass-through); macro->commodity are % per pp.
const EDGES=[
 ["oil","gas",.45,1,"substitution, power burn"],
 ["gas","oil",.12,2,"fuel switching"],
 ["oil","fertilizer",.30,1,"diesel, ammonia energy"],
 ["gas","fertilizer",.45,1,"ammonia feedstock"],
 ["oil","freight",.18,1,"bunker fuel, diesel"],
 ["fertilizer","corn",.18,3,"next planting"],
 ["fertilizer","wheat",.20,3,"next planting"],
 ["freight","corn",.05,2,"delivered cost"],
 ["freight","wheat",.05,2,"delivered cost"],
 ["freight","chips",.04,2,"delivered cost"],
 ["freight","copper",.05,2,"delivered cost"],
 ["oil","corn",.09,2,"diesel & freight (site cross-feed)"],
 ["oil","wheat",.075,2,"diesel & freight (site cross-feed)"],
 ["oil","chips",.035,2,"fab power & freight"],
 ["oil","copper",.055,2,"mine diesel & power"],
 ["copper","chips",.04,3,"boards, wiring, cooling"],
 ["chips","copper",.06,4,"data centres, grid gear"],
 ["corn","wheat",.10,3,"feed & acreage substitution"],
 ["wheat","corn",.08,3,"acreage substitution"],
 // Into inflation: pp of CPI per % price move.
 ["oil","inflation",.022,1,"energy basket, fast"],
 ["gas","inflation",.008,2,"heating & power bills"],
 ["corn","inflation",.007,4,"feed → meat, dairy, processed food"],
 ["wheat","inflation",.006,3,"bread & flour"],
 ["chips","inflation",.003,4,"electronics & goods"],
 ["copper","inflation",.002,5,"building & durables"],
 ["freight","inflation",.004,3,"delivered everything"],
 ["fertilizer","inflation",.002,6,"via food, slow"],
 // The reflexive loop: inflation -> wages/rates -> back into prices.
 ["inflation","wages",.45,6,"catch-up demands, contracts"],
 ["wages","inflation",.35,3,"unit labour costs, services"],
 ["inflation","rates",.55,2,"central-bank reaction"],
 ["rates","inflation",-.18,6,"demand cooling"],
 ["rates","oil",-3.5,6,"demand destruction"],
 ["rates","corn",-2,6,"demand & dollar"],
 ["rates","wheat",-2,6,"demand & dollar"],
 ["rates","chips",-5,6,"capex & consumer credit"],
 ["rates","copper",-6,6,"construction & grid finance"],
 ["wages","oil",2,6,"household demand"],
 ["wages","corn",1.5,6,"food demand"],
 ["inflation","oil",1.5,3,"expectations, hoarding, nominal drift"],
 ["inflation","copper",2,3,"real-asset demand"],
];
const MONTHS=36;
// Simulate monthly deviations from baseline. impulses: {nodeId: % price
// jump at month 0} for physical nodes (pp for wages/inflation/rates).
// The fundamental impulse decays with the node's tau (spare capacity,
// rerouting, next harvest); each month every node moves partway
// (1-rho) toward fundamental + sum of lagged channel contributions.
function simulate(impulses){
  const d=[];
  for(let t=0;t<=MONTHS;t++){
    const row={};
    NODES.forEach(n=>{
      const fund=(impulses[n.id]||0)*Math.exp(-t/n.tau);
      if(t===0){
        // Inflation prints immediately: fast energy pass-through only.
        row[n.id]=n.id==="inflation"
          ? .010*(impulses.oil||0)+.004*(impulses.gas||0)+(impulses.inflation||0)
          : (impulses[n.id]||0);
        return;
      }
      let target=fund;
      EDGES.forEach(([from,to,coef,lag])=>{
        if(to!==n.id)return;
        const src=d[Math.max(0,t-lag)][from]||0;
        target+=coef*src;
      });
      row[n.id]=n.rho*d[t-1][n.id]+(1-n.rho)*target;
    });
    d.push(row);
  }
  return d;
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
  module.exports={NODES,EDGES,simulate,peaks,MONTHS};return;
}

// ---- Page ----
const $=id=>document.getElementById(id);
const fmt=(v,unit)=>((v>=0?"+":"")+v.toFixed(Math.abs(v)>=10?0:1)+
  (unit==="pp"?" pp":"%"));
let localImpulses={oil:50};
let localLabel="Oil price +50% (illustrative)";
let sim=simulate(localImpulses),pk=peaks(sim);
let monthF=0,playing=false,lastTs=0,hover=null,pinned=null;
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
// The point cloud itself: a jittered grid filling the stage, cached
// per size. Points are the medium the ripples travel through.
let cloudCache={key:"",pts:[]};
function pointCloud(W,H){
  const spacing=W<560?10:11;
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
        base:.025+.075*hash(j+13,i+71)*edge,
        r:.55+.6*hash(i+31,j+57)});
    }
  cloudCache={key,pts};
  return pts;
}
const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;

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
  sim=simulate(imp);pk=peaks(sim);buildEmissions();
  $("shock-note").innerHTML=ti
    ?"<b>From your tinker settings</b> (they follow you across pages): "+
      Object.entries(imp).map(([k,v])=>byId[k].label+" "+fmt(v,byId[k].unit)).join(" · ")+
      ". Reset the tinker to use the local shock instead."
    :"<b>"+localLabel+"</b> — or move the tinker levers below / pick a "+
      "pre-set shock there, and this model takes its impulses from them.";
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
  const pos={};NODES.forEach(n=>pos[n.id]={x:n.x*W,y:n.y*H,r:radius(n,W)});
  const t=monthF;
  const nowEff=reduced?0:now;
  // Hover adjacency: the active globe (hovered, or pinned by tap)
  // lights its neighbourhood — outgoing pushes purple, incoming
  // pushes cyan — and dims the rest of the graph.
  const active=pinned||hover;
  const neighbours=new Set();
  if(active)EDGES.forEach(([f,to])=>{
    if(f===active)neighbours.add(to);
    if(to===active)neighbours.add(f);
  });
  // Deterministic pseudo-random in [0,1) so each particle keeps its
  // identity frame to frame — the cloud drifts, it does not flicker.
  const hash=(a,b)=>{const s=Math.sin(a*127.1+b*311.7)*43758.5453;
    return s-Math.floor(s);};
  // The point cloud, and the ripples travelling through it. Each
  // emission is a wavefront expanding from its globe at a fixed
  // speed (in model months, so scrubbing replays the cascade);
  // points near the crest are pushed outward (inward for a cooling
  // wave), brightened and swollen, with a fainter wake trailing
  // behind the crest. Waves from different globes superpose, so
  // where they cross the field brightens — interference. The
  // shocked globe ripples first; as its wavefront reaches the next
  // globe, that globe has started changing in the model and emits
  // waves of its own, back out toward the others.
  const speed=Math.hypot(W,H)*.15;      // px per model month
  const packetW=Math.max(11,speed*.10); // crest width, px
  const waves=[];
  emissions.forEach(e=>{
    const age=t-e.t;
    if(age<0||age>8)return;
    const dim=(active&&e.id!==active&&!neighbours.has(e.id))?.30:1;
    waves.push({id:e.id,x:pos[e.id].x,y:pos[e.id].y,R:age*speed,
      amp:e.amp*Math.exp(-age/3.4)*dim,sign:e.sign});
  });
  ctx.globalCompositeOperation="lighter";
  pointCloud(W,H).forEach(p=>{
    let dx=reduced?0:Math.sin(nowEff/2600+p.seed*39)*.7;
    let dy=reduced?0:Math.cos(nowEff/3100+p.seed*53)*.7;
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
      // Sharp crest plus a fainter wake ring trailing behind it.
      const a=w.amp*(Math.exp(-1.4*z*z)+
        .25*Math.exp(-Math.pow((z+1.9)/.6,2)));
      if(a<.004)continue;
      energy+=a;signed+=w.sign*a;
      const push=a*9.5*w.sign;
      dx+=vx/d*push;dy+=vy/d*push;
    }
    const dm=Math.hypot(dx,dy);
    if(dm>11){dx*=11/dm;dy*=11/dm;}
    const twinkle=reduced?1:.86+.28*Math.sin(nowEff/950+p.seed*47);
    const alpha=Math.min(.95,(p.base+Math.min(.9,energy*1.3))*twinkle);
    // Base steel blue, lifted toward lavender by a rising wave,
    // toward salmon by a cooling one.
    const lift=Math.min(1,energy*1.45);
    const target=signed<0?[255,179,160]:[184,169,232];
    const cr=Math.round(120+(target[0]-120)*lift);
    const cg=Math.round(170+(target[1]-170)*lift);
    const cb=Math.round(220+(target[2]-220)*lift);
    ctx.beginPath();
    ctx.arc(p.x+dx,p.y+dy,p.r*(1+Math.min(1.3,energy)*1.2),0,7);
    ctx.fillStyle="rgba("+cr+","+cg+","+cb+","+alpha.toFixed(3)+")";
    ctx.fill();
  });
  ctx.globalCompositeOperation="source-over";
  // Channel importance, dimensionless: how much a typical move in the
  // source (10% for a goods price, 1pp for a macro rate) moves the
  // target, relative to a typical move there. This puts %->%, %->pp
  // and pp->% coefficients on one scale, so line width can honestly
  // mean "this connection matters more".
  const scaleOf=id=>byId[id].unit==="pp"?1:10;
  const importance=([from,to,coef])=>
    Math.abs(coef)*scaleOf(from)/scaleOf(to);
  const maxImp=Math.max(...EDGES.map(importance));
  // Channels come in directional pairs: for every connected pair of
  // globes, two parallel lines offset either side of the centreline —
  // one for the push A->B, one for B->A — each with width set by that
  // direction's importance, so asymmetry is visible at a glance (oil
  // pushes gas far harder than gas pushes oil). A direction with no
  // channel is a faint hairline: importance zero, honestly drawn.
  // Brightness is the wave actually flowing that way right now, and a
  // small arrowhead at the target end says which way the push runs.
  const pairMap={};
  EDGES.forEach(edge=>{
    const key=[edge[0],edge[1]].sort().join("|");
    (pairMap[key]=pairMap[key]||{})[edge[0]+">"+edge[1]]=edge;
  });
  ctx.lineCap="round";
  Object.entries(pairMap).forEach(([key,dirs])=>{
    const [a,b]=key.split("|");
    [[a,b],[b,a]].forEach(([from,to])=>{
      const edge=dirs[from+">"+to];
      const dx=pos[to].x-pos[from].x,dy=pos[to].y-pos[from].y;
      const len=Math.hypot(dx,dy)||1,ux=dx/len,uy=dy/len;
      // Offset to the left of the direction of travel: the return
      // line, travelling the other way, lands on the opposite side.
      const off=W<560?1.9:2.7;
      const ox=-uy*off,oy=ux*off;
      // Trim to the globe rims so the pair reads as two tracks
      // between nexuses, not lines through the globes.
      const x1=pos[from].x+ux*pos[from].r*.72+ox;
      const y1=pos[from].y+uy*pos[from].r*.72+oy;
      const x2=pos[to].x-ux*pos[to].r*.82+ox;
      const y2=pos[to].y-uy*pos[to].r*.82+oy;
      if(!edge){
        if(active&&from!==active&&to!==active)return;
        ctx.strokeStyle="rgba(111,208,255,.045)";
        ctx.lineWidth=.5;
        ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
        return;
      }
      const [, ,coef,lag]=edge;
      const flow=Math.abs(coef*levelAt(from,Math.max(0,t-lag)));
      const imp=importance(edge)/maxImp;
      let alpha=Math.min(.42,.05+.13*imp+flow*.03);
      const width=.6+3.1*Math.sqrt(imp);
      let rgb="111,208,255";
      if(active){
        if(from===active){rgb="184,169,232";alpha=Math.min(.85,alpha+.38);}
        else if(to===active){rgb="111,208,255";alpha=Math.min(.85,alpha+.38);}
        else alpha*=.16;
      }
      ctx.strokeStyle="rgba("+rgb+","+alpha.toFixed(3)+")";
      ctx.lineWidth=width;
      ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
      // Arrowhead: small, sized with the line, pointing into target.
      const ah=3.2+width*1.15;
      ctx.fillStyle="rgba("+rgb+","+Math.min(.8,alpha+.14).toFixed(3)+")";
      ctx.beginPath();
      ctx.moveTo(x2+ux*ah*.55,y2+uy*ah*.55);
      ctx.lineTo(x2-ux*ah*.45-uy*ah*.34,y2-uy*ah*.45+ux*ah*.34);
      ctx.lineTo(x2-ux*ah*.45+uy*ah*.34,y2-uy*ah*.45-ux*ah*.34);
      ctx.closePath();ctx.fill();
    });
  });
  // The stroked ripple rings are gone: the point cloud itself is
  // the water now, and the wavefronts above are the ripples.
  // Globes: translucent blue, sized by importance, vibrating with the
  // size of this month's change, glowing with the level.
  NODES.forEach(n=>{
    const p=pos[n.id],v=levelAt(n.id,t);
    ctx.globalAlpha=(active&&n.id!==active&&!neighbours.has(n.id))?.32:1;
    const ch=levelAt(n.id,t)-levelAt(n.id,Math.max(0,t-1));
    const vib=reduced?0:Math.min(.07,Math.abs(ch)/(n.unit==="pp"?2:25)*.07);
    const r=p.r*(1+vib*Math.sin(now/90+n.x*20));
    // Arrival flash: a wavefront from another globe crossing this
    // one lights it — the moment the ripple reaches a point and
    // that point starts sending ripples of its own.
    let impact=0;
    waves.forEach(w=>{
      if(w.id===n.id)return;
      const d=Math.hypot(p.x-w.x,p.y-w.y);
      const z=(d-w.R)/packetW;
      if(z>-3&&z<3)impact+=w.amp*Math.exp(-z*z);
    });
    const glow=Math.min(1,Math.abs(v)/(n.unit==="pp"?2.5:60)+
      Math.min(.6,impact*.55));
    // Soft halo behind a disturbed globe.
    if(glow>.04){
      const halo=ctx.createRadialGradient(p.x,p.y,r*.6,p.x,p.y,r*2.3);
      halo.addColorStop(0,"rgba(111,208,255,"+(.16*glow).toFixed(3)+")");
      halo.addColorStop(1,"rgba(111,208,255,0)");
      ctx.beginPath();ctx.arc(p.x,p.y,r*2.3,0,7);
      ctx.fillStyle=halo;ctx.fill();
    }
    // A glowing translucent sphere, lit from the upper left: bright
    // near the light, deepening through steel blue to a dark
    // terminator at the lower right, with a luminous rim.
    const signRgb=v<-.01?"255,179,160":"159,195,232";
    const g=ctx.createRadialGradient(
      p.x-r*.38,p.y-r*.42,r*.05,p.x-r*.10,p.y-r*.12,r*1.45);
    g.addColorStop(0,"rgba(238,248,255,"+(.78+.20*glow).toFixed(3)+")");
    g.addColorStop(.20,"rgba(159,195,232,"+(.58+.28*glow).toFixed(3)+")");
    g.addColorStop(.48,"rgba(77,127,168,"+(.46+.30*glow).toFixed(3)+")");
    g.addColorStop(.76,"rgba(31,74,110,.42)");
    g.addColorStop(1,"rgba(10,30,50,.55)");
    ctx.beginPath();ctx.arc(p.x,p.y,r,0,7);ctx.fillStyle=g;
    ctx.shadowColor="rgba("+signRgb+","+(.35+.45*glow).toFixed(3)+")";
    ctx.shadowBlur=10+20*glow+(active===n.id?10:0);
    ctx.fill();ctx.shadowBlur=0;
    // Inner glow: light gathered inside the glass.
    const inner=ctx.createRadialGradient(
      p.x-r*.15,p.y-r*.18,0,p.x,p.y,r);
    inner.addColorStop(0,"rgba(184,222,255,"+(.20+.30*glow).toFixed(3)+")");
    inner.addColorStop(.65,"rgba(111,208,255,.05)");
    inner.addColorStop(1,"rgba(111,208,255,0)");
    ctx.beginPath();ctx.arc(p.x,p.y,r,0,7);
    ctx.fillStyle=inner;ctx.fill();
    // Meridians and latitudes, clipped to the sphere.
    ctx.save();
    ctx.beginPath();ctx.arc(p.x,p.y,r,0,7);ctx.clip();
    ctx.strokeStyle="rgba(214,236,255,.16)";ctx.lineWidth=1;
    [.38,.72].forEach(f=>{
      ctx.beginPath();ctx.ellipse(p.x,p.y,r*f,r*.98,0,0,7);ctx.stroke();
      ctx.beginPath();ctx.ellipse(p.x,p.y,r*.98,r*f,0,0,7);ctx.stroke();
    });
    // Specular highlight — a soft wet-glass glint, upper left.
    const spec=ctx.createRadialGradient(
      p.x-r*.38,p.y-r*.44,0,p.x-r*.38,p.y-r*.44,r*.42);
    spec.addColorStop(0,"rgba(255,255,255,.85)");
    spec.addColorStop(.35,"rgba(240,249,255,.34)");
    spec.addColorStop(1,"rgba(240,249,255,0)");
    ctx.beginPath();ctx.arc(p.x-r*.38,p.y-r*.44,r*.42,0,7);
    ctx.fillStyle=spec;ctx.fill();
    ctx.restore();
    // Rim: full luminous edge, brightest toward the light.
    ctx.beginPath();ctx.arc(p.x,p.y,r,0,7);
    ctx.strokeStyle="rgba("+signRgb+",.55)";
    ctx.lineWidth=active===n.id?2.6:1.2;ctx.stroke();
    ctx.beginPath();
    ctx.arc(p.x,p.y,r-.6,Math.PI*.72,Math.PI*1.62);
    ctx.strokeStyle="rgba(240,249,255,.75)";
    ctx.lineWidth=1.7;
    ctx.shadowColor="rgba(214,236,255,.8)";ctx.shadowBlur=7;
    ctx.stroke();ctx.shadowBlur=0;
    // Bounce light along the lower-right rim.
    ctx.beginPath();
    ctx.arc(p.x,p.y,r-.6,Math.PI*.08,Math.PI*.52);
    ctx.strokeStyle="rgba(111,208,255,.34)";
    ctx.lineWidth=1.3;ctx.stroke();
    ctx.fillStyle="#e6f0fa";ctx.textAlign="center";
    ctx.shadowColor="rgba(2,8,16,.9)";ctx.shadowBlur=4;
    ctx.font="600 "+(W<560?10.5:12.5)+"px system-ui";
    ctx.fillText(n.label,p.x,p.y-r-7);
    ctx.font=(W<560?10:11.5)+"px system-ui";
    ctx.fillStyle=Math.abs(v)<.05?"#8a9bac":(v<0?"#ffb3a0":"#b8a9e8");
    ctx.fillText(fmt(v,n.unit),p.x,p.y+4);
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
  if(mx-mn<1){mx+=.5;mn-=.5;}
  const pad=(mx-mn)*.12;mn-=pad;mx+=pad;
  const L=46,R=W-12,T=14,B=H-28;
  const X=t=>L+(R-L)*t/MONTHS,Y=v=>B-(B-T)*(v-mn)/(mx-mn);
  ctx.clearRect(0,0,W,H);ctx.font="11px system-ui";ctx.fillStyle="#9db8d2";
  [mn+pad,0,mx-pad].forEach(v=>{
    ctx.strokeStyle=v===0?"rgba(214,236,255,.35)":"rgba(120,170,220,.15)";
    ctx.beginPath();ctx.moveTo(L,Y(v));ctx.lineTo(R,Y(v));ctx.stroke();
    ctx.fillText(fmt(v,unit),2,Y(v)+3);});
  [0,12,24,36].forEach(t=>ctx.fillText(t+"mo",X(t)-10,H-8));
  ids.forEach(id=>{
    ctx.strokeStyle=colors[id];ctx.lineWidth=1.9;ctx.beginPath();
    sim.forEach((r,t)=>t?ctx.lineTo(X(t),Y(r[id])):ctx.moveTo(X(t),Y(r[id])));
    ctx.stroke();
    ctx.fillStyle=colors[id];
    ctx.fillText(byId[id].label,X(pk[id].at)-14,Y(pk[id].peak)-6);
  });
  // Scrub marker.
  ctx.strokeStyle="rgba(184,169,232,.6)";ctx.setLineDash([4,3]);
  ctx.beginPath();ctx.moveTo(X(monthF),T);ctx.lineTo(X(monthF),B);ctx.stroke();
  ctx.setLineDash([]);
}
function drawChart(){lineChart($("paths"),
  ["oil","gas","fertilizer","freight","corn","wheat","chips","copper"],"%");}
function drawMacro(){lineChart($("macro"),["inflation","wages","rates"],"pp");}
function drawTable(){
  const rows=NODES.map(n=>{
    const p=pk[n.id];
    return "<tr><td>"+n.label+"</td><td>"+fmt(sim[0][n.id],n.unit)+
      "</td><td>"+fmt(p.peak,n.unit)+"</td><td>month "+p.at+
      "</td><td>"+fmt(p.final,n.unit)+"</td><td class='k'>"+n.note+"</td></tr>";
  }).join("");
  $("peaks").innerHTML="<tr><th>Globe</th><th>Month 0</th><th>Peak</th>"+
    "<th>When</th><th>Month 36</th><th>Why this size</th></tr>"+rows;
  const inf=pk.inflation;
  $("verdict").innerHTML="Inflation peaks at <b>"+fmt(inf.peak,"pp")+
    "</b> in month "+inf.at+"; wages peak "+fmt(pk.wages.peak,"pp")+
    " (month "+pk.wages.at+"), policy rates "+fmt(pk.rates.peak,"pp")+
    " (month "+pk.rates.at+"). The gap between the first price jump "+
    "and those later peaks is the reflexivity: second-round wage and "+
    "rate responses, feeding back into the goods that started it.";
}
function frame(ts){
  if(playing&&!reduced){
    if(lastTs)monthF=Math.min(MONTHS,monthF+(ts-lastTs)/1000*1.8);
    if(monthF>=MONTHS)playing=false,$("play").textContent="Replay";
    $("scrub").value=Math.round(monthF);
    drawChart();drawMacro();
  }
  lastTs=ts;draw(ts);
  requestAnimationFrame(frame);
}
document.addEventListener("DOMContentLoaded",()=>{
  if(window.Tinker){
    Tinker.mount($("tinker"),{inputs:["oil","corn","wheat","chips","copper","wages","shelter"],
      note:"Physical levers, as everywhere on this site: supply delivered or demand, % of world consumption. Their implied prices become this model's starting impulses."});
    Tinker.onChange(()=>{monthF=0;recompute();});
  }
  document.querySelectorAll("[data-preset]").forEach(b=>{
    b.addEventListener("click",()=>{
      const p=JSON.parse(b.dataset.preset);
      localImpulses=p.imp;localLabel=p.label;monthF=0;
      if(window.Tinker&&Tinker.active())Tinker.reset();else recompute();
      playing=!reduced;$("play").textContent=playing?"Pause":"Play";
    });
  });
  $("src").addEventListener("change",e=>{
    const v=parseFloat($("mag").value)||0;
    localImpulses={};localImpulses[e.target.value]=v;
    localLabel=byId[e.target.value].label+" price "+fmt(v,"%");
    monthF=0;recompute();
  });
  $("mag").addEventListener("input",e=>{
    const src=$("src").value,v=parseFloat(e.target.value)||0;
    $("mag-val").textContent=fmt(v,"%");
    localImpulses={};localImpulses[src]=v;
    localLabel=byId[src].label+" price "+fmt(v,"%");
    recompute();
  });
  $("play").addEventListener("click",()=>{
    if(monthF>=MONTHS)monthF=0;
    playing=!playing;$("play").textContent=playing?"Pause":"Play";
  });
  $("scrub").addEventListener("input",e=>{
    monthF=parseFloat(e.target.value);playing=false;
    $("play").textContent="Play";drawChart();drawMacro();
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
  const pick=e=>{
    const r=cv.getBoundingClientRect();
    const x=e.clientX-r.left,y=e.clientY-r.top;
    let best=null,bd=1e9;
    NODES.forEach(n=>{
      const dx=x-n.x*r.width,dy=y-n.y*r.height,d=Math.hypot(dx,dy);
      if(d<radius(n,r.width)+8&&d<bd){bd=d;best=n;}
    });
    hover=best?best.id:null;
    cv.style.cursor=best?"pointer":"";
    const show=best||(pinned?byId[pinned]:null);
    if(show){
      const outs=EDGES.filter(ed=>ed[0]===show.id)
        .sort((a,b)=>importanceOf(b)-importanceOf(a));
      const ins=EDGES.filter(ed=>ed[1]===show.id)
        .sort((a,b)=>importanceOf(b)-importanceOf(a));
      const line=(ed,other,arrow)=>arrow+" "+byId[other].label+
        " <span class='k'>"+coefText(ed)+", "+ed[3]+"mo lag · "+ed[4]+"</span>";
      tip.innerHTML="<b>"+show.label+"</b> "+fmt(levelAt(show.id,monthF),show.unit)+
        " now · peak "+fmt(pk[show.id].peak,show.unit)+" month "+pk[show.id].at+
        "<br><span class='k'>"+show.note+"</span>"+
        (outs.length?"<br><b style='color:#b8a9e8'>Pushes</b><br>"+
          outs.map(ed=>line(ed,ed[1],"→")).join("<br>"):"")+
        (ins.length?"<br><b style='color:#6fd0ff'>Pushed by</b><br>"+
          ins.map(ed=>line(ed,ed[0],"←")).join("<br>"):"")+
        "<br><span class='k'>"+(pinned===show.id?
          "Pinned — tap again to release.":"Tap to pin this neighbourhood.")+"</span>";
      tip.hidden=false;
      tip.style.left=Math.max(4,Math.min(x+14,r.width-340))+"px";
      tip.style.top=Math.max(4,y-10)+"px";
    }else tip.hidden=true;
    return best;
  };
  cv.addEventListener("pointermove",pick);
  cv.addEventListener("pointerdown",e=>{
    const best=pick(e);
    pinned=best?(pinned===best.id?null:best.id):null;
    pick(e);
  });
  cv.addEventListener("pointerleave",()=>{
    hover=null;if(!pinned)tip.hidden=true;
  });
  addEventListener("resize",()=>{drawChart();drawMacro();});
  const params=new URLSearchParams(location.search);
  const qnode=params.get("node");
  if(qnode&&byId[qnode])pinned=qnode;
  const qmonth=parseFloat(params.get("month"));
  recompute();
  if(Number.isFinite(qmonth)){
    monthF=Math.min(MONTHS,Math.max(0,qmonth));
    $("scrub").value=Math.round(monthF);drawChart();drawMacro();
  }else if(!reduced){playing=true;$("play").textContent="Pause";}
  requestAnimationFrame(frame);
});
})();
