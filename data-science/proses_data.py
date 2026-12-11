"""Gain Circle Coffee ASAH 2026 | reproducible data preparation.
Uses only Python stdlib. Never asserts downloaded public synthetic data is owner data.
Input files expected in same directory. All FX source currencies are unverified
assumptions and use frozen 2026-11-27 reference FX, NOT historical rates.
"""
from pathlib import Path
import os
from datetime import datetime, date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from collections import defaultdict, Counter
import csv, io, zipfile, json, random, statistics, hashlib, math

BASE=Path(os.environ.get('GAIN_INPUT_DIR', Path(__file__).resolve().parent)).resolve()
OUT=Path(os.environ.get('GAIN_OUTPUT_DIR', Path(__file__).resolve().parent / 'hasil_proses')).resolve()
OUT.mkdir(parents=True, exist_ok=True)
(OUT / 'Data Sumber IDR').mkdir(exist_ok=True)
FX_DATE='2026-11-27'
FX={
 'COFFEE_FINANCE':('USD', Decimal('18300'), 'UNVERIFIED assumed USD, CSV does not declare currency'),
 'COFFEE_BC_ALTERNATE':('CAD', Decimal('12917.4'),'UNVERIFIED assumed CAD from BC payroll fields (CPP, EI, provincial tax)'),
 'SME_RISK':('USD', Decimal('18300'),'UNVERIFIED assumed USD, currency absent; unrelated SMEs'),
 'RESTAURANT_SALES':('MYR', Decimal('4457.95'),'UNVERIFIED assumed MYR from menu and source value scale'),
 'RESTAURANT_INVENTORY':('INR', Decimal('197.71'),'UNVERIFIED assumed INR from items and source value scale'),
}
SOURCE_NAMES={
 'COFFEE_FINANCE':'Coffee Shop Financial (Gabrielle Charlton / public synthetic)',
 'COFFEE_BC_ALTERNATE':'Additional payroll BC (unlinked / quarantined)',
 'SME_RISK':'SME Financial Forecasting (external synthetic)',
 'RESTAURANT_SALES':'Restaurant Sales (external restaurant records)',
 'RESTAURANT_INVENTORY':'Restaurant Inventory 100 Days (external stock)',
}
URLS={
 'COFFEE_FINANCE':'https://www.kaggle.com/datasets/gabriellecharlton/coffee-shop-financial-dataset-synthetic-2022-2023',
 'COFFEE_BC_ALTERNATE':'Same provided ZIP: archive/gusto_payroll_bc.csv (relationship unverified)',
 'SME_RISK':'Uploaded SME_Financial_Forecasting.csv; originating Kaggle URL unverified',
 'RESTAURANT_SALES':'Uploaded restaurant_sales_data.csv; originating Kaggle URL unverified',
 'RESTAURANT_INVENTORY':'https://www.kaggle.com/datasets/sujaldhanwani/restaurant-inventory-management-dataset-100-days',
}

def round_rp(x):
 if x is None or x=='':return ''
 return int((Decimal(str(x))*Decimal('1')).quantize(Decimal('1'),rounding=ROUND_HALF_UP))
def decimal_val(x):
 if x is None or str(x).strip()=='':return Decimal('0')
 return Decimal(str(x).strip().replace(',',''))
def idr(x,group):
 return round_rp(decimal_val(x)*FX[group][1])
def doc_id(text):
 return hashlib.sha256(('gaincircle_public_modeling_v1|'+str(text)).encode()).hexdigest()[:12]
def date_iso(v):
 v=str(v)
 try:return date.fromisoformat(v).isoformat()
 except: return datetime.strptime(v,'%m/%d/%Y').date().isoformat()
def csv_read(path, z=None):
 if z is None:txt=Path(path).read_text(encoding='utf-8-sig')
 else:txt=z.read(path).decode('utf-8-sig')
 return list(csv.DictReader(io.StringIO(txt)))
def out_csv(path, rows, cols):
 with open(path,'w',encoding='utf-8-sig',newline='') as fp:
  writer=csv.DictWriter(fp,fieldnames=cols,extrasaction='ignore');writer.writeheader();writer.writerows(rows)

