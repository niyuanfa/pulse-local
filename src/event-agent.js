// The server owns the loop. Changing the chart, closing a tab or polling never places an order.
let trialState=null,trialFailure='',trialSeq=0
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
 const o=s.active,{win=0,loss=0,flat=0}=s.counts||{},total=win+loss
 const drill=s.train?.active
 const label=s.enabled?'暂停自动训练':'继续自动训练'
 const state=s.error?'等待重试':o?trialClock(o):drill?trialClock(drill):s.enabled?s.busy?'模型正在分析…':'准备下一轮':'已暂停'
 const warning=trialFailure||s.error
 const money=v=>v==null?'—':(v>0?'+':'')+fm(v,2)
 const [latest,prior]=s.trend||[]
 const trend=latest==null?'再结算 '+(20-total)+' 笔非持平样本后显示近期命中率':'最近 20 笔 '+fm(latest*100,0)+'%'+(prior==null?'':' · 前 20 笔 '+fm(prior*100,0)+'%')
 const live=typeof eventLivePx==='function'?eventLivePx(o?.pair||symbol()):null
 const details=o?'<div class="trialOrder"><div><small>预测方向</small><strong class="'+(o.direction==='UP'?'up':'down')+'">'+trialSide(o)+'</strong></div><div><small>下单金额</small><strong>'+(o.stake==null?'—':fm(o.stake,2)+' USDT')+'</strong></div><div><small>开仓价 · '+time(o.start,true)+'</small><strong>'+trialPrice(o.entry)+'</strong></div><div><small>指数价格</small><strong id="trialLive">'+trialPrice(live)+'</strong></div><div><small>剩余时间</small><strong class="trialClock">'+trialClock(o)+'</strong></div><div><small>到期时间 · UTC+8</small><strong>'+maTime(o.end)+'</strong></div><div><small>奖金支付率</small><strong>'+fm((o.rate??s.rate??.8)*100,0)+'%</strong></div><div><small>模型标识</small><strong>'+esc(o.model)+'</strong></div></div><progress aria-label="本轮模拟进度" max="1" value="'+trialProgress(o)+'"></progress><div class="planBasis"><b>本轮判断　</b>'+esc(o.reason)+'<div class="hint">本地分类器看涨分 '+fm(o.score*100,1)+' / 100 · '+(total?'根据已结算样本更新，分数不代表胜率':'尚无训练样本')+'</div></div>':''
 const evText=s.ev==null?'尚无已结算样本':(s.ev>0?'+':'')+fm(s.ev*100,1)+'%'
 const causes=Object.entries(s.causes||{})
 const journal=(s.journal||[]).map(j=>'<li><small>'+maTime(j.at)+' · '+esc(j.kind)+'</small><div>'+esc(j.text)+'</div></li>').join('')
 return '<div class="bankHero"><div><small>'+esc(s.pair)+' 剩余权益</small><strong>'+fm(s.equity??s.cash??100,2)+'</strong><span>USDT</span></div><div class="bankMeta"><span>可用 <b>'+fm(s.cash??100,2)+'</b></span><span class="'+(s.pnl>0?'up':s.pnl<0?'down':'')+'">累计盈亏 <b>'+money(s.pnl??0)+'</b></span><span>本金 <b>'+fm(s.bank??100,2)+'</b></span></div><button class="secondary" data-desk="resetBank">重新从 100U 开始</button></div>'+
 '<div class="between wrap"><div class="row wrap"><h2>'+ic('brain',20)+'自动模拟</h2>'+chip(s.pair+' · '+trialTerm(s.term),'blue')+'<b class="trialClock">'+state+'</b></div><button class="secondary" data-desk="trial">'+label+'</button></div>'+
 (warning?'<div class="pHint">'+esc(warning)+(s.retry?' · '+time(s.retry,false,true)+' 后重试':'')+'</div>':'')+
 (o&&!s.enabled?'<p class="hint">已停止新开单，本轮仍会自动结算。</p>':'')+
 (!o&&drill?'<div class="planBasis"><b>训练中　</b>'+esc(drill.direction==='UP'?'上涨':'下跌')+' · '+esc(drill.reason||'')+'<div class="hint">本轮只记盘感，不扣模拟资金。开仓价 '+trialPrice(drill.entry)+'</div></div>':'')+details+
 '<div class="planEffects"><span>下笔 '+fm(s.stake??5,2)+' USDT</span><span>最少 '+fm(s.minStake??5,2)+' USDT</span><span>已结算 <b>'+(total+flat)+'</b></span><span class="up">成功 '+win+'</span><span class="down">失败 '+loss+'</span><span>持平 '+flat+'</span><span>方向命中率 <b>'+(total?fm(100*win/total,1)+'%':'—')+'</b></span><span>训练样本 <b>'+(s.train?.n??0)+'</b></span><span>训练命中率 <b>'+(s.train?.hit==null?'—':fm(s.train.hit*100,1)+'%')+'</b></span><span>保本胜率 <b>'+fm((s.breakEven??1/1.8)*100,1)+'%</b></span><span class="'+(s.ev>0?'up':s.ev<0?'down':'')+'">实际 EV <b>'+evText+'</b></span><span class="hint">'+trend+'</span></div>'+
 (causes.length?'<div class="reviewBox"><b>失败原因汇总</b>'+causes.map(([k,n])=>'<p>'+esc(k)+' · '+n+' 次</p>').join('')+'</div>':'<div class="reviewBox"><b>失败原因汇总</b><p>还没有失败样本。结算后会按开仓前动量和到期涨跌写下原因。</p></div>')+
 (s.history?.[0]?'<div class="between wrap"><b>已平仓</b><span class="hint">右侧金额：猜对返还本金加奖金，猜错显示 0.00</span></div>'+settleCards(s.history):'')+
 '<div class="reviewBox"><b>回溯记录</b>'+(journal?'<ul class="journal">'+journal+'</ul>':'<p>还没有记录。开仓、结算复盘和重置都会留在这里。</p>')+'</div>'+
 '<div class="hint">服务启动后 BTC 和 ETH 会自动开单并持续用 K 线训练盘感。顶部切换币种即可查看各自账本。每单最少 5 USDT。1/5/15 分钟动量必须和模型方向一致，且近期训练命中率高于保本线才开仓。EV 按真实结算计算。10 分钟支付率 80% 时，即使全胜，单笔净 EV 上限也只有 +80%，到不了 +1000%，更到不了 +10000%。重置会回到 100U 并继续训练，旧复盘仍留在回溯记录里。</div>'
}
async function pollTrials(change=false,reset=false){
 const seq=++trialSeq
 const pair=symbol()
 try{
  const response=await fetch('/api/events/agent?pair='+encodeURIComponent(pair),change||reset?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(reset?{reset:true,pair}:{enabled:!trialState?.enabled,pair:trialState?.active?trialState.pair:pair,term:trialState?.active?trialState.term:xp.term})}:{cache:'no-store'})
  if(!response.ok)throw Error(response.status===400?await response.text():response.status===401?'需要登录':'模拟服务未连接')
  const state=await response.json()
  if(seq!==trialSeq)return
  const changed=trialFailure||JSON.stringify(state)!==JSON.stringify(trialState)
  trialState=state;trialFailure=''
  if(!changed)return
 }catch(e){if(seq!==trialSeq)return;trialFailure=e.message}
 const el=$('#trialAgent')
 if(el)el.innerHTML=trialMarkup()
 if(tab===7&&typeof eventPaint==='function')eventPaint()
}
function resetBank(){
 if(!confirm(symbol().replace('USDT','')+' 将回到 100 USDT，并继续自动训练。已写下的复盘仍可回溯。'))return
 pollTrials(false,true)
}
function tickTrialPage(){
 if(tab!==7||document.hidden)return
 const progress=$('#trialAgent progress'),live=$('#trialLive')
 const clockOrder=trialState?.active||trialState?.train?.active
 if(progress&&trialState?.active)progress.value=trialProgress(trialState.active)
 if(clockOrder&&!trialState.error)for(const clock of all('#trialAgent .trialClock'))clock.textContent=trialClock(clockOrder)
 if(live&&typeof eventLivePx==='function')live.textContent=trialPrice(eventLivePx(trialState?.active?.pair||symbol()))
 if(typeof eventLive==='function')eventLive()
 else if(typeof eventPaint==='function')eventPaint()
 if(trialState&&trialState.pair!==symbol()){trialState=null;pollTrials();return}
 pollTrials()
}
