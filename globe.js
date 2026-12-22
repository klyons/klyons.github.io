/* Hover-only globe: nothing labelled until the pointer finds it.
   points: {lon,lat,color,r,label,rows:[[k,v],...]|info:html,kind} */
function makeGlobe(el,points,opts={}){
 const size=Math.max(280,Math.min(opts.size||600,innerWidth-32));
 const dpr=Math.min(2,devicePixelRatio||1);
 const c=document.createElement('canvas');c.width=size*dpr;c.height=size*dpr;c.style.width=size+'px';c.style.height=size+'px';el.appendChild(c);
 const ctx=c.getContext('2d');ctx.scale(dpr,dpr);
 const proj=d3.geoOrthographic().scale(size/2-6).translate([size/2,size/2]).clipAngle(90);
 const path=d3.geoPath(proj,ctx);
 let land=null,rot=opts.rotate||[-30,-20],drag=false,last=null,spin=true,hover=null,moved=0;
 fetch('https://cdn.jsdelivr.net/npm/world-atlas@2/land-50m.json').then(r=>r.json())
  .then(t=>land=topojson.feature(t,t.objects.land)).catch(()=>{});
 const tip=document.createElement('div');
 tip.style.cssText='position:fixed;pointer-events:none;background:rgba(5,8,14,.95);border:1px solid #233243;border-radius:12px;padding:12px 16px;font-family:"Avenir Next",Avenir,system-ui,sans-serif;font-size:13px;line-height:1.55;color:#e8e6e1;display:none;z-index:99;max-width:340px;text-align:left;font-variant-numeric:tabular-nums';
 document.body.appendChild(tip);
 const esc=s=>String(s);
 function html(p){let h='<b style="font-size:15px">'+esc(p.label||'')+'</b>';
  if(p.kind)h+='<div style="color:'+p.color+';font-size:11px;letter-spacing:.16em;text-transform:uppercase;margin-bottom:4px">'+p.kind+'</div>';
  if(p.rows)h+='<table style="border-collapse:collapse;margin-top:2px">'+p.rows.map(([k,v])=>'<tr><td style="color:#8a8f96;padding:1px 12px 1px 0;vertical-align:top;white-space:nowrap">'+k+'</td><td style="padding:1px 0">'+v+'</td></tr>').join('')+'</table>';
  if(p.info)h+=(p.rows?'':'<br>')+p.info;
  return h;}
 function pick(e){const r=c.getBoundingClientRect(),mx=e.clientX-r.left,my=e.clientY-r.top;
  let best=null,bd=e.pointerType==='touch'?900:300;
  for(const p of points){if(p._x==null)continue;const d=(p._x-mx)**2+(p._y-my)**2;if(d<bd){bd=d;best=p;}}
  return best;}
 function place(e){tip.style.display='block';const w=tip.offsetWidth,h=tip.offsetHeight;
  tip.style.left=Math.max(6,Math.min(e.clientX+16,innerWidth-w-8))+'px';tip.style.top=Math.max(6,Math.min(e.clientY+16,innerHeight-h-8))+'px';}
 c.addEventListener('pointerdown',e=>{drag=true;moved=0;last=[e.clientX,e.clientY];c.setPointerCapture?.(e.pointerId);});
 c.addEventListener('pointerup',e=>{drag=false;if(moved<6){hover=pick(e);if(hover){tip.innerHTML=html(hover);place(e);}else tip.style.display='none';}});
 c.addEventListener('pointerleave',()=>{if(!drag){hover=null;tip.style.display='none';}});
 c.addEventListener('pointermove',e=>{
  if(drag){moved+=Math.abs(e.clientX-last[0])+Math.abs(e.clientY-last[1]);
   if(moved>=6){spin=false;tip.style.display='none';hover=null;
    rot[0]+=(e.clientX-last[0])*.35;rot[1]=Math.max(-75,Math.min(75,rot[1]-(e.clientY-last[1])*.35));}
   last=[e.clientX,e.clientY];return;}
  const b=pick(e);hover=b;
  if(b){if(tip._p!==b){tip.innerHTML=html(b);tip._p=b;}place(e);}else{tip.style.display='none';tip._p=null;}});
 (function draw(){if(spin&&!hover&&!drag)rot[0]+=.06;proj.rotate(rot);
  ctx.clearRect(0,0,size,size);
  const g=ctx.createRadialGradient(size*.38,size*.35,10,size/2,size/2,size/2);
  g.addColorStop(0,'#2a5a7f');g.addColorStop(1,'#12314d');
  ctx.beginPath();path({type:'Sphere'});ctx.fillStyle=g;ctx.fill();
  if(land){ctx.beginPath();path(land);ctx.fillStyle='#3d6b4f';ctx.fill();ctx.lineWidth=.6;ctx.strokeStyle='rgba(255,255,255,.25)';ctx.stroke();}
  const centre=[-rot[0],-rot[1]];
  for(const p of points){p._x=null;p._y=null;
   if(d3.geoDistance([p.lon,p.lat],centre)>Math.PI/2-.02)continue;
   const xy=proj([p.lon,p.lat]);if(!xy)continue;
   ctx.beginPath();ctx.arc(xy[0],xy[1],p.r||4,0,7);ctx.fillStyle=p.color;ctx.globalAlpha=p===hover?1:.85;ctx.fill();ctx.globalAlpha=1;
   if(p===hover){ctx.beginPath();ctx.arc(xy[0],xy[1],(p.r||4)+5,0,7);ctx.strokeStyle='rgba(255,255,255,.85)';ctx.lineWidth=1.2;ctx.stroke();}
   p._x=xy[0];p._y=xy[1];}
  ctx.beginPath();path({type:'Sphere'});ctx.lineWidth=1;ctx.strokeStyle='rgba(255,255,255,.3)';ctx.stroke();
  requestAnimationFrame(draw);})();}