MASTER_COLS=['record_id','source_group','source_file','source_row','business_id','entity_id','event_date','granularity','record_type','category','item_name','quantity','unit',
 'source_currency_assumed','currency_verification','fx_idr_per_unit','fx_reference_date','source_primary_amount','primary_amount_idr',
 'revenue_idr','expense_incurred_idr','cogs_idr','operating_cost_idr','payroll_idr','cash_inflow_idr','cash_outflow_idr',
 'sales_unit_price_idr','ingredient_unit_cost_idr','ingredient_estimated_total_idr','stock_unit_price_idr','stock_value_idr','stock_usage_value_idr',
 'sme_total_expenses_idr','sme_cash_inflow_idr','sme_cash_outflow_idr','sme_net_cash_flow_idr','sme_risk_label_original',
 'original_currency_assumption_is_verified','allowed_for_financial_aggregation','quality_flag','processing_note']
rows_master=[]
rows_original=defaultdict(list)
quality=Counter()


def add(group,file,i,business_id,entity_id,event_date,kind,category='', item='',qty='',unit='', primary='',metrics=None,allowed=False,quality_flag='OK',note='',granularity='row'):
 ccy, rate,reason = FX[group]; metrics=metrics or {}
 out={
  'record_id':f'{group[:3]}-{doc_id(file)}-{i:05d}', 'source_group':group,'source_file':file,'source_row':i,
  'business_id':business_id,'entity_id':entity_id,'event_date':event_date,'granularity':granularity,'record_type':kind,
  'category':category,'item_name':item,'quantity':qty,'unit':unit,'source_currency_assumed':ccy,'currency_verification':'UNVERIFIED',
  'fx_idr_per_unit':float(rate),'fx_reference_date':FX_DATE,'source_primary_amount':str(primary) if primary!='' else '',
  'primary_amount_idr':idr(primary,group) if primary!='' else '',
  'original_currency_assumption_is_verified':'NO', 'allowed_for_financial_aggregation':'YES' if allowed else 'NO',
  'quality_flag':quality_flag, 'processing_note':note,
 }
 for k,v in metrics.items():out[k]=v
 rows_master.append(out)
 quality[(group,quality_flag)]+=1
 return out

z=zipfile.ZipFile(BASE/'archive.zip')
coffee_prefix='archive/coffee_shop_financial_dataset/'
files_fin=['checking_account_main.csv','checking_account_secondary.csv','credit_card_account.csv','gusto_payroll.csv']
source_counts={}

