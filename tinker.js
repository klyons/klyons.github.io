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
         elast:[0.05,0.15], min:-20,max:20,step:0.5, dec:1},
  chips:{label:"Chips", base:2094, unit:"$B/yr",  eats:"world buys ≈$2.1T/yr (WSTS Oct 2026 sales ×12 run-rate)",
         elast:[0.15,0.4], min:-25,max:25,step:1, dec:0},
  copper:{label:"Copper", base:28.6, unit:"Mt/yr", eats:"world uses ≈28.6 Mt/yr refined copper (ICSG 2025)",
         elast:[0.1,0.25], min:-20,max:20,step:0.5, dec:1},
};

// Scenario presets (declared approximate physical shocks). A preset only
// sets the same physical levers a visitor can move by hand, so it carries
// across every page like any other tinker. Cross-input propagation below
// then feeds e.g. an oil shock into corn/wheat prices.
const SCENARIOS={
  hormuz:{kind:"negative",label:"Hormuz closure (simulation)",
    detail:"Strait of Hormuz closed: ~20 Mbbl/d of oil flow stopped, ~13 Mbbl/d net of bypass pipelines (oil supply \u221215% of world).",
    set:{oil_supply:-15}},
  taiwan:{kind:"negative",label:"War in Taiwan (simulation)",
    detail:"War over Taiwan: most Taiwan chip output and packaging stopped (chips supply \u221225%, the lever maximum), regional shipping/insurance cuts oil delivered \u22123%.",
    set:{chips_supply:-25,oil_supply:-3}},
  panama:{kind:"negative",label:"Closing the Panama Canal (simulation)",
    detail:"Panama Canal closed: LPG/products and container rerouting \u2014 oil delivered \u22121%, corn \u22122%, wheat \u22121%, chips \u22123% (declared approximations).",
    set:{oil_supply:-1,corn_supply:-2,wheat_supply:-1,chips_supply:-3}},
  // Positive and demand-side shocks: loosening supply, collapsing or
  // booming demand. Same physical levers, opposite sign — prices fall
  // when supply rises or demand collapses, rise when demand booms.
  covid:{kind:"positive",label:"Covid demand collapse",
    detail:"Pandemic demand collapse, 2020 scale: oil demand \u221210% of world (peak months were deeper), corn demand \u22123%, wheat \u22122%, chips \u22125% before the later shortage (declared approximations).",
    set:{oil_demand:-10,corn_demand:-3,wheat_demand:-2,chips_demand:-5}},
  reopening:{kind:"positive",label:"Reopening boom",
    detail:"Demand boom / reopening surge: oil demand +6% of world, corn +3%, wheat +2%, chips +10% as factories, travel and device demand restart faster than supply (declared approximations).",
    set:{oil_demand:6,corn_demand:3,wheat_demand:2,chips_demand:10}},
  bumper:{kind:"positive",label:"Bumper harvest",
    detail:"Bumper harvests in the big breadbaskets: corn supply delivered +8% of world consumption, wheat +8% (declared approximations).",
    set:{corn_supply:8,wheat_supply:8}},
  opec:{kind:"positive",label:"OPEC spare release",
    detail:"OPEC spare capacity released / supply surge: oil supply delivered +6% of world, roughly 5 Mbbl/d (declared approximation).",
    set:{oil_supply:6}},
  chipcap:{kind:"positive",label:"Chip capacity expansion",
    detail:"New fab capacity comes online: chips supply delivered +15% of world purchases (declared approximation).",
    set:{chips_supply:15}},
  chilecopper:{kind:"negative",label:"Chile copper disruption (simulation)",
    detail:"Chilean copper mines disrupted (strike/earthquake/power): Chile is ~23% of world mine output; copper supply delivered \u221210% of world refined use (declared approximation).",
    set:{copper_supply:-10}},
  copperboom:{kind:"positive",label:"Copper demand boom",
    detail:"Grid/EV/data-center copper demand surge: copper demand +8% of world refined use (declared approximation).",
    set:{copper_demand:8}},
  peace:{kind:"positive",label:"Peace dividend",
    detail:"Peace dividend: trade routes, exports and production normalize \u2014 oil supply +3%, corn +4%, wheat +4%, chips +5% of world (declared approximations).",
    set:{oil_supply:3,corn_supply:4,wheat_supply:4,chips_supply:5}},
};
// Dynamic simulations: the top 1-2 highest-probability events from the
// Events page (monitors/data/events.json, rebuilt daily), mapped there
// to physical shocks. Labelled with the live market probability so the
// dropdown keeps abreast of whatever is most likely right now.
const EVENT_SCENARIOS={};
const scenarioOf=name=>SCENARIOS[name]||EVENT_SCENARIOS[name]||null;
function loadEventScenarios(){
  if(typeof fetch!=="function")return;
  fetch("/monitors/data/events.json",{cache:"no-cache"})
    .then(r=>r.ok?r.json():null).then(d=>{
      const top=(d&&d.top_simulations)||[];
      top.slice(0,2).forEach(t=>{
        if(!t||!t.id||!t.set)return;
        const pct=(t.prob*100).toFixed(1).replace(/\.0$/,"");
        EVENT_SCENARIOS["event-"+t.id]={kind:"event",
          label:t.title+" (simulation, "+pct+"% market)",
          detail:(t.detail||"")+" Market probability "+pct+
            "% (Events page, updated daily).",
          set:t.set};
      });
      renderEventScenarios(); syncPanels();
    }).catch(()=>{});
}
function renderEventScenarios(){
  panels.forEach(p=>{
    const grp=p.querySelector(".tk-event-group"); if(!grp)return;
    grp.innerHTML="";
    Object.entries(EVENT_SCENARIOS).forEach(([k,sc])=>{
      const o=document.createElement("option");
      o.value="scenario:"+k; o.textContent=sc.label; o.title=sc.detail;
      grp.appendChild(o);
    });
    grp.hidden=!Object.keys(EVENT_SCENARIOS).length;
  });
}
// Cross-input price propagation: % price move in source -> % price move in
// target, declared ranges. Oil -> grains is fertilizer (gas/oil), diesel
// and freight; oil -> chips is fab power and freight.
const CROSS={
  corn: [{from:"oil",coef:[0.06,0.12],label:"fertilizer, diesel & freight"}],
  wheat:[{from:"oil",coef:[0.05,0.10],label:"fertilizer, diesel & freight"}],
  chips:[{from:"oil",coef:[0.02,0.05],label:"fab power & freight"}],
  oil:  [],
  copper:[{from:"oil",coef:[0.03,0.08],label:"mine diesel, power & freight"}],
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
  chips:{tight:[[30,"a fab outage"],[100,"Taiwan quake, 2024"],
        [210,"Covid shortage, 2021"],[350,"export controls"],[520,"Taiwan disruption"]],
       loose:[[100,"2023 chip bust"],[260,"a deep tech bust"],[450,"demand collapse"]]},
  copper:{tight:[[0.3,"a single big mine outage"],[1,"Grasberg disruption"],
        [2.5,"Chile-wide disruption"],[5,"two top producers down"]],
       loose:[[0.5,"new mine ramp"],[1.5,"demand slowdown"],[4,"deep recession"]]},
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
let scenario=null;
let customName=""; // visitor's own named shock; lever values carry it
const STORE="ocw-tinker-v2"; // v1 was price levers; physical semantics differ
const CUSTOM_STORE="ocw-custom-shocks-v1";
function cleanName(v){return String(v||"").replace(/[<>]/g,"").trim().slice(0,60);}
let savedCustoms=[];
try{
  const arr=JSON.parse(localStorage.getItem(CUSTOM_STORE)||"[]");
  if(Array.isArray(arr))savedCustoms=arr.filter(c=>c&&cleanName(c.name)&&c.set)
    .slice(0,24).map(c=>({name:cleanName(c.name),set:c.set}));
}catch(e){}
function persistCustoms(){
  try{localStorage.setItem(CUSTOM_STORE,JSON.stringify(savedCustoms));}catch(e){}
}
try{
  const saved=JSON.parse(localStorage.getItem(STORE)||"{}");
  KEYS.forEach(k=>{const v=parseFloat(saved[k]);
    if(isFinite(v))state[k]=clamp(k,v);});
  if(SCENARIOS[saved.scenario]||/^event-[\w-]+$/.test(saved.scenario||""))scenario=saved.scenario;
  customName=cleanName(saved.customName);
}catch(e){}
try{
  const q=new URLSearchParams(location.search);
  KEYS.forEach(k=>{const v=parseFloat(q.get(k));
    if(isFinite(v))state[k]=clamp(k,v);});
  if(SCENARIOS[q.get("scenario")]||/^event-[\w-]+$/.test(q.get("scenario")||""))scenario=q.get("scenario");
  if(q.get("custom"))customName=cleanName(q.get("custom"));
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
// Direct implied price plus cross-input propagation (oil -> corn/wheat
// via fertilizer/diesel/freight, oil -> chips via power/freight).
function effectivePrice(key){
  const direct=price(key);
  const cross=[];
  (CROSS[key]||[]).forEach(c=>{
    const src=price(c.from); if(!src)return;
    const a=src.lo*c.coef[0], b=src.hi*c.coef[1];
    cross.push({from:c.from,label:c.label,
      lo:Math.min(a,b),hi:Math.max(a,b),
      mid:src.mid*(c.coef[0]+c.coef[1])/2});
  });
  if(!direct&&!cross.length)return null;
  const sum=f=>(direct?direct[f]:0)+cross.reduce((t,c)=>t+c[f],0);
  return {direct,cross,lo:sum("lo"),mid:sum("mid"),hi:sum("hi"),
          net:direct?direct.net:0};
}
function describeEffective(key){
  const e=effectivePrice(key); if(!e)return "";
  const p=PHYSICAL[key]; let out=describe(key);
  e.cross.forEach(c=>{
    out+=(out?" ":"")+p.label+" also moves "+sgn(c.lo)+"% to "+sgn(c.hi)+
      "% from "+PHYSICAL[c.from].label.toLowerCase()+" ("+c.label+")";
  });
  if(e.cross.length)out+=" \u2192 total implied "+p.label.toLowerCase()+
    " price "+sgn(e.lo)+"% to "+sgn(e.hi)+"% (mid "+sgn(e.mid)+"%)";
  return out;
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
  if(customName)parts.push("Your shock: "+customName);
  else if(scenario)parts.push("Scenario: "+((scenarioOf(scenario)||{}).label||scenario));
  Object.keys(PHYSICAL).forEach(k=>{const d=describe(k);if(d)parts.push(d);});
  SIMPLE.forEach(l=>{if(state[l.key]!==0)
    parts.push(l.label+" "+fmtSimple(l,state[l.key]));});
  return parts.join(" · ");
}
function persist(){
  try{localStorage.setItem(STORE,JSON.stringify({...state,scenario,customName}));}catch(e){}
  try{
    const q=new URLSearchParams(location.search);
    KEYS.forEach(k=>{
      if(state[k]!==0)q.set(k,state[k]);else q.delete(k);
    });
    if(scenario)q.set("scenario",scenario);else q.delete("scenario");
    if(customName)q.set("custom",customName);else q.delete("custom");
    const qs=q.toString();
    history.replaceState(null,"",location.pathname+(qs?"?"+qs:"")+location.hash);
  }catch(e){}
  const qs=[...KEYS.filter(k=>state[k]!==0).map(k=>k+"="+state[k]),
    ...(scenario?["scenario="+scenario]:[]),
    ...(customName?["custom="+encodeURIComponent(customName)]:[])].join("&");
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
  scenario=null; customName="";
  syncPanels(); emit();
}
function reset(){
  KEYS.forEach(k=>state[k]=0);
  scenario=null; customName="";
  syncPanels(); emit();
}
function applyScenario(name){
  const sc=scenarioOf(name); if(!sc)return;
  KEYS.forEach(k=>state[k]=0);
  Object.entries(sc.set).forEach(([k,v])=>state[k]=clamp(k,v));
  scenario=name; customName="";
  syncPanels(); emit();
}
// Visitor-built shock: a name plus supply/demand % per physical input.
// Saved in this browser, and the share URL carries name + lever values,
// so anyone opening the link sees the same shock on every page.
function applyCustom(name,setValues,save){
  KEYS.forEach(k=>state[k]=0);
  Object.entries(setValues||{}).forEach(([k,v])=>{
    if(KEYS.includes(k))state[k]=clamp(k,parseFloat(v)||0);});
  scenario=null;
  customName=cleanName(name)||"My shock";
  if(save){
    const set={};
    KEYS.forEach(k=>{if(state[k]!==0)set[k]=state[k];});
    savedCustoms=[{name:customName,set},
      ...savedCustoms.filter(c=>c.name!==customName)].slice(0,24);
    persistCustoms(); renderSavedCustoms();
  }
  syncPanels(); emit();
}
function shareURL(){
  const q=new URLSearchParams();
  KEYS.forEach(k=>{if(state[k]!==0)q.set(k,state[k]);});
  if(scenario)q.set("scenario",scenario);
  if(customName)q.set("custom",customName);
  const qs=q.toString();
  return location.origin+location.pathname+(qs?"?"+qs:"");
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
  const sel=p.querySelector(".tk-shock-select");
  if(sel&&document.activeElement!==sel)
    sel.value=scenario?("scenario:"+scenario)
      :(customName?("custom:"+customName):"");
  p.querySelectorAll("[data-custom-key]").forEach(el=>{
    if(document.activeElement!==el)el.value=state[el.dataset.customKey]||0;
  });
  const nameEl=p.querySelector(".tk-custom-name");
  if(nameEl&&document.activeElement!==nameEl)nameEl.value=customName;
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
function renderSavedCustoms(){
  panels.forEach(p=>{
    const grp=p.querySelector(".tk-saved-group");
    if(grp){grp.innerHTML="";
      savedCustoms.forEach(c=>{
        const o=document.createElement("option");
        o.value="custom:"+c.name; o.textContent=c.name; grp.appendChild(o);
      });
      grp.hidden=!savedCustoms.length;
    }
    const sel=p.querySelector(".tk-shock-select");
    if(sel&&customName)sel.value="custom:"+customName;
    const box=p.querySelector(".tk-saved"); if(!box)return;
    box.innerHTML="";
    if(!savedCustoms.length)return;
    const lab=document.createElement("span");
    lab.textContent="Saved:"; box.appendChild(lab);
    savedCustoms.forEach(c=>{
      const b=document.createElement("button");
      b.type="button"; b.textContent=c.name;
      b.className=customName===c.name?"on":"";
      b.title="Apply your saved shock";
      b.addEventListener("click",()=>applyCustom(c.name,c.set,false));
      const x=document.createElement("button");
      x.type="button"; x.textContent="\u00d7"; x.className="tk-saved-x";
      x.title="Delete saved shock "+c.name;
      x.setAttribute("aria-label","Delete saved shock "+c.name);
      x.addEventListener("click",()=>{
        savedCustoms=savedCustoms.filter(s=>s.name!==c.name);
        persistCustoms(); renderSavedCustoms();
      });
      box.appendChild(b); box.appendChild(x);
    });
  });
}
function customBuilder(){
  const rows=Object.entries(PHYSICAL).map(([k,p])=>
    `<div class="tk-custom-row"><span>${p.label}</span>`+
    ["supply","demand"].map(kind=>
      `<label>${kind==="supply"?"Supply":"Demand"} %`+
      `<input type="number" data-custom-key="${k}_${kind}" min="${p.min}" `+
      `max="${p.max}" step="${p.step}" value="${state[k+"_"+kind]||0}" `+
      `aria-label="${p.label} ${kind} change, percent of world consumption"></label>`
    ).join("")+`</div>`).join("");
  return `<details class="tk-custom"><summary>Make your own shock</summary>`+
    `<div class="tk-custom-head">`+
    `<input type="text" class="tk-custom-name" maxlength="60" `+
    `placeholder="Name it \u2014 e.g. Drought + embargo" aria-label="Custom shock name">`+
    `<button type="button" class="tk-custom-save">Save &amp; apply</button>`+
    `<button type="button" class="tk-custom-share">Copy share link</button></div>`+
    `<div class="tk-custom-grid">${rows}</div>`+
    `<div class="tk-saved"></div><div class="tk-custom-status"></div>`+
    `<div class="tinker-note">Percent of world consumption, supply delivered `+
    `or demand, per input. Saved in this browser; the share link carries `+
    `the name and values to every page.</div></details>`;
}
// Pre-configured shocks live in one small dropdown beside Reset —
// settings demonstrating shocks we have lived through (and a few
// what-ifs), so the plain sliders stay the prominent thing.
function shockSelect(opts){
  const group=(kind,title)=>{
    const os=Object.entries(SCENARIOS).filter(([,sc])=>sc.kind===kind)
      .map(([k,sc])=>`<option value="scenario:${k}" title="${sc.detail}">`+
        `${sc.label}</option>`).join("");
    return os?`<optgroup label="${title}">${os}</optgroup>`:"";
  };
  return `<select class="tk-shock-select" aria-label="Pre-set shock">`+
    `<option value="">Try a shock\u2026</option>`+
    `<optgroup label="Highest probability now" class="tk-event-group" hidden></optgroup>`+
    group("negative","Shocks")+
    group("positive","Positive &amp; demand")+
    `<optgroup label="Your shocks" class="tk-saved-group" hidden></optgroup>`+
    (opts.custom===false?"":`<option value="custom:new">Make your own\u2026</option>`)+
    `</select>`;
}
function mount(el,opts){
  if(!el)return;
  opts=opts||{};
  const inputs=opts.inputs||["corn","wheat","oil","chips"];
  el.className="tinker";
  el.innerHTML=
    `<div class="tinker-head"><span>${opts.title||"Tinker with supply and demand"}</span>`+
    `<span class="tinker-actions">`+
    (opts.scenarios===false?"":shockSelect(opts))+
    `<button type="button" class="tinker-reset">Reset</button></span></div>`+
    // Plain numeric supply/demand sliders first and prominent: a visitor
    // can simply lower oil output, no region attribution required. Region
    // allocation happens only for named geographic scenarios; manual and
    // custom shocks spread proportionally in the output bars.
    `<div class="tinker-grid">`+inputs.map(k=>{
      if(PHYSICAL[k])return physCard(k);
      const l=SIMPLE.find(x=>x.key===k);
      return l?simpleCard(l):"";
    }).join("")+`</div>`+
    (opts.custom===false?"":customBuilder())+
    `<div class="tinker-summary"></div>`+
    (opts.note?`<div class="tinker-note">${opts.note}</div>`:"");
  el.querySelectorAll("[data-tinker]").forEach(input=>{
    input.addEventListener("input",()=>{
      state[input.dataset.tinker]=
        clamp(input.dataset.tinker,parseFloat(input.value)||0);
      scenario=null; customName="";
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
  const shockSel=el.querySelector(".tk-shock-select");
  if(shockSel)shockSel.addEventListener("change",()=>{
    const v=shockSel.value;
    if(!v)return;
    if(v.startsWith("scenario:"))applyScenario(v.slice(9));
    else if(v==="custom:new"){
      const d=el.querySelector(".tk-custom");
      if(d){d.open=true;
        const n=d.querySelector(".tk-custom-name");
        if(n)n.focus({preventScroll:true});
        d.scrollIntoView({block:"nearest",behavior:"smooth"});}
      shockSel.value=customName?("custom:"+customName):"";
    }else if(v.startsWith("custom:")){
      const c=savedCustoms.find(x=>x.name===v.slice(7));
      if(c)applyCustom(c.name,c.set,false);
    }
  });
  const saveBtn=el.querySelector(".tk-custom-save");
  if(saveBtn)saveBtn.addEventListener("click",()=>{
    const set={};
    el.querySelectorAll("[data-custom-key]").forEach(inp=>{
      const v=parseFloat(inp.value)||0;
      if(v!==0)set[inp.dataset.customKey]=v;
    });
    const status=el.querySelector(".tk-custom-status");
    if(!Object.keys(set).length){
      if(status)status.textContent="Set at least one supply or demand % first.";
      return;
    }
    const name=el.querySelector(".tk-custom-name").value;
    applyCustom(name,set,true);
    if(status)status.textContent="Saved \u201c"+customName+"\u201d \u2014 it follows you across pages.";
  });
  const shareBtn=el.querySelector(".tk-custom-share");
  if(shareBtn)shareBtn.addEventListener("click",async()=>{
    const url=shareURL();
    const status=el.querySelector(".tk-custom-status");
    try{await navigator.clipboard.writeText(url);
      if(status)status.textContent="Share link copied.";
    }catch(e){if(status)status.textContent=url;}
  });
  panels.push(el);
  renderSavedCustoms(); renderEventScenarios();
  syncPanels(); persist();
}

// Regional output bars: prior 6 months at the current annual rate
// (baseline, world as it stands), then projected next 6 months under the
// tinker. Supply change is allocated across regions by `weights`
// (scenario-specific) or proportionally; the shock ramps in over ~2
// months and partly recovers as spare capacity / rerouting responds.
// A purple price path (right axis) shows baseline price and the tinkered
// price from effectivePrice, so output and price move together.
const RAMP=[0.85,1,1,0.95,0.9,0.85];
function outputChart(canvas,opts){
  if(!canvas)return;
  const {regions,unit,supplyPct=0,weights=null,history=null,
    projectedBase=null,labels=null,deltaMode=null,formatValue=null,projectedBand=null}=opts;
  const fmtVal=formatValue||(v=>v>=100?Math.round(v).toLocaleString():v>=10?(+v.toFixed(1)).toLocaleString():v>=1?(+v.toFixed(2)).toString():v>=0.1?(+v.toFixed(3)).toString():(+v.toFixed(4)).toString());
  const total=regions.reduce((t,r)=>t+r.value,0);
  const delta=total*supplyPct/100;
  const w=regions.map((r,i)=>weights&&weights[i]!=null?weights[i]:r.value/total);
  const wSum=w.reduce((a,b)=>a+b,0)||1;
  const proj=RAMP.map((f,m)=>regions.map((r,i)=>{
    const base=projectedBase?projectedBase[m][i]:r.value;
    // deltaMode 'proportional': supply % of that month's baseline output
    // (harvest seasonality); default: absolute delta vs annual-rate total
    const d=deltaMode==='proportional'
      ? (projectedBase?projectedBase[m].reduce((a,b)=>a+b,0):total)*supplyPct/100
      : delta;
    return Math.max(0,base+d*f*w[i]/wSum);}));
  const hist=history||Array.from({length:6},()=>regions.map(r=>r.value));
  const bandAdj=m=>{ // whiskers shift with tinker delta vs median baseline
    if(!projectedBand||!projectedBand[m])return null;
    const baseTot=projectedBase?projectedBase[m].reduce((a,b)=>a+b,0):total;
    const projTot=proj[m].reduce((a,b)=>a+b,0);
    return {lo:Math.max(0,projectedBand[m].lo+(projTot-baseTot)),
            hi:Math.max(0,projectedBand[m].hi+(projTot-baseTot))};};
  const maxTotal=Math.max(...hist.map(h=>h.reduce((a,b)=>a+b,0)),
    ...proj.map(h=>h.reduce((a,b)=>a+b,0)),total,
    ...(projectedBand?projectedBand.map((b,m)=>bandAdj(m)?bandAdj(m).hi:0):[]));
  const W=opts.width||860,H=opts.height||320,dpr=Math.min(2,window.devicePixelRatio||1);
  canvas.width=W*dpr;canvas.height=H*dpr;
  const ctx=canvas.getContext("2d");ctx.setTransform(dpr,0,0,dpr,0,0);
  const top=42,bottom=H-34,left=58,right=W-16;
  const maxV=maxTotal*1.08;
  const bw=(right-left)/12;
  const Y=v=>bottom-(bottom-top)*v/maxV;
  ctx.clearRect(0,0,W,H);ctx.font=(W<480?"10px":"11px")+" system-ui";ctx.textAlign="left";
  // gridlines + left axis (output)
  ctx.fillStyle="#9db8d2";
  [0,0.5,1].forEach(f=>{const v=maxTotal*f;
    ctx.strokeStyle="rgba(120,170,220,.15)";ctx.beginPath();
    ctx.moveTo(left,Y(v));ctx.lineTo(right,Y(v));ctx.stroke();
    ctx.fillText(fmtVal(v),8,Y(v)+3);});
  ctx.fillText(unit,8,16);
  const months=labels||["−6","−5","−4","−3","−2","−1","+1","+2","+3","+4","+5","+6"];
  for(let m=0;m<12;m++){
    const vals=m<6?hist[m]:proj[m-6];
    let acc=0;
    vals.forEach((v,i)=>{
      const y1=Y(acc+v),y2=Y(acc);
      ctx.fillStyle=regions[i].color;
      ctx.globalAlpha=m<6?0.55:0.95;
      ctx.fillRect(left+m*bw+3,y1,Math.max(4,bw-6),Math.max(0,y2-y1));
      ctx.globalAlpha=1;
      const seg=fmtVal(v);
      if(v>0&&y2-y1>=17&&ctx.measureText(seg).width<bw-8){
        ctx.fillStyle="rgba(255,255,255,.92)";ctx.textAlign="center";
        ctx.fillText(seg,left+m*bw+bw/2,(y1+y2)/2+3);ctx.textAlign="left";}
      acc+=v;
    });
    // Absolute total above every bar — the physical amount, not just shape.
    ctx.fillStyle=m<6?"#9db8d2":"#e6f0fa";ctx.textAlign="center";
    ctx.font="600 "+(W<480?"9.5px":"10.5px")+" system-ui";
    ctx.fillText(fmtVal(acc),left+m*bw+bw/2,Math.max(30,Y(acc)-5));
    ctx.font=(W<480?"10px":"11px")+" system-ui";ctx.textAlign="left";
    if(m>=6){const b=bandAdj(m-6);
      if(b){const cx=left+m*bw+bw/2;
        ctx.strokeStyle="rgba(230,240,250,.85)";ctx.lineWidth=1.4;
        ctx.beginPath();ctx.moveTo(cx,Y(b.lo));ctx.lineTo(cx,Y(b.hi));
        ctx.moveTo(cx-5,Y(b.hi));ctx.lineTo(cx+5,Y(b.hi));
        ctx.moveTo(cx-5,Y(b.lo));ctx.lineTo(cx+5,Y(b.lo));ctx.stroke();
        ctx.lineWidth=1;}}
    ctx.globalAlpha=1;ctx.fillStyle="#9db8d2";ctx.textAlign="center";
    if(months[m])ctx.fillText(months[m],left+m*bw+bw/2,H-18);
    if(m===5){ctx.fillText("today",left+6*bw,H-4);}
    ctx.textAlign="left";
  }
  // divider at today
  ctx.strokeStyle="rgba(214,236,255,.5)";ctx.setLineDash([4,3]);
  ctx.beginPath();ctx.moveTo(left+6*bw,top-6);ctx.lineTo(left+6*bw,bottom);ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle="#9db8d2";
  const priorX=Math.max(left+4,8+ctx.measureText(unit).width+12);
  ctx.fillText("prior 6 months",priorX,16);
  const projLabel="projected next 6 months";
  ctx.fillText(projLabel,Math.min(left+6*bw+8,right-ctx.measureText(projLabel).width),16);
  canvas.dataset.bars="12";
  canvas.dataset.projectedTotal=proj[1].reduce((a,b)=>a+b,0).toFixed(2);
  const allVals=[...hist,...proj];
  canvas.setAttribute("role","img");
  canvas.setAttribute("aria-label","Stacked output bars in "+unit+". Latest shown total "+
    fmtVal(hist[5].reduce((a,b)=>a+b,0))+" "+unit+"; projected total "+
    fmtVal(proj[1].reduce((a,b)=>a+b,0))+" "+unit+". Hover or tap a bar for each producer amount.");
  canvas.title="Hover or tap a bar: producer amounts in "+unit;
  if(canvas.parentElement){
    canvas.parentElement.style.position="relative";
    let tip=canvas.parentElement.querySelector(":scope > .output-tip");
    if(!tip){tip=document.createElement("div");tip.className="output-tip";tip.hidden=true;
      canvas.parentElement.appendChild(tip);}
    const show=e=>{
      const r=canvas.getBoundingClientRect();
      const x=(e.clientX-r.left)*W/r.width,y=(e.clientY-r.top)*H/r.height;
      const m=Math.floor((x-left)/bw);
      if(m<0||m>11||y<top-18||y>bottom){tip.hidden=true;return;}
      const vals=allVals[m],tot=vals.reduce((a,b)=>a+b,0);
      const when=(months[m]||("month "+(m+1)))+(m<6?" · prior":" · projected");
      const bnd=m>=6?bandAdj(m-6):null;
      tip.innerHTML="<b>"+when+": "+fmtVal(tot)+" "+unit+"</b>"+
        (bnd?"<span>Monte Carlo middle 80%: <b>"+fmtVal(bnd.lo)+"\u2013"+fmtVal(bnd.hi)+" "+unit+"</b></span>":"")+
        vals.map((v,i)=>v>0?"<span><i style=\"background:"+regions[i].color+"\"></i>"+
          regions[i].name+" <b>"+fmtVal(v)+" "+unit+"</b> ("+(tot?v/tot*100:0).toFixed(1)+"%)</span>":"").join("");
      tip.hidden=false;
      const px=canvas.offsetLeft+(e.clientX-r.left),py=canvas.offsetTop+(e.clientY-r.top);
      tip.style.left=Math.max(4,Math.min(px+12,canvas.parentElement.clientWidth-tip.offsetWidth-4))+"px";
      tip.style.top=Math.max(4,py-tip.offsetHeight-10)+"px";
    };
    canvas.onpointermove=show;canvas.onpointerdown=show;
    canvas.onpointerleave=()=>{tip.hidden=true;};}
  return {total,delta,proj,hist};
}

// Monte Carlo projection of monthly regional series: 400 seeded paths.
// Per region, log-linear trend over the available history (damped:
// only `damp` of the fitted drift is carried forward, declared, so a
// boom is not extrapolated at full speed), calendar-month seasonality
// estimated from detrended residuals and shrunk by half when >=18
// months exist, and correlated residual bootstrap (whole residual
// vectors resampled, so regions move together as they did). Returns
// median stacked bars plus middle-80% whiskers on the total.
function mcProjection(months,series,opts){
  opts=opts||{};const paths=opts.paths||400,damp=opts.damp!=null?opts.damp:0.6;
  const n=months.length,R=series.length;
  let seed=(opts.seed||20261227)|0;
  const rand=()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);
    t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
  const fits=series.map(vals=>{
    const y=vals.map(v=>Math.log(Math.max(v,1e-9)));
    const mx=(n-1)/2,my=y.reduce((a,b)=>a+b,0)/n;
    let num=0,den=0;for(let i=0;i<n;i++){num+=(i-mx)*(y[i]-my);den+=(i-mx)*(i-mx);}
    const slope=den?num/den:0,intercept=my-slope*mx;
    const resid=y.map((v,i)=>v-(intercept+slope*i));
    const seas=Array(12).fill(0);
    if(n>=18){const cnt=Array(12).fill(0);
      resid.forEach((r,i)=>{const mo=+months[i].slice(5)-1;seas[mo]+=r;cnt[mo]++;});
      for(let m=0;m<12;m++)seas[m]=cnt[m]?0.5*seas[m]/cnt[m]:0;}
    const resid2=resid.map((r,i)=>r-seas[+months[i].slice(5)-1]);
    return {last:y[n-1],slope,slopeDamped:slope*damp,seas,resid:resid2};});
  const [ly,lm]=months[n-1].split("-").map(Number);
  const futMonths=Array.from({length:6},(_,k)=>{
    const t=(ly*12+(lm-1))+k+1;
    return Math.floor(t/12)+"-"+String(t%12+1).padStart(2,"0");});
  // paths[month][path] = [region values]
  const sims=Array.from({length:6},()=>[]);
  for(let p=0;p<paths;p++){
    const cur=fits.map(f=>f.last);
    for(let k=0;k<6;k++){
      const ri=Math.floor(rand()*n); // same residual month for all regions
      const mo=+futMonths[k].slice(5)-1;
      const prevMo=k===0?+months[n-1].slice(5)-1:+futMonths[k-1].slice(5)-1;
      const vals=fits.map((f,r)=>{
        cur[r]+=f.slopeDamped+f.resid[ri]+(f.seas[mo]-f.seas[prevMo]);
        return Math.exp(cur[r]);});
      sims[k].push(vals);}}
  const quant=(a,f)=>{const s=[...a].sort((x,y)=>x-y);
    return s[Math.floor(f*(s.length-1))];};
  const median=[],band=[];
  for(let k=0;k<6;k++){
    median.push(Array.from({length:R},(_,r)=>quant(sims[k].map(v=>v[r]),0.5)));
    const tots=sims[k].map(v=>v.reduce((a,b)=>a+b,0));
    band.push({lo:quant(tots,0.1),hi:quant(tots,0.9),
               median:quant(tots,0.5)});}
  return {median,band,months:futMonths,paths,
    slopes:fits.map(f=>f.slopeDamped)};}

// Global price line next to the output bars: prior 6 months baseline
// (flat at today's price, or supplied history), projected next 6 months
// under the tinker in purple, baseline dashed. Price ramps with the
// same recognition/recovery shape as output.
function priceChart(canvas,opts){
  if(!canvas)return;
  const {priceNow,pricePct=0,priceLo=null,priceHi=null,unit="",history=null}=opts;
  const W=opts.width||560,H=opts.height||320,dpr=Math.min(2,window.devicePixelRatio||1);
  canvas.width=W*dpr;canvas.height=H*dpr;
  const ctx=canvas.getContext("2d");ctx.setTransform(dpr,0,0,dpr,0,0);
  const top=26,bottom=H-34,left=52,right=W-16;
  const hist=history&&history.length===6?history:Array(6).fill(priceNow);
  const proj=RAMP.map(f=>priceNow*(1+pricePct*f/100));
  const lo=priceLo!=null?RAMP.map(f=>priceNow*(1+priceLo*f/100)):null;
  const hi=priceHi!=null?RAMP.map(f=>priceNow*(1+priceHi*f/100)):null;
  const all=[...hist,...proj,...(lo||[]),...(hi||[])];
  let mn=Math.min(...all),mx=Math.max(...all);
  if(mx-mn<priceNow*0.1){mn-=priceNow*0.05;mx+=priceNow*0.05;}
  const pad=(mx-mn)*0.12;mn-=pad;mx+=pad;
  const X=m=>left+(right-left)*(m+0.5)/12;
  const Y=v=>bottom-(bottom-top)*(v-mn)/(mx-mn);
  const fmt=v=>unit+(v>=100?Math.round(v):v.toFixed(v>=10?0:2));
  ctx.clearRect(0,0,W,H);ctx.font="11px system-ui";ctx.fillStyle="#9db8d2";
  [mn+pad,(mn+mx)/2,mx-pad].forEach(v=>{
    ctx.strokeStyle="rgba(120,170,220,.15)";ctx.beginPath();
    ctx.moveTo(left,Y(v));ctx.lineTo(right,Y(v));ctx.stroke();
    ctx.fillText(fmt(v),4,Y(v)+3);});
  ctx.fillText("global price",left+4,16);
  ctx.fillText("prior 6",left+4,H-4);
  ctx.fillText("projected 6",X(6)+4,H-4);
  // uncertainty band on projection
  if(lo&&hi){ctx.beginPath();
    hi.forEach((v,i)=>i?ctx.lineTo(X(6+i),Y(v)):ctx.moveTo(X(5),Y(hist[5])));
    [...lo].reverse().forEach((v,i)=>ctx.lineTo(X(11-i),Y(v)));
    ctx.closePath();ctx.fillStyle="rgba(139,127,212,.18)";ctx.fill();}
  // baseline dashed across all 12
  ctx.strokeStyle="rgba(214,236,255,.55)";ctx.setLineDash([4,3]);ctx.lineWidth=1.4;
  ctx.beginPath();ctx.moveTo(X(0),Y(priceNow));ctx.lineTo(X(11),Y(priceNow));ctx.stroke();
  ctx.setLineDash([]);
  // history solid blue, projection purple
  ctx.strokeStyle="#6fd0ff";ctx.lineWidth=2;ctx.beginPath();
  hist.forEach((v,m)=>m?ctx.lineTo(X(m),Y(v)):ctx.moveTo(X(m),Y(v)));ctx.stroke();
  ctx.strokeStyle="#b8a9e8";ctx.beginPath();
  ctx.moveTo(X(5),Y(hist[5]));
  proj.forEach((v,i)=>ctx.lineTo(X(6+i),Y(v)));ctx.stroke();
  for(let m=0;m<12;m++){const v=m<6?hist[m]:proj[m-6];
    ctx.beginPath();ctx.arc(X(m),Y(v),3,0,7);
    ctx.fillStyle=m<6?"#6fd0ff":"#b8a9e8";ctx.fill();}
  ctx.strokeStyle="rgba(214,236,255,.5)";ctx.setLineDash([4,3]);
  ctx.beginPath();ctx.moveTo(left+(right-left)/2,top-6);
  ctx.lineTo(left+(right-left)/2,bottom);ctx.stroke();ctx.setLineDash([]);
  ctx.fillStyle="#b8a9e8";
  if(pricePct)ctx.fillText(fmt(proj[1]),X(7)-14,Y(proj[1])-8);
  canvas.dataset.projectedPrice=proj[1].toFixed(2);
  return {proj};
}
// Monte Carlo term structure: spot AND the whole futures curve, path by
// path. Each of 400 paths draws an elasticity (so the same physical
// imbalance prices differently), a mean-reverting spot-noise state, and a
// tightness / convenience-yield premium that recognises fast, then
// decays as spare capacity, stocks, rerouting and the next harvest
// respond. A futures price for delivery in m months is that path's
// expected spot then, plus carry (interest + storage − normal
// convenience yield): F(t,m) = P0·exp(φ^m·x_t + premium(t+m) + carry·m).
// Because the premium decays with tenor, a shock moves front months
// hardest and far months least — backwardation under tightness, relaxing
// toward contango. Baseline and tinker run on the SAME paths (paired,
// fixed seed): baseline is the world as it stands and never moves when
// levers move; the tinker is the added premium on top. Bands are the
// middle 80% (10–90%) of simulated curves at each horizon/tenor.
// Premium is in log terms (sign·ln(1+|jump|)) so a demand collapse can
// floor toward zero but never price negative.
function termStructure(opts){
  const {P0,shockPct=0,crossLo=0,crossHi=0,elas,vol,carry=0.005,
    tau=0.3,decay=7,seed=1001,paths=400,months=12,
    mats=[0,1,2,4,6,9,12]}=opts;
  let s=seed|0;
  const rand=()=>{s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);
    t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
  const gauss=()=>{const u=Math.max(rand(),1e-9),v=rand();
    return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);};
  const phi=0.92,volM=vol/Math.sqrt(12);
  const shape=(t,tauX)=>(1-Math.exp(-t/tauX))*Math.exp(-Math.max(0,t-1)/decay);
  const logPrem=j=>Math.sign(j)*Math.log1p(Math.abs(j));
  // Per path: spot noise x[t], premium log-levels for direct + cross.
  const sims=[];
  for(let i=0;i<paths;i++){
    const e=elas[0]+(elas[1]-elas[0])*rand();
    const k=logPrem((shockPct/100)/e);
    const cross=(crossLo+(crossHi-crossLo)*rand())/100;
    const kc=logPrem(cross);
    const x=[0];
    for(let t=1;t<=months;t++)x.push(phi*x[t-1]+volM*gauss());
    sims.push({x,k,kc});
  }
  const prem=(p,t)=>p.k*shape(t,tau)+p.kc*shape(t,2);
  const quant=(vals,f)=>{const a=[...vals].sort((a,b)=>a-b);
    return a[Math.floor(f*(a.length-1))];};
  const pack=fn=>{ // fn(path,t,m|null) -> price; m null = spot at t
    const med=[],lo=[],hi=[],curveMed=[],curveLo=[],curveHi=[];
    for(let t=0;t<=months;t++){
      const spot=sims.map(p=>fn(p,t,null));
      med.push(quant(spot,.5));lo.push(quant(spot,.1));hi.push(quant(spot,.9));
      const cm=[],cl=[],ch=[];
      for(const m of mats){const v=sims.map(p=>fn(p,t,m));
        cm.push(quant(v,.5));cl.push(quant(v,.1));ch.push(quant(v,.9));}
      curveMed.push(cm);curveLo.push(cl);curveHi.push(ch);
    }
    return {med,lo,hi,curveMed,curveLo,curveHi};
  };
  const baseline=pack((p,t,m)=>m==null
    ?P0*Math.exp(p.x[t])
    :P0*Math.exp(Math.pow(phi,m)*p.x[t]+carry*m));
  const tinker=pack((p,t,m)=>m==null
    ?P0*Math.exp(p.x[t]+prem(p,t))
    :P0*Math.exp(Math.pow(phi,m)*p.x[t]+prem(p,t+m)+carry*m));
  return {P0,months,mats,paths,baseline,tinker,
    // Back-compat spot trajectory = tinker spot.
    med:tinker.med,lo:tinker.lo,hi:tinker.hi};
}

// Draw baseline (dashed blue, faint band) vs tinker (purple, band)
// simulated futures curves at horizon t. Returns plain facts for the
// note under the chart; fmt formats a price for axis/note.
function drawTermCurve(canvas,sim,t,fmt){
  if(!canvas||!sim)return null;
  const W=560,H=240,dpr=Math.min(2,window.devicePixelRatio||1);
  canvas.width=W*dpr;canvas.height=H*dpr;
  const ctx=canvas.getContext("2d");ctx.setTransform(dpr,0,0,dpr,0,0);
  const mats=sim.mats,B=sim.baseline,T=sim.tinker;
  const all=[...B.curveLo[t],...B.curveHi[t],...T.curveLo[t],...T.curveHi[t]];
  let mn=Math.min(...all),mx=Math.max(...all);
  if(mx-mn<sim.P0*0.05){mn-=sim.P0*0.025;mx+=sim.P0*0.025;}
  const pad=(mx-mn)*0.1;mn-=pad;mx+=pad;
  const left=52,right=W-18,top=24,bottom=H-30;
  const X=m=>left+(right-left)*m/12,Y=v=>bottom-(bottom-top)*(v-mn)/(mx-mn);
  ctx.clearRect(0,0,W,H);ctx.font="12px system-ui";ctx.fillStyle="#9db8d2";
  [mn+pad,mx-pad].forEach(v=>{ctx.fillText(fmt(v),4,Y(v)+4);
    ctx.strokeStyle="rgba(120,170,220,.15)";ctx.beginPath();
    ctx.moveTo(left,Y(v));ctx.lineTo(right,Y(v));ctx.stroke();});
  const band=(lo,hi,fill)=>{ctx.beginPath();
    hi.forEach((v,i)=>i?ctx.lineTo(X(mats[i]),Y(v)):ctx.moveTo(X(mats[0]),Y(v)));
    [...lo].reverse().forEach((v,i)=>ctx.lineTo(X(mats[mats.length-1-i]),Y(v)));
    ctx.closePath();ctx.fillStyle=fill;ctx.fill();};
  const line=(vals,color,dash)=>{ctx.beginPath();
    vals.forEach((v,i)=>i?ctx.lineTo(X(mats[i]),Y(v)):ctx.moveTo(X(mats[0]),Y(v)));
    ctx.strokeStyle=color;ctx.lineWidth=1.9;ctx.setLineDash(dash||[]);ctx.stroke();
    ctx.setLineDash([]);};
  band(B.curveLo[t],B.curveHi[t],"rgba(111,208,255,.10)");
  band(T.curveLo[t],T.curveHi[t],"rgba(139,127,212,.20)");
  line(B.curveMed[t],"#6fd0ff",[5,4]);
  line(T.curveMed[t],"#b8a9e8");
  T.curveMed[t].forEach((v,i)=>{ctx.beginPath();ctx.arc(X(mats[i]),Y(v),3.2,0,7);
    ctx.fillStyle="#d6ecff";ctx.fill();});
  ctx.fillStyle="#9db8d2";
  mats.forEach(m=>{const label=m===0?"spot":"+"+m+"mo";
    ctx.fillText(label,Math.min(right-34,Math.max(left-8,X(m)-14)),H-10);});
  // Minimal in-chart key: purple tinker, dashed baseline.
  ctx.strokeStyle="#b8a9e8";ctx.lineWidth=2;ctx.beginPath();
  ctx.moveTo(left+2,14);ctx.lineTo(left+22,14);ctx.stroke();
  ctx.fillStyle="#c6d3df";ctx.fillText("tinker",left+26,18);
  ctx.strokeStyle="#6fd0ff";ctx.setLineDash([5,4]);ctx.beginPath();
  ctx.moveTo(left+76,14);ctx.lineTo(left+96,14);ctx.stroke();ctx.setLineDash([]);
  ctx.fillText("baseline",left+100,18);
  ctx.fillStyle="#9db8d2";ctx.fillText("bands: middle 80% of curves",left+162,18);
  const fi=mats.indexOf(1)>=0?mats.indexOf(1):0,bi=mats.length-1;
  const shift=i=>(T.curveMed[t][i]/B.curveMed[t][i]-1)*100;
  const front=T.curveMed[t][fi],far=T.curveMed[t][bi];
  const dShift=shift(fi)-shift(bi);
  const shape=far<front*0.99?"backwardation (near months bid up: tightness dominates)"
    :far>front*1.01?(dShift>3?"contango, flattening (tightness bids up near months, carry still wins far out)"
      :dShift<-3?"contango, steepening (near months soften first: storage/carry dominates)"
      :"contango (far months above near: storage/carry dominates)")
    :"roughly flat";
  canvas.dataset.horizon=t;
  canvas.dataset.frontShift=shift(fi).toFixed(1);
  canvas.dataset.backShift=shift(bi).toFixed(1);
  canvas.dataset.shape=shape.split(" ")[0];
  return {shape,front,far,frontMat:mats[fi],backMat:mats[bi],
    baseFront:B.curveMed[t][fi],baseFar:B.curveMed[t][bi],
    shiftFront:shift(fi),shiftBack:shift(bi),
    spot:T.curveMed[t][0],baseSpot:B.curveMed[t][0]};
}
loadEventScenarios();
window.Tinker={state,PHYSICAL,SIMPLE,SCENARIOS,EVENT_SCENARIOS,CROSS,mount,outputChart,priceChart,mcProjection,
  termStructure,drawTermCurve,
  onChange:cb=>listeners.push(cb),set,reset,applyScenario,applyCustom,shareURL,
  get scenario(){return scenario;},
  get customName(){return customName;},
  get savedCustoms(){return savedCustoms;},
  active,summary,price,effectivePrice,describe,describeEffective,analog,sgn};
})();