/* AIS vessel -> globe point with full hover detail. */
const HUB_BLUE={singapore_lane:'#7fd4ff',malacca_approach:'#a8c8ec',panama_canal:'#8fb3ff',bosporus:'#b8d4ff',rotterdam_approach:'#4aa8ff',cape_of_good_hope:'#6fe3ff',fujairah:'#2f9bff',hormuz_narrows:'#d6ecff',houston_channel:'#5b8def'};
const NAV_STATUS={0:'under way (engine)',1:'at anchor',2:'not under command',3:'restricted manoeuvrability',5:'moored',7:'fishing',8:'under way (sail)',15:'undefined'};
function shipPoint(s,o={}){const dirs=['N','NE','E','SE','S','SW','W','NW'];
 const age=s.ts?Math.round((Date.now()-new Date(s.ts))/36e5):null;
 return {lon:s.lon,lat:s.lat,color:o.color||HUB_BLUE[s.hub]||'#7fd4ff',r:s.sog>1?3.6:2.6,label:s.name||'Vessel',kind:o.kind||('Vessel · '+s.cargo),
  rows:[...(o.rows||[]),['Hub',s.hub.replaceAll('_',' ')],['Speed',(s.sog??0)+' kn'+(s.sog>1?'':' (stationary)')],
   ['Course',s.cog!=null?Math.round(s.cog)+'° '+dirs[Math.round(s.cog/45)%8]:'—'],
   ['Status',NAV_STATUS[s.nav_status]??'—'],['MMSI',s.mmsi],
   ['Position',Math.abs(s.lat).toFixed(2)+'°'+(s.lat>=0?'N':'S')+' '+Math.abs(s.lon).toFixed(2)+'°'+(s.lon>=0?'E':'W')],
   ['Seen',s.ts?s.ts.slice(0,16).replace('T',' ')+' UTC'+(age!=null?' ('+age+'h ago)':''):'—'],
   ...(o.rows?[]:[['Cargo','<i>inferred from hub, not manifest</i>']])]};}
