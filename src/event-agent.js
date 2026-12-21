// The server owns the loop. Changing the chart, closing a tab or polling never places an order.
let trialState=null,trialFailure='',trialSeq=0,trialBusy=0
const trialTerm=m=>({10:'10 分钟',30:'30 分钟',60:'1 小时',1440:'1 天'})[m]
const trialSide=o=>o.direction==='UP'?'上涨':'下跌'
const trialPay=r=>r.stake==null?null:r.result==='win'?r.stake*(1+(r.rate??(r.term===10?.8:.85))):r.result==='flat'?r.stake:0
function settleCards(rows){
 return '<div class="settleList">'+rows.map(r=>{
  const up=r.direction==='UP',pay=trialPay(r),rate=r.rate??(r.term===10?.8:.85)
  return '<article class="settleCard"><div class="settleHead"><div class="settlePair"><i class="settleSide '+(up?'up':'down')+'">'+(up?'涨':'跌')+'</i><b>'+esc(r.pair||'')+'</b><span class="'+(up?'up':'down')+'">'+trialSide(r)+'</span></div><strong class="settlePay '+(r.result==='win'?'up':r.result==='loss'?'':'gold')+'">'+(pay==null?'—':(pay>0?'+':'')+fm(pay,2)+' USDT')+'</strong></div><div class="settleGrid"><div><small>数量 (USDT)</small><b>'+(r.stake==null?'—':fm(r.stake,2))+'</b></div><div><small>开仓价</small><b>'+trialPrice(r.entry)+'</b></div><div><small>开仓时间</small><b>'+maTime(r.start)+'</b></div><div><small>奖金支付率</small><b>'+fm(rate*100,0)+'%</b></div><div><small>平仓价</small><b>'+trialPrice(r.close)+'</b></div><div><small>平仓时间</small><b>'+maTime(r.end)+'</b></div></div>'+(r.pnl==null?'':'<div class="hint">净盈亏 '+(r.pnl>0?'+':'')+fm(r.pnl,2)+' USDT · '+(r.result==='win'?'猜对返还本金和奖金':r.result==='flat'?'持平退回本金':'猜错本金归零')+'</div>')+(r.review?'<div class="reviewNote"><b>复盘</b> '+esc(r.review.text)+'</div>':'')+'</article>'
 }).join('')+'</div>'
}
const trialPrice=p=>p==null?'等待指数':fm(p,8)
function trialClock(o){
 const now=Date.now(),before=now<o.start
 const left=Math.max(0,Math.ceil(((before?o.start:o.end)-now)/1000))
 if(!left)return '等待到期指数'
 return (before?'距开单 ':'距结算 ')+[Math.floor(left/3600),Math.floor(left/60)%60,left%60].map(v=>String(v).padStart(2,'0')).join(':')
}
const trialProgress=o=>clamp((Date.now()-o.start)/(o.end-o.start),0,1)
function trialMarkup(){
 const s=trialState
 if(!s)return '<div class="hint">'+esc(trialFailure||'读取自动模拟记录…')+'</div>'
 const drill=s.train?.active
 const o=s.active||drill,{win=0,loss=0,flat=0}=s.counts||{},total=win+loss
 const training=!!o&&!s.active
 const label=s.enabled?'暂停自动训练':'继续自动训练'
 const state=s.error?'等待重试':o?trialClock(o):s.enabled?s.busy?'模型正在分析…':'准备下一轮':'已暂停'
 const warning=trialFailure||s.error
 const money=v=>v==null?'—':(v>0?'+':'')+fm(v,2)
 const [latest,prior]=s.trend||[]
 const trend=latest==null?'再结算 '+(20-total)+' 笔非持平样本后显示近期命中率':'最近 20 笔 '+fm(latest*100,0)+'%'+(prior==null?'':' · 前 20 笔 '+fm(prior*100,0)+'%')
 const live=typeof eventLivePx==='function'?eventLivePx(o?.pair||symbol()):null
 const details=o?'<div class="trialOrder"><div><small>预测方向</small><strong class="'+(o.direction==='UP'?'up':'down')+'">'+trialSide(o)+'</strong></div><div><small>下单金额</small><strong>'+(training?'训练 · 不下单':o.stake==null?'—':fm(o.stake,2)+' USDT')+'</strong></div><div><small>开仓价 · '+time(o.start,true)+'</small><strong>'+trialPrice(o.entry)+'</strong></div><div><small>指数价格</small><strong id="trialLive">'+trialPrice(live)+'</strong></div><div><small>剩余时间</small><strong class="trialClock">'+trialClock(o)+'</strong></div><div><small>到期时间 · UTC+8</small><strong>'+maTime(o.end)+'</strong></div><div><small>奖金支付率</small><strong>'+fm((o.rate??s.rate??.8)*100,0)+'%</strong></div><div><small>模型标识</small><strong>'+esc(o.model)+'</strong></div></div><progress aria-label="本轮模拟进度" max="1" value="'+trialProgress(o)+'"></progress><div class="planBasis"><b>本轮判断　</b>'+esc(o.reason)+'<div class="hint">'+(training?'本轮只记盘感，不扣模拟资金。':'')+'本地分类器看涨分 '+fm((o.score??.5)*100,1)+' / 100 · '+(total?'根据已结算样本更新，分数不代表胜率':'尚无训练样本')+'</div></div>':''
 const evText=s.ev==null?'尚无已结算样本':(s.ev>0?'+':'')+fm(s.ev*100,1)+'%'
 const causes=Object.entries(s.causes||{})
 const journal=(s.journal||[]).map(j=>'<li><small>'+maTime(j.at)+' · '+esc(j.kind)+'</small><div>'+esc(j.text)+'</div></li>').join('')
 const sense=s.sense,similar=sense?.similar,regimeName={trend:'同向趋势',reversal:'短线翻向',chop:'窄幅震荡',mixed:'方向混杂'}[sense?.regime]||'尚未归类'
 const senseBox='<div class="reviewBox"><b>盘感经验</b>'+(sense?'<p>当前局面 '+esc(regimeName)+' · 已沉淀 '+sense.n+' 笔真实结算</p>'+(similar?.n?'<p>相似旧局 '+similar.n+' 笔：上涨 '+similar.up+'，下跌 '+similar.down+'，当时模型命中 '+(similar.modelHit==null?'—':fm(similar.modelHit*100,1)+'%')+'</p>':'<p>相似旧局还不够，先继续积累结算样本。</p>')+(sense.rules||[]).map(rule=>'<p>'+esc(rule.text)+' · '+rule.n+' 笔 · 命中 '+(rule.hit==null?'—':fm(rule.hit*100,1)+'%')+(rule.keep?' · 可参考':' · 未过保本线，降权')+'</p>').join(''):'<p>结算后会按局面统计相似旧局，并写成带命中率的规则。没有数字的感想不会进入下一轮。</p>')+'</div>'
 return '<div class="bankHero"><div><small>'+esc(s.pair)+' 单币实验权益</small><strong>'+fm(s.equity??s.cash??100,2)+'</strong><span>USDT</span></div><div class="bankMeta"><span>可用 <b>'+fm(s.cash??100,2)+'</b></span><span class="'+(s.pnl>0?'up':s.pnl<0?'down':'')+'">累计盈亏 <b>'+money(s.pnl??0)+'</b></span><span>本金 <b>'+fm(s.bank??100,2)+'</b></span></div><button class="secondary" data-desk="resetBank">重置单币实验</button></div>'+
 '<div class="between wrap"><div class="row wrap"><h2>'+ic('brain',20)+'自动模拟</h2>'+chip(s.pair+' · '+trialTerm(s.term),'blue')+'<b class="trialClock">'+state+'</b></div><button class="secondary" data-desk="trial">'+label+'</button></div>'+
 (warning?'<div class="pHint">'+esc(warning)+(s.retry?' · '+time(s.retry,false,true)+' 后重试':'')+'</div>':'')+
 (o&&!s.enabled?'<p class="hint">已停止新开单，本轮仍会自动结算。</p>':'')+details+
 '<div class="planEffects"><span>下笔 '+fm(s.stake??5,2)+' USDT</span><span>最少 '+fm(s.minStake??5,2)+' USDT</span><span>已结算 <b>'+(total+flat)+'</b></span><span class="up">成功 '+win+'</span><span class="down">失败 '+loss+'</span><span>持平 '+flat+'</span><span>方向命中率 <b>'+(total?fm(100*win/total,1)+'%':'—')+'</b></span><span>训练样本 <b>'+(s.train?.n??0)+'</b></span><span>训练命中率 <b>'+(s.train?.hit==null?'—':fm(s.train.hit*100,1)+'%')+'</b></span><span>保本胜率 <b>'+fm((s.breakEven??1/1.8)*100,1)+'%</b></span><span class="'+(s.ev>0?'up':s.ev<0?'down':'')+'">实际 EV <b>'+evText+'</b></span><span class="hint">'+trend+'</span></div>'+
 (causes.length?'<div class="reviewBox"><b>失败原因汇总</b>'+causes.map(([k,n])=>'<p>'+esc(k)+' · '+n+' 次</p>').join('')+'</div>':'<div class="reviewBox"><b>失败原因汇总</b><p>还没有失败样本。结算后会按开仓前动量和到期涨跌写下原因。</p></div>')+
 senseBox+
 (s.history?.[0]?'<div class="between wrap"><b>已平仓</b><span class="hint">右侧金额：猜对返还本金加奖金，猜错显示 0.00</span></div>'+settleCards(s.history):'')+
 '<div class="reviewBox"><b>回溯记录</b>'+(journal?'<ul class="journal">'+journal+'</ul>':'<p>还没有记录。开仓、结算复盘和重置都会留在这里。</p>')+'</div>'+
 '<div class="hint">服务启动后 BTC 和 ETH 会自动开单并持续用 K 线训练盘感。顶部切换币种即可查看各自账本。每单最少 5 USDT。1/5/15 分钟动量必须和模型方向一致，且近期训练命中率高于保本线才开仓。EV 按真实结算计算。10 分钟支付率 80% 时，即使全胜，单笔净 EV 上限也只有 +80%，到不了 +1000%，更到不了 +10000%。重置只把资金回到 100U，分类器权重和盘感经验会保留。</div>'
}
async function pollTrials(change=false,reset=false){
 if(!change&&!reset&&trialBusy)return
 const seq=++trialSeq,pair=symbol()
 trialBusy=seq
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),20000)
 try{
  const response=await fetch('/api/events/agent?pair='+encodeURIComponent(pair),{...(change||reset?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(reset?{reset:true,pair}:{enabled:!trialState?.enabled,pair:trialState?.active?trialState.pair:pair,term:trialState?.active?trialState.term:xp.term})}:{cache:'no-store'}),signal:ctl.signal})
  if(!response.ok)throw Error(response.status===400?await response.text():response.status===401?'需要登录':'模拟服务未连接')
  const state=await response.json()
  if(pair!==symbol()||seq!==trialSeq&&trialState)return
  const changed=trialFailure||JSON.stringify(state)!==JSON.stringify(trialState)
  trialState=state;trialFailure=''
  if(!changed)return
 }catch(e){
  if(pair!==symbol()||seq!==trialSeq&&trialState)return
  trialFailure=e.name==='AbortError'?'模拟记录读取超时':e.message
 }finally{
  clearTimeout(timer)
  if(trialBusy===seq)trialBusy=0
 }
 const goal=$('#goalLedger')
 if(goal)goal.innerHTML=goalMarkup()
 const el=$('#trialAgent')
 if(el)el.innerHTML=trialMarkup()
 if(tab===7&&typeof eventPaint==='function')eventPaint()
}
function resetBank(){
 if(!confirm(symbol().replace('USDT','')+' 单币实验将回到 100 USDT，目标账本不变，并继续自动训练。分类器权重和盘感经验会保留，已写下的复盘仍可回溯。'))return
 pollTrials(false,true)
}
let trialPollTime=0
function tickTrialPage(){
 if(tab!==7||document.hidden)return
 const progress=$('#trialAgent progress'),live=$('#trialLive')
 const clockOrder=trialState?.active||trialState?.train?.active
 if(progress&&clockOrder)progress.value=trialProgress(clockOrder)
 if(clockOrder&&!trialState.error)for(const clock of all('#trialAgent .trialClock'))clock.textContent=trialClock(clockOrder)
 if(live&&typeof eventLivePx==='function')live.textContent=trialPrice(eventLivePx(clockOrder?.pair||symbol()))
 if(typeof eventLive==='function')eventLive()
 else if(typeof eventPaint==='function')eventPaint()
 if(trialState&&trialState.pair!==symbol()){trialState=null;pollTrials();return}
 if(!trialState||Date.now()-trialPollTime>=10000){trialPollTime=Date.now();pollTrials()}
}