for fname in files_fin:
 source=z.read(coffee_prefix+fname).decode('utf-8-sig')
 source_data=list(csv.DictReader(io.StringIO(source)))
 source_counts[fname]=len(source_data)
 for i,r in enumerate(source_data,1):
  orig={'source_row_number':i,**r}
  if fname=='gusto_payroll.csv':
   metrics={'payroll_idr':idr(r['amount'],'COFFEE_FINANCE'), 'expense_incurred_idr':idr(r['amount'],'COFFEE_FINANCE'),'cash_outflow_idr':idr(r['amount'],'COFFEE_FINANCE')}
   typ='PAYROLL_PAYMENT';cat=r['type'];primary=r['amount'];dt=date_iso(r['pay_date']);business_id='PUBLIC_COFFEE_MAIN'
   entity=doc_id(r['employee_id']);allow=True; note='Detail payroll counted as an expense once; internal payroll funding NOT counted. Personal names omitted.'
   orig.update({'amount_idr':idr(r['amount'],'COFFEE_FINANCE'),'currency_assumed':'USD (unverified)'})
   orig.pop('employee_name',None);orig['employee_id_anonymized']=entity;orig.pop('employee_id',None)
  elif fname=='checking_account_main.csv':
   dt=date_iso(r['date']);primary=r['amount'];business_id='PUBLIC_COFFEE_MAIN';entity=business_id;cat=r['category']
   val=idr(primary,'COFFEE_FINANCE')
   if r['type']=='Credit' and cat=='Sales Revenue':
    typ='SALES_DEPOSIT';metrics={'revenue_idr':val,'cash_inflow_idr':val};allow=True;note='Revenue credit; assumed cash received.'
   elif r['type']=='Debit':
    typ='EXPENSE_PAYMENT';metrics={'expense_incurred_idr':val,'cash_outflow_idr':val}
    if cat=='COGS':metrics['cogs_idr']=val
    else:metrics['operating_cost_idr']=val
    allow=True;note='Main checking debit; counted once as operating cost / COGS.'
   else:
    typ='UNCLASSIFIED_BANK_TXN';metrics={};allow=False;note='Requires review; excluded from financial totals.'
   orig['amount_idr']=val;orig['balance_idr_account_only']=idr(r['balance'],'COFFEE_FINANCE');orig['currency_assumed']='USD (unverified)'
  elif fname=='checking_account_secondary.csv':
   dt=date_iso(r['date']);primary=r['amount'];business_id='PUBLIC_COFFEE_MAIN';entity=business_id;cat=r['category']
   typ='INTERNAL_TRANSFER_OR_PAYROLL_FUNDING';metrics={};allow=False;note='Excluded from expenses: secondary transfer / payroll funding can double count payroll.'
   orig['amount_idr']=idr(r['amount'],'COFFEE_FINANCE');orig['balance_idr_account_only']=idr(r['balance'],'COFFEE_FINANCE');orig['currency_assumed']='USD (unverified)'
  elif fname=='credit_card_account.csv':
   dt=date_iso(r['date']);primary=r['amount'];business_id='PUBLIC_COFFEE_MAIN';entity=business_id;cat=r['category']
   val=idr(primary,'COFFEE_FINANCE')
   if r['type']=='Debit' and cat!='Payment':
    typ='CREDIT_CARD_PURCHASE';metrics={'expense_incurred_idr':val,'operating_cost_idr':val};allow=True; note='Accrued spending, NOT bank cash payment. CC settlement NOT added again.'
   else:
    typ='CREDIT_CARD_SETTLEMENT';metrics={};allow=False;note='Liability settlement; excluded from expenses to avoid double counting.'
   orig['amount_idr']=val;orig['balance_idr_account_only']=idr(r['balance'],'COFFEE_FINANCE');orig['currency_assumed']='USD (unverified)'
  add('COFFEE_FINANCE',fname,i,business_id,entity,dt,typ,cat,primary=primary,metrics=metrics,allowed=allow,note=note)
  rows_original[fname].append(orig)

# Distinct unverified BC payroll file in ZIP. Never merge with the main coffee payroll.
filename='gusto_payroll_bc.csv'
try:
 bc=csv_read('archive/'+filename,z)
except UnicodeDecodeError:
 bc=list(csv.DictReader(io.StringIO(z.read('archive/'+filename).decode('cp1252'))))
source_counts[filename]=len(bc)
for i,r in enumerate(bc,1):
 v=idr(r['Gross_Pay'],'COFFEE_BC_ALTERNATE')
 add('COFFEE_BC_ALTERNATE',filename,i,'PUBLIC_COFFEE_BC_UNLINKED',doc_id(r['Employee_ID']),date_iso(r['Pay_Date']),'ALTERNATE_PAYROLL_UNLINKED',r['Role'],primary=r['Gross_Pay'],metrics={},quality_flag='QUARANTINE',note='Canadian-style payroll, inconsistent with main Gusto record. Not included in training or financial aggregation.')
 rr={'source_row_number':i,**{k:vv for k,vv in r.items() if k not in ['Employee_Name','Employee_ID']},'employee_id_anonymized':doc_id(r['Employee_ID']),'currency_assumed':'CAD (unverified)'}
 for k in ['Gross_Pay','Federal_Tax','Provincial_Tax','CPP','EI','Other_Deductions','Net_Pay','Employer_CPP','Employer_EI','Tips','Travel_Reimbursement']:
  rr[k+'_idr']=idr(r[k],'COFFEE_BC_ALTERNATE')
 rows_original[filename].append(rr)

