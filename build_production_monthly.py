#!/usr/bin/env python3
"""Monthly regional production for output bar charts.

Oil: JODI-Oil monthly crude production by country (reported, ~2-month lag),
grouped to regions. Major non-reporters (Russia, Iran, Iraq, UAE) are an
explicit constant estimate at 2024 annual rates, labelled in the output.
Grains: production is an annual harvest; there is no monthly production
series. USDA PSD annual totals are allocated to typical harvest months
(USDA crop-calendar timing) -- labelled harvest-month allocation, not
measured monthly output.
"""
import csv, io, json, urllib.request, collections, datetime, os
BASE=os.path.dirname(os.path.abspath(__file__))
OUT=os.path.join(BASE,'monitors/data/production_monthly.json')

REGIONS=[('Middle East',{'SA','KW','QA','OM','BH','YE','SY','JO','LB','IL'},'#4aa8ff'),
 ('North America',{'US','CA','MX'},'#6fd0ff'),
 ('Russia & Caspian',{'KZ','AZ','TM','UZ','GE'},'#8b7fd4'),
 ('Asia',{'CN','IN','ID','MY','TH','VN','PK','BD','PH','MM','BN','SG'},'#9fb0ff'),
 ('South America',{'BR','AR','CO','EC','PE','VE','GY','BO','CL'},'#7fe0d4'),
 ('Rest of world',set(),'#33506b')]
# 2024 annual crude rates (Mbbl/d) for JODI non-reporters, by region index
NONREPORT={0:4.4+4.0+3.4, 2:9.9}  # Iran+Iraq+UAE ; Russia

def fetch_jodi():
    now=datetime.date.today()
    data={}
    for fn in [str(now.year-1), f'primaryyear{now.year}']:
        u=f'https://www.jodidata.org/_resources/files/downloads/oil-data/annual-csv/primary/{fn}.csv'
        raw=urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'Mozilla/5.0'}),timeout=90).read().decode()
        for r in csv.DictReader(io.StringIO(raw)):
            if r['ENERGY_PRODUCT']=='CRUDEOIL' and r['FLOW_BREAKDOWN']=='INDPROD' \
               and r['UNIT_MEASURE']=='KBD' and r['OBS_VALUE'] not in ('-','x',''):
                data.setdefault(r['TIME_PERIOD'],{})[r['REF_AREA']]=float(r['OBS_VALUE'])/1000
    return data

def oil_series():
    data=fetch_jodi()
    # latest month with >=50 reporting countries (coverage guard vs lag)
    months=sorted(m for m,c in data.items() if len(c)>=50)
    last6=months[-6:]
    hist=[]; reporters=[]; imputed=[]
    allmonths=sorted(data)
    for m in last6:
        vals=[0.0]*6; imp=0.0
        # carry forward each country's last report within 3 months:
        # late reporters (e.g. Brazil) are gaps, not production collapses
        eff={}
        for pm in allmonths:
            if pm>m: break
            for code,v in data[pm].items(): eff[code]=(pm,v)
        for code,(pm,v) in eff.items():
            age=(int(m[:4])-int(pm[:4]))*12+int(m[5:])-int(pm[5:])
            if age>3: continue
            if age>0: imp+=v
            idx=next((i for i,(_,codes,_) in enumerate(REGIONS) if code in codes),5)
            vals[idx]+=v
        for i,est in NONREPORT.items(): vals[i]+=est
        hist.append([round(v,2) for v in vals]); reporters.append(len(data[m]))
        imputed.append(round(imp,2))
    base=[round(sum(h[i] for h in hist[-3:])/3,2) for i in range(6)]
    return {'unit':'Mbbl/d crude','months':last6,'history':hist,
      'regions':[{'name':n,'color':c} for n,_,c in REGIONS],
      'projected_base':[base]*6,'reporters':reporters,
      'carried_forward_mbbl_d':imputed,
      'source':'JODI-Oil monthly crude production by country, grouped; '
               'Russia/Iran/Iraq/UAE do not report to JODI and are held at '
               '2024 annual rates (~19 Mbbl/d estimated, inside Middle East '
               'and Russia & Caspian segments). Crude only, excludes NGLs/'
               'biofuels. Reporting lag ~2 months; latest month shown is '
               'the last with 50+ reporting countries.',
      'nonreporting_estimate_mbbl_d':round(sum(NONREPORT.values()),1)}

