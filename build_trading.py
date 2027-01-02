#!/usr/bin/env python3
"""Trading forward shadow -> monitors/data/trading.json + ledger CSV.
Selective books + alpha paper books (results only). Paper only. Full forward trade history is kept (no truncation) so the
page can show cumulative results over time."""
import csv, json, subprocess, urllib.parse, urllib.request
from datetime import date, timedelta, datetime, timezone
from pathlib import Path
H=Path.home(); OUT=H/'workspace/homepage/monitors/data/trading.json'
LEDGER=H/'workspace/larry-williams/shadow_ledger.csv'
LAUNCH=date(2026,12,29); COST=2.0
BIN=H/'workspace/custom-connectors/custom.legacy-massive/bin/massive-api'

def massive(path):
    out=subprocess.run([str(BIN),'GET',path],capture_output=True,text=True,timeout=90)
    return json.loads(out.stdout).get('results',[]) or []

def daily(sym,days=60):
    end=date.today(); start=end-timedelta(days=days)
    rows=massive(f"/v2/aggs/ticker/{sym}/range/1/day/{start}/{end}?limit=50000&adjusted=true")
    bars=[]
    for r in rows:
        d=datetime.fromtimestamp(r['t']/1000,timezone.utc).date()
        bars.append(dict(date=d,o=r['o'],h=r['h'],l=r['l'],c=r['c']))
    return sorted(bars,key=lambda x:x['date'])

def first_trigger(sym,day,up,dn):
    rows=massive(f"/v2/aggs/ticker/{sym}/range/1/minute/{day}/{day}?limit=50000&adjusted=true")
    for r in rows:
        hu,hd=r['h']>=up,r['l']<=dn
        if hu and hd: return 0
        if hu: return 1
        if hd: return -1
    return 0

def vb(sym):
    bars=daily(sym); trades=[]; levels=None
    for i in range(1,len(bars)):
        prev,cur=bars[i-1],bars[i]; rng=prev['h']-prev['l']
        up,dn=cur['o']+0.5*rng,cur['o']-0.5*rng
        if cur['date']>=LAUNCH:
            hu,hd=cur['h']>=up,cur['l']<=dn; d=0; amb=False
            if hu and hd:
                d=first_trigger(sym,cur['date'],up,dn); amb=(d==0)
            elif hu: d=1
            elif hd: d=-1
            if d:
                entry=up if d>0 else dn
                net=d*(cur['c']/entry-1)*1e4-COST
                trades.append(dict(date=str(cur['date']),sym=sym,signal='VB',dir=d,
                    entry=round(entry,4),exit=cur['c'],net_bp=round(net,2),status='settled'))
            elif amb:
                trades.append(dict(date=str(cur['date']),sym=sym,signal='VB',dir=0,
                    entry='',exit=cur['c'],net_bp='',status='ambiguous'))
    if bars:
        last=bars[-1]; rng=last['h']-last['l']
        levels=dict(last_date=str(last['date']),last_close=last['c'],prior_range=round(rng,4),
                    note='Next session triggers = open ± '+str(round(0.5*rng,4)))
    return trades,levels

