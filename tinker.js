// Shared tinker inputs for Our Connected World — physical, not price.
//
// Kelly's model: you don't move a price, you move the physical world —
// how much corn/wheat/oil/chips is delivered (supply) or wanted (demand)
// against how much the world consumes. Elasticity turns that imbalance
// into an implied price change, and the implied price feeds the overlay
// pieces (dot, bracket, annotation) on every page. Our estimates are the
// world as it stands; tinkering adds on top, baseline never moves. State
// follows the visitor: localStorage, URL (?corn_supply=-10), nav links.
//
// Usage: Tinker.mount(el,{inputs:["corn","wheat","oil"],note:"..."});
//        Tinker.onChange(state=>{...overlay only...});
//        Tinker.price("corn") -> {lo,mid,hi} implied price % or null
//        Tinker.describe("corn") -> plain-words physical summary
(function(){
"use strict";
// World quantities are the site's own supply accounting (Agriculture:
// USDA PSD 2026/27 production ≈ consumption; Energy: OWID/EI 2024 crude
// production; Chips: approximate annual delivered value, declared).
// Elasticities are the shock models' declared ranges: grains −0.1..−0.3,
// oil −0.05..−0.15. Chips has no shock model yet: −0.15..−0.4 declared
// assumption (capacity fixed short-run, demand hard to defer).
const PHYSICAL={
  corn: {label:"Corn",  base:1282, unit:"MMT/yr", eats:"world eats ≈1,282 MMT/yr",
         elast:[0.1,0.3], min:-20,max:20,step:1, dec:0},
  wheat:{label:"Wheat", base:829,  unit:"MMT/yr", eats:"world eats ≈829 MMT/yr",
         elast:[0.1,0.3], min:-20,max:20,step:1, dec:0},
  oil:  {label:"Oil",   base:85,   unit:"Mbbl/d", eats:"world burns ≈85 Mbbl/d",
         elast:[0.05,0.15], min:-10,max:10,step:0.5, dec:1},
  chips:{label:"Chips", base:650,  unit:"$B/yr",  eats:"world buys ≈$650B of chips/yr",
         elast:[0.15,0.4], min:-25,max:25,step:1, dec:0},
};
// Historic scale analogs (approximate, declared): nearest episode by
// physical quantity of net tightening (+) / loosening (−), log scale.
const ANALOGS={
  oil:{tight:[[0.4,"a small outage"],[1,"Libya, 2011"],[2,"Katrina, 2005"],
        [3.5,"Russia shock, 2022"],[5,"1973 embargo"],[6,"Hormuz, partial"],
        [10,"Hormuz closure"]],
       loose:[[1,"a mild slowdown"],[3,"2008 demand drop"],[9,"Covid, 2020"],
        [15,"beyond Covid"]]},
  corn:{tight:[[10,"a regional drought"],[25,"Ukraine exports, 2022"],
        [50,"2012 drought"],[90,"2012 + Ukraine"],[140,"two breadbaskets"]],
       loose:[[25,"a bumper harvest"],[60,"record harvests"],[120,"demand collapse"]]},
  wheat:{tight:[[8,"a regional drought"],[18,"Russia export ban, 2010"],
        [35,"Ukraine war, 2022"],[60,"Ukraine + drought"],[100,"two breadbaskets"]],
       loose:[[20,"a bumper harvest"],[50,"record harvests"],[100,"demand collapse"]]},
  chips:{tight:[[10,"a fab outage"],[30,"Taiwan quake, 2024"],
        [65,"Covid shortage, 2021"],[110,"export controls"],[160,"Taiwan disruption"]],
       loose:[[30,"2023 chip bust"],[80,"a deep tech bust"],[140,"demand collapse"]]},
};
function analog(key){
  const p=PHYSICAL[key]; if(!p)return null;
  const net=state[key+"_demand"]-state[key+"_supply"];
  if(net===0)return null;
  const q=Math.abs(p.base*net/100);
  const list=ANALOGS[key][net>0?"tight":"loose"];
  let best=list[0];
  list.forEach(a=>{if(Math.abs(Math.log(q/a[0]))<Math.abs(Math.log(q/best[0])))best=a;});
  const qty=q>=10?Math.round(q):q.toFixed(1).replace(/\.0$/,"");
  return {label:"≈ "+best[1],
    detail:"≈"+qty+" "+p.unit+" "+(net>0?"tightening":"loosening")+
      " — scale of "+best[1]+" (approx.)"};
}
const SIMPLE=[
  {key:"currency",label:"Currency",unit:"%", min:-30,max:30,step:5},
  {key:"wages",   label:"Wages",   unit:"pp",min:-2, max:3, step:0.25},
  {key:"shelter", label:"Shelter", unit:"pp",min:-2, max:3, step:0.25},
];
const KEYS=[];
Object.keys(PHYSICAL).forEach(k=>{KEYS.push(k+"_supply",k+"_demand");});
SIMPLE.forEach(l=>KEYS.push(l.key));
const rangeOf=key=>{
  const m=key.match(/^(\w+)_(supply|demand)$/);
  if(m&&PHYSICAL[m[1]])return PHYSICAL[m[1]];
  return SIMPLE.find(l=>l.key===key);
};
const clamp=(key,v)=>{const r=rangeOf(key);return Math.max(r.min,Math.min(r.max,v));};
const state={}; KEYS.forEach(k=>state[k]=0);
const STORE="ocw-tinker-v2"; // v1 was price levers; physical semantics differ
try{
  const saved=JSON.parse(localStorage.getItem(STORE)||"{}");
  KEYS.forEach(k=>{const v=parseFloat(saved[k]);
    if(isFinite(v))state[k]=clamp(k,v);});
}catch(e){}
try{
  const q=new URLSearchParams(location.search);
  KEYS.forEach(k=>{const v=parseFloat(q.get(k));
    if(isFinite(v))state[k]=clamp(k,v);});
}catch(e){}
const listeners=[];
const sgn=(v,d=0)=>(v>=0?"+":"")+Number(v).toFixed(d);
// Net physical imbalance, % of world consumption: demand up or supply
// down tightens the market. Implied price = imbalance / elasticity.
function price(key){
  const p=PHYSICAL[key]; if(!p)return null;
  const net=state[key+"_demand"]-state[key+"_supply"];
  if(net===0)return null;
  const a=net/p.elast[1], b=net/p.elast[0];
  return {net, lo:Math.min(a,b), hi:Math.max(a,b),
          mid:net/((p.elast[0]+p.elast[1])/2)};
}
function qty(key,kind){
  const p=PHYSICAL[key], v=state[key+"_"+kind];
  return p.base*v/100;
}
function fmtQty(key,kind){
  const p=PHYSICAL[key], v=state[key+"_"+kind];
  if(v===0)return "no change";
  return sgn(v,p.step<1?1:0)+"% ("+sgn(qty(key,kind),p.dec)+" "+p.unit+")";
}
function describe(key){
  const p=PHYSICAL[key]; if(!p)return "";
  const pr=price(key); if(!pr)return "";
  const parts=[];
  if(state[key+"_supply"]!==0)parts.push(p.label+" supply "+fmtQty(key,"supply"));
  if(state[key+"_demand"]!==0)parts.push(p.label+" demand "+fmtQty(key,"demand"));
  return parts.join(", ")+" → implied price "+sgn(pr.lo)+"% to "+sgn(pr.hi)+
    "% (mid "+sgn(pr.mid)+"%, elasticity "+p.elast[0]+"–"+p.elast[1]+")";
}
function fmtSimple(l,v){
  if(v===0)return "no change";
  return l.unit==="pp"?sgn(v,2).replace(/0$/,"")+" pp":sgn(v,0)+"%";
}
function active(){return KEYS.some(k=>state[k]!==0);}
function summary(){
  const parts=[];
  Object.keys(PHYSICAL).forEach(k=>{const d=describe(k);if(d)parts.push(d);});
  SIMPLE.forEach(l=>{if(state[l.key]!==0)
    parts.push(l.label+" "+fmtSimple(l,state[l.key]));});
  return parts.join(" · ");
}
function persist(){
  try{localStorage.setItem(STORE,JSON.stringify(state));}catch(e){}
  try{
    const q=new URLSearchParams(location.search);
    KEYS.forEach(k=>{
      if(state[k]!==0)q.set(k,state[k]);else q.delete(k);
    });
    const qs=q.toString();
    history.replaceState(null,"",location.pathname+(qs?"?"+qs:"")+location.hash);
  }catch(e){}
  const qs=KEYS.filter(k=>state[k]!==0)
    .map(k=>k+"="+state[k]).join("&");
  document.querySelectorAll("nav.site a").forEach(a=>{
    const href=a.getAttribute("href")||"";
    if(!href.startsWith("/"))return;
    a.setAttribute("href",href.split("?")[0]+(qs?"?"+qs:""));
  });
}
function emit(){persist();listeners.forEach(cb=>{try{cb(state);}catch(e){console.error(e);}});}
function set(key,v){
  if(!KEYS.includes(key))return;
  state[key]=clamp(key,parseFloat(v)||0);
  syncPanels(); emit();
}
function reset(){
  KEYS.forEach(k=>state[k]=0);
  syncPanels(); emit();
}
const panels=[];
function summaryText(){
  return active()
    ?"Your tinker: "+summary()+" — added on top of our baseline estimates, which stay as they are."
    :"Our estimates are the world as it stands. Move a lever — less supply delivered, or more demand — and the implied price follows you across pages.";
}
function syncPanel(p){
  p.querySelectorAll("[data-tinker]").forEach(el=>{
    const key=el.dataset.tinker;
    el.value=state[key];
    const b=el.closest("label").querySelector("b");
    if(!b)return;
    const m=key.match(/^(\w+)_(supply|demand)$/);
    b.textContent=(m&&PHYSICAL[m[1]])
      ?fmtQty(m[1],m[2])
      :fmtSimple(SIMPLE.find(l=>l.key===key),state[key]);
  });
  p.querySelectorAll("[data-tinker-price]").forEach(el=>{
    const pr=price(el.dataset.tinkerPrice);
    el.textContent=pr
      ?"→ implied price "+sgn(pr.lo)+"% to "+sgn(pr.hi)+"% (mid "+sgn(pr.mid)+"%)"
      :"";
  });
  p.querySelectorAll("[data-tinker-analog]").forEach(el=>{
    const a=analog(el.dataset.tinkerAnalog);
    el.textContent=a?a.label:"";
    el.title=a?a.detail:"";
    el.dataset.detail=a?a.detail:"";
    el.dataset.short=a?a.label:"";
  });
  const s=p.querySelector(".tinker-summary");
  if(s)s.textContent=summaryText();
}
function syncPanels(){panels.forEach(syncPanel);}
function physCard(key){
  const p=PHYSICAL[key];
  const row=kind=>
    `<label>${kind==="supply"?"Supply delivered":"Demand"}<b></b>`+
    `<input type="range" data-tinker="${key}_${kind}" min="${p.min}" max="${p.max}" `+
    `step="${p.step}" value="${state[key+"_"+kind]}" `+
    `aria-label="${p.label} ${kind} change, percent of world consumption"></label>`;
  return `<div class="tk-phys"><div class="tk-phys-head">${p.label}`+
    `<span>${p.eats}</span></div>${row("supply")}${row("demand")}`+
    `<div class="tk-implied" data-tinker-price="${key}"></div>`+
    `<div class="tk-analog" data-tinker-analog="${key}" tabindex="0"></div></div>`;
}
function simpleCard(l){
  return `<label>${l.label}<b></b>`+
    `<input type="range" data-tinker="${l.key}" min="${l.min}" max="${l.max}" `+
    `step="${l.step}" value="${state[l.key]}" aria-label="${l.label} change"></label>`;
}
function mount(el,opts){
  if(!el)return;
  opts=opts||{};
  const inputs=opts.inputs||["corn","wheat","oil","chips"];
  el.className="tinker";
  el.innerHTML=
    `<div class="tinker-head"><span>${opts.title||"Tinker with supply and demand"}</span>`+
    `<button type="button" class="tinker-reset">Reset</button></div>`+
    `<div class="tinker-grid">`+inputs.map(k=>{
      if(PHYSICAL[k])return physCard(k);
      const l=SIMPLE.find(x=>x.key===k);
      return l?simpleCard(l):"";
    }).join("")+`</div>`+
    `<div class="tinker-summary"></div>`+
    (opts.note?`<div class="tinker-note">${opts.note}</div>`:"");
  el.querySelectorAll("[data-tinker]").forEach(input=>{
    input.addEventListener("input",()=>{
      state[input.dataset.tinker]=
        clamp(input.dataset.tinker,parseFloat(input.value)||0);
      syncPanels(); // readouts only; sliders keep drag focus
      emit();
    });
  });
  el.querySelectorAll("[data-tinker-analog]").forEach(a=>{
    a.addEventListener("click",()=>{
      if(!a.dataset.detail)return;
      a.textContent=a.textContent===a.dataset.short?a.dataset.detail:a.dataset.short;
    });
  });
  el.querySelector(".tinker-reset").addEventListener("click",reset);
  panels.push(el);
  syncPanels(); persist();
}
window.Tinker={state,PHYSICAL,SIMPLE,mount,
  onChange:cb=>listeners.push(cb),set,reset,active,summary,price,describe,analog,sgn};
})();