# Typical harvest-month shares (% of annual crop harvested that month),
# USDA crop-calendar timing for the dominant producers in each region.
HARVEST={
 'corn':{ # North America, China, South America, Europe&Black Sea, Asia ex-China, Rest
  0:{8:5,9:15,10:45,11:30,12:5}, 1:{8:10,9:35,10:50,11:5},
  2:{2:5,3:10,4:15,5:15,6:20,7:20,8:10,9:5}, 3:{8:10,9:25,10:45,11:20},
  4:{1:10,2:10,9:15,10:30,11:25,12:10},
  5:{1:8,2:8,3:10,4:10,5:8,6:8,7:8,8:10,9:10,10:10,11:6,12:4}},
 'wheat':{ # Asia, Europe&Black Sea, North America, Oceania, South America, Rest
  0:{3:25,4:35,5:20,6:15,7:5}, 1:{6:15,7:45,8:30,9:10},
  2:{6:20,7:35,8:30,9:15}, 3:{11:25,12:45,1:25,2:5},
  4:{10:5,11:30,12:45,1:20},
  5:{1:8,2:6,3:8,4:10,5:12,6:14,7:14,8:10,9:6,10:4,11:4,12:4}}}
GRAIN_REGIONS={
 'corn':[('North America',['United States','Canada','Mexico'],'#6fd0ff'),
  ('China',['China'],'#4aa8ff'),('South America',['Brazil','Argentina'],'#7fe0d4'),
  ('Europe & Black Sea',['European Union','Ukraine','Russia'],'#8b7fd4'),
  ('Asia ex-China',['India','Indonesia','Pakistan'],'#9fb0ff'),
  ('Rest of world',[],'#33506b')],
 'wheat':[('Asia',['China','India','Pakistan'],'#4aa8ff'),
  ('Europe & Black Sea',['European Union','Russia','Ukraine','United Kingdom'],'#8b7fd4'),
  ('North America',['United States','Canada'],'#6fd0ff'),
  ('Oceania',['Australia'],'#7fe0d4'),('South America',['Argentina'],'#a9b8ff'),
  ('Rest of world',[],'#33506b')]}

def grain_series(crop,supply):
    d=supply['crops'][crop]
    annual=[]
    for name,countries,_ in GRAIN_REGIONS[crop]:
        annual.append(sum(next((r['prod_mmt'] for r in d['top'] if r['country']==c),0)
                          for c in countries))
    annual[-1]=d['world_prod_mmt']-sum(annual[:-1])
    today=datetime.date.today()
    # past 6 complete months, projected next 6
    def shift(y,m,k):
        m+=k; y+=(m-1)//12; m=(m-1)%12+1; return y,m
    past=[shift(today.year,today.month,k) for k in range(-6,0)]
    fut=[shift(today.year,today.month,k) for k in range(0,6)]
    def alloc(months):
        return [[round(annual[i]*HARVEST[crop][i].get(m,0)/100,1) for i in range(6)]
                for _,m in months]
    return {'unit':'MMT harvested in month','annual_mmt':[round(a,1) for a in annual],
      'regions':[{'name':n,'color':c} for n,_,c in GRAIN_REGIONS[crop]],
      'months':[f'{y}-{m:02d}' for y,m in past],'history':alloc(past),
      'projected_months':[f'{y}-{m:02d}' for y,m in fut],
      'projected_base':alloc(fut),
      'source':'USDA PSD annual production allocated to typical harvest '
               'months (USDA crop calendars). Grain production is an annual '
               'harvest -- no measured monthly production series exists; '
               'bars show when the crop comes off the field, so harvest '
               'months tower over planting months. Stocks and trade smooth '
               'delivered supply between harvests.'}

def main():
    supply=json.load(open(os.path.join(BASE,'monitors/data/supply.json')))
    out={'generated':datetime.date.today().isoformat(),
         'oil':oil_series(),
         'corn':grain_series('corn',supply),
         'wheat':grain_series('wheat',supply)}
    json.dump(out,open(OUT,'w'),indent=1)
    print('oil months',out['oil']['months'],'totals',
          [round(sum(h),1) for h in out['oil']['history']])
    for c in ('corn','wheat'):
        print(c,'past totals',[round(sum(h)) for h in out[c]['history']],
              'proj',[round(sum(h)) for h in out[c]['projected_base']])

if __name__=='__main__': main()
