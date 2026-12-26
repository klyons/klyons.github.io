/* Shared NBA/NFL model page renderer + optional client-side password gate.
   PASSWORD SETUP (Kelly): set window.SPORTS_PASSWORD_SHA256 in the page to
   the SHA-256 hex of your password, e.g. run:
     printf 'your-password' | shasum -a 256
   Empty string = no gate. NOTE: this is a courtesy lock only. The data JSON
   and this code are in a public repo; anyone can read them directly. It
   keeps casual visitors out, it does not make the model secret. */
(function(){
  const hash = window.SPORTS_PASSWORD_SHA256 || "";
  const main = document.getElementById("sports-main");
  async function sha256(s){
    const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
    return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
  }
  function unlock(){ main.style.display=""; load(); }
  if(hash && sessionStorage.getItem("sports-ok")!==hash){
    main.style.display="none";
    const gate=document.createElement("div");
    gate.innerHTML=`<div style="max-width:340px;margin:80px auto;text-align:center">
      <p style="color:#8a9bac;font-size:14px;letter-spacing:.14em;text-transform:uppercase">Password</p>
      <input id="pw" type="password" autocomplete="current-password"
        style="width:100%;padding:12px;background:#060c13;border:1px solid #1d3a52;border-radius:8px;color:#e8e6e1;font-size:16px;text-align:center">
      <button id="pwgo" style="margin-top:12px;padding:10px 28px;background:#123a5c;border:1px solid #2a5a86;border-radius:8px;color:#d6ecff;cursor:pointer">Enter</button>
      <p id="pwerr" style="color:#c97b7b;font-size:13px"></p></div>`;
    main.parentNode.insertBefore(gate, main);
    const tryPw=async()=>{
      if(await sha256(document.getElementById("pw").value)===hash){
        sessionStorage.setItem("sports-ok",hash); gate.remove(); unlock();
      } else document.getElementById("pwerr").textContent="Not quite.";
    };
    document.getElementById("pwgo").onclick=tryPw;
    document.getElementById("pw").addEventListener("keydown",e=>{if(e.key==="Enter")tryPw();});
  } else unlock();

  const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const fmtT=iso=>new Date(iso).toLocaleString([], {weekday:"short",month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
  function injList(team){
    const rows=team.injuries.filter(i=>i.impact_pts>0.05);
    if(!rows.length) return `<div class="inj"><span class="k">${esc(team.abbr)} injuries:</span> none material</div>`;
    return `<div class="inj"><span class="k">${esc(team.abbr)} injuries</span> (est. −${team.inj_adj.toFixed(1)} pts applied): `+
      rows.map(i=>`${esc(i.player)} <span class="k">${esc(i.pos)} · ${esc(i.status)}${i.type?" · "+esc(i.type):""} · −${i.impact_pts.toFixed(1)} pts (${esc(i.basis)})</span>`).join("; ")+`</div>`;
  }
  function gameCard(g){
    const ph=Math.round(g.p_home_win*100), pa=100-ph;
    const fav = ph>=pa ? g.home : g.away, fp=Math.max(ph,pa);
    const mkt = g.kalshi_total!=null ? g.kalshi_total : "—";
    const edge = g.edge ? `<span class="edge">◆ Kalshi edge spot: model ${g.edge.side} ${g.edge.strike} @ ${Math.round(g.edge.price*100)}¢ · model ${Math.round(g.edge.model_p*100)}% · +${g.edge.diff_pp}pp after fees · ${g.edge.pts>0?"+":""}${g.edge.pts} pts vs Kalshi total</span>` : "";
    const best = (!g.edge && g.kalshi_best) ? `<div class="inj k">Best Kalshi strike: ${g.kalshi_best.side} ${g.kalshi_best.strike} @ ${Math.round(g.kalshi_best.price*100)}¢, model ${Math.round(g.kalshi_best.model_p*100)}% (${g.kalshi_best.net_pp>0?"+":""}${g.kalshi_best.net_pp}pp after fees) — no edge flag</div>` : "";
    return `<article class="game">
      <div class="ghead"><span>${esc(g.away.name)} <span class="k">${esc(g.away.record)}</span> at ${esc(g.home.name)} <span class="k">${esc(g.home.record)}</span></span><span class="k">${fmtT(g.start)}</span></div>
      <div class="winbar" title="Win probability"><div class="away" style="width:${pa}%"></div><div class="home" style="width:${ph}%"></div></div>
      <div class="gnums">
        <div><b>${fp}%</b><span>${esc(fav.abbr)} win probability (model${g.kalshi_p_home_win!=null?` · Kalshi ${Math.round((ph>=pa?g.kalshi_p_home_win:1-g.kalshi_p_home_win)*100)}%`:""})</span></div>
        <div><b>${g.away.exp_pts}–${g.home.exp_pts}</b><span>expected score ${esc(g.away.abbr)}–${esc(g.home.abbr)}</span></div>
        <div><b>${g.model_total}</b><span>model total (±${g.sigma})</span></div>
        <div><b>${mkt}</b><span>Kalshi implied total${g.kalshi_stale?" (last good)":""}</span></div>
      </div>
      ${edge?`<div>${edge}</div>`:""}${best}
      ${g.mc?mcHtml(g):""}
      ${g.wx?`<div class="inj"><span class="k">Weather:</span> ${esc(g.wx)}</div>`:""}
      ${g.notes.length?`<div class="inj k">${esc(g.notes.join(" · "))}</div>`:""}
      ${injList(g.away)}${injList(g.home)}
    </article>`;
  }
  function mcHtml(g){
    const h=g.mc.hist, mx=Math.max(...h.bins);
    const bars=h.bins.map((b,i)=>{
      const mid=h.lo+h.width*(i+0.5);
      const over=g.kalshi_total!=null && mid>g.kalshi_total;
      return `<div title="${mid.toFixed(0)} pts: ${(100*b/g.mc.sims).toFixed(1)}%" style="flex:1;height:${Math.max(4,100*b/mx)}%;background:${over?"#9fc3e8":"#3d6f9e"};border-radius:2px 2px 0 0"></div>`;
    }).join("");
    return `<div class="inj"><span class="k">Monte Carlo</span> ${g.mc.sims} simulated games · total ${g.mc.p10}–${g.mc.p90} (middle 80%), median ${g.mc.p50} ±${g.mc.sd}`+
      (g.mc.p_over_market_mc!=null?` · over Kalshi total in ${Math.round(g.mc.p_over_market_mc*100)}% of sims`:"")+
      `<div style="display:flex;align-items:flex-end;gap:2px;height:44px;margin-top:6px">${bars}</div></div>`;
  }
  async function load(){
    const el=document.getElementById("games");
    try{
      const d=await (await fetch(window.SPORTS_DATA_URL+"?v="+Date.now())).json();
      document.getElementById("generated").textContent=
        "Model run "+new Date(d.generated).toLocaleString()+" · "+d.games.length+" games today + tomorrow · market = Kalshi ladders · ◆ = selective edge spot ("+d.games.filter(g=>g.edge).length+" of "+d.games.length+" games; most games: none)";
      el.innerHTML=d.games.map(gameCard).join("")||"<p>No upcoming games.</p>";
    }catch(e){ el.innerHTML="<p>Data unavailable right now.</p>"; }
  }
})();
