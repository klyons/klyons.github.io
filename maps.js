/* Detailed maps: coastline, country and state borders, rivers, lakes, cities, graticule, scale bar.
   Always 560x260, the same frame as every chart. Needs globe.js.
   DetailMap(el,{title,center,radius,points,region,onPlace})
    radius   half-height of the view, in degrees
    points   globe points (unlabelled until hover)
    region   {radius,point}: translucent circle at the centre, sized to the region
    onPlace  (event,[lon,lat]|null,cityName): replaces the default hover card */
const MapData=(()=>{const cache={};
 const get=f=>cache[f]||(cache[f]=fetch('/maps/'+f).then(r=>{if(!r.ok)throw Error(f+' '+r.status);return r.json();}));
 const prep=(topo,o)=>({countries:topojson.feature(topo,o).features,
  borders:topojson.mesh(topo,o,(a,b)=>a!==b),coast:topojson.mesh(topo,o,(a,b)=>a===b)});
 let wide,close;
 return {views:()=>get('views.json'),
  detail:()=>get('detail.json').then(d=>d._ready||(d._ready={cities:d.cities,
   states:{type:'MultiLineString',coordinates:d.states},rivers:{type:'MultiLineString',coordinates:d.rivers},lakes:d.lakes})),
  wide:()=>wide||(wide=Geo.world().then(w=>prep(w.topo,w.topo.objects.countries))),
  close:()=>close||(close=get('close.json').then(t=>prep(t,t.objects.countries)))};})();

