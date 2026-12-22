function makeGlobe(el,points){const size=Math.min(560,innerWidth-40);
 const c=document.createElement('canvas');c.width=size;c.height=size;el.appendChild(c);
 const ctx=c.getContext('2d');
 const proj=d3.geoOrthographic().scale(size/2-6).translate([size/2,size/2]).clipAngle(90);
 const path=d3.geoPath(proj,ctx);let land=null,rot=[-30,-20],drag=false,last=null,spin=true,hover=false;
 fetch('https://cdn.jsdelivr.net/npm/world-atlas@2/land-110m.json').then(r=>r.json())
  .then(t=>land=topojson.feature(t,t.objects.land));
 c.addEventListener('pointerdown',e=>{drag=true;spin=false;last=[e.clientX,e.clientY]});
 addEventListener('pointerup',()=>drag=false);
 const tip=document.createElement('div');
 tip.style.cssText='position:fixed;pointer-events:none;background:rgba(5,8,14,.94);border:1px solid #333;border-radius:12px;padding:14px 18px;font-family:system-ui,sans-serif;font-size:14px;line-height:1.6;color:#e8e6e1;display:none;z-index:99;max-width:320px;text-align:left';
 document.body.appendChild(tip);
 c.addEventListener('pointerleave',()=>{hover=false;tip.style.display='none'});
 c.addEventListener('pointermove',e=>{const r=c.getBoundingClientRect();
  const mx=e.clientX-r.left,my=e.clientY-r.top;let best=null,bd=400;
  for(const p of points){if(p._x==null)continue;const d=(p._x-mx)**2+(p._y-my)**2;if(d<bd){bd=d;best=p;}}
  hover=!!best;
  if(best&&(best.info||best.label)){tip.style.display='block';tip.style.left=Math.min(e.clientX+16,innerWidth-340)+'px';tip.style.top=Math.min(e.clientY+16,innerHeight-220)+'px';
   tip.innerHTML='<b>'+(best.label||'')+'</b>'+(best.info?'<br>'+best.info:'');}
  else tip.style.display='none';
  if(!drag)return;
  rot[0]+=(e.clientX-last[0])*.35;rot[1]=Math.max(-70,Math.min(70,rot[1]-(e.clientY-last[1])*.35));last=[e.clientX,e.clientY];});
 (function draw(){if(spin&&!hover&&!drag)rot[0]+=.06;proj.rotate(rot);
  ctx.clearRect(0,0,size,size);
  const g=ctx.createRadialGradient(size*.38,size*.35,10,size/2,size/2,size/2);
  g.addColorStop(0,'#2a5a7f');g.addColorStop(.7,'#12314d');g.addColorStop(1,'#050505');
  ctx.beginPath();path({type:'Sphere'});ctx.fillStyle=g;ctx.fill();
  if(land){ctx.beginPath();path(land);ctx.fillStyle='#3d6b4f';ctx.fill();ctx.strokeStyle='rgba(255,255,255,.25)';ctx.stroke();}
  for(const p of points){p._x=null;p._y=null;const xy=proj([p.lon,p.lat]);if(!xy)continue;
   if(d3.geoDistance([p.lon,p.lat],[-rot[0],-rot[1]])>Math.PI/2)continue;
   ctx.beginPath();ctx.arc(xy[0],xy[1],p.r||4,0,7);ctx.fillStyle=p.color;ctx.globalAlpha=.92;ctx.fill();ctx.globalAlpha=1;
   p._x=xy[0];p._y=xy[1];}
  ctx.beginPath();path({type:'Sphere'});ctx.strokeStyle='rgba(255,255,255,.3)';ctx.stroke();
  requestAnimationFrame(draw);})();}
