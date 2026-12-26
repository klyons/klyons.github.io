// Events page: tail-event probabilities over time.
// Baseline impact bars are the world as it stands; the shared tinker
// (tinker.js) adds a dot/bracket overlay on matched inputs only.
(function(){
const pct=p=>p==null?"—":(p*100).toFixed(p<0.02?2:1)+"%";
const chg=c=>c==null?"":` <span class="${c>0?"up":c<0?"down":"k"}">${c>0?"+":""}${(c*100).toFixed(1)}pp</span>`;
const sgn=(v,d=1)=>(v>=0?"+":"")+Number(v).toFixed(d);
// Which tinker inputs feed which impact asset, and with what weight.
// Oil/chips move their own asset 1:1; corn/wheat feed a food asset at the
// same declared weights as the Inflation page (0.30 / 0.25).
const FEED=[
  {key:"oil",  match:/oil|brent|energy/i,          w:1},
  {key:"chips",match:/chip|semiconductor|electronics/i, w:1},
  {key:"corn", match:/food|grain/i,                 w:0.30},
  {key:"wheat",match:/food|grain/i,                 w:0.25},
];
function tinkerDelta(asset){
  // Physical tinker -> implied price (midpoint) via elasticity, tinker.js.
  let d=0,active=false;
  FEED.forEach(f=>{
    if(!f.match.test(asset))return;
    const pr=Tinker.effectivePrice(f.key); if(!pr)return;
    active=true; d+=f.w*pr.mid;
  });
  return active?d:null;
}
function spark(cv,hist){
  const dpr=window.devicePixelRatio||1,w=cv.clientWidth||300,h=64;
  cv.width=w*dpr;cv.height=h*dpr;const x=cv.getContext("2d");x.scale(dpr,dpr);
  x.strokeStyle="#14202c";x.beginPath();x.moveTo(0,h-8);x.lineTo(w,h-8);x.stroke();
  if(hist.length<2){x.fillStyle="#8a9bac";x.font="11px sans-serif";
    x.fillText("tracking starts today — history builds daily",4,h/2);return;}
  const ps=hist.map(p=>p.prob),mx=Math.max(...ps)*1.15||0.01;
  x.strokeStyle="#9fc3e8";x.lineWidth=1.6;x.beginPath();
  hist.forEach((p,i)=>{const px=i/(hist.length-1)*(w-4)+2,py=h-8-(p.prob/mx)*(h-16);
    i?x.lineTo(px,py):x.moveTo(px,py);});
  x.stroke();
  x.fillStyle="#8a9bac";x.font="10px sans-serif";
  x.fillText(hist[0].date,2,10);const last=hist[hist.length-1].date;
  x.fillText(last,w-x.measureText(last).width-2,10);
}
function impacts(e){
  if(!e.impacts||!e.impacts.length)return "";
  const deltas=e.impacts.map(i=>tinkerDelta(i.asset));
  // Scale fits baseline bars and any tinker dot, so nothing leaves the track.
  const mx=Math.max(1,
    ...e.impacts.flatMap(i=>[Math.abs(i.low),Math.abs(i.high)]),
    ...e.impacts.map((i,j)=>deltas[j]==null?0:Math.abs((i.expected||0)+deltas[j])));
  const pos=v=>Math.max(1,Math.min(99,50+v/mx*48));
  const rows=e.impacts.map((i,j)=>{
    const lo=Math.min(i.low,i.high),hi=Math.max(i.low,i.high);
    const left=pos(lo),width=Math.max(1.5,pos(hi)-left);
    const col=i.mid>=0?"#e8a37c":"#7fb8a4";
    const rng=`${i.low>0?"+":""}${i.low}% to ${i.high>0?"+":""}${i.high}%`;
    let exp=i.expected==null?"":` · expected ${i.expected>0?"+":""}${i.expected}%`;
    let bracket="",dot="";
    if(deltas[j]!=null&&i.expected!=null){
      const combined=i.expected+deltas[j];
      const bl=pos(Math.min(i.expected,combined)),br=pos(Math.max(i.expected,combined));
      const bm=pos(combined);
      const labelLeft=Math.max(12,Math.min(88,bm));
      bracket=`<div class="imp-bracket"><span class="bl" style="left:${labelLeft}%">with tinker ${sgn(combined)}%</span>`+
        `<span class="br" style="left:${bl}%;width:${Math.max(1.5,br-bl)}%"></span></div>`;
      dot=`<div class="imp-dot" style="left:${bm}%" title="Expected ${sgn(i.expected)}% baseline + your tinker ${sgn(deltas[j])}%"></div>`;
      exp+=` · <span style="color:#b8a9e8">with tinker ${sgn(combined)}%</span>`;
    }
    return `<div class="imp" title="${i.mechanism}"><span class="imp-a">${i.asset}</span>
      <span class="imp-wrap">${bracket}<span class="imp-track" style="display:block"><span class="imp-zero"></span><span class="imp-bar" style="left:${left}%;width:${width}%;background:${col}"></span>${dot}</span></span>
      <span class="imp-v">${rng}${exp}</span></div>
      <div class="imp-m">${i.mechanism}</div>`;
  }).join("");
  const also=e.also&&e.also.length?`<p class="inj"><span class="k">Also disrupted:</span> ${e.also.join(" · ")}</p>`:"";
  return `<p class="inj"><span class="k">If it happens — estimated moves (illustrative ranges):</span></p>${rows}${also}`;
}
let DATA=null;
function render(){
  if(!DATA)return;
  const root=document.getElementById("events");
  root.innerHTML="";
  DATA.events.forEach(e=>{
    const m=e.market,card=document.createElement("div");card.className="game";
    const heads=e.headlines.map(h=>`<div>· <a href="${h.url}" target="_blank" rel="noopener">${h.title}</a></div>`).join("");
    card.innerHTML=`
      <div class="ghead"><span>${e.title}</span><span class="k">${e.region}</span></div>
      <div class="gnums">
        <div><b>${m?pct(m.prob):"no market"}</b><span>${m?"market probability by "+m.end:"headline watch only"}</span></div>
        <div><b>${e.headline_count_7d}</b><span>headlines, last 7 days</span></div>
        <div><b>${e.change_7d==null?"—":chg(e.change_7d)}</b><span>probability change, 7d</span></div>
        <div><b>${e.change_30d==null?"—":chg(e.change_30d)}</b><span>probability change, 30d</span></div>
      </div>
      <canvas class="spark"></canvas>
      ${impacts(e)}
      <p class="inj"><span class="k">Base rate.</span> ${e.base}</p>
      ${m?`<p class="inj"><span class="k">Market.</span> <a href="${m.url}" target="_blank" rel="noopener">${m.question}</a>
        · volume $${(m.volume/1e6).toFixed(2)}M · liquidity $${Math.round(m.liquidity/1000)}k</p>`:""}
      <div class="inj">${heads}</div>`;
    root.appendChild(card);
    spark(card.querySelector(".spark"),e.history||[]);
  });
}
Tinker.mount(document.getElementById("tinker"),{
  inputs:["corn","wheat","oil","chips"],
  title:"Tinker with supply or demand — see it added to each event's expected impact",
  note:"Baseline bars and expected moves stay as they are. You move supply delivered or demand against world consumption; elasticity gives an implied price, and that adds a dot and bracket on matched inputs only (oil, chips, and food via corn/wheat at Inflation-page weights): expected move plus implied price change, roughly additive. Probabilities themselves do not move — a supply tinker is not evidence an event got likelier."});
Tinker.onChange(render);
fetch("/monitors/data/events.json").then(r=>r.json()).then(d=>{
  DATA=d;
  document.getElementById("generated").textContent=
    "Updated "+d.generated.slice(0,10)+" · probabilities are prediction-market prices, not forecasts of record";
  render();
}).catch(()=>{document.getElementById("generated").textContent="Data unavailable.";});
})();