def cot_slv():
    q=urllib.parse.urlencode({'$limit':50000,'$order':'report_date_as_yyyy_mm_dd ASC',
      '$where':"futonly_or_combined='Combined' AND report_date_as_yyyy_mm_dd>='2025-06-01' AND cftc_contract_market_code='084691'"})
    req=urllib.request.Request(f'https://publicreporting.cftc.gov/resource/rxbv-e226.json?{q}',
        headers={'User-Agent':'Mozilla/5.0','Accept':'application/json'})
    rows=json.loads(urllib.request.urlopen(req,timeout=60).read())
    series=[]
    for r in rows:
        try: series.append((date.fromisoformat(r['report_date_as_yyyy_mm_dd'][:10]),
            (float(r['prod_merc_positions_long'])-float(r['prod_merc_positions_short']))/float(r['open_interest_all'])))
        except Exception: pass
    series=sorted(dict(series).items())
    idx=None
    if len(series)>=26:
        vals=[v for _,v in series[-26:]]; lo,hi=min(vals),max(vals)
        idx=round(100*(vals[-1]-lo)/(hi-lo),1) if hi>lo else None
    # trades: entry first session after Fri release, hold 5
    bars=daily('SLV',400); dates=[b['date'] for b in bars]; trades=[]; busy=-1
    for j in range(25,len(series)):
        vals=[v for _,v in series[j-25:j+1]]; lo,hi=min(vals),max(vals)
        if hi==lo: continue
        ix=100*(vals[-1]-lo)/(hi-lo); d=1 if ix>80 else (-1 if ix<20 else 0)
        if not d: continue
        release=series[j][0]+timedelta(days=3)
        cand=[i for i,dt in enumerate(dates) if dt>release]
        if not cand: continue
        i=cand[0]
        if dates[i]<LAUNCH or i<=busy: continue
        if i+4<len(bars):
            net=d*(bars[i+4]['c']/bars[i]['o']-1)*1e4-COST
            trades.append(dict(date=str(dates[i]),sym='SLV',signal='COT',dir=d,
                entry=bars[i]['o'],exit=bars[i+4]['c'],net_bp=round(net,2),status='settled'))
            busy=i+4
        else:
            trades.append(dict(date=str(dates[i]),sym='SLV',signal='COT',dir=d,
                entry=bars[i]['o'],exit='',net_bp='',status='open'))
            busy=i+4
    return trades,dict(index=idx,report_date=str(series[-1][0]) if series else None,
                       signal='long' if idx and idx>80 else ('short' if idx is not None and idx<20 else 'none'))

def summary(trades):
    s=[t for t in trades if t['status']=='settled']
    if not s: return dict(n=0,win=None,net_bp_per_trade=None,cum_bp=0)
    return dict(n=len(s),win=round(100*sum(1 for t in s if t['net_bp']>0)/len(s),1),
        net_bp_per_trade=round(sum(t['net_bp'] for t in s)/len(s),2),
        cum_bp=round(sum(t['net_bp'] for t in s),1))

META={
 'QQQ volatility breakout':dict(family='Selective books',launch='2026-12-29',cost_bp=2.0,
   rule='Open \u00b1 0.5\u00d7 prior-day range; first trigger wins, exit at close.'),
 'SPY volatility breakout':dict(family='Selective books',launch='2026-12-29',cost_bp=2.0,
   rule='Open \u00b1 0.5\u00d7 prior-day range; first trigger wins, exit at close.'),
 'SLV COT producer extremes':dict(family='Selective books',launch='2026-12-29',cost_bp=2.0,
   rule='Producer net/OI 26-week index >80 long / <20 short; enter first session after Friday release, hold 5 sessions.'),
 'SLV Anti (daily)':dict(family='Selective books',launch='2026-12-30',cost_bp=2.0,
   rule='3-10 oscillator Anti turn at close; entry next open, stop at signal-day extreme, exit close of 5th session.'),
 'GLD Anti (daily)':dict(family='Selective books',launch='2026-12-30',cost_bp=2.0,
   rule='3-10 oscillator Anti turn at close; entry next open, stop at signal-day extreme, exit close of 5th session.'),
 'BTC Anti (daily)':dict(family='Selective books',launch='2026-12-30',cost_bp=4.0,
   rule='3-10 oscillator Anti turn at close; entry next open, stop at signal-day extreme, exit close of 5th session.'),
 'SOL 80-20 (15m, R10/H24)':dict(family='Selective books',launch='2026-12-31',cost_bp=4.0,
   rule='80-20 setup on 15m bars (R=10), trigger next bar, entry following open, stop at trigger extreme, hold 24 bars (6h).'),
 'Smash reclaim + accumulation filter (15 ETFs)':dict(family='Selective books',launch='2027-01-02',cost_bp=2.0,
   rule='Smash bar closes beyond prior extreme; next session reclaim through its opposite extreme enters opposite (gap fill at open), exit next close. Only when 5-session accumulation/distribution change points in trade direction.'),
 'Monday dip, long-only (equity ETFs)':dict(family='Selective books',launch='2027-01-02',cost_bp=2.0,
   rule='Long-only: Monday opens below Friday close, buy Monday open, exit Tuesday close.'),
 'Daily blend (alpha, $100k paper)':dict(family='Alpha books',launch='2026-12-21',cost_bp=2.0,
   rule='Daily long-short paper book. Results only — signals and positions are not shown. Each row is one settled session.'),
 'K1 intraday (alpha, $100k paper)':dict(family='Alpha books',launch='2026-12-21',cost_bp=1.0,
   rule='Intraday long-short paper book. Results only — signals and positions are not shown. Each row is one settled session.'),
 'Sector vol-gate (alpha, $100k paper)':dict(family='Alpha books',launch='2026-12-28',cost_bp=1.0,
   rule='Intraday long-short paper book, traded only on gate-on days. Results only — signals and positions are not shown. Each row is one session.'),
}

