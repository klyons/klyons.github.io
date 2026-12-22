/* Native black/vivid charts (d3 SVG). Every value reachable by hover. */
const Charts=(()=>{
 const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
 const MSTART=[0,31,59,90,120,151,181,212,243,273,304,334];
 const PAL={
  rain:{band:'rgba(127,178,229,.15)',mean:'#a8c8ec',fill:'rgba(58,123,213,.38)',line:'#6db3f2'},
  temp:{band:'rgba(150,170,255,.14)',mean:'#c9d4ff',fill:'rgba(125,145,255,.28)',line:'#9fb0ff'},
  ndvi:{band:'rgba(111,227,255,.13)',mean:'#bff1ff',fill:'rgba(60,200,240,.24)',line:'#6fe3ff'},
  price:{band:'rgba(127,178,229,.15)',mean:'#a8c8ec',fill:'rgba(58,123,213,.25)',line:'#6db3f2'}};
 let tip;
 function T(){if(!tip){tip=document.createElement('div');tip.id='ctip';document.body.appendChild(tip);}return tip;}
 function show(e,html){const t=T();t.innerHTML=html;t.style.display='block';
  const w=t.offsetWidth,h=t.offsetHeight;
  t.style.left=Math.max(6,Math.min(e.clientX+16,innerWidth-w-8))+'px';
  t.style.top=Math.max(6,Math.min(e.clientY+16,innerHeight-h-8))+'px';}
 function hide(){if(tip)tip.style.display='none';}
 const f=(v,d=1)=>v==null||isNaN(v)?'—':(+v).toFixed(d);
 const sgn=(v,d=1)=>v==null||isNaN(v)?'—':(v>0?'+':'')+(+v).toFixed(d);
 const doyLabel=i=>{let m=11;while(MSTART[m]>i)m--;return MON[m]+' '+(i-MSTART[m]+1);};

 function frame(el,title,W=520,H=210,M={t:8,r:10,b:22,l:34}){
  const box=document.createElement('div');box.className='chart';
  if(title){const t=document.createElement('div');t.className='t';t.textContent=title;box.appendChild(t);}
  el.appendChild(box);
  const svg=d3.select(box).append('svg').attr('viewBox',`0 0 ${W} ${H}`);
  return {svg,W,H,M,iw:W-M.l-M.r,ih:H-M.t-M.b,g:svg.append('g').attr('transform',`translate(${M.l},${M.t})`)};}
 function yAxis(F,y,ticks=4,fmt){F.g.append('g').call(d3.axisLeft(y).ticks(ticks).tickSize(-F.iw).tickFormat(fmt||null))
  .call(g=>{g.select('.domain').remove();g.selectAll('line').attr('stroke','#121c26');
   g.selectAll('text').attr('fill','#6b737c').attr('font-size',10);});}
 function monthAxis(F,x){const g=F.g.append('g').attr('transform',`translate(0,${F.ih})`);
  MSTART.forEach((s,i)=>{g.append('line').attr('x1',x(s)).attr('x2',x(s)).attr('y1',-F.ih).attr('y2',0).attr('stroke','#0d151d');
   g.append('text').attr('x',x(s+15)).attr('y',15).attr('text-anchor','middle').attr('fill','#8a8f96').attr('font-size',10).text(MON[i][0]+MON[i].slice(1));});}
 function cursor(F,onMove){
  const vl=F.g.append('line').attr('y1',0).attr('y2',F.ih).attr('stroke','rgba(255,255,255,.35)').attr('stroke-dasharray','2 3').style('display','none');
  const dots=F.g.append('g');
  F.g.append('rect').attr('width',F.iw).attr('height',F.ih).attr('fill','transparent').style('cursor','crosshair')
   .on('pointermove',e=>{const [mx]=d3.pointer(e);const r=onMove(mx,dots);if(!r){hide();vl.style('display','none');return;}
    vl.style('display',null).attr('x1',r.x).attr('x2',r.x);show(e,r.html);})
   .on('pointerleave',()=>{hide();vl.style('display','none');dots.selectAll('*').remove();});}
 function dot(dots,x,y,c){dots.append('circle').attr('cx',x).attr('cy',y).attr('r',3.2).attr('fill',c).attr('stroke','#030608');}

 /* Daily Jan–Dec: this year vs historic min–max band + dashed mean. */
 function seasonal(el,o){const P=PAL[o.kind]||PAL.rain,n=o.mean.length,daily=n>=300;
  const F=frame(el,o.title,o.W,o.H);
  const xs=o.xs||d3.range(n);
  const x=d3.scaleLinear().domain(daily?[0,364]:[0,n-1]).range([0,F.iw]);
  const all=[...o.min,...o.max,...o.cur].filter(v=>v!=null);
  const lo=o.kind==='rain'?0:d3.min(all),hi=d3.max(all);
  const y=d3.scaleLinear().domain([lo-(o.kind==='rain'?0:(hi-lo)*.06),hi+(hi-lo)*.06]).nice().range([F.ih,0]);
  yAxis(F,y,4);
  if(daily)monthAxis(F,x);else{const g=F.g.append('g').attr('transform',`translate(0,${F.ih})`);
   xs.forEach((m,i)=>g.append('text').attr('x',x(i)).attr('y',15).attr('text-anchor','middle').attr('fill','#8a8f96').attr('font-size',10).text(MON[m-1]));}
  const ok=a=>(d,i)=>a[i]!=null;
  const curve=daily?d3.curveLinear:d3.curveMonotoneX;
  F.g.append('path').attr('d',d3.area().defined(ok(o.min)).x((d,i)=>x(i)).y0((d,i)=>y(o.min[i])).y1((d,i)=>y(o.max[i])).curve(curve)(o.min)).attr('fill',P.band);
  F.g.append('path').attr('d',d3.line().defined(ok(o.mean)).x((d,i)=>x(i)).y(d=>y(d)).curve(curve)(o.mean)).attr('fill','none').attr('stroke',P.mean).attr('stroke-opacity',.55).attr('stroke-width',1.4).attr('stroke-dasharray','5 4');
  if(o.kind==='rain')F.g.append('path').attr('d',d3.area().defined(ok(o.cur)).x((d,i)=>x(i)).y0(F.ih).y1(d=>y(d))(o.cur)).attr('fill',P.fill);
  else F.g.append('path').attr('d',d3.area().defined((d,i)=>o.cur[i]!=null&&o.mean[i]!=null).x((d,i)=>x(i)).y0((d,i)=>y(o.mean[i])).y1(d=>y(d)).curve(curve)(o.cur)).attr('fill',P.fill);
  F.g.append('path').attr('d',d3.line().defined(ok(o.cur)).x((d,i)=>x(i)).y(d=>y(d)).curve(curve)(o.cur)).attr('fill','none').attr('stroke',P.line).attr('stroke-width',daily?1.8:2.4);
  if(!daily)o.cur.forEach((v,i)=>{if(v!=null)F.g.append('circle').attr('cx',x(i)).attr('cy',y(v)).attr('r',2.6).attr('fill',P.line);});
  const yr=o.year||'This year',hr=o.hist||'History';
  cursor(F,(mx,dots)=>{const i=Math.max(0,Math.min(n-1,Math.round(x.invert(mx))));dots.selectAll('*').remove();
   const c=o.cur[i],m=o.mean[i];if(c!=null)dot(dots,x(i),y(c),P.line);if(m!=null)dot(dots,x(i),y(m),P.mean);
   const lbl=daily?doyLabel(i):MON[xs[i]-1];
   return {x:x(i),html:`<b>${lbl}</b> <span class="k">· ${o.unitLong||o.unit}</span><table>
    <tr><td style="color:${P.line}">${yr}</td><td><b>${f(c,o.dp)}</b> ${o.unit}</td></tr>
    <tr><td class="k">${hr} mean</td><td>${f(m,o.dp)} ${o.unit}</td></tr>
    <tr><td class="k">${hr} range</td><td>${f(o.min[i],o.dp)} – ${f(o.max[i],o.dp)}</td></tr>
    <tr><td class="k">vs mean</td><td>${c==null||m==null?'—':sgn(c-m,o.dp)+' '+o.unit}</td></tr></table>${o.foot?'<span class="k">'+o.foot+'</span>':''}`};});
  return F;}

 /* Date-axis multi-series line chart; optional band [[date,min,max,mean]]. */
 function lines(el,o){const F=frame(el,o.title,o.W,o.H,{t:8,r:o.endLabels?46:10,b:22,l:40});
  const P=(s)=>s.points.map(p=>({d:new Date(p[0]),v:p[1]})).filter(p=>p.v!=null);
  const S=o.series.map(s=>({...s,pts:P(s)}));
  const B=o.band?o.band.map(b=>({d:new Date(b[0]),lo:b[1],hi:b[2],m:b[3]})):null;
  const dates=[...S.flatMap(s=>s.pts.map(p=>p.d)),...(B?B.map(b=>b.d):[])];
  const x=d3.scaleTime().domain(o.xDomain||d3.extent(dates)).range([0,F.iw]);
  const vals=[...S.flatMap(s=>s.pts.map(p=>p.v)),...(B?B.flatMap(b=>[b.lo,b.hi]):[]),...(o.zero?[0]:[])];
  const y=d3.scaleLinear().domain(d3.extent(vals)).nice().range([F.ih,0]);
  yAxis(F,y,4,o.yfmt);
  F.g.append('g').attr('transform',`translate(0,${F.ih})`).call(d3.axisBottom(x).ticks(o.xticks||6).tickSize(0).tickPadding(8).tickFormat(o.xfmt||null))
   .call(g=>{g.select('.domain').attr('stroke','#1a2733');g.selectAll('text').attr('fill','#8a8f96').attr('font-size',10);});
  if(o.zero&&y.domain()[0]<0)F.g.append('line').attr('x1',0).attr('x2',F.iw).attr('y1',y(0)).attr('y2',y(0)).attr('stroke','#33414f');
  if(B){F.g.append('path').attr('d',d3.area().x(b=>x(b.d)).y0(b=>y(b.lo)).y1(b=>y(b.hi))(B)).attr('fill','rgba(127,178,229,.14)');
   F.g.append('path').attr('d',d3.line().x(b=>x(b.d)).y(b=>y(b.m))(B)).attr('fill','none').attr('stroke','#a8c8ec').attr('stroke-opacity',.55).attr('stroke-dasharray','5 4').attr('stroke-width',1.4);}
  for(const s of S){if(s.area)F.g.append('path').attr('d',d3.area().x(p=>x(p.d)).y0(F.ih).y1(p=>y(p.v))(s.pts)).attr('fill',s.color).attr('fill-opacity',.18);
   F.g.append('path').attr('d',d3.line().x(p=>x(p.d)).y(p=>y(p.v))(s.pts)).attr('fill','none').attr('stroke',s.color).attr('stroke-width',s.w||2).attr('stroke-opacity',s.op||1).attr('stroke-dasharray',s.dash||null);
   if(o.endLabels&&s.pts.length){const l=s.pts.at(-1);F.g.append('text').attr('x',x(l.d)+5).attr('y',y(l.v)+3).attr('fill',s.color).attr('font-size',10).text(o.endFmt?o.endFmt(l.v):f(l.v));}}
  const bis=d3.bisector(p=>p.d).center;
  cursor(F,(mx,dots)=>{const d=x.invert(mx);dots.selectAll('*').remove();let rows='',best=null;
   for(const s of S){if(!s.pts.length)continue;const p=s.pts[bis(s.pts,d)];if(Math.abs(p.d-d)>(o.snapMs||40*864e5))continue;
    best=best||p;dot(dots,x(p.d),y(p.v),s.color);rows+=`<tr><td style="color:${s.color}">${s.name}</td><td><b>${(o.tipFmt||f)(p.v)}</b>${s.extra?' '+s.extra(p):''}</td></tr>`;}
   if(B){const b=B[d3.bisector(b=>b.d).center(B,d)];if(b&&Math.abs(b.d-d)<5*864e5)rows+=`<tr><td class="k">prior-yr mean</td><td>${f(b.m)}</td></tr><tr><td class="k">prior-yr range</td><td>${f(b.lo)} – ${f(b.hi)}</td></tr>`;}
   if(!rows)return null;const at=best?best.d:d;
   return {x:x(at),html:`<b>${(o.dateFmt||d3.timeFormat('%b %-d, %Y'))(at)}</b><table>${rows}</table>${o.foot?'<span class="k">'+o.foot+'</span>':''}`};});
  return F;}

 /* Futures curve: categorical contracts. */
 function curve(el,o){const F=frame(el,o.title,o.W,o.H,{t:8,r:10,b:26,l:40});
  const P=o.points,x=d3.scalePoint().domain(P.map(p=>p.contract)).range([0,F.iw]).padding(.3);
  const y=d3.scaleLinear().domain(d3.extent(P,p=>p.price)).nice().range([F.ih,0]);yAxis(F,y,4);
  F.g.append('g').attr('transform',`translate(0,${F.ih})`).call(d3.axisBottom(x).tickSize(0).tickPadding(8).tickFormat((d,i)=>i%2?'':d.replace(' 20',' ’')))
   .call(g=>{g.select('.domain').attr('stroke','#1a2733');g.selectAll('text').attr('fill','#8a8f96').attr('font-size',9.5);});
  F.g.append('path').attr('d',d3.area().x(p=>x(p.contract)).y0(F.ih).y1(p=>y(p.price))(P)).attr('fill',o.color).attr('fill-opacity',.14);
  F.g.append('path').attr('d',d3.line().x(p=>x(p.contract)).y(p=>y(p.price))(P)).attr('fill','none').attr('stroke',o.color).attr('stroke-width',2.2);
  P.forEach(p=>F.g.append('circle').attr('cx',x(p.contract)).attr('cy',y(p.price)).attr('r',2.6).attr('fill',o.color));
  cursor(F,(mx,dots)=>{let best=0,bd=1e9;P.forEach((p,i)=>{const d=Math.abs(x(p.contract)-mx);if(d<bd){bd=d;best=i;}});
   const p=P[best],p0=P[0];dots.selectAll('*').remove();dot(dots,x(p.contract),y(p.price),o.color);
   const spr=p.price-p0.price;
   return {x:x(p.contract),html:`<b>${o.label} · ${p.contract}</b><table><tr><td class="k">price</td><td><b>${p.price.toFixed(2)}</b> ${o.unit}</td></tr>
    <tr><td class="k">vs front</td><td>${sgn(spr,2)} (${sgn(spr/p0.price*100)}%)</td></tr>
    <tr><td class="k">shape</td><td>${spr<0?'backwardation — prompt tight':spr>0?'contango — prompt loose':'flat'}</td></tr></table>`};});
  return F;}
 return {seasonal,lines,curve,show,hide,f,sgn};})();
