#!/usr/bin/env python3
"""Generate weather/index.html.

GitHub Pages is static, so hover/drag must run in the browser (JavaScript),
but the page itself is maintained and generated from Python.
"""
from pathlib import Path

HTML = r"""<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Weather Globe — Kelly Lyons</title>
<style>body{margin:0;font-family:"Avenir Next",Avenir,"Helvetica Neue","Segoe UI",system-ui,sans-serif;color:#e8e6e1;overflow-x:hidden;transition:color 2s}
body.light{color:#1c2b3a}
#sky{position:fixed;inset:0;transition:background 2s;z-index:-1}
.wrap{position:relative;box-sizing:border-box;max-width:1200px;margin:0 auto;padding:36px 20px;text-align:center}
nav{font-size:12px;letter-spacing:.22em;text-transform:uppercase}
nav a{color:inherit;opacity:.7;text-decoration:none;margin:0 14px;display:inline-block;padding:4px 0}nav a:hover,nav a[aria-current]{opacity:1}
h1{font-weight:300;font-size:40px;letter-spacing:.14em;text-transform:uppercase;margin:28px 0 6px}
#clock{opacity:.82}
#globe{display:block;margin:10px auto;cursor:crosshair;touch-action:none}
.hint{opacity:.82}
#tip{position:fixed;pointer-events:none;background:rgba(5,8,14,.9);color:#e8e6e1;border:1px solid rgba(255,255,255,.18);border-radius:10px;padding:12px 16px;font-family:system-ui,sans-serif;font-size:14px;line-height:1.55;display:none;z-index:9;max-width:260px}
#tip b{font-size:16px}
.maps{display:grid;grid-template-columns:repeat(auto-fit,minmax(460px,1fr));gap:26px 24px;margin-top:48px}
.dmap{text-align:left}.dmap .view{position:relative;overflow:hidden;border-radius:6px;background:#1a4263}.dmap .ring{display:none;position:absolute;width:20px;height:20px;margin:-10px 0 0 -10px;border:1.4px solid rgba(255,255,255,.9);border-radius:50%;pointer-events:none}
.dmap .t{font-size:11px;letter-spacing:.2em;text-transform:uppercase;opacity:.8;margin:0 0 6px 4px}.dmap canvas{display:block;width:100%;border-radius:6px;cursor:crosshair}
@media(max-width:640px){.wrap{padding:20px 10px}h1{font-size:30px}nav a{margin:0 8px}.maps{grid-template-columns:minmax(0,1fr)}#globe{max-width:100%}}</style></head><body>
<div id="sky"></div><div class="wrap">
<nav><a href="/">Home</a><a href="/corn/">Agriculture</a><a href="/energy/">Energy</a><a href="/chips/">Chips</a><a href="/weather/" aria-current="page">Weather</a><a href="/ships/">Ships</a></nav>
<h1>Weather</h1><div id="clock"></div>
<canvas id="globe" width="640" height="640"></canvas>
<p class="hint">Drag to spin. Hover — or tap — anywhere for live conditions. Shading is the real day/night terminator.</p>
<div class="maps" id="maps"></div>
</div><div id="tip"></div>
<script src="https://cdn.jsdelivr.net/npm/d3@7"></script>
<script src="https://cdn.jsdelivr.net/npm/topojson-client@3"></script>
<script src="/globe.js"></script><script src="/maps.js"></script>
<script>
const canvas=document.getElementById('globe'),ctx=canvas.getContext('2d'),tip=document.getElementById('tip');
let size,proj,path;
function resize(){size=Math.min(640,innerWidth-40,innerHeight-220);size=Math.max(280,size);
 ({proj,path}=WeatherGlobe.fit(canvas,ctx,size));draw();}
let land=null,rot=[100,-25],dragging=false,last=null,downAt=null,moved=0;
// d3 rotate([lambda,phi]) centres on lon=-lambda, lat=-phi: start over the Americas.
function hex(c){return [parseInt(c.slice(1,3),16),parseInt(c.slice(3,5),16),parseInt(c.slice(5,7),16)];}
function mix(a,b,t){const A=hex(a),B=hex(b);return `rgb(${A.map((v,i)=>Math.round(v+(B[i]-v)*t)).join(',')})`;}
function sky(){const now=new Date(),h=now.getHours()+now.getMinutes()/60+now.getSeconds()/3600;
 // [hour, top, bottom] — interpolated continuously, so the sky tracks the exact local time.
 const stops=[[0,'#02030a','#0a1024'],[5,'#0a1024','#2a3555'],[6.5,'#3a4a6b','#6f8fb5'],[8,'#7fa8c9','#bcd3e6'],[12,'#6fa8d8','#cfe6f5'],[16,'#7fa8c9','#d8e2ec'],[17.5,'#5a6b8f','#8fa9c9'],[19,'#2a3555','#0a1024'],[21,'#02030a','#0a1024'],[24,'#02030a','#0a1024']];
 for(let i=0;i<stops.length-1;i++){if(h>=stops[i][0]&&h<stops[i+1][0]){
  const t=(h-stops[i][0])/(stops[i+1][0]-stops[i][0]);
  document.getElementById('sky').style.background=`linear-gradient(${mix(stops[i][1],stops[i+1][1],t)},${mix(stops[i][2],stops[i+1][2],t)})`;
  document.body.classList.toggle('light',h>7.5&&h<17);break;}}
 document.getElementById('clock').textContent=now.toLocaleString([], {weekday:'long',hour:'numeric',minute:'2-digit',second:'2-digit'})+' local';}
let grid=[];
function loadGrid(){const lats=[],lons=[];
 for(let lat=-60;lat<=75;lat+=10)for(let lon=-180;lon<180;lon+=10){lats.push(lat);lons.push(lon);}
 fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lats.join(',')}&longitude=${lons.join(',')}&current=temperature_2m,weather_code&temperature_unit=fahrenheit`)
 .then(r=>r.json()).then(d=>{const arr=Array.isArray(d)?d:[d];
  grid=arr.map((p,i)=>({lon:lons[i],lat:lats[i],t:p.current.temperature_2m,c:p.current.weather_code}));draw();}).catch(()=>{});}
function tempColor(t){const stops=[[-20,'#7fb2e5'],[32,'#a8d8ea'],[50,'#8fd0a8'],[68,'#f2e29a'],[86,'#f0a868'],[105,'#e05a4e']];
 for(let i=0;i<stops.length-1;i++){if(t<=stops[i+1][0])return stops[i][1];}return stops.at(-1)[1];}


let radarImg=null;
function loadRadar(){fetch('https://api.rainviewer.com/public/weather-maps.json').then(r=>r.json()).then(d=>{
 const past=d.radar.past,path=past[past.length-1].path;
 const off=document.createElement('canvas');off.width=1024;off.height=1024;
 const ox=off.getContext('2d');let loaded=0;
 for(let ty=0;ty<4;ty++)for(let tx=0;tx<4;tx++){const im=new Image();im.crossOrigin='anonymous';
  const done=()=>{if(++loaded>=16){try{radarImg=ox.getImageData(0,0,1024,1024).data;}catch(e){radarImg=null;}draw();}};
  im.onload=()=>{ox.drawImage(im,tx*256,ty*256);done();};im.onerror=done;
  im.src=`https://tilecache.rainviewer.com${path}/256/2/${tx}/${ty}/2/1_1.png`;}
}).catch(()=>{});}
function drawRadar(){if(!radarImg)return;
 const step=3,img=ctx.createImageData(size,size),src=radarImg;
 for(let y=0;y<size;y+=step)for(let x=0;x<size;x+=step){
  if(Math.hypot(x-size/2,y-size/2)>size/2-8)continue; // invert() returns junk outside the disc
  const c=proj.invert([x,y]);if(!c)continue;const[lon,lat]=c;if(Math.abs(lat)>85)continue;
  const u=(lon+180)/360*1024, v=(1-Math.log(Math.tan(lat*Math.PI/180)+1/Math.cos(lat*Math.PI/180))/Math.PI)/2*1024;
  const si=((v|0)*1024+(u|0))*4; if(src[si+3]<20)continue;
  for(let dy=0;dy<step;dy++)for(let dx=0;dx<step;dx++){
   if(y+dy>=size||x+dx>=size)continue;const di=((y+dy)*size+(x+dx))*4;
   img.data[di]=src[si];img.data[di+1]=src[si+1];img.data[di+2]=src[si+2];img.data[di+3]=Math.min(220,src[si+3]);}}
 const tmp=document.createElement('canvas');tmp.width=size;tmp.height=size;
 tmp.getContext('2d').putImageData(img,0,0);ctx.drawImage(tmp,0,0);}

function draw(){if(!proj)return;proj.rotate(rot);
 WeatherGlobe.paint(ctx,path,size,land,drawRadar);} // same painter as every other page, plus radar
Geo.world().then(w=>{land=w.land;draw();}).catch(()=>draw());
fetch('/maps/views.json').then(r=>r.json()).then(V=>{for(const v of V.weather)
 DetailMap(document.getElementById('maps'),{...v,onPlace:(e,at,name)=>at?weatherAt(at[0],at[1],e.clientX,e.clientY,name):hideTip()});}).catch(e=>console.error(e));
resize();sky();loadGrid();loadRadar();
setInterval(()=>{sky();draw();},1000);setInterval(loadRadar,600000);setInterval(loadGrid,900000);
addEventListener('resize',resize);
let timer=null,cache={};
let want=null; // key of the place under the pointer, so a late reply never overwrites a newer one
function hideTip(){want=null;clearTimeout(timer);tip.style.display='none';}
function showWeather(clientX,clientY){
 const r=canvas.getBoundingClientRect(),c=proj.invert([clientX-r.left,clientY-r.top]);
 if(!c||Math.hypot(clientX-r.left-size/2,clientY-r.top-size/2)>size/2-6){hideTip();return;}
 weatherAt(c[0],c[1],clientX,clientY);}
function weatherAt(lon,lat,clientX,clientY,name){
 const head=`<b>${name||`${Math.abs(lat).toFixed(1)}°${lat>=0?'N':'S'}, ${Math.abs(lon).toFixed(1)}°${lon>=0?'E':'W'}`}</b>`;
 tip.style.display='block';
 tip.style.left=Math.min(clientX+16,innerWidth-280)+'px';
 tip.style.top=Math.min(clientY+16,innerHeight-150)+'px';
 const key=name||lat.toFixed(0)+','+lon.toFixed(0);if(key===want&&!cache[key])return;want=key;clearTimeout(timer);
 if(cache[key]){tip.innerHTML=cache[key];return;}
 tip.innerHTML=`${head}<br>loading…`;
 clearTimeout(timer);timer=setTimeout(()=>{
  fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,pressure_msl&temperature_unit=fahrenheit&wind_speed_unit=mph`)
  .then(r=>r.json()).then(d=>{const w=d.current;
   const codes={0:'Clear',1:'Mostly clear',2:'Partly cloudy',3:'Overcast',45:'Fog',48:'Fog',51:'Drizzle',53:'Drizzle',55:'Drizzle',61:'Rain',63:'Rain',65:'Heavy rain',71:'Snow',73:'Snow',75:'Heavy snow',80:'Showers',81:'Showers',82:'Violent showers',95:'Thunderstorm',96:'Thunderstorm, hail',99:'Thunderstorm, hail'};
   const dirs=['N','NE','E','SE','S','SW','W','NW'];
   const dir=dirs[Math.round(w.wind_direction_10m/45)%8];
   const html=`${head}<br>${codes[w.weather_code]||'—'} · ${Math.round(w.temperature_2m)}°F (feels ${Math.round(w.apparent_temperature)}°)<br>Humidity ${w.relative_humidity_2m}% · Wind ${Math.round(w.wind_speed_10m)} mph ${dir}<br>Pressure ${Math.round(w.pressure_msl)} hPa`;
   cache[key]=html;if(want===key)tip.innerHTML=html;}).catch(()=>{let best=null,bd=1e9;for(const p of grid){const d=(p.lat-lat)**2+(p.lon-lon)**2;if(d<bd){bd=d;best=p;}}
   if(want===key)tip.innerHTML=best?`${head}<br>≈ ${Math.round(best.t)}°F nearby`:'weather unavailable';});
 },400);}
canvas.addEventListener('pointerdown',e=>{dragging=true;moved=0;last=[e.clientX,e.clientY];downAt=[e.clientX,e.clientY];});
addEventListener('pointerup',e=>{if(dragging&&moved<6)showWeather(e.clientX,e.clientY);dragging=false;});
canvas.addEventListener('pointermove',e=>{
 if(dragging){moved+=Math.abs(e.clientX-last[0])+Math.abs(e.clientY-last[1]);
  if(moved>=6){rot[0]+=(e.clientX-last[0])*.35;rot[1]=Math.max(-70,Math.min(70,rot[1]-(e.clientY-last[1])*.35));draw();hideTip();}
  last=[e.clientX,e.clientY];return;}
 showWeather(e.clientX,e.clientY);});
canvas.addEventListener('pointerleave',()=>{if(!dragging)hideTip();});
</script></body></html>
"""

if __name__ == "__main__":
    out = Path(__file__).parent / "weather" / "index.html"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(HTML)
    print(f"wrote {out} ({len(HTML)} bytes)")