def alpha_books():
    # Results only (Kelly Dec 30 2026): read settled session P&L/equity,
    # never signals/positions/universe files.
    books=[]
    def rows(path):
        with open(path,newline='') as f: return list(csv.DictReader(f))
    def book(name,hist,kill,trades,levels):
        return dict(name=name,hist=hist,levels=levels,summary=summary(trades),trades=trades,kill=kill)
    # Daily blend: net $ on $100k -> bp = net/10
    r=rows(H/'workspace/momentum-stocks/blend-live/daily.csv')
    t=[dict(date=x['date'],sym='',signal='session',dir=0,entry='',exit='',
            net_bp=round(float(x['net'])/10,2),status='settled') for x in r]
    books.append(book('Daily blend (alpha, $100k paper)','forward paper only; report gates 21/63/126 sessions',
      'Promotion discussion only at 126 sessions if Sharpe ≥0.5 @2bp; kill if gross ≤0 at 63.',t,
      dict(equity_usd=round(float(r[-1]['equity']),2) if r else 100000,sessions=len(r),gate=r[-1]['gate'] if r else 'TRACKING')))
    # K1: net1 is already bp at 1bp cost
    r=rows(H/'workspace/momentum-stocks/k1-live/daily.csv')
    t=[dict(date=x['date'],sym='',signal='session',dir=0,entry='',exit='',
            net_bp=round(float(x['net1']),2),status='settled') for x in r]
    books.append(book('K1 intraday (alpha, $100k paper)','forward paper only; report gates 21/63/126 sessions',
      'Pre-registered kill rule; underpowered early — no verdict until the gates.',t,
      dict(equity_usd=round(float(r[-1]['equity_net1']),2) if r else 100000,sessions=len(r),gate='TRACKING')))
    # Sector vol-gate: gross_bp per session (0 while gate off)
    r=rows(H/'workspace/momentum-stocks/sector-volgate-live/ledger.csv')
    st=json.loads((H/'workspace/momentum-stocks/sector-volgate-live/state.json').read_text())
    t=[dict(date=x['signal_date'],sym='',signal='session',dir=0,entry='',exit='',
            net_bp=round(float(x['gross_bp']),2),status='settled') for x in r]
    books.append(book('Sector vol-gate (alpha, $100k paper)','forward paper only; report gates 21/63/126 sessions',
      'Kill if gross ≤0 at 63 sessions.',t,
      dict(equity_usd=st.get('equity_1bp',100000),sessions=len(r),gate_on_days=st.get('gate_on_days',0),gate=st.get('gate','TRACKING'))))
    return books

