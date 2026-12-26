// Shared tinker inputs for Our Connected World.
//
// Kelly's model of the site: our estimates are the world as it stands.
// Tinkering does not replace that baseline — it adds small overlay pieces
// (a dot, a bracket, an annotation) showing what a changed input would
// add on top. The same input state follows the visitor across pages:
// persisted in localStorage, mirrored into the URL (?corn=40&oil=50) so a
// tinkered view is shareable, and appended to internal nav links.
//
// Usage per page:
//   <div id="tinker"></div>
//   <script src="/tinker.js"></script>
//   Tinker.mount(document.getElementById("tinker"),
//     {inputs:["corn","wheat","oil"], note:"..."});
//   Tinker.onChange(state=>{ ...redraw overlay only... });
//   Tinker.state.corn  // current % change, 0 = baseline
(function(){
"use strict";
const LEVERS=[
  {key:"corn",    label:"Corn",     unit:"%",  min:-50, max:100, step:5},
  {key:"wheat",   label:"Wheat",    unit:"%",  min:-50, max:100, step:5},
  {key:"oil",     label:"Oil",      unit:"%",  min:-50, max:100, step:5},
  {key:"chips",   label:"Chips",    unit:"%",  min:-50, max:200, step:5},
  {key:"currency",label:"Currency", unit:"%",  min:-30, max:30,  step:5},
  {key:"wages",   label:"Wages",    unit:"pp", min:-2,  max:3,   step:0.25},
  {key:"shelter", label:"Shelter",  unit:"pp", min:-2,  max:3,   step:0.25},
];
const byKey={}; LEVERS.forEach(l=>byKey[l.key]=l);
const clamp=(l,v)=>Math.max(l.min,Math.min(l.max,v));
const state={}; LEVERS.forEach(l=>state[l.key]=0);
const STORE="ocw-tinker-v1";
// Load order: localStorage first, URL params override (a shared link wins).
try{
  const saved=JSON.parse(localStorage.getItem(STORE)||"{}");
  LEVERS.forEach(l=>{const v=parseFloat(saved[l.key]);
    if(isFinite(v))state[l.key]=clamp(l,v);});
}catch(e){}
try{
  const q=new URLSearchParams(location.search);
  LEVERS.forEach(l=>{const v=parseFloat(q.get(l.key));
    if(isFinite(v))state[l.key]=clamp(l,v);});
}catch(e){}
const listeners=[];
const sgn=(v,d=0)=>(v>=0?"+":"")+Number(v).toFixed(d);
function fmt(l,v){
  if(v===0)return "no change";
  return l.unit==="pp"?sgn(v,2).replace(/0$/,"")+" pp":sgn(v,0)+"%";
}
function active(){return LEVERS.some(l=>state[l.key]!==0);}
function summary(){
  const parts=LEVERS.filter(l=>state[l.key]!==0)
    .map(l=>l.label+" "+fmt(l,state[l.key]));
  return parts.length?parts.join(" · "):"";
}
function persist(){
  try{localStorage.setItem(STORE,JSON.stringify(state));}catch(e){}
  // Mirror non-zero inputs into the URL without reloading.
  try{
    const q=new URLSearchParams(location.search);
    LEVERS.forEach(l=>{
      if(state[l.key]!==0)q.set(l.key,state[l.key]);else q.delete(l.key);
    });
    const qs=q.toString();
    history.replaceState(null,"",location.pathname+(qs?"?"+qs:"")+location.hash);
  }catch(e){}
  // Carry the tinker across pages even if localStorage is unavailable:
  // append it to internal nav links.
  const qs=LEVERS.filter(l=>state[l.key]!==0)
    .map(l=>l.key+"="+state[l.key]).join("&");
  document.querySelectorAll("nav.site a").forEach(a=>{
    const href=a.getAttribute("href")||"";
    if(!href.startsWith("/"))return;
    a.setAttribute("href",href.split("?")[0]+(qs?"?"+qs:""));
  });
}
function emit(){persist();listeners.forEach(cb=>{try{cb(state);}catch(e){console.error(e);}});}
function set(key,v){
  const l=byKey[key]; if(!l)return;
  state[key]=clamp(l,parseFloat(v)||0);
  syncPanels(); emit();
}
function reset(){
  LEVERS.forEach(l=>state[l.key]=0);
  syncPanels(); emit();
}
// Every mounted panel re-syncs its sliders/readouts from shared state.
const panels=[];
function syncPanels(){
  panels.forEach(p=>{
    p.querySelectorAll("[data-tinker]").forEach(el=>{
      const l=byKey[el.dataset.tinker];
      el.value=state[l.key];
      const b=el.closest("label").querySelector("b");
      if(b)b.textContent=fmt(l,state[l.key]);
    });
    const s=p.querySelector(".tinker-summary");
    if(s)s.textContent=active()
      ?"Your tinker: "+summary()+" — added on top of our baseline estimates, which stay as they are."
      :"Our estimates are the world as it stands. Move a lever to add your what-if on top — it follows you across pages.";
  });
}
function mount(el,opts){
  if(!el)return;
  opts=opts||{};
  const inputs=(opts.inputs||["corn","wheat","oil","chips"])
    .map(k=>byKey[k]).filter(Boolean);
  el.className="tinker";
  el.innerHTML=
    `<div class="tinker-head"><span>${opts.title||"Tinker with an input"}</span>`+
    `<button type="button" class="tinker-reset">Reset</button></div>`+
    `<div class="tinker-grid">`+inputs.map(l=>
      `<label>${l.label}<b>${fmt(l,state[l.key])}</b>`+
      `<input type="range" data-tinker="${l.key}" min="${l.min}" max="${l.max}" `+
      `step="${l.step}" value="${state[l.key]}" aria-label="${l.label} change"></label>`
    ).join("")+`</div>`+
    `<div class="tinker-summary"></div>`+
    (opts.note?`<div class="tinker-note">${opts.note}</div>`:"");
  el.querySelectorAll("[data-tinker]").forEach(input=>{
    input.addEventListener("input",()=>{
      // Update state + readouts in place; rebuilding would lose drag focus.
      const l=byKey[input.dataset.tinker];
      state[l.key]=clamp(l,parseFloat(input.value)||0);
      const b=input.closest("label").querySelector("b");
      if(b)b.textContent=fmt(l,state[l.key]);
      panels.forEach(p=>{if(p!==el)syncOne(p);});
      const s=el.querySelector(".tinker-summary");
      if(s)s.textContent=active()
        ?"Your tinker: "+summary()+" — added on top of our baseline estimates, which stay as they are."
        :"Our estimates are the world as it stands. Move a lever to add your what-if on top — it follows you across pages.";
      emit();
    });
  });
  el.querySelector(".tinker-reset").addEventListener("click",reset);
  panels.push(el);
  syncPanels(); persist();
}
function syncOne(p){
  p.querySelectorAll("[data-tinker]").forEach(el=>{
    const l=byKey[el.dataset.tinker];
    el.value=state[l.key];
    const b=el.closest("label").querySelector("b");
    if(b)b.textContent=fmt(l,state[l.key]);
  });
}
window.Tinker={state,LEVERS,byKey,mount,onChange:cb=>listeners.push(cb),
  set,reset,active,summary,fmt,sgn};
})();
