// The server owns the loop. Changing the chart, closing a tab or polling never places an order.
let trialState=null,trialFailure='',trialSeq=0
const trialTerm=m=>({10:'10 分钟',30:'30 分钟',60:'1 小时',1440:'1 天'})[m]
const trialSide=o=>o.direction==='UP'?'看涨':'看跌'
const trialPrice=p=>p==null?'等待指数':fm(p,8)
const trialOutcome={win:'成功',loss:'失败',flat:'持平'}
function trialClock(o){
 const now=Date.now(),before=now<o.start
 const left=Math.max(0,Math.ceil(((before?o.start:o.end)-now)/1000))
 if(!left)return '等待到期指数'
 return (before?'距开单 ':'距结算 ')+[Math.floor(left/3600),Math.floor(left/60)%60,left%60].map(v=>String(v).padStart(2,'0')).join(':')
}
const trialProgress=o=>clamp((Date.now()-o.start)/(o.end-o.start),0,1)
function trialMarkup(){
 const s=trialState
 if(!s)return '<div class="hint">'+esc(trialFailure||'读取本地 Claude 模拟记录…')+'</div>'
 const o=s.active,{win=0,loss=0,flat=0}=s.counts,total=win+loss
 const label=s.enabled?'暂停自动开单':o?'恢复自动开单':'启动 '+coins[idx]+' · '+trialTerm(xp.term)
 const state=s.error?'等待重试':o?trialClock(o):s.enabled?s.busy?'Claude 正在分析…':'准备下一轮':'已暂停'
 const warning=trialFailure||s.error
 const rows=s.history.map(r=>[maTime(r.start),maTime(r.end),trialSide(r),trialPrice(r.entry),trialPrice(r.close),chip(trialOutcome[r.result],r.result==='win'?'up':r.result==='loss'?'down':'gold')])
 const [latest,prior]=s.trend||[]
 const trend=latest==null?'再结算 '+(20-total)+' 笔非持平样本后显示近期命中率':'最近 20 笔 '+fm(latest*100,0)+'%'+(prior==null?'':' · 前 20 笔 '+fm(prior*100,0)+'%')
 const details=o?'<div class="trialOrder"><div><small>预测方向</small><strong class="'+(o.direction==='UP'?'up':'down')+'">'+trialSide(o)+'</strong></div><div><small>开单指数 · '+time(o.start,true)+'</small><strong>'+trialPrice(o.entry)+'</strong></div><div><small>到期时间 · UTC+8</small><strong>'+maTime(o.end)+'</strong></div><div><small>模型标识 · CLI 返回</small><strong>'+esc(o.model)+'</strong></div></div><progress aria-label="本轮模拟进度" max="1" value="'+trialProgress(o)+'"></progress><div class="planBasis"><b>本轮判断　</b>'+esc(o.reason)+'<div class="hint">本地分类器看涨分 '+fm(o.score*100,1)+' / 100 · '+(total?'根据已结算样本更新，分数不代表胜率':'尚无训练样本')+'</div></div>':''
 const previous=s.history[0]
 return '<div class="between wrap"><div class="row wrap"><h2>'+ic('brain',20)+'Claude 自动模拟</h2>'+chip(s.pair+' · '+trialTerm(s.term),'blue')+'<b class="trialClock">'+state+'</b></div><button class="'+(s.enabled?'secondary':'primary')+'" data-desk="trial" '+(!s.enabled&&opts.demo?'disabled':'')+'>'+label+'</button></div>'+
 (warning?'<div class="pHint">'+esc(warning)+(s.retry?' · '+time(s.retry,false,true)+' 后重试':'')+'</div>':'')+
 (o&&!s.enabled?'<p class="hint">已停止新开单，本轮仍会自动结算。</p>':'')+details+
 '<div class="planEffects"><span>已结算 <b>'+(total+flat)+'</b></span><span class="up">成功 '+win+'</span><span class="down">失败 '+loss+'</span><span>持平 '+flat+'</span><span>方向命中率 <b>'+(total?fm(100*win/total,1)+'%':'—')+'</b></span><span>在线学习 '+total+' 次</span><span class="hint">'+trend+'</span></div>'+
 (previous?'<p class="hint">上一轮 · '+trialSide(previous)+' · '+trialOutcome[previous.result]+'　'+trialPrice(previous.entry)+' → '+trialPrice(previous.close)+'</p>'+table(['开单时间','到期时间','方向','开单指数','结算指数','结果'],rows):'')+
 '<div class="hint">每轮调用一次本机 Claude，可能消耗代理额度。使用下一整分钟与到期分钟的指数开盘价，持平不计命中率。只评估方向，不计盈亏。图表切换不影响当前任务，暂停并结算后可更换币种和期限。</div>'
}
async function pollTrials(change=false){
 const seq=++trialSeq
 try{
  const response=await fetch('/api/events/agent',change?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({enabled:!trialState.enabled,pair:trialState.active?trialState.pair:symbol(),term:trialState.active?trialState.term:xp.term})}:{cache:'no-store'})
  if(!response.ok)throw Error(response.status===400?await response.text():'本地模拟服务未连接')
  const state=await response.json()
  if(seq!==trialSeq)return
  const changed=trialFailure||JSON.stringify(state)!==JSON.stringify(trialState)
  trialState=state;trialFailure=''
  if(!changed)return
 }catch(e){if(seq!==trialSeq)return;trialFailure=e.message}
 const el=$('#trialAgent')
 if(el)el.innerHTML=trialMarkup()
}
function tickTrialPage(){
 if(tab!==7||document.hidden)return
 const clock=$('#trialAgent .trialClock'),progress=$('#trialAgent progress')
 if(progress&&trialState?.active)progress.value=trialProgress(trialState.active)
 if(clock&&trialState?.active&&!trialState.error)clock.textContent=trialClock(trialState.active)
 pollTrials()
}
