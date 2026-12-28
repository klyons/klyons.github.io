// Inflation page: yield curves, CPI, policy, driver bars + input lever.
// Data: monitors/data/inflation.json
const COLORS=["#7fb2e5","#ffb3a0","#b8a9e8","#e5d27f","#c39fe8","#7fe0d4","#e88fb0","#a8c686","#f0a868","#8fa8e8"];
const fmt=(v,d=2)=>v==null?"—":Number(v).toFixed(d);
const sgn=(v,d=2)=>(v>=0?"+":"")+v.toFixed(d);
// Physical levers map into the five sensitivity bars each country already
// has (Oil +10%, Food +10%, Currency/Yen -10%, Wage growth +1pp, Shelter
// +1pp; see build_inflation.py). You move supply/demand (tinker.js);
// elasticity gives an implied price range, and that range — not a point —
// scales the bar, so brackets widen with elasticity uncertainty. Corn and
// wheat feed the food channel, oil the energy channel, chips the
// imported-goods channel (currency/import bar). Weights are the share of
// that channel's sensitivity a +10% implied price move carries.
const LEVERS=[
  {key:"corn",    match:/^Food/,           weight:0.30},
  {key:"wheat",   match:/^Food/,           weight:0.25},
  {key:"oil",     match:/^Oil/,            weight:1},
  {key:"chips",   match:/^Chip/, weight:1},
  {key:"currency",match:/^(Currency|Yen)/, factor:v=>-v/10},
  {key:"wages",   match:/^Wage/,           factor:v=>v},
  {key:"shelter", match:/^Shelter/,        factor:v=>v},
];
// Estimated pp range for one driver bar: sum of every lever feeding its
// channel (corn+wheat -> food, chips+currency -> import goods, ...).
// Null when no lever feeding this bar has moved.
function estimate(d){
  let lo=0, hi=0, active=false;
  LEVERS.filter(l=>l.match.test(d.input)).forEach(l=>{
    let fLo,fHi;
    if(l.weight!=null){ // physical: implied price range from tinker.js
      const pr=Tinker.effectivePrice(l.key); if(!pr)return;
      fLo=l.weight*pr.lo/10; fHi=l.weight*pr.hi/10;
    }else{
      const v=Tinker.state[l.key]; if(v===0)return;
      fLo=fHi=l.factor(v);
    }
    active=true;
    const cs=[d.lo*fLo,d.hi*fLo,d.lo*fHi,d.hi*fHi];
    lo+=Math.min(...cs); hi+=Math.max(...cs);
  });
  return active?{lo,hi,mid:(lo+hi)/2}:null;
}
function spark(vals,color){
  if(!vals||vals.length<2)return"";
  const w=420,h=64,mn=Math.min(...vals),mx=Math.max(...vals),rg=(mx-mn)||1;
  const pts=vals.map((v,i)=>`${(i/(vals.length-1)*w).toFixed(1)},${(h-6-(v-mn)/rg*(h-14)).toFixed(1)}`).join(" ");
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.6"/></svg>`;
}
function driverBars(c){
  const ests=c.drivers.map(estimate);
  // Scale fits both the purple sensitivity bars and any lever estimate,
  // so dots/brackets never leave the track.
  const mx=Math.max(0.1,
    ...c.drivers.map(d=>Math.max(Math.abs(d.lo),Math.abs(d.hi))),
    ...ests.filter(Boolean).map(e=>Math.max(Math.abs(e.lo),Math.abs(e.hi))));
  const pos=v=>Math.max(1,Math.min(99,50+v/mx*49));
  return c.drivers.map((d,i)=>{
    const l=pos(d.lo), r=pos(d.hi), e=ests[i];
    let bracket="", dot="", val=`+${d.lo.toFixed(2)} to +${d.hi.toFixed(2)} pp`;
    if(e){
      const bl=pos(e.lo), br=pos(e.hi), bm=pos(e.mid);
      const labelLeft=Math.max(9,Math.min(91,bm));
      bracket=`<div class="imp-bracket"><span class="bl" style="left:${labelLeft}%">${sgn(e.mid)} pp</span>`+
        `<span class="br" style="left:${bl}%;width:${Math.max(1.5,br-bl)}%"></span></div>`;
      dot=`<div class="imp-dot" style="left:${bm}%" title="Estimated effect ${sgn(e.lo)} to ${sgn(e.hi)} pp"></div>`;
      val=`<span style="color:#b8a9e8">${sgn(e.mid)} pp</span> <span class="k">(${sgn(e.lo)} to ${sgn(e.hi)})</span>`;
    }
    return `<div class="imp"><div class="imp-a">${d.input}</div>
    <div class="imp-wrap">${bracket}<div class="imp-track"><div class="imp-zero"></div><div class="imp-bar" style="left:${l}%;width:${Math.max(1,r-l)}%;background:#8b7fd4"></div>${dot}</div></div>
    <div class="imp-v">${val}</div></div>
    <div class="imp-m">${d.mechanism}</div>`;
  }).join("");
}
function leverTotal(c){
  const ests=c.drivers.map(estimate).filter(Boolean);
  if(!ests.length)return "";
  const mid=ests.reduce((s,e)=>s+e.mid,0);
  const lo=ests.reduce((s,e)=>s+e.lo,0), hi=ests.reduce((s,e)=>s+e.hi,0);
  const now=c.cpi_yoy==null?"":` → inflation ≈ ${(c.cpi_yoy+mid).toFixed(1)}%`;
  return `<div class="lever-total">Lever estimate: ${sgn(mid)} pp (${sgn(lo)} to ${sgn(hi)})${now}</div>`;
}
let DATA=null, CHARTED=[];
function renderDecomp(d){
  const el=document.getElementById("decomp"); if(!el)return;
  if(!d){el.innerHTML="<p class=\"k\">US decomposition unavailable this run (source failed, no last-good).</p>";return;}
  const cols={"Food":"#a8c686","Energy":"#f0a868","Core goods":"#7fb2e5","Shelter":"#e88fb0","Core services ex shelter":"#b8a9e8"};
  const hist=d.history, W=980,H=300,pad=44;
  const mx=Math.max(...hist.map(h=>Math.max(h.headline,Object.values(h.parts).reduce((a,b)=>a+Math.max(b,0),0))))*1.1;
  const mn=Math.min(0,...hist.map(h=>Object.values(h.parts).reduce((a,b)=>a+Math.min(b,0),0)))*1.1;
  const Y=v=>H-30-(v-mn)/(mx-mn)*(H-60), bw=(W-pad*2)/hist.length;
  let svg="";
  for(let g=Math.ceil(mn);g<=mx;g+=2) svg+=`<line x1="${pad}" x2="${W-pad}" y1="${Y(g)}" y2="${Y(g)}" stroke="#14202c"/><text x="${pad-6}" y="${Y(g)+4}" fill="#8a9bac" font-size="11" text-anchor="end">${g}</text>`;
  hist.forEach((h,i)=>{let up=0,dn=0;const x=pad+i*bw;
    Object.entries(h.parts).forEach(([k,v])=>{const y1=Y(v>=0?up+v:dn),y2=Y(v>=0?up:dn+v);
      svg+=`<rect x="${x+1}" y="${Math.min(y1,y2)}" width="${Math.max(1,bw-2)}" height="${Math.max(0.5,Math.abs(y2-y1))}" fill="${cols[k]}" opacity="0.85"><title>${h.month} ${k} ${v>=0?"+":""}${v.toFixed(2)}pp</title></rect>`;
      if(v>=0)up+=v;else dn+=v;});
    svg+=`<circle cx="${x+bw/2}" cy="${Y(h.headline)}" r="1.8" fill="#fff"><title>${h.month} headline ${h.headline.toFixed(2)}%</title></circle>`;
    if(i%12===0)svg+=`<text x="${x}" y="${H-8}" fill="#8a9bac" font-size="11">${h.month.slice(0,4)}</text>`;});
  const rows=d.rows.map(r=>`<tr><td><i style="display:inline-block;width:10px;height:10px;background:${cols[r.component]}"></i> ${r.component}</td><td>${r.weight.toFixed(1)}%</td><td>${sgn(r.yoy,1)}%</td><td>${sgn(r.contribution)} pp</td></tr>`).join("");
  const ai=d.ai_channels.map(a=>`<tr><td>${a.channel}</td><td>${a.weight.toFixed(2)}%</td><td>${a.yoy==null?"—":sgn(a.yoy,1)+"%"}</td><td>${a.contribution==null?"—":sgn(a.contribution,3)+" pp"}</td><td style="white-space:normal">${a.note}</td></tr>`).join("");
  el.innerHTML=`<p class="k" style="font-size:12.5px">US CPI ${d.month}: headline ${d.headline_yoy.toFixed(2)}% YoY, core ${d.core_yoy.toFixed(2)}%. Stacked bars = contribution (weight × component YoY), white dots = realized headline. Residual ${sgn(d.residual,3)} pp.</p>
  <svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:980px;height:auto" role="img" aria-label="CPI contribution decomposition">${svg}</svg>
  <div class="matrixwrap"><table class="matrix"><tr><th>Component</th><th>Basket weight</th><th>YoY</th><th>Contribution</th></tr>${rows}
  <tr><td>Residual (weight drift, SA/NSA)</td><td>—</td><td>—</td><td>${sgn(d.residual,3)} pp</td></tr></table></div>
  <h3 style="text-align:left">Chips &amp; AI: where would it show up?</h3>
  <p style="text-align:left;color:#c6d3df;font-size:14px;line-height:1.6">Directly, barely: computers are 0.29% of the basket and all IT hardware/services 1.71%, so even +10% chip prices add only ~0.01–0.05pp directly. The real channels are indirect — electricity for data centres (2.49% weight), cloud/software prices inside services, construction and industrial metals. Measured sub-index contributions below are <i>all</i> of that component's inflation, not the AI-attributed share; outside estimates put AI's current contribution at roughly 0.2pp of headline (Moody's, mid-2026) to ~0.5pp of core PCE including measurement effects (Goldman Sachs, late 2026) — treat as a wide, contested range, not a measurement.</p>
  <div class="matrixwrap"><table class="matrix"><tr><th>Channel</th><th>Weight</th><th>YoY</th><th>Contribution</th><th>Note</th></tr>${ai}</table></div>
  <p class="k" style="font-size:12.5px;text-align:left">Calibration: over the last ${d.calibration.months} months, contributions summed to within ${d.calibration.mean_abs_residual_pp} pp of realized headline on average (max ${d.calibration.max_abs_residual_pp} pp). ${d.calibration.note}. Weights: ${d.weights_source}. Indexes: ${d.index_source}.</p>`;
}
function renderCards(){
  document.getElementById("cards").innerHTML=DATA.countries.map(c=>{
    const slope=(c.curve.length>=2&&c.ten_y!=null)?(c.ten_y-c.curve[0][1]):null;
    return `<div class="game"><div class="ghead"><span>${c.country}</span>
      <span class="k">${c.curve_date||""}</span></div>
    ${leverTotal(c)}
    <div class="gnums">
      <div><b>${fmt(c.cpi_yoy,1)}%</b><span>inflation YoY ${c.cpi_date||""}</span></div>
      <div><b>${fmt(c.core_yoy,1)}%</b><span>core YoY</span></div>
      <div><b>${fmt(c.policy)}%</b><span>policy rate</span></div>
      <div><b>${fmt(c.ten_y)}%</b><span>10y yield</span></div>
      <div><b>${fmt(c.real10)}%</b><span>real 10y (ex-post)</span></div>
      <div><b>${slope==null?"—":(slope>=0?"+":"")+slope.toFixed(2)}</b><span>curve slope 10y−front</span></div>
      <div><b>${c.curve.length}</b><span>curve tenors</span></div>
      <div><b>${c.cpi_hist.length}</b><span>CPI history pts</span></div>
    </div>
    ${spark(c.cpi_hist,"#e88f5a")}
    <div class="inj k">CPI history · ${c.cpi_source||"no CPI source"}${c.curve_source?" · curve: "+c.curve_source:""}${c.policy_source?" · policy: "+c.policy_source:""}</div>
    <div style="margin-top:10px">${driverBars(c)}</div>
    ${c.gaps.length?`<div class="inj k">Gaps: ${c.gaps.join("; ")}</div>`:""}
    </div>`;
  }).join("");
}
Tinker.mount(document.getElementById("tinker"),{
  inputs:["corn","wheat","oil","chips","currency","wages","shelter"],
  title:"Move supply or demand \u2014 see the estimated inflation effect on every country",
  note:"You move the physical world, not a price: supply delivered or demand, against world consumption. Elasticity turns the imbalance into an implied price range (grains 0.1\u20130.3, oil 0.05\u20130.15, chips 0.15\u20130.4 declared), and that range scales each country\u2019s bars: <b>Corn</b> (30% weight) and <b>Wheat</b> (25%) feed the food bar; <b>Oil</b> the oil bar; <b>Chips</b> the chip bar (direct weight tiny, indirect electricity/cloud); Currency, Wages, Shelter their own bars. Dot = midpoint estimate; curly bracket above the purple bar = the range, elasticity uncertainty included. Baseline bars never move \u2014 your tinker is added on top, here and on Agriculture, Energy, Chips and Events. Illustrative, not a forecast."});