sme=csv_read(BASE/'SME_Financial_Forecasting.csv')
source_counts['SME_Financial_Forecasting.csv']=len(sme)
for i,r in enumerate(sme,1):
 group='SME_RISK';b_id='PUBLIC_'+r['SME_ID']; dt=date_iso(r['Date'])
 sale=idr(r['Sales_Revenue'],group);ex=idr(r['Total_Expenses'],group);ins=idr(r['Cash_Inflow'],group);out=idr(r['Cash_Outflow'],group);net=idr(r['Net_Cash_Flow'],group)
 add(group,'SME_Financial_Forecasting.csv',i,b_id,b_id,dt,'SME_FINANCIAL_SNAPSHOT','external risk',primary=r['Sales_Revenue'],metrics={
  'revenue_idr':sale,'sme_total_expenses_idr':ex,'sme_cash_inflow_idr':ins,'sme_cash_outflow_idr':out,'sme_net_cash_flow_idr':net,'sme_risk_label_original':r['Financial_Risk_Level']},
  allowed=False,quality_flag='REFERENCE_ONLY',note='External SME observations; do not map risk labels to Gain Circle status; source currency unknown.',granularity='SME daily observation (not continuous per entity)')
 rr={'source_row_number':i,**r,'currency_assumed':'USD (unverified)'}
 for k in ['Sales_Revenue','Total_Expenses','Cash_Inflow','Cash_Outflow','Net_Cash_Flow']:
  rr[k+'_idr']=idr(r[k],group)
 rows_original['SME_Financial_Forecasting.csv'].append(rr)

sales=csv_read(BASE/'restaurant_sales_data.csv')
source_counts['restaurant_sales_data.csv']=len(sales)
for i,r in enumerate(sales,1):
 group='RESTAURANT_SALES';id='PUBLIC_RESTAURANT_'+str(r['restaurant_id']).zfill(3);dt=date_iso(r['date']);qty=decimal_val(r['quantity_sold'])
 price=idr(r['actual_selling_price'],group);cost=idr(r['typical_ingredient_cost'],group);market=idr(r['observed_market_price'],group)
 valid=qty>0
 rev=idr(decimal_val(r['actual_selling_price'])*qty,group) if valid else ''
 ingredient=idr(decimal_val(r['typical_ingredient_cost'])*qty,group) if valid else ''
 add(group,'restaurant_sales_data.csv',i,id,id,dt,'MENU_SALES_ESTIMATE',r['restaurant_type'],r['menu_item_name'],float(qty),'item',r['actual_selling_price'],{
  'revenue_idr':rev,'sales_unit_price_idr':price,'ingredient_unit_cost_idr':cost,'ingredient_estimated_total_idr':ingredient},
  False,'OK' if valid else 'ZERO_OR_NEGATIVE_QUANTITY',
  'Independent restaurant/menu. Revenue and ingredient costs are computed estimates; not actual Gain Circle receipts; quantity <=0 excluded from computed totals.' if not valid else 'External restaurant; revenue and cost estimated as qty times unit price; NOT actual cash / business expense.')
 rr={'source_row_number':i,**r,'date_iso':dt,'currency_assumed':'MYR (unverified)','unit_price_idr':price,'market_price_idr':market,'ingredient_unit_cost_idr':cost,'estimated_revenue_idr':rev,'estimated_ingredient_cost_idr':ingredient,'quality_flag':'OK' if valid else 'ZERO_OR_NEGATIVE_QUANTITY'}
 rows_original['restaurant_sales_data.csv'].append(rr)

inv=csv_read(BASE/'restaurant_inventory_100days.csv')
source_counts['restaurant_inventory_100days.csv']=len(inv)
for i,r in enumerate(inv,1):
 group='RESTAURANT_INVENTORY';b_id='PUBLIC_RESTAURANT_INVENTORY';dt=date_iso(r['Date']);up=decimal_val(r['Price_per_Unit'])
 price=idr(up,group);stock_val=idr(up*decimal_val(r['Current_Stock']),group);usage_val=idr(up*decimal_val(r['Daily_Usage']),group)
 below=decimal_val(r['Current_Stock'])<decimal_val(r['Reorder_Level'])
 add(group,'restaurant_inventory_100days.csv',i,b_id,'ITEM_'+r['Item_ID'],dt,'INVENTORY_SNAPSHOT',r['Category'],r['Item_Name'],r['Daily_Usage'],r['Unit'],r['Price_per_Unit'],{
  'stock_unit_price_idr':price,'stock_value_idr':stock_val,'stock_usage_value_idr':usage_val},False,'LOW_STOCK' if below else 'OK',
  'Estimated inventory valuation / material usage, NOT cash outflow; mixed restaurant ingredients, not all relevant for coffee.')
 rr={'source_row_number':i,**r,'currency_assumed':'INR (unverified)','price_per_unit_idr':price,'stock_value_idr_est':stock_val,'daily_usage_value_idr_est':usage_val,'below_reorder_level':below}
 rows_original['restaurant_inventory_100days.csv'].append(rr)