function goalMarkup(){
 const g=trialState?.goal
 if(!g)return '<div class="hint">'+esc(trialFailure||'读取目标账本…')+'</div>'
 const cash=cents=>fm(cents/100,2)
 const progress=g.balance/g.target*100
 const pending=g.orders.find(o=>o.settled==null)
 const phase=g.balance>=g.target?'已达标':pending?'模拟单待结算':g.balance<500?'仅训练 · 余额不足':Object.values(trialState.books).some(b=>b.enabled)?'前向验证中':'已暂停'
 const lines=['BTCUSDT','ETHUSDT'].map(pair=>{
  const row=g.latest.find(r=>r.pair===pair),book=trialState.books[pair]
  const head='<b>'+pair.slice(0,3)+' · '+trialTerm(book.term)+'</b>'
  if(book.enabled&&book.error)return '<div>'+head+'<span>'+esc(book.error)+'</span><small>'+(book.retry?time(book.retry,true,true)+' 后自动重试':'等待恢复')+'</small></div>'
  if(!row||row.term!==book.term)return '<div>'+head+'<span>'+esc(!book.enabled?'已暂停':pair===trialState.pair&&trialState.error||'等待下一轮预测')+'</span></div>'
  const {decision:d}=row,gate=d.gate
  const sample=gate.n?'命中 '+gate.wins+'/'+gate.n+' · 下界 '+fm(gate.lower*100,1)+'%':'尚无已结算验证样本'
  const action=row.stake?'模拟 '+cash(row.stake)+' U':esc(gate.reason)
  const label=row.settled==null?(Date.now()>=row.expiry?'等待补价':time(row.expiry,true)+' 到期'):row.closing===row.entry?'持平':(row.closing>row.entry)===(d.direction==='UP')?'预测命中':'预测未中'
  return '<div>'+head+'<span>'+(!book.enabled?'已暂停 · ':'')+trialSide(d)+' · '+action+'</span><small>'+label+' · '+sample+' · 保本 '+fm(gate.need*100,1)+'%</small></div>'
 }).join('')
 const orders=g.orders.map(o=>[maTime(o.start),o.pair,trialSide(o.decision),cash(o.stake),trialPrice(o.entry),trialPrice(o.closing),o.pnl==null?'待结算':(o.pnl>0?'+':'')+cash(o.pnl)])
 return '<div class="goalTop"><h2>'+ic('activity',20)+'目标账本 '+chip('模拟 · 共用本金','blue')+'</h2><b>'+phase+'</b></div>'+
 '<div class="goalBody"><div><small>当前权益 / 目标（USDT）</small><div class="goalAmount"><strong>'+cash(g.balance)+'</strong> / '+fm(g.target/100,0)+'</div>'+
 '<progress max="'+g.target+'" value="'+g.balance+'"></progress><div class="hint">进度 '+fm(progress,4)+'%　还差 '+cash(Math.max(0,g.target-g.balance))+' U</div></div>'+
 '<div class="goalStats"><span>初始本金<b>'+cash(g.initial)+'</b></span><span>累计盈亏<b class="'+color(g.balance-g.initial)+'">'+cash(g.balance-g.initial)+'</b></span><span>占用本金<b>'+cash(g.locked)+'</b></span><span>已结算<b>'+g.trades+' 笔</b></span><span>成功 / 失败<b>'+g.wins+' / '+g.losses+'</b></span><span>持平<b>'+(g.trades-g.wins-g.losses)+'</b></span></div></div>'+
 '<div class="goalRows">'+lines+'</div>'+
 (orders.length?table(['开单时间','币种','方向','金额','开盘指数','到期指数','净盈亏'],orders):'')+
 '<div class="hint">每个币种和期限分别验证最近 120 笔非持平预测。至少 '+g.minimum+' 笔且命中率的 95% Wilson 下界超过模拟保本线，才使用权益的 5%（最低 5 U）。仅一笔可占用本金。10 分钟模拟净支付率 80%，其他期限 85%。下方单币实验账本和训练成绩不计入目标。 <a href="/api/events/goal" target="_blank" rel="noopener">核对逐笔记录 ↗</a></div>'+
 (trialFailure?'<div class="pHint">数据未更新 · '+esc(trialFailure)+'</div>':'')
}
