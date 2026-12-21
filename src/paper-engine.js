// Only OHLC snapshots enter the simulator. There is no exchange account, order or signing API.
const paperCoins='BTC ETH SOL BNB XRP DOGE ADA LINK AVAX SUI'.split(' ').map(s=>s+'USDT')
const paperTicks=[.1,.01,.01,.01,.0001,.00001,.0001,.001,.001,.0001]
function paperId(symbol){
 const i=paperCoins.indexOf(symbol)
 if(i>=0)return i+1
 if(!/^[A-Z0-9]{2,20}USDT$/.test(symbol||''))return 0
 let h=2166136261
 for(let n=0;n<symbol.length;n++)h=Math.imul(h^symbol.charCodeAt(n),16777619)
 return 1000+(h>>>0)%800000
}
function paperTickOf(asset,px){
 const i=paperCoins.indexOf(asset)
 if(i>=0)return paperTicks[i]
 const p=Math.abs(px)||1
 return p>=1000?.1:p>=100?.01:p>=1?.0001:p>=.1?.00001:1e-6
}
function marginInfo(px,d,lev,mm=.005){
 return {liquidation:Math.max(0,px*(1-d/lev)/(1-d*mm)),unit:px/lev}
}
const H4=14400000,DAY=86400000,CAPITAL=10000,FEE=.0005,SLIP=.0002
const pDate=t=>new Date(t+28800000).toISOString().slice(0,10)
const pTime=t=>new Date(t+28800000).toISOString().slice(0,16).replace('T',' ')
const round=x=>Math.round(x*1e8)/1e8
const paperParams={...maDefaults,frame:'4h',width:2,pad:.2,entry:'both',target:'rr',confirm:2,rr:3,fee:.05,add:25,higher:true}
function canonical(input,step,now){
 if(!Array.isArray(input)||input.length<2||input.length>520)throw Error('INPUT')
 const a=input.map(row=>{
  if(!Array.isArray(row)||row.length!==6||!row.every(Number.isFinite))throw Error('FORMAT')
  const [t,o,h,l,c,v]=row
  if(t%step||t>now||l<=0||h<Math.max(o,c)||l>Math.min(o,c)||v<0||(step!==DAY&&h/l>5)||h>1e8)throw Error('PRICE')
  return {t,o,h,l,c,v,end:t+step-1}
 })
 if(a.some((b,i)=>i&&b.t!==a[i-1].t+step)||last(a).end<now)throw Error('GAP')
 return a
}
function extendBars(saved,input){
 if(!saved?.length){if(input.length<450)throw Error('WARMUP');return input}
 const tail=last(saved),j=input.findIndex(b=>b.t===tail.t)
 if(j<0)throw Error('MISSING')
 const next=input[j]
 if(next.o!==tail.o||next.v<tail.v||next.h<tail.h||next.l>tail.l)return null
 return saved.slice(0,-1).concat(input.slice(j))
}
// KNN classifier compares only examples with a known outcome before this signal.
function paperVote(rows,i,d){
 function features(j){
  const b=rows[j],a=rows.slice(j-13,j+1),scale=Math.max(.1,a.reduce((s,x)=>s+x.h-x.l,0)/14)
  return [(b.c-rows[j-3].c)/scale,(b.c-rows[j-12].c)/(2*scale),
   (b.v[3]-b.v[4])/scale,(b.c-b.v[2])/(2*scale),Math.log(1+b.v[0]/scale)*.4]
 }
 const v=features(i),pool=[]
 for(let j=119;j+3<=i;j++){
  const u=features(j),dist=u.reduce((sum,x,k)=>sum+(x-v[k])**2,0)
  pool.push({j,dist,hit:d*(rows[j+3].c/rows[j].c-1)>2*(FEE+SLIP)})
 }
 pool.sort((a,b)=>a.dist-b.dist)
 const picks=[]
 for(const a of pool){
  if(picks.every(b=>Math.abs(b.j-a.j)>=3))picks.push(a)
  if(picks.length===15)break
 }
 const hits=picks.filter(x=>x.hit).length
 return {hits,n:picks.length,ok:picks.length===15&&hits>=8}
}
function paperMetrics(trades){
 const wins=trades.filter(p=>p.net>0),losses=trades.filter(p=>p.net<0)
 const gain=wins.reduce((a,p)=>a+p.net,0),loss=-losses.reduce((a,p)=>a+p.net,0)
 return {closed:trades.length,wins:wins.length,losses:losses.length,winRate:trades.length?wins.length/trades.length*100:null,
  payoff:gain&&loss?(gain/wins.length)/(loss/losses.length):null,factor:loss?gain/loss:null,
  avgWin:wins.length?gain/wins.length:null,avgLoss:losses.length?loss/losses.length:null,realized:gain-loss}
}
function paperBook(m,start,asOf,ai,partial,marks,ctx={}){
 const {levs=[],mm=.005,markBars={},rates=[]}=ctx
 let funding=0,rateAt=0
 const leverage=t=>levs.filter(v=>v[0]<=t).at(-1)?.[1]||3
 let cash=CAPITAL,pos=null,peak=cash,dd=0,fees=0,slippage=0,lastEquity=cash,checked=0,skipped=0
 const ledger=[],trades=[],signals=[],curve=[],days={}
 const eq=p=>cash+(pos?(p-pos.avg)*pos.qty*pos.d:0)
 const mark=(at,px)=>{
  const value=eq(px)
  peak=Math.max(peak,value)
  dd=Math.max(dd,(peak-value)/peak*100)
  const date=pDate(at)
  const day=days[date]??={date,begin:lastEquity,beginFunding:funding,beginFees:fees,beginDD:dd,signalCount:0,rejected:0}
  Object.assign(day,{at,equity:value,price:px,net:value-day.begin,cash,funding:funding-day.beginFunding,fees:fees-day.beginFees,dd,position:pos?{...pos}:null})
  lastEquity=value
  curve.push([at,value])
 }
 function fill(type,ts,px,qty,d,reason,stop,take,barTime){
  const price=px*(1+d*SLIP),fee=qty*price*FEE
  const e={type,ts,barTime,side:d,price,ref:px,qty,fee,stop,take,reason}
  fees+=fee;slippage+=qty*Math.abs(px-price);cash-=fee
  ledger.push(e)
  return e
 }
 function closeAt(ts,price,reason,barTime){
  const p=pos
  const e=fill('平仓',ts,price,p.qty,-p.d,reason,p.stop,p.take,barTime)
  e.lev=p.lev;e.margin=p.margin;e.liq=p.liq
  cash+=(e.price-p.avg)*p.qty*p.d
  e.net=round(cash-p.before)
  e.avg=p.avg
  trades.push({...p,net:e.net,close:e.price,closeTs:ts,exit:reason})
  pos=null
 }
 function event(e,b){
  const ts=b.end,p=e.p
  if(e.type==='入场'&&!p.alternative){
   if(pos)return
   const vote=paperVote(m.rows,p.i,p.d)
   const lev=leverage(ts),entry0=p.entry*(1+p.d*SLIP),liq=marginInfo(entry0,p.d,lev,mm).liquidation
   const safe=(p.stop-liq)*p.d>entry0*.003
   const ok=(!ai||vote.ok)&&safe
   checked++
   days[pDate(ts)].signalCount++
   if(!ok){skipped++;days[pDate(ts)].rejected++}
   signals.push({ts,d:p.d,entry:p.entry,stop:p.stop,take:p.take,kind:p.kind,vote,ok,lev,liq,safe})
   if(!ok||cash<=0)return
   const entry=p.entry*(1+p.d*SLIP),exit=p.stop*(1-p.d*SLIP)
   const unitRisk=Math.abs(entry-exit)+(entry+exit)*FEE
   const qty=Math.min(cash*.005/unitRisk,cash*.60*lev/entry)
   const before=cash
   const row=fill('开仓',ts,p.entry,qty,p.d,p.kind,p.stop,p.take,b.t)
   pos={lev,liq,margin:entry*qty/lev,before,ts,d:p.d,avg:row.price,entry:row.price,base:qty,qty,stop:p.stop,take:p.take,adds:0}
   row.avg=pos.avg;row.lev=lev;row.margin=pos.margin;row.liq=liq
  }else if(pos&&pos.ts===p.ts-1){
   if(e.type==='滚仓'){
    const qty=.25*pos.base
    const blended=(pos.avg*pos.qty+qty*e.px*(1+p.d*SLIP))/(pos.qty+qty)
    const protection=marginInfo(blended,p.d,pos.lev,mm).liquidation
    if(blended*(pos.qty+qty)/pos.lev>cash*.95||(e.stop-protection)*p.d<=blended*.003){pos.stop=e.stop;return}
    const row=fill('加仓',ts,e.px,qty,p.d,e.label,e.stop,p.take,b.t)
    pos.avg=(pos.qty*pos.avg+qty*row.price)/(pos.qty+qty)
    pos.qty+=qty;pos.adds++;pos.stop=e.stop;row.avg=pos.avg;pos.margin=pos.avg*pos.qty/pos.lev;pos.liq=protection;row.lev=pos.lev;row.margin=pos.margin;row.liq=pos.liq
   }else if(e.type==='离场'){
    const saved=marks[String(p.ts)]
    if(saved&&saved.bar===b.t)closeAt(saved.ts,saved.price,saved.reason,b.t)
    else closeAt(ts,e.px,e.label,b.t)
   }
  }
 }
 function settle(b,until){
  const hit=pos&&marks[String(pos.ts+1)]
  if(hit?.bar===b.t)until=Math.min(until,hit.ts)
  while(rateAt<rates.length&&rates[rateAt][0]<=until){
   const [t,r,price]=rates[rateAt++]
   if(!pos||t<=pos.ts+1000||t<b.t)continue
   const fee=pos.d*price*pos.qty*r
   cash-=fee;funding+=fee
  }
  if(!pos||hit?.bar===b.t)return
  const m=markBars[b.t]
  if(!m)return
  const touched=pos.d>0?m.l<=pos.liq:m.h>=pos.liq
  const normal=pos.d>0?b.l<=pos.stop:b.h>=pos.stop
  if(touched&&(!normal||pos.d*(m.o-pos.liq)<=0))closeAt(until,pos.liq,'模拟强平 · 标记价',b.t)
 }
 const byIndex=new Map()
 for(const e of m.events){if(!byIndex.has(e.i))byIndex.set(e.i,[]);byIndex.get(e.i).push(e)}
 mark(start,0)
 for(let i=119;i<m.rows.length;i++){
  const b=m.rows[i]
  if(b.end<start)continue
  const date=pDate(b.end)
  if(!days[date])days[date]={date,begin:lastEquity,beginFunding:funding,beginFees:fees,signalCount:0,rejected:0}
  settle(b,b.end)
  for(const e of byIndex.get(i)||[])event(e,b)
  mark(b.end,markBars[b.t]?.c||b.c)
 }
 if(partial){
  if(!days[pDate(asOf)])days[pDate(asOf)]={date:pDate(asOf),begin:lastEquity,beginFunding:funding,beginFees:fees,signalCount:0,rejected:0}
  settle(partial,asOf)
  if(pos){
   const hit=marks[String(pos.ts+1)]
   if(hit?.bar===partial.t)closeAt(hit.ts,hit.price,hit.reason,partial.t)
  }
  mark(asOf,markBars[partial.t]?.c||partial.c)
 }
 for(const day of Object.values(days)){
  const done=trades.filter(t=>pDate(t.closeTs)===day.date)
  Object.assign(day,paperMetrics(done),{cumulative:paperMetrics(trades.filter(t=>t.closeTs<=day.at))})
  day.records=ledger.filter(e=>pDate(e.ts)===day.date)
  day.signals=signals.filter(e=>pDate(e.ts)===day.date)
  day.total=day.equity-CAPITAL
  day.floating=day.equity-day.cash
 }
 return {funding,equity:lastEquity,cash,fees,slippage,dd,pos,ledger,trades,signals,curve,checked,skipped,days,...paperMetrics(trades)}
}
function paperRun(state,history=false){
 const a=state.four,partial=history?null:last(a),bars=a.slice(0,-1)
 const start=history?bars[bars.length-360].t:state.start
 const at=history?last(bars).end:state.asOf
 const marks=history?{}:state.marks
 const asset=state.symbol||'BTCUSDT',tick=paperTickOf(asset,last(bars)?.c)
 const lev=state.levs?.at(-1)?.[1]||3
 const ctx={levs:history?[[0,lev]]:state.levs,mm:asset==='BTCUSDT'||asset==='ETHUSDT'?.005:.01,markBars:Object.fromEntries((state.markBars||[]).map(b=>[b.t,b])),rates:state.rates||[]}
 const m=maReplay(maSeries(bars),maReference(state.daily.slice(0,-1)),{...paperParams,paperStart:start,marks},tick)
 if(!history&&m.active&&m.active.ts>start&&!marks[m.active.ts]){
  const p=m.active,b=partial,d=p.d
  const stop=d>0?b.l<=p.state.stop:b.h>=p.state.stop,take=d>0?b.h>=p.take:b.l<=p.take
  const mark=ctx.markBars[b.t],lev=ctx.levs?.filter(v=>v[0]<p.ts).at(-1)?.[1]||3
  const avg=p.state.mean*(1+d*SLIP),liquidation=marginInfo(avg,d,lev,ctx.mm).liquidation
  const crossed=mark&&(d>0?mark.l<=liquidation:mark.h>=liquidation)
  if(crossed&&(!stop||d*(mark.o-liquidation)<=0))marks[p.ts]={bar:b.t,ts:at,price:liquidation,reason:'模拟强平 · 标记价'}
  else if(stop||take){
   const px=stop?(d>0?Math.min(b.o,p.state.stop):Math.max(b.o,p.state.stop)):p.take
   marks[p.ts]={bar:b.t,ts:at,price:px,reason:stop?(take?'同根双触，按止损':p.state.level?'保护止损':'止损'):'止盈'}
  }
 }
 const base=paperBook(m,start,at,false,partial,marks,ctx),ai=paperBook(m,start,at,true,partial,marks,ctx)
 const b=last(m.rows),status=m.active&&!marks[m.active.ts]?'模拟持仓跟踪':m.retest?'等待首次回踩':m.attempt?'突破待确认':m.zone?'等待站稳突破':'等待均线密集'
 return {asset,lev,mm:ctx.mm,hasMark:!!ctx.markBars[(partial||b).t],hasRates:!!state.rates?.length,markPrice:ctx.markBars[(partial||b).t]?.c,start,at,status,history,base,ai,width:b.width,trend:m.trend,mark:(partial||b).c,
  chart:[...bars.slice(-380),...(partial?[partial]:[])].map(k=>[k.t,k.o,k.h,k.l,k.c])}
}
function paperReport(run,date){
 const a=run.ai.days[date],b=run.base.days[date]
 if(!a||!b)return null
 return {date,timezone:'Asia/Shanghai',start:run.start,asOf:run.at,complete:date<pDate(run.at),capital:CAPITAL,asset:run.asset,leverage:run.lev,mm:run.mm,hasRates:run.hasRates,hasMark:run.hasMark,frame:'4h',ai:a,baseline:b,delta:a.net-b.net}
}