p_master=OUT/'data_gabungan.csv'
out_csv(p_master,rows_master,MASTER_COLS)

# Record-level IDR converted inputs (same original row counts; numeric original preserved)
source_file_paths=[]
for name,records in rows_original.items():
 source_file_names = {'SME_Financial_Forecasting.csv':'keuangan_umkm_idr.csv','checking_account_main.csv':'rekening_utama_idr.csv','checking_account_secondary.csv':'rekening_pendukung_idr.csv','credit_card_account.csv':'kartu_kredit_idr.csv','gusto_payroll.csv':'penggajian_idr.csv','gusto_payroll_bc.csv':'penggajian_alternatif_idr.csv','restaurant_inventory_100days.csv':'persediaan_idr.csv','restaurant_sales_data.csv':'penjualan_restoran_idr.csv'}
 path=OUT/'Data Sumber IDR'/source_file_names[name]
 headers=list(dict.fromkeys(key for d in records for key in d.keys()))
 out_csv(path,records,headers);source_file_paths.append(path)

# Financial weekly model-ready for observed public synthetic coffee, not actual business.
weekly=defaultdict(lambda:{'revenue_idr':0,'expense_idr':0,'cogs_idr':0,'payroll_idr':0,'operating_cost_idr':0,'bank_cash_in_idr':0,'known_cash_out_idr':0,'revenue_dates':set(),'source_rows':0})
for r in rows_master:
 if r['source_group']!='COFFEE_FINANCE' or r['allowed_for_financial_aggregation']!='YES': continue
 d=date.fromisoformat(r['event_date']);m=d-timedelta(days=d.weekday());w=weekly[m]
 w['source_rows']+=1
 for k,targ in [('revenue_idr','revenue_idr'),('expense_incurred_idr','expense_idr'),('cogs_idr','cogs_idr'),('payroll_idr','payroll_idr'),('operating_cost_idr','operating_cost_idr'),('cash_inflow_idr','bank_cash_in_idr'),('cash_outflow_idr','known_cash_out_idr')]:
  if r.get(k,'')!='':w[targ]+=int(r[k])
 if r['record_type']=='SALES_DEPOSIT':w['revenue_dates'].add(r['event_date'])

WEEKLY_COLS=['business_id','week_start','week_end','observed_revenue_days','complete_calendar_week','revenue_7d_idr','expense_7d_idr','cogs_7d_idr','payroll_7d_idr','operating_7d_idr','known_cash_inflow_7d_idr','known_cash_outflow_7d_idr','expense_revenue_ratio','net_operating_margin_proxy_idr','revenue_change_vs_previous_week','payroll_payment_week','source_records','status_label_demo','label_basis','source_type','currency_basis']
obs_weekly=[]
prev=None
for k,w in sorted(weekly.items()):
 rev=w['revenue_idr']; ex=w['expense_idr']; ratio=round(ex/rev,6) if rev>0 else ''
 full=len(w['revenue_dates'])==7
 if not full or rev==0:label='BELUM_ADA_DATA'
 else:label='SEHAT' if ratio<=.7 else ('WASPADA' if ratio<=.9 else 'KRITIS')
 ob={'business_id':'PUBLIC_COFFEE_MAIN', 'week_start':k.isoformat(), 'week_end':(k+timedelta(days=6)).isoformat(),
     'observed_revenue_days':len(w['revenue_dates']),'complete_calendar_week':'YES' if full else 'NO',
     'revenue_7d_idr':rev,'expense_7d_idr':ex,'cogs_7d_idr':w['cogs_idr'],'payroll_7d_idr':w['payroll_idr'],
     'operating_7d_idr':w['operating_cost_idr'],'known_cash_inflow_7d_idr':w['bank_cash_in_idr'],
     'known_cash_outflow_7d_idr':w['known_cash_out_idr'],'expense_revenue_ratio':ratio,
     'net_operating_margin_proxy_idr':rev-ex, 'revenue_change_vs_previous_week':round((rev/prev-1),6) if prev and prev>0 and full else '',
     'payroll_payment_week':'YES' if w['payroll_idr']>0 else 'NO','source_records':w['source_rows'],'status_label_demo':label,
     'label_basis':'PROVISIONAL 70/90 expense/revenue (not owner-approved)','source_type':'PUBLIC_SYNTHETIC_COFFEE',
     'currency_basis':'USD assumed x 18300 IDR / reference 2026-11-27; not historical or actual local pricing'}
 obs_weekly.append(ob);prev=rev if full else None
