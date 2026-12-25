// Events page: tail-event probabilities over time.
(function(){
const pct=p=>p==null?"—":(p*100).toFixed(p<0.02?2:1)+"%";
const chg=c=>c==null?"":` <span class="${c>0?"up":c<0?"down":"k"}">${c>0?"+":""}${(c*100).toFixed(1)}pp</span>`;
function spark(cv,hist){
  const dpr=window.devicePixelRatio||1,w=cv.clientWidth||300,h=64;
  cv.width=w*dpr;cv.height=h*dpr;const x=cv.getContext("2d");x.scale(dpr,dpr);
  x.strokeStyle="#14202c";x.beginPath();x.moveTo(0,h-8);x.lineTo(w,h-8);x.stroke();
  if(hist.length<2){x.fillStyle="#8a9bac";x.font="11px sans-serif";
    x.fillText("tracking starts today — history builds daily",4,h/2);return;}
  const ps=hist.map(p=>p.prob),mx=Math.max(...ps)*1.15||0.01;
  x.strokeStyle="#9fc3e8";x.lineWidth=1.6;x.beginPath();
  hist.forEach((p,i)=>{const px=i/(hist.length-1)*(w-4)+2,py=h-8-(p.prob/mx)*(h-16);
    i?x.lineTo(px,py):x.moveTo(px,py);});
  x.stroke();
  x.fillStyle="#8a9bac";x.font="10px sans-serif";
  x.fillText(hist[0].date,2,10);const last=hist[hist.length-1].date;
  x.fillText(last,w-x.measureText(last).width-2,10);
}
fetch("/monitors/data/events.json").then(r=>r.json()).then(d=>{
  document.getElementById("generated").textContent=
    "Updated "+d.generated.slice(0,10)+" · probabilities are prediction-market prices, not forecasts of record";
  const root=document.getElementById("events");
  d.events.forEach(e=>{
    const m=e.market,card=document.createElement("div");card.className="game";
    const heads=e.headlines.map(h=>`<div>· <a href="${h.url}" target="_blank" rel="noopener">${h.title}</a></div>`).join("");
    card.innerHTML=`
      <div class="ghead"><span>${e.title}</span><span class="k">${e.region}</span></div>
      <div class="gnums">
        <div><b>${m?pct(m.prob):"no market"}</b><span>${m?"market probability by "+m.end:"headline watch only"}</span></div>
        <div><b>${e.headline_count_7d}</b><span>headlines, last 7 days</span></div>
        <div><b>${e.change_7d==null?"—":chg(e.change_7d)}</b><span>probability change, 7d</span></div>
        <div><b>${e.change_30d==null?"—":chg(e.change_30d)}</b><span>probability change, 30d</span></div>
      </div>
      <canvas class="spark"></canvas>
      <p class="inj"><span class="k">Base rate.</span> ${e.base}</p>
      ${m?`<p class="inj"><span class="k">Market.</span> <a href="${m.url}" target="_blank" rel="noopener">${m.question}</a>
        · volume $${(m.volume/1e6).toFixed(2)}M · liquidity $${Math.round(m.liquidity/1000)}k</p>`:""}
      <div class="inj">${heads}</div>`;
    root.appendChild(card);
    spark(card.querySelector(".spark"),e.history||[]);
  });
}).catch(()=>{document.getElementById("generated").textContent="Data unavailable.";});
})();