def enrich(book):
    """Attach metadata, full-history stats and cumulative series."""
    book.update(META.get(book['name'],{}))
    trades=sorted(book['trades'],key=lambda t:(str(t.get('signal_date') or t.get('date') or ''),str(t.get('date') or '')))
    book['trades']=trades
    settled=[t for t in trades if t['status']=='settled' and t.get('net_bp')!='']
    cum=0.0; peak=0.0; maxdd=0.0; hist=[]
    for t in settled:
        cum+=float(t['net_bp']); peak=max(peak,cum); maxdd=min(maxdd,cum-peak)
        t['cum_bp']=round(cum,1)
        hist.append(dict(date=str(t.get('exit_date') or t['date']),cum_bp=round(cum,1)))
    wins=[float(t['net_bp']) for t in settled if float(t['net_bp'])>0]
    losses=[float(t['net_bp']) for t in settled if float(t['net_bp'])<=0]
    book['history']=hist
    book['summary'].update(
        open_n=sum(1 for t in trades if t['status']=='open'),
        pending_n=sum(1 for t in trades if t['status']=='pending'),
        ambiguous_n=sum(1 for t in trades if t['status']=='ambiguous'),
        avg_win_bp=round(sum(wins)/len(wins),1) if wins else None,
        avg_loss_bp=round(sum(losses)/len(losses),1) if losses else None,
        profit_factor=round(sum(wins)/abs(sum(losses)),2) if losses and sum(losses)!=0 else None,
        max_drawdown_bp=round(maxdd,1),
        best_bp=max((float(t['net_bp']) for t in settled),default=None),
        worst_bp=min((float(t['net_bp']) for t in settled),default=None),
        last_settled=str(settled[-1].get('exit_date') or settled[-1]['date']) if settled else None)
    return book


def main():
    books=[]
    try:
        for sym,hist in [('QQQ','+17.8bp/trade n=641 win 60%'),('SPY','+8.2bp/trade n=654')]:
            t,lev=vb(sym); books.append(dict(name=f'{sym} volatility breakout',hist=hist,
                levels=lev,summary=summary(t),trades=t,
                kill='Kill at ≥40 trades if net≤0 or win<50%; early kill cum <−300bp. Report 21/63 sessions.'))
        t,lev=cot_slv(); books.append(dict(name='SLV COT producer extremes',
            hist='+88.8bp/5d n=71 win 55% E=1.32 t=1.48',levels=lev,summary=summary(t),trades=t,
            kill='Kill at ≥20 trades or 12mo if net≤0; early kill cum <−500bp.'))
    except Exception as e:
        if OUT.exists(): print('trading: fetch failed, keeping last-good',e); return
        raise
    # Selective shadows (frozen Dec 30 2026, Kelly approved): Anti SLV/GLD/BTC
    # daily + SOL 80-20 15m. Own ledgers; failure here must not kill the first books.
    import importlib.util
    for name,path in [('raschke_shadow',H/'workspace/raschke/shadow.py'),
                      ('raschke_sol_shadow',H/'workspace/raschke-15m/shadow_sol.py')]:
        try:
            spec=importlib.util.spec_from_file_location(name,path)
            mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
            books+=mod.run()
        except Exception as e:
            print('trading: raschke shadow failed, skipping',name,e)
    # Forward books frozen Jan 1 2027 (Kelly directive): Smash reclaim +
    # accumulation filter (15 ETFs), Monday dip long-only. Own ledgers;
    # failure must not kill other books (runner keeps last-good rows).
    try:
        spec=importlib.util.spec_from_file_location(
            'forward_books',H/'workspace/larry-williams/forward_books.py')
        mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
        books+=mod.run()
    except Exception as e:
        print('trading: forward books failed, skipping',e)
    try:
        books+=alpha_books()
    except Exception as e:
        print('trading: alpha books failed, skipping',e)
    for b in books: b['name']=b['name'].replace(' Raschke','')
    books=[enrich(b) for b in books]
    data=dict(generated=datetime.now(timezone.utc).isoformat(),launch=str(LAUNCH),books=books)
    OUT.write_text(json.dumps(data,indent=1))
    all_t=[t for b in books[:3] for t in b['trades']]
    with open(LEDGER,'w',newline='') as f:
        w=csv.DictWriter(f,fieldnames=['date','sym','signal','dir','entry','exit','net_bp','status'])
        w.writeheader(); w.writerows({k:t.get(k,'') for k in w.fieldnames} for t in all_t)
    print('trading.json',[(b['name'],b['summary']) for b in books])

if __name__=='__main__': main()