function DetailMap(el,o){
 const W=560,H=260,CLOSE_DEG=4; // tighter views use the 1:10m coastline (same constant in build_maps.py)
 const box=document.createElement('div');box.className='dmap';
 if(o.title){const t=document.createElement('div');t.className='t';t.textContent=o.title;box.appendChild(t);}
 const c=document.createElement('canvas');c.style.aspectRatio=W+'/'+H;c.setAttribute('role','img');c.setAttribute('aria-label','Map: '+(o.title||''));
 const view=document.createElement('div'),ring=document.createElement('div');view.className='view';ring.className='ring';
 view.append(c,ring);box.appendChild(view);el.appendChild(box);
 const ctx=c.getContext('2d'),[lon0,lat0]=o.center,pad=12;
 const proj=d3.geoAzimuthalEqualArea().rotate([-lon0,-lat0]).translate([W/2,H/2]).clipExtent([[-pad,-pad],[W+pad,H+pad]]);
 const pxDeg=H/2/o.radius;proj.scale(pxDeg*180/Math.PI);
 const path=d3.geoPath(proj,ctx),inside=(p,m=0)=>p&&p[0]>=m&&p[0]<=W-m&&p[1]>=m&&p[1]<=H-m;
 // Cheap reject before projecting: only things near the view can land in the frame.
 const reach=Math.hypot(W,H)/2/pxDeg*1.1*Math.PI/180,near=(lon,lat)=>d3.geoDistance([lon,lat],o.center)<reach;
 const pts=(o.points||[]).filter(p=>near(p.lon,p.lat)).map(p=>({p,xy:proj([p.lon,p.lat])})).filter(d=>inside(d.xy));
 const step=[.1,.25,.5,1,2,5,10,20].find(s=>s*pxDeg>=48)||20;
 let geo=null,det=null,cities=[],hover=null,width=0,k=1,seen=false,ready=false;

 function draw(){if(!width||!seen||!ready)return;
  const dpr=Math.min(2,devicePixelRatio||1);k=W/width;
  c.width=Math.round(width*dpr);c.height=Math.round(width*H/W*dpr);ctx.setTransform(c.width/W,0,0,c.height/H,0,0);
  const u=Math.max(1,k*.92); // on a phone the frame shrinks but type and marks stay legible
  const font=(px,w='')=>{ctx.font=`${w} ${px*u}px "Avenir Next",Avenir,system-ui,sans-serif`;};
  const line=(g,style,lw,dash=[])=>{ctx.beginPath();path(g);ctx.strokeStyle=style;ctx.lineWidth=lw*u;ctx.setLineDash(dash.map(d=>d*u));ctx.stroke();ctx.setLineDash([]);};
  const ocean=ctx.createRadialGradient(W*.38,H*.35,10,W/2,H/2,W*.62);ocean.addColorStop(0,'#2a5a7f');ocean.addColorStop(1,'#12314d');
  ctx.fillStyle=ocean;ctx.fillRect(0,0,W,H);ctx.lineJoin='round';
  if(geo){ctx.beginPath();for(const f of geo.countries)path(f);ctx.fillStyle='#1d3a52';ctx.fill();}
  if(det){for(const l of det.lakes){ctx.beginPath();path(l);ctx.fillStyle='#2a5a7f';ctx.fill();}
   line(det.rivers,'rgba(96,160,220,.38)',.8);line(det.states,'rgba(190,215,240,.20)',.6,[3,3]);}
  if(geo){line(geo.borders,'rgba(200,225,250,.48)',.9);line(geo.coast,'rgba(200,225,250,.42)',.7);}
  // Graticule with edge coordinates
  const Dx=Math.min(180,W/2/pxDeg/Math.max(.2,Math.cos(lat0*Math.PI/180))*1.6),Dy=o.radius*1.5;
  const lo=[Math.floor((lon0-Dx)/step)*step,Math.floor((lat0-Dy)/step)*step],hi=[lon0+Dx,lat0+Dy];
  const taken=[],free=b=>!taken.some(q=>b[0]<q[2]&&b[2]>q[0]&&b[1]<q[3]&&b[3]>q[1]);
  const deg=(v,p,n)=>{const a=Math.abs(+v.toFixed(2));return a+'°'+(a===0?'':v>0?p:n);};
  font(8.5);ctx.textBaseline='alphabetic';
  for(let lon=lo[0];lon<=hi[0];lon+=step){const pts=d3.range(41).map(i=>[lon,Math.max(-89,Math.min(89,lo[1]+(hi[1]-lo[1])*i/40))]);
   line({type:'LineString',coordinates:pts},'rgba(255,255,255,.08)',.6);
   const at=pts.map(proj).filter(p=>p&&p[1]>H-14&&p[1]<=H+pad)[0]||null; // where the meridian meets the bottom edge
   if(at&&at[0]>30*u&&at[0]<W-110*u){const s=deg(((lon+540)%360)-180,'E','W'),w=ctx.measureText(s).width;
    ctx.textAlign='center';ctx.fillStyle='rgba(190,215,240,.55)';ctx.fillText(s,at[0],H-5*u);taken.push([at[0]-w/2-3,H-14*u,at[0]+w/2+3,H]);}}
  for(let lat=lo[1];lat<=hi[1];lat+=step){if(Math.abs(lat)>89)continue;
   const pts=d3.range(61).map(i=>[lo[0]+(hi[0]-lo[0])*i/60,lat]);
   line({type:'LineString',coordinates:pts},'rgba(255,255,255,.08)',.6);
   const at=d3.least(pts.map(proj).filter(Boolean),p=>Math.abs(p[0]-4));
   if(at&&at[1]>14*u&&at[1]<H-18*u){const s=deg(lat,'N','S');ctx.textAlign='left';ctx.fillStyle='rgba(190,215,240,.55)';
    ctx.fillText(s,5*u,at[1]-2);taken.push([0,at[1]-11*u,ctx.measureText(s).width+8*u,at[1]+1]);}}
  // Scale bar
  const kmPx=pxDeg/111.2,km=[5,10,20,50,100,200,500,1000].findLast(v=>v*kmPx<=90)||5,bw=km*kmPx,bx=W-12-bw,by=H-9*u;
  taken.push([bx-6,by-15*u,W,H]);
  if(o.region){ctx.beginPath();path(d3.geoCircle().center(o.center).radius(o.region.radius)());
   ctx.fillStyle='rgba(80,150,230,.28)';ctx.fill();ctx.lineWidth=1.4*u;ctx.strokeStyle='rgba(150,200,250,.85)';ctx.stroke();}
  // Cities, largest first; a label is dropped rather than overlapped
  cities=[];const names=[];for(const d of pts){const r=5*u;taken.push([d.xy[0]-r,d.xy[1]-r,d.xy[0]+r,d.xy[1]+r]);}
  if(det){let labels=0;const max=Math.round(20/u);
   for(const [name,lon,lat,pop,cap,country] of det.cities){if(cities.length>=max*2)break;
    if(!near(lon,lat))continue;const xy=proj([lon,lat]);if(!inside(xy,6))continue;
    if(cities.some(q=>Math.hypot(q.xy[0]-xy[0],q.xy[1]-xy[1])<13*u)||names.some(b=>xy[0]>b[0]-3&&xy[0]<b[2]+3&&xy[1]>b[1]&&xy[1]<b[3]))continue;
    cities.push({name,lon,lat,pop,cap,country,xy});
    ctx.beginPath();ctx.arc(xy[0],xy[1],(cap?2.6:pop>=1000?2.2:1.6)*u,0,7);ctx.fillStyle=cap?'#eaf5ff':'#a9cdee';ctx.fill();
    if(cap){ctx.beginPath();ctx.arc(xy[0],xy[1],4.6*u,0,7);ctx.strokeStyle='rgba(234,245,255,.6)';ctx.lineWidth=.8*u;ctx.stroke();}
    if(labels>=max)continue;font(cap||pop>=3000?11:10,cap?'600':'');
    const w=ctx.measureText(name).width,h=6*u;
    for(const [side,up] of [[1,0],[-1,0],[0,-1],[0,1],[1,-1],[-1,-1],[1,1],[-1,1]]){ // beside, above, below, then corners
     const x=xy[0]+side*7*u,y=xy[1]+up*(side?10:12)*u,x0=side>0?x:side<0?x-w:x-w/2,b=[x0-2,y-h,x0+w+2,y+h];
     if(b[0]<2||b[2]>W-2||b[1]<2||b[3]>H-2||!free(b))continue;
     ctx.textAlign=side>0?'left':side<0?'right':'center';ctx.lineWidth=2.6*u;ctx.strokeStyle='rgba(14,36,56,.75)';ctx.strokeText(name,x,y+3.6*u);
     ctx.fillStyle='rgba(214,232,250,.95)';ctx.fillText(name,x,y+3.6*u);taken.push(b);names.push(b);labels++;break;}}}
  // Country names in whatever room is left
  if(geo){font(9.5,'500');if('letterSpacing' in ctx)ctx.letterSpacing=1.8*u+'px';ctx.textAlign='center';ctx.fillStyle='rgba(160,195,230,.62)';
   const flat=d3.geoPath(proj);
   for(const f of geo.countries){const a=flat.area(f);if(a<2200*u)continue;const m=flat.centroid(f),s=f.properties.name.toUpperCase(),w=ctx.measureText(s).width;
    for(const dy of [0,-16,16,-32,32,-48,48]){const y=m[1]+dy*u,b=[m[0]-w/2-3,y-8*u,m[0]+w/2+3,y+4*u];
     if(b[0]<4||b[2]>W-4||b[1]<4||b[3]>H-4||!free(b)||!d3.geoContains(f,proj.invert([m[0],y-3*u])))continue;ctx.fillText(s,m[0],y);taken.push(b);break;}}
   if('letterSpacing' in ctx)ctx.letterSpacing='0px';}
  font(8.5);ctx.textAlign='right';ctx.fillStyle='rgba(200,225,250,.75)';ctx.fillText(km+' km',W-12,by-4*u);
  ctx.beginPath();ctx.moveTo(bx,by-3);ctx.lineTo(bx,by);ctx.lineTo(W-12,by);ctx.lineTo(W-12,by-3);ctx.strokeStyle='rgba(200,225,250,.75)';ctx.lineWidth=1*u;ctx.stroke();
  for(const d of pts){const r=Math.min(6.5,(d.p.r||4)*.8)*u;
   ctx.beginPath();ctx.arc(d.xy[0],d.xy[1],r,0,7);ctx.fillStyle=d.p.color;ctx.globalAlpha=.9;ctx.fill();ctx.globalAlpha=1;
   ctx.strokeStyle='rgba(6,16,28,.85)';ctx.lineWidth=.9*u;ctx.stroke();}}

 const closest=(list,m,r)=>{const d=d3.least(list,q=>Math.hypot(q.xy[0]-m[0],q.xy[1]-m[1]));return d&&Math.hypot(d.xy[0]-m[0],d.xy[1]-m[1])<r?d:null;};
 function mark(d){if(d===hover)return;hover=d;ring.style.display=d?'block':'none'; // a DOM ring, so hovering never repaints the map
  if(d){ring.style.left=d.xy[0]/W*100+'%';ring.style.top=d.xy[1]/H*100+'%';}}
 function move(e){const b=c.getBoundingClientRect(),m=[(e.clientX-b.left)*W/b.width,(e.clientY-b.top)*H/b.height],r=(e.pointerType==='touch'?20:12)*Math.max(1,k);
  const p=closest(pts,m,r),city=p?null:closest(cities,m,r);
  if(o.onPlace){mark(city);o.onPlace(e,city?[city.lon,city.lat]:proj.invert(m),city&&city.name);return;}
  if(p){mark(p);Charts.show(e,pointHtml(p.p));return;}
  if(city){mark(city);Charts.show(e,`<b>${city.name}</b><table><tr><td class="k">${city.cap?'Capital of':'Country'}</td><td>${city.country}</td></tr>${city.pop?`<tr><td class="k">Population</td><td>~${city.pop>=1000?(city.pop/1000).toFixed(1)+'M':city.pop+'k'} (metro)</td></tr>`:''}</table>`);return;}
  mark(null);
  if(o.region&&d3.geoDistance(proj.invert(m),o.center)*180/Math.PI<o.region.radius)Charts.show(e,pointHtml(o.region.point));else Charts.hide();}
 function leave(e){mark(null);if(o.onPlace)o.onPlace(e,null);else Charts.hide();}
 c.addEventListener('pointermove',move);c.addEventListener('pointerdown',move);
 c.addEventListener('pointerleave',e=>{if(e.pointerType!=='touch')leave(e);}); // a tapped card stays up...
 document.addEventListener('pointerdown',e=>{if(e.pointerType==='touch'&&hover&&e.target!==c)mark(null);});
 c.addEventListener('pointercancel',leave); // ...until the page scrolls
 new ResizeObserver(()=>{const w=c.clientWidth;if(w&&w!==width){width=w;draw();}}).observe(c);
 // Load and paint once, when the map first scrolls near.
 const io=new IntersectionObserver(es=>{if(!es.some(e=>e.isIntersecting))return;io.disconnect();seen=true;
  const warn=e=>{console.error(e);return null;};
  Promise.all([(o.radius<CLOSE_DEG?MapData.close():MapData.wide()).catch(warn),MapData.detail().catch(warn)]).then(([g,d])=>{geo=g;
   if(d)det={...d,lakes:d.lakes.filter(l=>l[0].some(q=>near(q[0],q[1]))).map(l=>({type:'MultiLineString',coordinates:l}))};
   ready=true;draw();});},{rootMargin:'500px'});io.observe(c);}

/* A page's set of maps from maps/views.json, all sharing the page's globe points. */
function mapGrid(el,key,points){MapData.views().then(V=>V[key].forEach(v=>DetailMap(el,{...v,points}))).catch(e=>console.error(e));}