p_week=OUT/'keuangan_mingguan.csv'
out_csv(p_week,obs_weekly,WEEKLY_COLS)

# Additional synthetic (never owner claims) group-isolated scenario rows for 3-class demo next-week classification.
# Three sources inform the scenarios: coffee weekly revenue variation, external restaurant ingredient/unit cost ratios,
# and inventory waste/seasonal factors. SME risk label stays external and un-relabelled.
rng=random.Random(264)
base_revenues=[x['revenue_7d_idr'] for x in obs_weekly if x['complete_calendar_week']=='YES']
base_med=statistics.median(base_revenues)
menu_cost_ratios=[float(decimal_val(r['typical_ingredient_cost'])/decimal_val(r['actual_selling_price']))
                  for r in sales if decimal_val(r['actual_selling_price'])>0 and decimal_val(r['quantity_sold'])>0 and r['restaurant_type'] in {'Cafe','Kopitiam'}]
menu_cost_median=statistics.median(menu_cost_ratios)
waste_median=statistics.median([float(r['Waste_Percentage']) for r in inv])/100
seasonal_factors=[float(r['Seasonal_Factor']) for r in inv]
media_seasonal=statistics.median(seasonal_factors)
profiles=['STABLE_LOW_COST','BORDERLINE','STRESSED']
scenarios=[]
for b in range(1,19):
    scenario_id=f'DEMO_CAFE_{b:02d}'
    profile=profiles[(b-1)%3]
    # base_median normalized by separate explicit coffee-size scale; not a real FX conversion
    startup_scale=0.075+(.02*rng.random())
    base_rev=base_med*startup_scale*(.6+.8*rng.random())
    revenue_last=base_rev
    cost_level={'STABLE_LOW_COST':.52,'BORDERLINE':.81,'STRESSED':1.01}[profile]
    last_cost_level=cost_level
    obs=[]
    for wi in range(44):
        wstart=date(2026,1,5)+timedelta(weeks=wi)
        wave=1+.08*math.sin(2*math.pi*wi/12.0+(b/3.0))
        inventory_season=seasonal_factors[(wi*11+b*7)%len(seasonal_factors)]/media_seasonal
        revenue=max(1200000,base_rev*wave*(1+.07*rng.gauss(0,1)))
        # smooth, sometimes stress shocks to create transitions; profile itself excluded from feature set
        target_level=.68*last_cost_level+.32*cost_level+.10*rng.gauss(0,1)
        if wi in (11,24,35) and b%4==0:target_level+=.14
        if wi in (17,29) and b%5==0:target_level-=.12
        target_level=max(.36,min(1.34,target_level));last_cost_level=target_level
        # COGS anchors to restaurant menu ratios; operating costs absorb differences
        cogs_share=min(target_level*.53, max(.17,menu_cost_median*(.89+.25*rng.random())*inventory_season))
        payroll_share=.12 + (.05 if (wi%4==3) else 0)
        op_share=max(.03,target_level-cogs_share-payroll_share)
        # exact sum excludes rounding differences
        revenue=round(revenue)
        cogs=round(revenue*cogs_share)
        payroll=round(revenue*payroll_share)
        operating=round(revenue*op_share)
        expense=cogs+payroll+operating
        ratio=expense/revenue
        status='SEHAT' if ratio<=.70 else ('WASPADA' if ratio<=.90 else 'KRITIS')
        obs.append({'scenario_id':scenario_id,'scenario_profile_metadata':profile,'week_start':wstart.isoformat(),
          'revenue_7d_idr':revenue,'expense_7d_idr':expense,'cogs_7d_idr':cogs,'payroll_7d_idr':payroll,'operating_7d_idr':operating,
          'expense_revenue_ratio':round(ratio,6),'net_operating_margin_proxy_idr':revenue-expense,
          'estimated_inventory_waste_pct':round(waste_median*100*(.8+.5*rng.random()),4),
          'payroll_due_within_7d':1 if wi%4==3 else 0,
          'week_of_year':int(wstart.strftime('%V')),
          'revenue_change_vs_previous_week':round(revenue/revenue_last-1,6) if wi>0 else 0,
          'status_current_week':status})
        revenue_last=revenue
    # Shift target: all features at t -> label t+1 only; avoid leakage by not including label-week information.
    for i in range(len(obs)-1):
       cur=obs[i]; nxt=obs[i+1]
       scenarios.append({**cur,
            'target_next_week_status':nxt['status_current_week'],
            'split_group': 'TRAIN' if b<=12 else ('VALIDATION' if b<=15 else 'TEST'),
            'data_origin':'SIMULATED_DEMO_NOT_GAINCIRCLE',
            'target_definition':'NEXT_WEEK_PROVISIONAL_70_90',
            'source_data_description':'coffee revenue pattern + external restaurant cost ratio + inventory waste + seeded business simulation',
            'currency':'IDR', 'label_owner_approved':'NO',
            'caution':'SYNTHETIC FOR PIPELINE ONLY; NOT VERIFIED OWNER FINANCIAL STATUS'})

