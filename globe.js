/* World geography, fetched once per page and shared by globes and detail maps. */
const Geo=(()=>{let w=null;
 return {world:()=>w||(w=fetch('https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json').then(r=>r.json())
  .then(t=>({topo:t,land:topojson.feature(t,t.objects.land)})))};})();

/* THE weather globe. Every page, /weather/ included, paints through here, so they cannot drift apart. */
const WeatherGlobe=(()=>{
 function sunPos(){const now=new Date(),start=Date.UTC(now.getUTCFullYear(),0,0),doy=(now-start)/864e5;
  const decl=-23.44*Math.cos(2*Math.PI*(doy+10)/365);
  const utcH=now.getUTCHours()+now.getUTCMinutes()/60+now.getUTCSeconds()/3600;
  return [180-utcH*15,decl];} // subsolar point: where the sun is overhead
 const SPHERE={type:'Sphere'},GRAT=d3.geoGraticule10();
 /* overlay: optional painter between the land and the graticule (weather radar). */
 function paint(ctx,path,size,land,overlay){
  ctx.clearRect(0,0,size,size);ctx.lineWidth=1;
  const g=ctx.createRadialGradient(size*.38,size*.35,10,size/2,size/2,size/2);
  g.addColorStop(0,'#2a5a7f');g.addColorStop(1,'#12314d');
  ctx.beginPath();path(SPHERE);ctx.fillStyle=g;ctx.fill();
  if(land){ctx.beginPath();path(land);ctx.fillStyle='#4d7fa8';ctx.fill();ctx.strokeStyle='rgba(255,255,255,.25)';ctx.stroke();}
  if(overlay)overlay();
  ctx.beginPath();path(GRAT);ctx.strokeStyle='rgba(255,255,255,.10)';ctx.stroke();
  // Night is the hemisphere centred on the ANTIPODE of the subsolar point.
  const sun=sunPos(),nightCentre=[sun[0]+180,-sun[1]];
  for(const [radius,alpha] of [[102,.16],[96,.30],[90,.55]]){ // twilight bands, then night
   ctx.beginPath();path(d3.geoCircle().center(nightCentre).radius(radius)());
   ctx.fillStyle=`rgba(2,4,16,${alpha})`;ctx.fill();}
  ctx.beginPath();path(SPHERE);ctx.strokeStyle='rgba(255,255,255,.35)';ctx.stroke();}
 /* Size a canvas for sharp rendering; drawing stays in CSS pixels. */
 function fit(c,ctx,size){const dpr=Math.min(2,devicePixelRatio||1);
  c.width=size*dpr;c.height=size*dpr;c.style.width=c.style.height=size+'px';ctx.setTransform(dpr,0,0,dpr,0,0);
  const proj=d3.geoOrthographic().scale(size/2-6).translate([size/2,size/2]).clipAngle(90);
  return {proj,path:d3.geoPath(proj,ctx)};}
 return {paint,fit};})();

/* Shared hover card for a point. */
function pointHtml(p){let h='<b style="font-size:15px">'+(p.label||'')+'</b>';
 if(p.kind)h+='<div style="color:'+p.color+';font-size:11px;letter-spacing:.16em;text-transform:uppercase;margin-bottom:4px">'+p.kind+'</div>';
 if(p.rows)h+='<table style="border-collapse:collapse;margin-top:2px">'+p.rows.map(([k,v])=>'<tr><td style="color:#8a8f96;padding:1px 12px 1px 0;vertical-align:top;white-space:nowrap">'+k+'</td><td style="padding:1px 0">'+v+'</td></tr>').join('')+'</table>';
 if(p.info)h+=(p.rows?'':'<br>')+p.info;
 return h;}

/* Hover-only globe: nothing labelled until the pointer finds it.
   points: {lon,lat,color,r,label,rows:[[k,v],...]|info:html,kind} */
