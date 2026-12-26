// Reflexivity — how a price shock reverberates.
//
// A shock does not stop at the first price. Oil lifts fertilizer,
// diesel and freight; those lift corn and wheat months later; food and
// energy lift inflation; inflation lifts wage demands and policy rates;
// wages feed back into prices, rates feed back into demand — and the
// wave returns to the good it started in. This is a small linear
// propagation model with declared coefficients and lags, drawn as
// translucent blue globes sized by economic importance, with waves
// travelling the channels between them as subtle point clouds.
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
let monthF=0,playing=false,lastTs=0,hover=null;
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
  sim=simulate(imp);pk=peaks(sim);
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
  // Deterministic pseudo-random in [0,1) so each particle keeps its
  // identity frame to frame — the cloud drifts, it does not flicker.
  const hash=(a,b)=>{const s=Math.sin(a*127.1+b*311.7)*43758.5453;
    return s-Math.floor(s);};
  const dot=(x,y,r,rgb,a)=>{
    if(a<=.004)return;
    ctx.beginPath();ctx.arc(x,y,r,0,7);
    ctx.fillStyle="rgba("+rgb+","+a.toFixed(3)+")";ctx.fill();
  };
  // Channels: a barely-there guide line, brighter where the wave is
  // actually flowing. The wave itself is a point cloud (below).
  EDGES.forEach(([from,to,coef,lag],ei)=>{
    const flow=Math.abs(coef*levelAt(from,Math.max(0,t-lag)));
    const a=Math.min(.30,.03+flow*.035);
    ctx.strokeStyle="rgba(111,208,255,"+a.toFixed(3)+")";
    ctx.lineWidth=.8+Math.min(1.4,flow*.16);
    ctx.beginPath();ctx.moveTo(pos[from].x,pos[from].y);
    ctx.lineTo(pos[to].x,pos[to].y);ctx.stroke();
    // Point-cloud wave travelling the channel: a loose cluster of
    // small points around a moving front, spread across the channel,
    // trailing behind it, each point twinkling gently. Density and
    // brightness grow with flow; colour is sign (purple positive,
    // salmon cooling), kept translucent so it stays subtle.
    if(flow<=.25)return;
    const rgb=coef<0?"255,179,160":"184,169,232";
    const dx=pos[to].x-pos[from].x,dy=pos[to].y-pos[from].y;
    const len=Math.hypot(dx,dy)||1,ux=dx/len,uy=dy/len;
    const strength=Math.min(1,flow/6);
    const count=Math.round(14+34*strength);
    const front=((nowEff/2600)+hash(ei,7))%1;
    for(let i=0;i<count;i++){
      const h1=hash(ei*64+i,1),h2=hash(ei*64+i,2),h3=hash(ei*64+i,3);
      // Points trail the front by up to ~22% of the channel.
      let ph=front-h1*.22;ph-=Math.floor(ph);
      // Perpendicular spread, widest mid-channel, pinched at globes.
      const spread=(h2-.5)*2*(4+9*Math.sin(Math.PI*ph));
      const x=pos[from].x+dx*ph-uy*spread;
      const y=pos[from].y+dy*ph+ux*spread;
      const twinkle=.55+.45*Math.sin(nowEff/700+i*1.7+ei);
      const fade=Math.sin(Math.PI*Math.min(1,Math.max(0,ph)));
      const alpha=(.15+.45*strength)*twinkle*(.35+.65*fade)*(1-h1*.55);
      dot(x,y,.7+h3*1.3,rgb,alpha);
    }
  });
  // Expanding point-cloud rings from nodes changing fastest this
  // month: points scattered around a growing circumference with
  // radial jitter, thinning and fading as they expand — a ripple
  // dissolving into the background, not a drawn circle.
  NODES.forEach((n,ni)=>{
    const ch=Math.abs(levelAt(n.id,t)-levelAt(n.id,Math.max(0,t-1)));
    const scale=n.unit==="pp"?.35:6;
    if(ch<scale*.25)return;
    const strength=Math.min(1,ch/scale);
    for(let k=0;k<2;k++){
      const ph=((nowEff/2600)+k*.5+hash(ni,11))%1;
      const R=pos[n.id].r*(1.08+ph*1.25);
      const count=Math.round((26+34*strength)*(1-ph*.35));
      for(let i=0;i<count;i++){
        const h1=hash(ni*128+k*64+i,4),h2=hash(ni*128+k*64+i,5),
              h3=hash(ni*128+k*64+i,6);
        if(h3<ph*.45)continue; // cloud thins as it expands
        const ang=(i/count)*Math.PI*2+(h1-.5)*.22+ph*.35;
        const rr=R+(h2-.5)*R*.16;
        const alpha=(1-ph)*(.11+.36*strength)*(.5+.5*h1);
        dot(pos[n.id].x+Math.cos(ang)*rr,pos[n.id].y+Math.sin(ang)*rr,
            .55+h2*1.05,"159,195,232",alpha);
      }
    }
  });
  // Globes: translucent blue, sized by importance, vibrating with the
  // size of this month's change, glowing with the level.
  NODES.forEach(n=>{
    const p=pos[n.id],v=levelAt(n.id,t);
    const ch=levelAt(n.id,t)-levelAt(n.id,Math.max(0,t-1));
    const vib=reduced?0:Math.min(.07,Math.abs(ch)/(n.unit==="pp"?2:25)*.07);
    const r=p.r*(1+vib*Math.sin(now/90+n.x*20));
    const glow=Math.min(1,Math.abs(v)/(n.unit==="pp"?2.5:60));
    const g=ctx.createRadialGradient(p.x-r*.35,p.y-r*.4,r*.1,p.x,p.y,r);
    g.addColorStop(0,"rgba(214,236,255,"+(.55+.35*glow)+")");
    g.addColorStop(.55,"rgba(77,127,168,"+(.42+.3*glow)+")");
    g.addColorStop(1,"rgba(26,66,99,.30)");
    ctx.beginPath();ctx.arc(p.x,p.y,r,0,7);ctx.fillStyle=g;ctx.fill();
    ctx.strokeStyle=v<-.01?"rgba(255,179,160,.75)":"rgba(159,195,232,.8)";
    ctx.lineWidth=hover===n.id?2.4:1.2;ctx.stroke();
    // Latitude hint — a globe, not a disc.
    ctx.beginPath();ctx.ellipse(p.x,p.y,r*.96,r*.38,0,0,7);
    ctx.strokeStyle="rgba(214,236,255,.20)";ctx.lineWidth=1;ctx.stroke();
    ctx.fillStyle="#e6f0fa";ctx.textAlign="center";
    ctx.font="600 "+(W<560?10.5:12.5)+"px system-ui";
    ctx.fillText(n.label,p.x,p.y-r-7);
    ctx.font=(W<560?10:11.5)+"px system-ui";
    ctx.fillStyle=Math.abs(v)<.05?"#8a9bac":(v<0?"#ffb3a0":"#b8a9e8");
    ctx.fillText(fmt(v,n.unit),p.x,p.y+4);
  });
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
    if(lastTs)monthF=Math.min(MONTHS,monthF+(ts-lastTs)/1000*2.2);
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
  const pick=e=>{
    const r=cv.getBoundingClientRect();
    const x=e.clientX-r.left,y=e.clientY-r.top;
    let best=null,bd=1e9;
    NODES.forEach(n=>{
      const dx=x-n.x*r.width,dy=y-n.y*r.height,d=Math.hypot(dx,dy);
      if(d<radius(n,r.width)+8&&d<bd){bd=d;best=n;}
    });
    hover=best?best.id:null;
    if(best){
      const outs=EDGES.filter(ed=>ed[0]===best.id)
        .map(ed=>"→ "+byId[ed[1]].label+" ("+ed[4]+", "+ed[3]+"mo lag)").join("<br>");
      tip.innerHTML="<b>"+best.label+"</b> "+fmt(levelAt(best.id,monthF),best.unit)+
        " now · peak "+fmt(pk[best.id].peak,best.unit)+" month "+pk[best.id].at+
        "<br><span class='k'>"+best.note+"</span>"+(outs?"<br>"+outs:"");
      tip.hidden=false;
      tip.style.left=Math.min(x+14,r.width-250)+"px";
      tip.style.top=Math.max(4,y-10)+"px";
    }else tip.hidden=true;
  };
  cv.addEventListener("pointermove",pick);
  cv.addEventListener("pointerdown",pick);
  cv.addEventListener("pointerleave",()=>{hover=null;tip.hidden=true;});
  addEventListener("resize",()=>{drawChart();drawMacro();});
  recompute();
  if(!reduced){playing=true;$("play").textContent="Pause";}
  requestAnimationFrame(frame);
});
})();