Tinker.onChange(()=>{if(DATA)renderCards();});
fetch("/monitors/data/inflation.json").then(r=>r.json()).then(data=>{
  DATA=data;
  document.getElementById("generated").textContent=
    "G20 · updated "+new Date(data.generated).toLocaleString()+" · official sources, gaps shown not filled";
  const cs=data.countries;
  // overlay chart: countries with >=3 tenors, log-ish tenor axis via sqrt scale
  const charted=cs.filter(c=>c.curve.length>=3); CHARTED=charted;
  const allY=charted.flatMap(c=>c.curve.map(p=>p[1]));
  const ymn=Math.min(0,...allY), ymx=Math.max(...allY)*1.08;
  const X=t=>70+Math.sqrt(t/30)*880, Y=v=>340-(v-ymn)/(ymx-ymn)*310;
  let svg="";
  for(let g=Math.ceil(ymn);g<=ymx;g+=1)
    svg+=`<line x1="70" x2="950" y1="${Y(g)}" y2="${Y(g)}" stroke="#14202c"/><text x="62" y="${Y(g)+4}" fill="#8a9bac" font-size="12" text-anchor="end">${g}%</text>`;
  [0.25,1,2,3,5,7,10,20,30].forEach(t=>
    svg+=`<text x="${X(t)}" y="362" fill="#8a9bac" font-size="12" text-anchor="middle">${t<1?t*12+"m":t+"y"}</text>`);
  charted.forEach((c,i)=>{
    const col=COLORS[i%COLORS.length];
    const pts=c.curve.map(p=>`${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(" ");
    svg+=`<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2"/>`+
      c.curve.map(p=>`<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="3" fill="${col}"><title>${c.country} ${p[0]}y ${p[1]}%</title></circle>`).join("");
  });
  document.getElementById("curvechart").innerHTML=svg;
  document.getElementById("legend").innerHTML=charted.map((c,i)=>
    `<i style="background:${COLORS[i%COLORS.length]}"></i>${c.country}`).join("");
  renderCards(); renderDecomp(data.us_decomposition);
  // completeness matrix
  const yn=b=>b?"●":"○";
  document.getElementById("matrix").innerHTML=
    "<tr><th>Country</th><th>Curve</th><th>Tenors</th><th>CPI</th><th>Core</th><th>Policy</th><th>Real 10y</th><th>Gaps</th></tr>"+
    cs.map(c=>`<tr><td>${c.country}</td><td>${yn(c.curve.length)}</td><td>${c.curve.length}</td>
      <td>${c.cpi_yoy==null?"○":fmt(c.cpi_yoy,1)+"% "+(c.cpi_date||"")}</td>
      <td>${yn(c.core_yoy!=null)}</td><td>${c.policy==null?"○":fmt(c.policy)+"%"}</td>
      <td>${yn(c.real10!=null)}</td><td style="white-space:normal">${c.gaps.join("; ")}</td></tr>`).join("");
}).catch(e=>{document.getElementById("generated").textContent="Data failed to load: "+e;});
