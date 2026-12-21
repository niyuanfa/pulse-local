let scanFeed=null,scanIssue='',scanLoading=false
const scanPrice=v=>v.toLocaleString('en-US',{maximumSignificantDigits:8})
const scanPair=s=>'<a class="scanPair" target="_blank" rel="noopener noreferrer" href="https://www.binance.com/zh-CN/futures/'+encodeURIComponent(s)+'">'+esc(s.replace(/USDT$/,''))+'<small> / USDT ↗</small></a>'
function scanChart(item){
 const rows=item.candles,hi=Math.max(item.resistance,...rows.map(r=>r[1])),lo=Math.min(...rows.map(r=>r[2]))
 const y=p=>5+64*(hi-p)/(hi-lo||1),v=Math.max(1,...rows.map(r=>r[4]))
 const candles=rows.map(([o,h,l,c,vol],i)=>{
  const x=8+i*15,col=c>=o?'#009c7a':'#e44c62'
  return '<g fill="'+col+'"><path stroke="'+col+'" d="M'+x+' '+y(l)+'V'+y(h)+'"/><rect x="'+(x-4)+'" y="'+y(Math.max(o,c))+'" width="8" height="'+Math.max(1,Math.abs(y(o)-y(c)))+'"/><rect opacity=".36" x="'+(x-4)+'" width="8" y="'+(95-vol/v*19)+'" height="'+vol/v*19+'"/></g>'
 }).join('')
 return '<svg viewBox="0 0 181 98" role="img" aria-label="近一小时五分钟K线、成交额与两小时压力线">'+candles+'<path d="M0 '+y(item.resistance)+'H181" stroke="#4764d6" stroke-dasharray="4 3"/></svg>'
}
function scanCard(r,stale){
 const a=r.analysis
 const state=stale?'历史快照':r.alerted?'已提醒':a?.verdict==='REJECT'?'AI 暂不确认':r.missing.length?'观察中':'待 AI 复核'
 const metric=(name,v)=>'<div><small>'+name+'</small><b>'+v+'</b></div>'
 return '<article class="panel scanCard"><div class="between wrap">'+scanPair(r.symbol)+chip(state,r.alerted&&!stale?'up':'blue')+'</div>'+
 '<div class="scanData"><div>'+scanChart(r)+'<small>5m · 蓝线 '+scanPrice(r.resistance)+'</small></div><div class="scanNumbers">'+
 metric('收盘价',scanPrice(r.price))+metric('15m 涨跌',pct(r.change))+metric('成交额倍数',fm(r.volume,1)+'×')+metric('主动买入',fm(r.flow,1)+'%')+
 metric('15m 持仓量',r.oi==null?'缺失':pct(r.oi))+metric('资金费率',r.fee==null?'缺失':pct(r.fee,4))+'</div></div>'+
 '<div class="scanLead">符合 '+r.passed+' / 7 项 · 15m 相对 BTC '+sign(r.relative)+fm(r.relative)+' 个百分点</div>'+
 (r.missing.length?'<p class="hint">'+r.missing.map(esc).join(' · ')+'</p>':'')+
 (a?'<div class="planBasis"><b>AI 解读</b>　'+esc(a.evidence)+'<br><b>反证</b>　'+esc(a.counter)+'<br><small>'+esc(a.model)+'</small></div>':'')+
 '<small>5 分钟收盘回到 '+scanPrice(r.resistance)+' 下方，突破失效。</small></article>'
}
function scanView(){
 const scan=scanFeed?.scan,problem=scanIssue||scanFeed?.error,alerts=scanFeed?.alerts||[]
 const notify=read('radarNotifications',false)
 const intro='<section class="panel"><div class="between wrap"><h2>'+ic('radar',21)+'启动雷达</h2><button class="secondary" data-scan="notify">'+(notify?'关闭桌面提醒':'开启桌面提醒')+'</button></div>'+
 '<p class="hint">每 5 分钟扫描币安 USDT 永续。只在放量突破、买盘持续、持仓增加等七项全部满足且 AI 复核通过时提醒。公开交易数据无法确认交易者身份和意图。</p>'+
 (problem?'<p class="pHint">'+esc(problem)+'</p>':'')
 if(!scan)return intro+'<p class="hint">等待首轮扫描完成。提醒记录由服务器保存，桌面通知需要页面保持打开。</p></section>'
 const stale=!!problem||Date.now()-scan.at>420000
 const verdict=stale?'行情未更新，暂停提醒':scan.rows.some(r=>r.alerted)?'发现启动信号':scan.pending?'AI 正在排队复核':'本轮没有确认信号'
 const performance=alerts.filter(v=>v.outcome)
 const log=alerts.map(v=>[time(v.at,true),scanPair(v.symbol),scanPrice(v.resistance),v.outcome?pct(v.outcome.change):Date.now()-v.at>2400000?'待补行情':'跟踪中',v.outcome?pct(v.outcome.worst):'—',v.outcome?(v.outcome.lost?'是':'否'):'—'])
 return '<div class="stack scanDesk">'+intro+'<div class="scanLead"><b>'+verdict+'</b> · '+time(scan.at,true,true)+' UTC+8 · 扫描 '+scan.count+' 个合约 · 流动性初筛 '+scan.liquid+' 个 · 深查 '+scan.checked+'/'+scan.requested+' 个</div>'+
 (scan.modelError?'<p class="pHint">'+esc(scan.modelError)+'</p>':'')+
 '<small>24h 成交额 ≥ 1,000 万 U，涨跌幅在 −20% 和 +25% 之间。优先检查短线走强或靠近 24h 高点的合约，每轮最多复核一个候选。桌面提醒需保持页面打开。</small></section>'+
 '<div class="scanGrid">'+scan.rows.map(r=>scanCard(r,stale)).join('')+'</div>'+
 '<section class="panel"><h2>提醒后表现 · 最近 20 条</h2><p class="hint">从提醒后下一根 5 分钟开盘起跟踪 30 分钟。'+(performance.length?'已完成 '+performance.length+' 条，收涨 '+performance.filter(v=>v.outcome.change>0).length+' 条。':'暂无完成跟踪的记录。')+'涨跌未计交易成本，不计入事件合约账本。</p>'+
 (log.length?table(['提醒时间','合约','突破位','30m 涨跌','最低相对开盘','跌回突破位'],log):'<small>暂无提醒</small>')+'</section></div>'
}
async function scanNotify(){
 if(!('Notification' in window)){toast('当前浏览器不支持桌面通知');return}
 const enabled=read('radarNotifications',false)
 if(!enabled&&await Notification.requestPermission()!=='granted'){toast('未取得通知权限，保留站内提醒');return}
 save('radarNotifications',!enabled);render()
}
async function pollRadar(){
 if(scanLoading)return
 scanLoading=true
 try{
  const r=await fetch('/api/radar',{cache:'no-store',signal:AbortSignal.timeout(15000)})
  if(!r.ok)throw Error()
  scanFeed=await r.json();scanIssue=''
  const alert=scanFeed.alerts[0]
  if(alert&&Date.now()-alert.at<300000&&alert.at>read('lastScanAlert',0)){
   save('lastScanAlert',alert.at)
   const msg=alert.symbol+' 放量突破 · 观察位 '+scanPrice(alert.resistance)+'，查看启动雷达'
   toast(msg)
   if(read('radarNotifications',false)&&window.Notification?.permission==='granted'){
    try{new Notification('Pulse 启动雷达',{body:msg,tag:alert.symbol})}catch{toast('桌面通知不可用 · '+msg)}
   }
  }
 }catch{scanIssue='扫描服务暂不可用，请检查登录或网络。'}
 finally{scanLoading=false}
 const root=$('#scanRoot')
 if(root)root.innerHTML=scanView()
}
