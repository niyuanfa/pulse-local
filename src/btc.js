// Short-horizon multi-asset research. All training labels must end before the forecast.
const minute=60000,horizon=15*minute
const blankForecast=()=>({bars:[],pos:[],oi:[],lastFetch:0,pending:false,snapshot:null,locked:false,invalid:''})
const forecasts=coins.map(blankForecast)
function ensureForecasts(){while(forecasts.length<coins.length)forecasts.push(blankForecast())}
let btc=forecasts[0],newsAt=0
const frac=(x,y)=>y?x/y:0
const fmtBTC=x=>price(x)
const outlook=x=>x>0?'偏多':x<0?'偏空':'中性'
function quantile(a,q){
 const p=(a.length-1)*q,i=Math.floor(p)
 return a[i]+(a[Math.ceil(p)]-a[i])*(p-i)
}
function btcNeighbors(bars,spot){
 const fast=ema(bars,7),slow=ema(bars,25)
 const ranges=bars.map((b,i)=>Math.max(b.h,bars[i-1]?.c??b.o)-Math.min(b.l,bars[i-1]?.c??b.o))
 const vector=(i,p)=>{
  const atr=avg(ranges.slice(i-13,i+1))
  if(!(atr>0))return null
  const v=[(p-bars[i-3].c)/(atr*1.7),(p-bars[i-15].c)/(atr*3.87),
   (fast[i]-slow[i])/atr,Math.log(atr/avg(ranges.slice(i-44,i+1)))]
  return {atr,v}
 }
 const end=bars.length-1,cur=vector(end,spot)
 if(!cur)return null
 const pool=[],neighbors=[]
 for(let i=45;i+15<=end;i++){
  const past=vector(i,bars[i].c)
  if(!past)continue
  pool.push({i,dist:sum(past.v.map((x,j)=>(x-cur.v[j])**2)),outcome:(bars[i+15].c-bars[i].c)/past.atr})
 }
 pool.sort((a,b)=>a.dist-b.dist)
 for(const item of pool){
  if(neighbors.every(x=>Math.abs(x.i-item.i)>=15))neighbors.push(item)
  if(neighbors.length===20)break
 }
 if(neighbors.length<12)return null
 const results=neighbors.map(x=>x.outcome).sort((a,b)=>a-b)
 return {atr:cur.atr,indices:neighbors.map(x=>x.i),median:quantile(results,.5),lo:quantile(results,.2),hi:quantile(results,.8),
   weak:Math.sqrt(last(neighbors).dist)>2.5,ratio:cur.atr/avg(ranges.slice(-90))}
}
function btcNews(now,items){
 const seen=new Set(),fresh=[]
 for(const item of items){
  if(item.demo||!Number.isFinite(item.ts)||item.ts>now||now-item.ts>120*minute||typeof item.title!=='string')continue
  const manualItem=item.source==='我的消息'&&item.forBTC===true
  if(!manualItem&&(item.source!=='PANews'||!/(?:比特币|\b(?:btc(?:usdt)?|bitcoin)\b)/i.test(item.title)))continue
  if(!manualItem&&!/^https:\/\/(www\.)?panewslab\.com\//.test(item.url||''))continue
  let key=item.title.trim().toLowerCase().replace(/\s+/g,'')
  if(!key||seen.has(key))continue
  seen.add(key)
  fresh.push({title:item.title.slice(0,180),source:item.source,ts:item.ts,url:manualItem?'':item.url,
   d:analyze(item.title).d,w:2**(-(now-item.ts)/(45*minute))})
 }
 fresh.sort((a,b)=>b.ts-a.ts)
 return {items:fresh,sentiment:sum(fresh.map(x=>x.w*x.d))/Math.max(1,sum(fresh.map(x=>x.w)))}
}
function btcHistoryPair(rows,now){
 const a=rows.filter(p=>p.ts<=now&&Number.isFinite(p.x))
 const current=last(a)
 if(!current||now-current.ts>10*minute)return null
 const start=a.find(p=>p.ts===current.ts-horizon)
 return start?{current:current.x,start:start.x,ts:current.ts}:null
}
function btcPlan(spot,atr,side,bars){
 const pivot=side>0?Math.max(spot,...bars.slice(-3).map(b=>b.h)):Math.min(spot,...bars.slice(-3).map(b=>b.l))
 const entry=maRound(pivot+side*Math.max(maTick(),.1*atr))
 const distance=maRound(Math.max(1.2*atr,.0008*spot,2*maTick()))
 return {side,entry,take:maRound(entry+side*distance*1.5),stop:maRound(entry-side*distance)}
}
function btcForecast({bars,spot,pos,oi,items,now,quoteTime}){
 if(bars.length<600||!Number.isFinite(spot)||spot<=0||!Number.isFinite(quoteTime)||Math.abs(quoteTime-now)>25000||
   last(bars).end>=now||now-last(bars).end>85000||bars.some((b,i)=>b.end-b.t!==minute-1||i&&b.t-bars[i-1].t!==minute))return null
 const knn=btcNeighbors(bars,spot)
 if(!knn)return null
 const {atr,median,lo,hi}=knn
 const headlines=btcNews(now,idx===0?items:[]),position=btcHistoryPair(pos,now),interest=btcHistoryPair(oi,now)
 const netBuy=sum(bars.slice(-5).map(net)),volume=sum(bars.slice(-5).map(b=>b.v))
 if(!(volume>0))return null
 const delta=position?position.current-position.start:null
 const oiPct=interest?100*(interest.current/interest.start-1):null
 const imbalance=netBuy/volume
 // All contributions are in units of one-minute mean true range.
 const tech=.7*clamp(median,-3,3)+.15*clamp((spot-last(bars).c)/atr,-2,2)
 const flows=.55*clamp(imbalance/.2,-1,1)*(oiPct==null?1:1+.2*clamp(oiPct/.3,-1,1))
 const whales=position ? .35*clamp(delta/.5,-1,1):0
 const sentiment=.3*headlines.sentiment
 const move=tech+flows+whales+sentiment
 const priceTarget=spot+atr*move
 const band=[spot+atr*(move+lo-median),spot+atr*(move+hi-median)]
 const side=Math.abs(move)>=.45?Math.sign(move):0
 const reasons=[]
 const opposing=[tech,flows,whales,sentiment].some(x=>x>.17)&&[tech,flows,whales,sentiment].some(x=>x<-.17)
 if(!position)reasons.push('大户持仓缺失或过期')
 if(!interest)reasons.push('未平仓量缺失或过期')
 if(idx===0&&!headlines.items.length)reasons.push('近两小时无可用 BTC 消息')
 if(opposing)reasons.push('各项信号方向有分歧')
 if(!side)reasons.push('方向不明确')
 if(knn.weak)reasons.push('历史样本相似度较低')
 if(knn.ratio>1.6||atr/spot>.0018)reasons.push('近期波动偏高')
 if((band[1]-band[0])/spot>.009)reasons.push('价格区间较宽')
 const plans=(side?[side]:[1,-1]).map(s=>btcPlan(spot,atr,s,bars))
 const belowTrigger=side!==0&&side*(priceTarget-plans[0].entry)<0
 if(belowTrigger)reasons.push('期末估价尚未越过入场价')
 const extreme=atr/spot>.004||Math.abs(spot-last(bars).c)>3*atr||knn.ratio>2.4
 if(extreme)reasons.unshift('价格出现异常波动')
 const risk=extreme?'极高':(!side||belowTrigger||opposing||!position||knn.weak||reasons.length>=2||knn.ratio>1.6||atr/spot>.0018)?'高':'中等'
 if(![priceTarget,...band,atr,...plans.flatMap(p=>[p.entry,p.take,p.stop])].every(x=>Number.isFinite(x)&&x>0))return null
 return {now,expires:now+horizon,spot,priceTarget,band,side,move,risk,reasons,plans,tech,flows,whales,sentiment,netBuy,imbalance,
   delta,position,interest,oiPct,headlines,knn,atr,quoteTime,end:last(bars).end}
}
function btcStats(a,key,pair){
 if(!Array.isArray(a))return []
 return a.filter(row=>row.symbol===pair&&Number.isFinite(+row.timestamp)&&row[key]!=null&&
  Number.isFinite(+row[key])&&(key==='longAccount'?+row[key]>=0&&+row[key]<=1:+row[key]>0))
  .map(r=>({ts:+r.timestamp,x:+r[key]*(key==='longAccount'?100:1)})).sort((a,b)=>a.ts-b.ts)
}
function forecastBlocked(now){
 if(opts.demo||!data.live)return '仅使用真实行情生成方案，演示数据不参与计算。'
 if(failed||waitingGap||Math.abs(now-data.updated)>25000||!navigator.onLine)return '当前报价已暂停或过期。恢复最新行情后再分析。'
 if(!btc.bars.length||now-last(btc.bars).end>85000)return btc.pending?'正在读取分钟行情和大户持仓…':'缺少连续、有效的分钟行情，暂不提供点位。'
 return ''
}
function recalcBTC(force=false){
 const now=Date.now()
 if(opts.demo){btc.snapshot=null;btc.locked=false;return}
 if(btc!==forecasts[idx])return
 const cause=forecastBlocked(now)
 const prev=btc.snapshot
 if(prev&&prev.expires<=now){btc.snapshot=null;btc.locked=false;force=true}
 if(cause){btc.invalid=cause;return}
 if(btc.locked&&btc.snapshot){btc.invalid='';return}
 if(!force&&prev&&!btc.invalid&&now-prev.now<15000)return
 const items=[...(newsLive&&now-newsAt<10*minute?news:[]),...manual.filter(x=>x.forBTC===true)]
 btc.snapshot=btcForecast({bars:btc.bars,spot:last(data.ks).c,quoteTime:data.updated,pos:btc.pos,oi:btc.oi,items,now})
 btc.invalid=btc.snapshot?'':'有效历史样本不足，暂不提供点位。'
}
async function fetchBTC(force=false){
 ensureForecasts();btc=forecasts[idx]
 const state=forecasts[idx],pair=symbol()
 if(opts.demo||document.hidden||state.pending||!data.live||!navigator.onLine)return
 const now=Date.now()
 const current=state.bars.length&&last(state.bars).end+1===Math.floor(now/minute)*minute
 if(!force&&(now-state.lastFetch<12000||current&&now-state.lastFetch<55000))return
 state.pending=true;state.lastFetch=now
 const stats=(name,key)=>market('/futures/data/'+name+'?symbol='+pair+'&period=5m&limit=24').then(a=>{const values=btcStats(a,key,pair);if(values.length>=4)state[key==='longAccount'?'pos':'oi']=values})
 try{
  await Promise.allSettled([
   market('/fapi/v1/klines?symbol='+pair+'&interval=1m&limit=1000').then(rows=>{
    const bars=parseK(rows,minute).filter(b=>b.end<now)
    if(bars.length>=600)state.bars=bars
   }),stats('topLongShortPositionRatio','longAccount'),stats('openInterestHist','sumOpenInterest')
  ])
 }finally{
  state.pending=false
  if(pair===symbol()&&tab===0&&!opts.demo){paintBTC(true);if(force)toast(state.invalid?'暂无有效预测':'已重新计算 '+coins[idx]+' 走势')}
 }
}

const btcLabel=x=>Math.abs(x)<.06?0:Math.sign(x)
function btcFactor(title,v,value){
 const s=btcLabel(v)
 return '<div class="btcFactor"><span>'+title+'</span><b class="'+color(s)+'">'+value+'</b></div>'
}
function btcMarkup(){
 const btcHeading='<h2>'+ic('brain',21)+'AI 交易方案</h2><span class="btcScope">'+coins[idx]+'/USDT · 未来 15 分钟</span>'
 const f=btc.snapshot
 const retry='<button class="ib" aria-label="重新分析当前币种" title="重新分析当前币种" data-act="btcReload">'+ic('refresh',16)+'</button>'
 if(btc.invalid||!f)return '<div class="between wrap"><div class="row wrap">'+btcHeading+'</div><div class="row sub">'+esc(btc.invalid||'正在计算…')+(!opts.demo&&data.live?retry:'')+'</div></div>'
 const change=100*(f.priceTarget/f.spot-1)
 const dir=f.risk==='极高'?'暂不入场':f.side>0?'偏多':f.side<0?'偏空':'震荡观望'
 const lock=btc.locked?'恢复滚动':'锁定本次'
 const windowText=time(f.now,false,true)+' – '+time(f.expires,false,true)
 const entryRows=f.risk==='极高'?'<div class="hint">暂停提供入场点位</div>':f.plans.map(p=>'<div class="levels"><b class="'+color(p.side)+'">'+(p.side>0?'上破做多':'下破做空')+'</b><b>'+fmtBTC(p.entry)+'</b><b class="up">'+fmtBTC(p.take)+'</b><b class="down">'+fmtBTC(p.stop)+'</b></div>').join('')
 const trigger=f.risk!=='极高'&&btc.locked&&btc.bars.find(b=>b.end>=f.now&&b.end<f.expires&&f.plans.some(p=>p.side*(b.c-p.entry)>0))
 const hit=trigger&&f.plans.find(p=>p.side*(trigger.c-p.entry)>0)
 const condition=f.risk==='极高'?'波动异常，暂不入场。点位仅供观察。':hit?time(trigger.end+1,false,true)+' 收盘价 '+fmtBTC(trigger.c)+' 已'+(hit.side>0?'站上':'跌破')+'触发价，仅记录首次突破。':!f.side?'先观望，等待 1 分钟收盘突破任一侧。':'等待 1 分钟收盘'+(f.side>0?'站上':'跌破')+'入场价。'
 return '<div class="between wrap btcTop"><div class="row wrap">'+btcHeading+'</div><div class="row btcControls"><small>'+(btc.locked?'已锁定 · ':'')+windowText+'</small><button class="pill" data-act="btcLock">'+lock+'</button></div></div>'+
 '<div class="btcCore"><div class="btcView"><div class="row wrap">'+chip(dir,color(f.side)||'blue')+chip(f.risk+'风险',f.risk==='中等'?'gold':'down')+'<small>参考价 '+fmtBTC(f.spot)+'</small></div>'+
 '<div class="row wrap btcTarget"><small>期末估价</small><strong>'+fmtBTC(f.priceTarget)+'</strong><small>USDT</small><b class="'+color(change)+'">'+pct(change,3)+'</b></div>'+
 '<div class="hint">期末参考区间　'+fmtBTC(f.band[0])+' – '+fmtBTC(f.band[1])+'</div></div>'+
 '<div class="btcLevels"><div class="levels sub"><span>触发条件</span><span>入场价</span><span>止盈价</span><span>止损价</span></div>'+entryRows+
 '<div class="hint">'+condition+(hit?'':' 未触发则在 '+time(f.expires,false,true)+' 失效。')+(btc.locked?'':' 每 15 秒重算。')+'</div></div>'+
 '<div class="btcInputs">'+btcFactor('相似走势',f.tech,outlook(btcLabel(f.tech)))+
 btcFactor('大户多头',f.whales,f.position?sign(f.delta)+fm(f.delta)+' 个百分点':'未计入')+
 btcFactor('5m 主动净买额',f.flows,sign(f.netBuy)+unit(f.netBuy))+
 btcFactor('15m 未平仓量',f.oiPct??0,f.interest?pct(f.oiPct):'未计入')+'</div></div>'+
 forecastBasis(f)+
 '<div class="btcFoot"><span>'+ic('info',15)+' '+(f.reasons.length?f.reasons.join('，')+'。':'')+'估算未计手续费和滑点，不自动下单。</span><span>UTC+8 · USDT</span></div>'
}
function btcCard(){
 btc=forecasts[idx]
 recalcBTC()
 return '<section class="panel btcPanel" id="btcPanel">'+btcMarkup()+'</section>'
}
function paintBTC(force=false){
 const root=$('#btcPanel')
 if(!root||btc!==forecasts[idx])return
 const before=btc.snapshot,err=btc.invalid
 recalcBTC(force)
 if(force||before!==btc.snapshot||err!==btc.invalid)root.innerHTML=btcMarkup()
}
function forecastBasis(f){
 const effects=[['相似走势',f.tech],[f.interest?'主动成交与持仓量':'主动成交',f.flows]]
 if(f.position)effects.push(['大户仓位',f.whales])
 if(f.headlines.items.length)effects.push(['快讯情绪',f.sentiment])
 const impact=effects.map(([label,x])=>'<span>'+label+' <b class="'+color(x)+'">'+sign(x)+fm(x*f.atr,Math.max(2,1-Math.round(Math.log10(maTick()))))+'</b></span>').join('')
 const message=f.headlines.items[0]
 const strongest=effects.reduce((a,b)=>Math.abs(a[1])>=Math.abs(b[1])?a:b)
 const explanation=Math.abs(strongest[1])<.06?'各项影响较弱':strongest[0]+'对估价影响最大，方向'+outlook(Math.sign(strongest[1]))
 return '<div class="planBasis"><div><b>分析依据</b>　'+explanation+'。下列数值为各因素对估价的影响（USDT）。</div>'+
 '<div class="planEffects">'+impact+'</div>'+
 '<div class="hint">K 近邻 · '+f.knn.indices.length+' 段相似走势 · 近 3 根分钟线与现价确定突破位 · 目标盈亏比约 1.5∶1 · 报价 '+time(f.quoteTime,false,true)+' · 模型未经样本外验证。</div>'+
 (message?'<div class="hint longtxt">最新相关消息 · '+esc(message.title)+'</div>':'')+'</div>'
}
function btcAction(name){
 if(name==='btcLock'){
  if(!btc.locked&&(forecastBlocked(Date.now())||!btc.snapshot||btc.snapshot.expires<=Date.now())){paintBTC(true);return}
  btc.locked=!btc.locked
  paintBTC(true)
  toast(btc.locked?'本次价格和点位已锁定至 '+time(btc.snapshot.expires,false,true):'已恢复滚动分析')
 }
 if(name==='btcReload'){refresh(true);fetchBTC(true)}
}
