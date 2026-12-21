// Short-horizon BTC research. All training labels must end before the forecast.
const minute=60000,horizon=15*minute
const btc={bars:[],pos:[],oi:[],lastFetch:0,pending:false,snapshot:null,locked:false,invalid:'',newsAt:0}
const frac=(x,y)=>y?x/y:0
const bp=x=>Math.round(x*10)/10
const fmtBTC=x=>fm(x,1)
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
 const entry=bp(pivot+side*Math.max(.1,.1*atr))
 const distance=bp(Math.max(1.2*atr,.0008*spot,.2))
 return {side,entry,take:bp(entry+side*distance*1.5),stop:bp(entry-side*distance)}
}
function btcForecast({bars,spot,pos,oi,items,now,quoteTime}){
 if(bars.length<600||!Number.isFinite(spot)||spot<=0||!Number.isFinite(quoteTime)||Math.abs(quoteTime-now)>25000||
   last(bars).end>=now||now-last(bars).end>85000||bars.some((b,i)=>b.end-b.t!==minute-1||i&&b.t-bars[i-1].t!==minute))return null
 const knn=btcNeighbors(bars,spot)
 if(!knn)return null
 const {atr,median,lo,hi}=knn
 const headlines=btcNews(now,items),position=btcHistoryPair(pos,now),interest=btcHistoryPair(oi,now)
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
 if(!headlines.items.length)reasons.push('近两小时无可用 BTC 消息')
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
function btcStats(a,key){
 if(!Array.isArray(a))return []
 return a.filter(row=>row.symbol==='BTCUSDT'&&Number.isFinite(+row.timestamp)&&row[key]!=null&&
  Number.isFinite(+row[key])&&(key==='longAccount'?+row[key]>=0&&+row[key]<=1:+row[key]>0))
  .map(r=>({ts:+r.timestamp,x:+r[key]*(key==='longAccount'?100:1)})).sort((a,b)=>a.ts-b.ts)
}
function forecastBlocked(now){
 if(idx!==0||opts.demo||!data.live)return '仅在 BTC/USDT 真实行情下生成预测，模拟数据不会参与计算。'
 if(failed||waitingGap||Math.abs(now-data.updated)>25000||!navigator.onLine)return '当前报价已暂停或过期。恢复最新行情后再分析。'
 if(!btc.bars.length||now-last(btc.bars).end>85000)return btc.pending?'正在读取 BTC 分钟行情和大户持仓…':'缺少连续、有效的分钟行情，暂不提供点位。'
 return ''
}
function recalcBTC(force=false){
 const now=Date.now()
 if(idx!==0||opts.demo){btc.snapshot=null;btc.locked=false;return}
 const cause=forecastBlocked(now)
 const prev=btc.snapshot
 if(prev&&prev.expires<=now){btc.snapshot=null;btc.locked=false;force=true}
 if(cause){btc.invalid=cause;return}
 if(btc.locked&&btc.snapshot){btc.invalid='';return}
 if(!force&&prev&&!btc.invalid&&now-prev.now<15000)return
 const items=[...(newsLive&&now-btc.newsAt<10*minute?news:[]),...manual.filter(x=>x.forBTC===true)]
 btc.snapshot=btcForecast({bars:btc.bars,spot:last(data.ks).c,quoteTime:data.updated,pos:btc.pos,oi:btc.oi,items,now})
 btc.invalid=btc.snapshot?'':'有效历史样本不足，暂不提供点位。'
}
async function fetchBTC(force=false){
 if(idx!==0||opts.demo||document.hidden||btc.pending||!data.live||!navigator.onLine)return
 const now=Date.now()
 const current=btc.bars.length&&last(btc.bars).end+1===Math.floor(now/minute)*minute
 if(!force&&(now-btc.lastFetch<12000||current&&now-btc.lastFetch<55000))return
 btc.pending=true;btc.lastFetch=now
 const stats=(name,key)=>market('/futures/data/'+name+'?symbol=BTCUSDT&period=5m&limit=24').then(a=>{const values=btcStats(a,key);if(values.length>=4)btc[key==='longAccount'?'pos':'oi']=values})
 try{
  await Promise.allSettled([
   market('/fapi/v1/klines?symbol=BTCUSDT&interval=1m&limit=1000').then(rows=>{
    const bars=parseK(rows,minute).filter(b=>b.end<now)
    if(bars.length>=600)btc.bars=bars
   }),stats('topLongShortPositionRatio','longAccount'),stats('openInterestHist','sumOpenInterest')
  ])
 }finally{
  btc.pending=false
  if(idx===0&&!opts.demo){paintBTC(true);if(force)toast(btc.invalid?'暂无有效预测':'已重新计算 BTC 走势')}
 }
}

const btcHeading='<h2>'+ic('brain',21)+'AI 综合交易分析</h2><span class="btcScope">BTC/USDT · 未来 15 分钟</span>'
const btcLabel=x=>Math.abs(x)<.06?0:Math.sign(x)
function btcFactor(title,v,value){
 const s=btcLabel(v)
 return '<div class="btcFactor"><span>'+title+'</span><b class="'+color(s)+'">'+value+'</b></div>'
}
function btcMarkup(){
 const f=btc.snapshot
 const retry='<button class="ib" aria-label="重新分析 BTC" title="重新分析 BTC" data-act="btcReload">'+ic('refresh',16)+'</button>'
 if(btc.invalid||!f)return '<div class="between wrap"><div class="row wrap">'+btcHeading+'</div><div class="row sub">'+esc(btc.invalid||'正在计算…')+(!opts.demo&&data.live?retry:'')+'</div></div>'
 const change=100*(f.priceTarget/f.spot-1)
 const dir=f.side>0?'偏多':f.side<0?'偏空':'震荡观望'
 const lock=btc.locked?'恢复滚动':'锁定本次'
 const windowText=time(f.now,false,true)+' – '+time(f.expires,false,true)
 const counts=f.headlines.items.length
 const entryRows=f.plans.map(p=>'<div class="levels"><b class="'+color(p.side)+'">'+(p.side>0?'上破做多':'下破做空')+'</b><b>'+fmtBTC(p.entry)+'</b><b class="up">'+fmtBTC(p.take)+'</b><b class="down">'+fmtBTC(p.stop)+'</b></div>').join('')
 const trigger=btc.locked&&btc.bars.find(b=>b.end>=f.now&&b.end<f.expires&&f.plans.some(p=>p.side*(b.c-p.entry)>0))
 const hit=trigger&&f.plans.find(p=>p.side*(trigger.c-p.entry)>0)
 const condition=f.risk==='极高'?'波动异常，暂不入场。点位仅供观察。':hit?time(trigger.end+1,false,true)+' 收盘价 '+fmtBTC(trigger.c)+' 已'+(hit.side>0?'站上':'跌破')+'触发价，仅记录首次突破。':!f.side?'先观望，等待 1 分钟收盘突破任一侧。':'等待 1 分钟收盘'+(f.side>0?'站上':'跌破')+'入场价。'
 return '<div class="between wrap btcTop"><div class="row wrap">'+btcHeading+'</div><div class="row btcControls"><small>'+(btc.locked?'已锁定 · ':'')+windowText+'</small><button class="pill" data-act="btcLock">'+lock+'</button><button class="linky" data-act="btcExplain">分析依据'+ic('right',15)+'</button></div></div>'+
 '<div class="btcCore"><div class="btcView"><div class="row wrap">'+chip(dir,color(f.side)||'blue')+chip(f.risk+'风险',f.risk==='中等'?'gold':'down')+'<small>参考价 '+fmtBTC(f.spot)+'</small></div>'+
 '<div class="row wrap btcTarget"><small>期末估价</small><strong>'+fmtBTC(f.priceTarget)+'</strong><small>USDT</small><b class="'+color(change)+'">'+pct(change,3)+'</b></div>'+
 '<div class="hint">期末参考区间　'+fmtBTC(f.band[0])+' – '+fmtBTC(f.band[1])+'</div></div>'+
 '<div class="btcLevels"><div class="levels sub"><span>触发条件</span><span>入场价</span><span>止盈价</span><span>止损价</span></div>'+entryRows+
 '<div class="hint">'+condition+(hit?'':' 未触发则在 '+time(f.expires,false,true)+' 失效。')+(btc.locked?'':' 每 15 秒重算。')+'</div></div>'+
 '<div class="btcInputs">'+btcFactor('相似走势',f.tech,outlook(btcLabel(f.tech)))+
 btcFactor('大户多头',f.whales,f.position?sign(f.delta)+fm(f.delta)+' 个百分点':'未计入')+
 btcFactor('5m 主动净买额',f.flows,sign(f.netBuy)+unit(f.netBuy))+
 btcFactor('BTC 消息',f.sentiment,counts?outlook(btcLabel(f.sentiment))+' · '+counts+' 条':'未计入')+'</div></div>'+
 '<div class="btcFoot"><span>'+ic('info',15)+' '+(f.reasons.length?f.reasons.join('，')+'。':'')+'估算未计手续费和滑点，不自动下单。</span><span>UTC+8 · USDT</span></div>'
}
function btcCard(){
 if(idx!==0)return ''
 recalcBTC()
 return '<section class="panel btcPanel" id="btcPanel">'+btcMarkup()+'</section>'
}
function paintBTC(force=false){
 const root=$('#btcPanel')
 if(idx!==0||!root)return
 const before=btc.snapshot,err=btc.invalid
 recalcBTC(force)
 if(force||before!==btc.snapshot||err!==btc.invalid)root.innerHTML=btcMarkup()
}
function btcDetails(){
 const f=btc.snapshot
 if(!f||forecastBlocked(Date.now())){paintBTC();return}
 const money=n=>sign(n)+fm(n,2)+' USDT'
 const contribution=(label,value)=>kv(label,money(value*f.atr))
 const when=ts=>time(ts,false,true)
 const items=f.headlines.items
 const sources=items.map(a=>'<div class="note longtxt">'+a.source+' · '+time(a.ts)+'　'+chip(outlook(a.d),color(a.d))+'<br>'+(a.url?'<a target="_blank" rel="noopener noreferrer" href="'+esc(a.url)+'">'+esc(a.title)+'</a>':esc(a.title))+'</div>').join('')
 modal('BTC · 15 分钟分析依据',
 '<div class="row wrap">'+chip(f.risk+'风险',f.risk==='中等'?'gold':'down')+'<small>本次快照 '+when(f.now)+' – '+when(f.expires)+' · UTC+8</small></div>'+
 '<p>参考价 '+fmtBTC(f.spot)+'，15 分钟后估算 '+fmtBTC(f.priceTarget)+' USDT。价格区间来自相似样本的第 20 和 80 百分位，经波动和综合信号调整。区间不保证覆盖实际价格。</p>'+
 '<h3>各项对预测价格的影响</h3>'+
 contribution('行情与相似走势',f.tech)+contribution('主动成交与未平仓量',f.flows)+
 (f.position?contribution('大户仓位',f.whales):kv('大户仓位','缺失，未计入'))+
 (items.length?contribution('消息情绪',f.sentiment):kv('消息情绪','无近期消息，未计入'))+
 '<div class="note">'+esc(f.reasons.join('，')||'目前未检测到额外风险因素')+'。模型未经样本外验证，风险等级仅用于比较当前信号，止损无法保证成交价。</div>'+
 '<h3>行情与资金</h3><p>报价时间 '+when(f.quoteTime)+'，分钟线收盘时间 '+when(f.end+1)+'。最近 5 根已收盘分钟线的主动净买额为 '+money(f.netBuy)+'，占成交额 '+pct(f.imbalance*100)+'。</p>'+
 '<p>'+(f.position?'截至 '+time(f.position.ts)+'，大户多头持仓占比 '+fm(f.position.current)+'%，15 分钟变化 '+sign(f.delta)+fm(f.delta)+' 个百分点。':'暂无近期大户多空持仓数据。')+(f.interest?'截至 '+time(f.interest.ts)+'，未平仓量在 15 分钟内变化 '+pct(f.oiPct)+'。':'未平仓量不可用，按原始买卖方向计算。')+'大户数据为币安汇总持仓，主动成交来自全市场。</p>'+
 '<h3>消息面 · 近两小时</h3>'+(sources||'<p>没有可用的 BTC 快讯。演示内容不参与分析。可在「AI 快讯」粘贴消息并勾选纳入 BTC 分析。</p>')+
 '<h3>模型与点位规则</h3><p>本地 K 近邻模型比较 3 分钟和 15 分钟动量、均线差与波动率。从最近约 1,000 根分钟线中选出 '+f.knn.indices.length+' 个后续 15 分钟不重叠的样本。按当时波动标准化收益后取中位数，再结合最新价格变动、买卖差额、大户仓位与朴素贝叶斯消息情绪。人工录入按添加时间计，消息未独立核实。</p>'+
 '<p>各项使用预设权重。14 根分钟线的平均真实波幅为 '+fm(f.atr)+' USDT，预测涨跌幅度小于该波幅的 0.45 倍时观望。仓位数据缺失、信号冲突或波动放大时提高风险等级。</p>'+
 '<p>入场价取最近 3 根已收盘分钟线与参考价的高点或低点，额外留出 0.1 倍平均真实波幅。止损距离取 1.2 倍波幅与参考价的 0.08% 中较大者。止盈距离为止损距离的 1.5 倍。触发后的目标与期末估价分别计算。</p>'+
 '<div class="note">滚动分析每 15 秒生成新点位。锁定后，点位保持到本次窗口结束或主动解锁。没有自动委托或持仓管理功能。</div>')
}
function btcAction(name){
 if(name==='btcExplain')btcDetails()
 if(name==='btcLock'){
  if(!btc.locked&&(forecastBlocked(Date.now())||!btc.snapshot||btc.snapshot.expires<=Date.now())){paintBTC(true);return}
  btc.locked=!btc.locked
  paintBTC(true)
  toast(btc.locked?'本次价格和点位已锁定至 '+time(btc.snapshot.expires,false,true):'已恢复滚动分析')
 }
 if(name==='btcReload'){refresh(true);fetchBTC(true)}
}
