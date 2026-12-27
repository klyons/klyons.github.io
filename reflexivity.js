// Reflexivity — how a price shock reverberates.
//
// A shock does not stop at the first price. Oil lifts fertilizer,
// diesel and freight; those lift corn and wheat months later; food and
// energy lift inflation; inflation lifts wage demands and policy rates;
// wages feed back into prices, rates feed back into demand — and the
// wave returns to the good it started in. This is a small linear
// propagation model with declared coefficients and lags, drawn as
// soft, irregular translucent nebula-blobs sized by economic
// importance, suspended in a point cloud and joined by curved,
// tapered currents — thicker where the channel matters more, with
// faint pulses drifting the way the push runs. The shock sends a
// ripple through that cloud — the points are displaced and
// brightened as the wavefront passes — and when the ripple reaches
// another blob, that blob changes and sends its own ripple back out
// toward the others.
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
let mx=.5,my=.42,smx=.5,smy=.42; // hero cloud, verbatim follow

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
  const packetW=Math.max(14,speed*.13); // broad crest, easy to watch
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
  if(!playing&&!reduced){
    NODES.forEach((n,i)=>{
      const cycle=17;                       // seconds per idle ripple
      const age=((nowEff/1000)+i*2.63)%cycle;
      const fade=Math.sin(Math.PI*age/cycle);
      const dim=((active||activeEdge)&&n.id!==active&&!neighbours.has(n.id))?.30:1;
      waves.push({id:n.id,x:pos[n.id].x,y:pos[n.id].y,
        R:age*speed*.16,amp:.11*fade*dim,sign:1});
    });
  }
  if(!reduced&&mouseRipples.length){
    mouseRipples=mouseRipples.filter(r=>nowEff-r.t<6500);
    mouseRipples.forEach(r=>{
      const age=(nowEff-r.t)/1000;
      waves.push({id:"__mouse",x:r.x,y:r.y,R:age*42,
        amp:r.amp*Math.exp(-age/3.2),sign:1});
    });
  }
  smx+=(mx-smx)*.012;smy+=(my-smy)*.012; // cloud follows the mouse, slowly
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
      // Crest plus a fainter wake ring trailing behind it.
      const crest=w.amp*Math.exp(-1.4*z*z);
      const wake=w.amp*.25*Math.exp(-Math.pow((z+1.9)/.6,2));
      const a=crest+wake;
      if(a<.004)continue;
      energy+=a;signed+=w.sign*a;
      const push=a*11*w.sign;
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
    const alpha=Math.min(.98,(p.base+Math.min(.9,energy*1.25))*twinkle);
    // Pale white dots with a touch of blue; a rising wave tints
    // them pale blue-violet, a cooling wave pale peach.
    const lift=Math.min(1,energy*1.45);
    const target=signed<0?[255,205,190]:[184,205,255];
    const cr=Math.round(228+(target[0]-228)*lift);
    const cg=Math.round(240+(target[1]-240)*lift);
    const cb=Math.round(252+(target[2]-252)*lift);
    ctx.beginPath();
    ctx.arc(p.x+dx,p.y+dy,p.r*(1+Math.min(1.3,energy)*1.0),0,7);
    ctx.fillStyle="rgba("+cr+","+cg+","+cb+","+alpha.toFixed(3)+")";
    ctx.fill();
  });
  ctx.globalCompositeOperation="source-over";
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
      Math.min(.6,impact*.55)+(active===n.id?.25:0));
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
    // Deliberately slow — 0.45 model months per second, a quarter of
    // the old pace — so a ripple can be watched crossing the cloud,
    // striking the next globe, and setting off its own ripple.
    if(lastTs)monthF=Math.min(MONTHS,monthF+(ts-lastTs)/1000*.45);
    if(monthF>=MONTHS)playing=false,$("play").textContent="Replay";
    $("scrub").value=monthF.toFixed(1);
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
  const edgeTip=(edge,x,y,r)=>{
    const [from,to,coef,lag,channel]=edge;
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
      lag+" month"+(lag===1?"":"s")+" later <span class='k'>("+coefText(edge)+")</span>."+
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
    if(!reduced&&now-lastRipple.t>700){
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
    monthF=Math.min(MONTHS,Math.max(0,qmonth));
    $("scrub").value=Math.round(monthF);drawChart();drawMacro();
  }else if(!reduced){playing=true;$("play").textContent="Pause";}
  requestAnimationFrame(frame);
});
})();
