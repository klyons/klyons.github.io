// Inflation page: yield curves, CPI, policy, driver bars. Data: monitors/data/inflation.json
const COLORS=["#7fb2e5","#ffb3a0","#9fd8b4","#e5d27f","#c39fe8","#7fe0d4","#e88fb0","#a8c686","#f0a868","#8fa8e8"];
const fmt=(v,d=2)=>v==null?"—":Number(v).toFixed(d);
function spark(vals,color){
  if(!vals||vals.length<2)return"";
  const w=420,h=64,mn=Math.min(...vals),mx=Math.max(...vals),rg=(mx-mn)||1;
  const pts=vals.map((v,i)=>`${(i/(vals.length-1)*w).toFixed(1)},${(h-6-(v-mn)/rg*(h-14)).toFixed(1)}`).join(" ");
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.6"/></svg>`;
}
function driverBars(c){
  const mx=Math.max(...c.drivers.map(d=>Math.max(Math.abs(d.lo),Math.abs(d.hi))),0.1);
  return c.drivers.map(d=>{
    const l=Math.max(1,50+d.lo/mx*49), r=Math.min(99,50+d.hi/mx*49);
    return `<div class="imp"><div class="imp-a">${d.input}</div>
    <div class="imp-track"><div class="imp-zero"></div><div class="imp-bar" style="left:${l}%;width:${Math.max(1,r-l)}%;background:#e88f5a"></div></div>
    <div class="imp-v">+${d.lo.toFixed(2)} to +${d.hi.toFixed(2)} pp</div></div>
    <div class="imp-m">${d.mechanism}</div>`;
  }).join("");
}
fetch("/monitors/data/inflation.json").then(r=>r.json()).then(data=>{
  document.getElementById("generated").textContent=
    "G20 · updated "+new Date(data.generated).toLocaleString()+" · official sources, gaps shown not filled";
  const cs=data.countries;
  // overlay chart: countries with >=3 tenors, log-ish tenor axis via sqrt scale
  const charted=cs.filter(c=>c.curve.length>=3);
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
  // cards
  document.getElementById("cards").innerHTML=cs.map((c,i)=>{
    const col=COLORS[charted.indexOf(c)>=0?charted.indexOf(c)%COLORS.length:0];
    const slope=(c.curve.length>=2&&c.ten_y!=null)?
      (c.ten_y-c.curve[0][1]):null;
    return `<div class="game"><div class="ghead"><span>${c.country}</span>
      <span class="k">${c.curve_date||""}</span></div>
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
  // completeness matrix
  const yn=b=>b?"●":"○";
  document.getElementById("matrix").innerHTML=
    "<tr><th>Country</th><th>Curve</th><th>Tenors</th><th>CPI</th><th>Core</th><th>Policy</th><th>Real 10y</th><th>Gaps</th></tr>"+
    cs.map(c=>`<tr><td>${c.country}</td><td>${yn(c.curve.length)}</td><td>${c.curve.length}</td>
      <td>${c.cpi_yoy==null?"○":fmt(c.cpi_yoy,1)+"% "+(c.cpi_date||"")}</td>
      <td>${yn(c.core_yoy!=null)}</td><td>${c.policy==null?"○":fmt(c.policy)+"%"}</td>
      <td>${yn(c.real10!=null)}</td><td style="white-space:normal">${c.gaps.join("; ")}</td></tr>`).join("");
}).catch(e=>{document.getElementById("generated").textContent="Data failed to load: "+e;});