SCENARIO_COLS=['scenario_id','scenario_profile_metadata','week_start','revenue_7d_idr','expense_7d_idr','cogs_7d_idr','payroll_7d_idr','operating_7d_idr','expense_revenue_ratio','net_operating_margin_proxy_idr','estimated_inventory_waste_pct','payroll_due_within_7d','week_of_year','revenue_change_vs_previous_week','status_current_week','target_next_week_status','split_group','data_origin','target_definition','source_data_description','currency','label_owner_approved','caution']
p_scenario=OUT/'data_model_sintetis.csv'
out_csv(p_scenario,scenarios,SCENARIO_COLS)

# Provide API mock sample with no claim of prediction accuracy.
api={
 'request_example':{'business_id':'GAIN_CIRCLE_DEMO','week_start':'2026-11-16','revenue_7d_idr':9600000,'expense_7d_idr':7872000,'cogs_7d_idr':3168000,'payroll_7d_idr':1920000,'operating_7d_idr':2784000,'expense_revenue_ratio':0.82,'estimated_inventory_waste_pct':2.4,'payroll_due_within_7d':0,'week_of_year':47,'revenue_change_vs_previous_week':0.06,'data_origin':'DEMO_INPUT'},
 'response_example':{'status':'WASPADA','assessment_type':'RULE_BASED_DEMO','explanation':'Rasio biaya terhadap pendapatan contoh sebesar 82%.','owner_rule_approved':False,'model_version':None,'currency':'IDR','data_origin':'DEMO_INPUT'},
 'missing_data_response':{'status':'BELUM_ADA_DATA','assessment_type':'NO_ASSESSMENT','reason':'Data pemasukan/pengeluaran periode belum lengkap','currency':'IDR'},
 'training_model_feature_columns':['revenue_7d_idr','expense_7d_idr','cogs_7d_idr','payroll_7d_idr','operating_7d_idr','expense_revenue_ratio','net_operating_margin_proxy_idr','estimated_inventory_waste_pct','payroll_due_within_7d','week_of_year','revenue_change_vs_previous_week'],
 'training_target':'target_next_week_status',
 'exclude_columns':['scenario_id','scenario_profile_metadata','source_data_description','status_current_week','data_origin','target_definition','label_owner_approved','caution','split_group','week_start'],
 'note':'Examples only. Synthetic scenario labels are not actual owner-approved risk statuses. Do not send future-week fields in an inference request.'
}
(OUT/'kontrak_api.json').write_text(json.dumps(api,ensure_ascii=False,indent=2),encoding='utf-8')