function makeGlobe(el,points,opts={}){
 const c=document.createElement('canvas'),ctx=c.getContext('2d');let size=0,proj,path,visible=true;
 function resize(){const n=Math.floor(Math.max(280,Math.min(opts.size||600,el.clientWidth||innerWidth-40)));
  if(n!==size){size=n;({proj,path}=WeatherGlobe.fit(c,ctx,size));}}
 resize();el.appendChild(c);addEventListener('resize',resize);
 new IntersectionObserver(es=>{visible=es.at(-1).isIntersecting;}).observe(c); // no spinning off screen
 let land=null,cities=[],rot=opts.rotate||[-30,-20],drag=false,last=null,spin=true,hover=null,moved=0;
 Geo.world().then(w=>land=w.land).catch(()=>{});
 fetch('/maps/detail.json').then(r=>r.json()).then(d=>{cities=d.cities.slice(0,900);}).catch(()=>{});
 const tip=document.createElement('div');
 tip.style.cssText='position:fixed;pointer-events:none;background:rgba(5,8,14,.95);border:1px solid #233243;border-radius:12px;padding:12px 16px;font-family:"Avenir Next",Avenir,system-ui,sans-serif;font-size:13px;line-height:1.55;color:#e8e6e1;display:none;z-index:99;max-width:340px;text-align:left;font-variant-numeric:tabular-nums';
 document.body.appendChild(tip);
 let cityPts=[];
 function pick(e){const r=c.getBoundingClientRect(),mx=e.clientX-r.left,my=e.clientY-r.top;
  let best=null,bd=e.pointerType==='touch'?900:300;
  for(const p of [...points,...cityPts]){if(p._x==null)continue;const d=(p._x-mx)**2+(p._y-my)**2;if(d<bd){bd=d;best=p;}}
  return best;}
 function place(e){tip.style.display='block';const w=tip.offsetWidth,h=tip.offsetHeight;
  tip.style.left=Math.max(6,Math.min(e.clientX+16,innerWidth-w-8))+'px';tip.style.top=Math.max(6,Math.min(e.clientY+16,innerHeight-h-8))+'px';}
 c.addEventListener('pointerdown',e=>{drag=true;moved=0;last=[e.clientX,e.clientY];c.setPointerCapture?.(e.pointerId);});
 c.addEventListener('pointerup',e=>{drag=false;if(moved<6){hover=pick(e);if(hover){tip.innerHTML=pointHtml(hover);place(e);}else tip.style.display='none';}});
 c.addEventListener('pointercancel',()=>{drag=false;});
 c.addEventListener('pointerleave',()=>{if(!drag){hover=null;tip.style.display='none';}});
 c.addEventListener('pointermove',e=>{
  if(drag){moved+=Math.abs(e.clientX-last[0])+Math.abs(e.clientY-last[1]);
   if(moved>=6){spin=false;tip.style.display='none';hover=null;
    rot[0]+=(e.clientX-last[0])*.35;rot[1]=Math.max(-75,Math.min(75,rot[1]-(e.clientY-last[1])*.35));}
   last=[e.clientX,e.clientY];return;}
  const b=pick(e);hover=b;
  if(b){if(tip._p!==b){tip.innerHTML=pointHtml(b);tip._p=b;}place(e);}else{tip.style.display='none';tip._p=null;}});
 (function draw(){requestAnimationFrame(draw);if(!visible)return;
  if(spin&&!hover&&!drag)rot[0]+=.06;proj.rotate(rot);
  WeatherGlobe.paint(ctx,path,size,land);
  const centre=[-rot[0],-rot[1]];
  // City layer: largest visible cities, collision-aware labels, hover for detail.
  cityPts=[];const placed=[];
  ctx.font='10px "Avenir Next",Avenir,system-ui,sans-serif';ctx.textBaseline='middle';
  for(const [name,lon,lat,pop,cap,country] of cities){
   if(placed.length>=22)break;
   const dist=d3.geoDistance([lon,lat],centre);if(dist>Math.PI/2-.12)continue;
   const xy=proj([lon,lat]);if(!xy)continue;
   if(placed.some(q=>Math.abs(q[0]-xy[0])<52&&Math.abs(q[1]-xy[1])<13))continue;
   placed.push(xy);
   const a=.35+.55*Math.cos(dist);
   ctx.beginPath();ctx.arc(xy[0],xy[1],cap?2:1.5,0,7);ctx.fillStyle=`rgba(214,236,255,${a})`;ctx.fill();
   ctx.fillStyle=`rgba(220,238,255,${a})`;ctx.fillText(name,xy[0]+4,xy[1]);
   cityPts.push({lon,lat,_x:xy[0],_y:xy[1],label:name,kind:cap?'Capital city':'City',
    rows:[['Country',country],['Population',(pop*1000).toLocaleString()],
     ['Position',Math.abs(lat).toFixed(2)+'°'+(lat>=0?'N':'S')+' '+Math.abs(lon).toFixed(2)+'°'+(lon>=0?'E':'W')]]});
  }
  for(const p of points){p._x=null;p._y=null;
   if(d3.geoDistance([p.lon,p.lat],centre)>Math.PI/2-.02)continue;
   const xy=proj([p.lon,p.lat]);if(!xy)continue;
   ctx.beginPath();ctx.arc(xy[0],xy[1],p.r||4,0,7);ctx.fillStyle=p.color;ctx.globalAlpha=p===hover?1:.85;ctx.fill();ctx.globalAlpha=1;
   if(p===hover){ctx.beginPath();ctx.arc(xy[0],xy[1],(p.r||4)+5,0,7);ctx.strokeStyle='rgba(255,255,255,.85)';ctx.lineWidth=1.2;ctx.stroke();}
   p._x=xy[0];p._y=xy[1];}})();}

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
