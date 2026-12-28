/* Ship analysis cards from monitors/data/ship_analysis.json (build_ships.py). Needs d3 and charts.js.
   ShipCards(el, [hub,...] | null for all, noteEl?) */
const ShipData=(()=>{let d;return ()=>d||(d=fetch('/monitors/data/ship_analysis.json').then(r=>{if(!r.ok)throw Error('ship_analysis '+r.status);return r.json();}));})();
const SHIP_CLASS={tanker:'#2f7fd8',gas:'#6fe3ff',container:'#e6f1ff',bulk:'#7f8dff',other:'#3f9fc4',service:'#46617c',unknown:'#1f3143'};
function ShipCards(el,keys,noteEl){return ShipData().then(D=>{
 const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'); // vessel names are broadcast by the ships themselves
 const date=s=>new Date(s+'T00:00Z').toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
 const hover=(node,html)=>{node.addEventListener('pointermove',e=>Charts.show(e,html));node.addEventListener('pointerdown',e=>Charts.show(e,html));node.addEventListener('pointerleave',()=>Charts.hide());};
 const t0=new Date(D.first+'T00:00Z'),t1=new Date(D.last+'T00:00Z');

 function history(card,h){const W=560,H=92,x=d3.scaleTime().domain([t0,t1]).range([6,W-6]),y=d3.scaleLinear().domain([0,D.cap]).range([H-18,14]);
  const svg=d3.create('svg').attr('viewBox',`0 0 ${W} ${H}`).attr('role','img').attr('aria-label',`${h.title}: ships present at each check, ${date(D.first)} to ${date(D.last)}. Average ${h.avg}, silent on ${h.zero} of ${h.n}.`);
  svg.append('line').attr('x1',0).attr('x2',W).attr('y1',y(D.cap)).attr('y2',y(D.cap)).attr('stroke','#33485c').attr('stroke-dasharray','3 4');
  svg.append('text').attr('x',0).attr('y',9).attr('fill','#8a9bac').attr('font-size',10).text(`feed limit ${D.cap}`);
  svg.append('line').attr('x1',0).attr('x2',W).attr('y1',y(0)).attr('y2',y(0)).attr('stroke','#1a2733');
  for(const [d,anchor,px] of [[D.first,'start',0],[D.last,'end',W]])svg.append('text').attr('x',px).attr('y',H-4).attr('text-anchor',anchor).attr('fill','#8a9bac').attr('font-size',10).text(date(d));
  const daily=h.n>30,bw=daily?5:9;
  h.counts.forEach((c,i)=>{const cx=x(new Date(h.dates[i]+'T00:00Z')),px=Math.max(0,Math.min(W-bw,cx-bw/2));
   if(c)svg.append('rect').attr('x',px).attr('width',bw).attr('y',y(c)).attr('height',y(0)-y(c)).attr('rx',1.5).attr('fill','#4aa8ff').attr('fill-opacity',.8);
   else svg.append('circle').attr('cx',px+bw/2).attr('cy',y(0)-4).attr('r',1.8).attr('fill','none').attr('stroke','#7fa0bd');
   const hit=svg.append('rect').attr('x',cx-(daily?3.6:20)).attr('width',daily?7.2:40).attr('y',0).attr('height',H-18).attr('fill','transparent').node();
   hover(hit,`<b>${date(h.dates[i])}</b><br>${c?`${c} ships present${c>=D.cap?' (feed limit, likely more)':''}`:'No signal received'}`);});
  card.appendChild(svg.node());}

 for(const k of keys||Object.keys(D.hubs)){const h=D.hubs[k];if(!h)continue;
  const card=document.createElement('article');card.className='shipcard';
  const plus=h.floor?'+':'',avg=h.avg;
  const stale=h.now===0&&h.vessels.length;
  card.innerHTML=`<h3>${h.title}</h3><div class="nums">
   <div><b>${avg}${plus}</b><span>ships present on average${h.zero?`<br>${h.avg_seen}${plus} when heard`:''}</span></div>
   <div><b>${h.now||'None'}</b><span>${h.now?'present':'heard'}, ${h.now_date}</span></div>
   <div><b>${h.normal}</b><span>${h.normal_unit}, 2025 approx.</span></div></div>`;
  history(card,h);
  const groups=Object.keys(D.classes).map(c=>[c,h.vessels.filter(v=>v.class===c)]).filter(g=>g[1].length);
  const mix=document.createElement('div'),key=document.createElement('div');mix.className='mix';key.className='key';
  if(stale)key.append(`Last heard ${h.last_seen}: `);
  for(const [c,v] of groups){const seg=document.createElement('i');seg.style.cssText=`flex:${v.length};background:${SHIP_CLASS[c]}`;
   const lab=document.createElement('span');lab.innerHTML=`<i style="background:${SHIP_CLASS[c]}"></i>${D.classes[c].replace(/ \(.*/,'')} ${v.length}`;
   const html=`<b>${D.classes[c]}</b><br>${v.map(s=>esc(s.name)).join(', ')}<br><span class="k">Judged from the name only</span>`;
   hover(seg,html);hover(lab,html);mix.append(seg);key.append(lab,' ');}
  card.append(mix,key);
  const mv=h.movement||{},sp=mv.split||{},iv=mv.interval;
  const splitTxt=sp.underway+sp.stationary?`${sp.underway} under way${sp.median_sog_kn?` (median ${sp.median_sog_kn} kn)`:''}, ${sp.stationary} anchored/moored${h.floor?' — of the capped sample':''}.`:'';
  let moveTxt;
  if(iv&&iv.capped)moveTxt=`Arrivals/departures need two uncapped checks; the latest was capped, so movement starts with the first full-pagination pair. ${splitTxt}`;
  else if(iv){const mvdir=Object.entries(iv.moved).filter(([,n])=>n).map(([k,n])=>`${n} ${k}`).join(', ');
   const cog=Object.entries(iv.cog_underway).map(([k,n])=>`${k} ${n}`).join(' · ');
   moveTxt=`${date(iv.from)} → ${date(iv.to)} (${iv.hours}h): ${iv.arrivals} arrived, ${iv.departures} left, ${iv.stayed} stayed (net ${iv.net>0?'+':''}${iv.net}). ${splitTxt}${mvdir?` Stayed ships: ${mvdir}.`:''}${cog?` Under-way courses: ${cog}.`:''} Lower bound only — a transit takes hours, so ships that came and went between checks are never seen.`;}
  else moveTxt=splitTxt;
  const dl=document.createElement('dl');
  dl.innerHTML=`<dt>Movement</dt><dd>${moveTxt}</dd><dt>Likely cargo</dt><dd>${h.cargo}</dd><dt>What it says</dt><dd>${h.read}</dd><dt>Why it matters</dt><dd>${h.note}</dd>`;
  card.appendChild(dl);el.appendChild(card);}
 if(noteEl)noteEl.textContent=`Full check every other day (Hormuz daily; other hubs rotate), ${date(D.first)} to ${date(D.last)}. Counts are ships present at that moment, not ships passing per day, so they cannot be compared with the 2025 figures. Movement diffs ship IDs between checks: arrivals/departures are a lower bound, because a strait transit takes hours and ships that arrive and leave between checks are missed; ships that stay are mostly anchored or queued. Checks before Dec 28, 2026 were capped at ${D.cap} ships (pagination bug, since fixed), so their counts are floors. No Suez or Red Sea coverage. Likely cargo is what the route usually carries. 2025 figures are approximate, from public knowledge.`;
}).catch(e=>{console.error(e);el.textContent='Ship analysis unavailable.';});}