stats={
 'processing_date':'2026-11-27',
 'total_merged_records':len(rows_master),
 'source_rows':source_counts,
 'master_rows_by_group':dict(Counter(r['source_group'] for r in rows_master)),
 'weekly_observations':len(obs_weekly),
 'weekly_label_distribution':dict(Counter(r['status_label_demo'] for r in obs_weekly)),
 'scenario_rows':len(scenarios),
 'scenario_label_distribution':dict(Counter(r['target_next_week_status'] for r in scenarios)),
 'scenario_splits':dict(Counter(r['split_group'] for r in scenarios)),
 'scenario_split_label_distribution':{spl:dict(Counter(x['target_next_week_status'] for x in scenarios if x['split_group']==spl)) for spl in ['TRAIN','VALIDATION','TEST']},
 'quality_flags':{str(k):v for k,v in quality.items()},
 'baseline_revenue_median_idr':round(base_med),
 'source_menu_ingredient_cost_ratio_median':round(menu_cost_median,5),
 'source_inventory_waste_pct_median':round(waste_median*100,4),
 'fx':{k:{'currency_assumed':v[0],'rate_idr_per_unit':float(v[1]),'verification':'UNVERIFIED','reason':v[2]} for k,v in FX.items()}
}
(OUT/'audit_proses.json').write_text(json.dumps(stats,ensure_ascii=False,indent=2),encoding='utf-8')

# field dictionary / supplementary machine-readable table
field_notes=[
 ('record_id','master','string','unique source row id','none'),('business_id','master','string','source-specific entity; not Gain Circle ID','must not join unlike businesses'),
 ('source_group','master','category','dataset provenance','retain always'),('source_currency_assumed','master','string','unverified original currency guess','not actual source currency'),
 ('fx_idr_per_unit','master','float','fixed FX quotation from 2026-11-27','not historical'),('primary_amount_idr','master','integer','amount based on primary field and assumed FX','not always revenue or expense'),
 ('revenue_idr','master','integer/blank','net sales/proxy revenue if applicable','not comparable across sources'),('expense_incurred_idr','master','integer/blank','expense incurred in bank/cc/payroll sources','CC not same as cash payment'),
 ('stock_value_idr','master','integer/blank','inventory stock valuation proxy','not expense cashflow'),('sme_risk_label_original','master','string','original SME risk labels','do not remap to owner label'),
 ('week_start','observed/scenario','ISO date','start of week Monday','public 2022-23 / simulated 2026'),
 ('revenue_7d_idr','model','integer','weekly revenue estimate in IDR','assumed FX or generated demo'),
 ('expense_7d_idr','model','integer','weekly incurred expenses, not necessarily cash outflow','includes payroll payment weeks'),
 ('cogs_7d_idr','model','integer','cost of goods sold / ingredients','different from stock value'),
 ('payroll_7d_idr','model','integer','weekly payroll expenditure','cash timing is lumpy'),
 ('operating_7d_idr','model','integer','operating and credit card costs','CC cash may differ'),
 ('expense_revenue_ratio','model','float','expense_7d_idr / revenue_7d_idr','do not treat as bank balance'),
 ('revenue_change_vs_previous_week','model','float','week over week revenue growth','missing if unavailable'),
 ('estimated_inventory_waste_pct','demo','float','seeded waste proxy based on inventory median','NOT actual Gain Circle wastage'),
 ('payroll_due_within_7d','demo','binary','synthetic payroll calendar indicator','no actual owner calendar'),
 ('status_current_week','demo','category','rule-based classification of same period','do not treat as ML outcome'),
 ('target_next_week_status','demo','category','synthetic next-week label; generated from future week ratio','not owner validated'),
 ('split_group','demo','category','entity-held-out split TRAIN/VALIDATION/TEST','do not resplit randomly'),
]
p_dict=OUT/'kamus_kolom_teknis.csv'
out_csv(p_dict,[{'field':a,'table':b,'type':c,'description':d,'caveat':e} for a,b,c,d,e in field_notes],['field','table','type','description','caveat'])


print(f"Selesai: {len(rows_master)} baris gabungan; {len(obs_weekly)} minggu; {len(scenarios)} skenario.")
print(f"Hasil tersimpan di: {OUT}")
