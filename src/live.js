// The chart timeframe is independent of the signal, ledger and forecast clocks.
const frameCache=new Map(),pendingFrames=new Map(),frameTicks=new Map()
let pendingCoin=null,shown='',requested='',chartEpoch=0,wasDemo=opts.demo
const frameKey=(frame,pair=symbol())=>pair+'/'+frame
const plotFrame=()=>shown||tf
const plotStep=()=>tfs[plotFrame()]*60000
function chartState(){
 const frame=plotFrame()
 if(frame!==tf){
  const v=frameCache.get(frameKey(frame))
  if(v)return v
 }
 return {ks:data.ks,ma7,ma25,signalSet}
}
function keepFrame(key,ks,at){
 const state={...analyzeSeries(ks,at),ks,at}
 frameCache.set(key,state)
 return state
}
function frameButtons(){
 for(const button of all('.pricecard [data-chart]')){
  const active=button.dataset.chart===(requested||plotFrame())
  button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active))
 }
 const tag=$('#plotLabel')
 if(tag)tag.textContent=plotFrame()+(requested&&requested!==plotFrame()?' · 当前图':'')
}
function showFrame(frame){
 if(frame!==tf&&!frameCache.has(frameKey(frame)))return
 if(plotFrame()!==frame)panReset()
 shown=frame;requested=''
 frameButtons();draw()
}
function resetChart(){
 pendingCoin=null;panReset();chartEpoch++;shown=requested='';frameTicks.clear()
 if(opts.demo||wasDemo)frameCache.clear()
 wasDemo=opts.demo
}
function warmFrames(){
 if(opts.demo||!data.live||![0,1,2,6].includes(tab))return
 for(const frame of Object.keys(tfs))if(frame!==tf)fetchFrame(frame)
}
async function switchOverviewCoin(next){
 const epoch=++chartEpoch,frame=plotFrame()
 requested=''
 frameButtons()
 pendingCoin=next===idx?null:next
 strip()
 if(next===idx)return
 const seed=await fetchFrame(frame,false,pairs[next])
 if(epoch!==chartEpoch||tab!==0)return
 pendingCoin=null
 if(!seed){
  strip()
  toast(coins[next]+' 行情未返回，已保留 '+coins[idx]+' 图表')
  return
 }
 keepFrame(frameKey(tf),data.ks,data.updated)
 idx=next;tf=frame;filter='全部'
 reset(seed)
}
function fetchFrame(frame,force=false,pair=symbol()){
 const key=frameKey(frame),step=tfs[frame]*60000,started=Date.now()
 const existing=frameCache.get(key)
 if(!force&&existing&&started-existing.at<12000&&last(existing.ks).end>=started)return Promise.resolve(existing)
 if(pendingFrames.has(key))return pendingFrames.get(key)
 const promise=(async()=>{
  try{
   const rows=await market('/fapi/v1/klines?symbol='+pair+'&interval='+frame+'&limit=240')
   if(opts.demo)return
   const ks=parseK(rows,step),tail=last(ks)
   tail.final=tail.end<started
   const live=frameTicks.get(key),previous=frameCache.get(key)?.ks.at(-1)
   for(const b of [previous,live]){
    if(!b||b.t<last(ks).t)continue
    if(b.t===last(ks).t){
     if(b.final||b.v>last(ks).v||(b.event>=started&&b.v===last(ks).v))ks[ks.length-1]=b
    }else if(mergeBar(ks,b)==='gap')return
   }
   if(last(ks).end<Date.now()-1000)return
   const state=keepFrame(key,ks,Date.now())
   if(pair===symbol()&&plotFrame()===frame&&frame!==tf)draw()
   return state
  }catch{return}
  finally{pendingFrames.delete(key)}
 })()
 pendingFrames.set(key,promise)
 return promise
}
function chooseChart(frame){
 if(!Object.hasOwn(tfs,frame))return
 if(pendingCoin!==null){pendingCoin=null;strip()}
 const epoch=++chartEpoch
 if(!data.live){
  if(opts.demo){if(frame!==tf)keepFrame(frameKey(frame),fake(frame).ks,Date.now());showFrame(frame)}
  else toast('币安行情暂不可用，已保留原图')
  return
 }
 if(frame===tf){showFrame(tf);return}
 const state=frameCache.get(frameKey(frame))
 if(state&&last(state.ks).end>=Date.now()&&Date.now()-state.at<30000){showFrame(frame);return}
 requested=frame;frameButtons()
 fetchFrame(frame,true).then(result=>{
  if(epoch!==chartEpoch||requested!==frame)return
  if(result)showFrame(frame)
  else{requested='';frameButtons();toast(frame+' 行情未返回，已保留 '+plotFrame()+' 图表')}
 })
}
function frameTick(frame,tick){
 const key=frameKey(frame),prev=frameTicks.get(key)
 if(prev&&(prev.event>tick.event||prev.t>tick.t||prev.t===tick.t&&(prev.final||prev.v>tick.v)))return
 frameTicks.set(key,tick)
 const state=frameCache.get(key)
 if(!state)return
 const change=mergeBar(state.ks,tick)
 if(change==='old')return
 if(change==='gap'){
  if(Date.now()-(state.retry||0)>5000){state.retry=Date.now();fetchFrame(frame,true)}
  return
 }
 state.at=tick.event
 if(change==='update'){
  for(const [n,line] of [[7,state.ma7],[25,state.ma25]])line[line.length-1]=line.at(-2)+(tick.c-line.at(-2))*2/(n+1)
 }else keepFrame(key,state.ks,tick.event)
 if(plotFrame()===frame)draw()
}
async function switchStats(frame){
 if(!Object.hasOwn(tfs,frame)||frame===tf)return
 const token=++chartEpoch,page=tab,old=serial
 const seed=opts.demo?fake(frame):await fetchFrame(frame)
 if(old!==serial||tab!==page||token!==chartEpoch)return
 if(!seed){toast('该周期暂不可用，保留原数据');return}
 if(data.live)keepFrame(frameKey(tf),data.ks,data.updated)
 stopStream();serial++;resetChart();tf=frame
 busy=false;failed=false;attempts=0;lastStats=0
 data=opts.demo?seed:{...data,ks:seed.ks.slice(),updated:seed.at,pos:null,acct:null,oi:null}
 compute();render();connectStream();refresh()
}
// A separate multiplexed channel keeps the watchlist alive through chart and asset changes.
const quoteFeed={socket:null,retry:0,tries:0,watch:0,dirty:new Set(),paint:0,polling:new Set(),retryAt:[],seen:[],close:[]}
let pairs=coins.map(c=>c+'USDT')
function syncPairs(){pairs=coins.map(c=>c+'USDT')}
function quotePacket(msg,stream,now=Date.now()){
 const i=pairs.indexOf(msg?.s)
 if(i<0||msg.e!=='24hrTicker'||stream!==msg.s.toLowerCase()+'@ticker')return
 const q={p:+msg.c,change:+msg.P,h:+msg.h,l:+msg.l,v:+msg.q,ts:+msg.E,close:+msg.C}
 if(msg.v!=null&&msg.v!=='')q.vol=+msg.v
 if([msg.c,msg.P,msg.h,msg.l,msg.q,msg.E,msg.C].some(x=>x==null||x==='')||
    !Object.values(q).every(Number.isFinite)||q.l<=0||q.h<q.p||q.l>q.p||q.v<0||(q.vol!=null&&q.vol<0)||
    Math.abs(now-q.ts)>20000||Math.abs(now-q.close)>25000)return
 return {i,q}
}
function saveQuote(i,q,stream=false){
 if(opts.demo||q.close<(quoteFeed.close[i]||0)||q.ts<(quoteFeed.seen[i]||0))return false
 if(stream)quoteFeed.seen[i]=q.ts
 quoteFeed.retryAt[i]=0
 quoteFeed.close[i]=q.close
 const before=cachedQuotes[i]
 if(before?.priceAt>q.ts){q.p=before.p;q.priceAt=before.priceAt}
 cachedQuotes[i]=q
 if(data.live)data.quotes[i]=q
 quoteFeed.dirty.add(i)
 if(!quoteFeed.paint)quoteFeed.paint=requestAnimationFrame(paintQuotes)
 return true
}
function paintQuotes(){
 quoteFeed.paint=0
 if(!opts.demo)for(const i of quoteFeed.dirty){
  const q=cachedQuotes[i],el=$('#strip [data-coin="'+i+'"]')
  if(!q||!el)continue
  const badge=el.querySelector('.move')
  el.querySelector('strong').textContent=price(q.p,i)
  badge.className='move '+color(q.change);badge.textContent=q.change==null?'—':pct(q.change)
  el.title=coins[i]+'/USDT · '+time(q.ts,true,true)
  el.dataset.updated=String(q.ts)
  const line=quotesHistory[i]
  if(line?.length){
   const bucket=Math.floor(q.ts/900000)
   if(line.bucket!=null&&bucket>line.bucket){line.push(q.p);line.shift()}
   else line[line.length-1]=q.p
   line.bucket=bucket
   const prev=el.querySelector('.spark'),html=spark(i,q)
   if(prev)prev.outerHTML=html
   else if(html)el.insertAdjacentHTML('beforeend',html)
  }
  if(i===idx&&data.live&&q.change!=null){
   const card=$('.pricecard')
   if(card){
    card.querySelector('.quote').textContent=price(q.p,i)
    const move=card.querySelector('.price .badge')
    if(move){move.textContent=pct(q.change);move.className='badge '+color(q.change)}
    card.querySelectorAll('.meta b').forEach((node,j)=>node.textContent=[price(q.h,i),price(q.l,i),unit(q.v)][j])
   }
  }
 }
 if(!data.live&&!opts.demo&&quoteFeed.dirty.has(idx))status()
 quoteFeed.dirty.clear()
}
function stopQuotes(){
 const f=quoteFeed,ws=f.socket
 f.socket=null;f.seen=[];clearTimeout(f.retry);clearTimeout(f.watch)
 if(ws){ws.onclose=ws.onmessage=ws.onerror=null;ws.close()}
}
function connectQuotes(){
 const f=quoteFeed
 if(f.socket||!wantsStream())return
 clearTimeout(f.retry)
 let ws=null
 function lost(event){
  if(f.socket!==ws)return
  health.quotes=socketReason(event)
  stopQuotes()
  if(wantsStream())f.retry=setTimeout(connectQuotes,Math.min(30000,1000*2**Math.min(5,f.tries++)))
 }
 try{ws=f.socket=new WebSocket('wss://fstream.binance.com/market/stream?streams='+pairs.map(s=>s.toLowerCase()+'@ticker').join('/'))}
 catch(e){lost(e);return}
 f.watch=setTimeout(lost,12000)
 ws.onerror=()=>{if(ws===f.socket)health.quotes='连接异常'}
 ws.onclose=lost
 ws.onmessage=e=>{
  if(ws!==f.socket||!wantsStream())return
  try{
   const packet=JSON.parse(e.data),item=quotePacket(packet.data,packet.stream)
   if(!item||!saveQuote(item.i,item.q,true))return
   health.quotes='';f.tries=0;clearTimeout(f.watch);f.watch=setTimeout(lost,12000)
  }catch{}
 }
}
async function pollQuotes(force=false){
 if(opts.demo||!force&&!wantsStream())return
 const now=Date.now()
 await Promise.allSettled(pairs.map(async(s,i)=>{
  if(quoteFeed.polling.has(i)||!force&&(now-(quoteFeed.seen[i]||0)<6500||now<quoteFeed.retryAt[i]))return
  quoteFeed.polling.add(i)
  try{
   const r=await market('/fapi/v1/ticker/24hr?symbol='+s)
   if(opts.demo||!force&&!wantsStream()||r.symbol!==s||Math.abs(Date.now()-r.closeTime)>60000)return
   const q={p:+r.lastPrice,change:+r.priceChangePercent,h:+r.highPrice,l:+r.lowPrice,v:+r.quoteVolume,ts:+r.closeTime,close:+r.closeTime}
   if(r.volume!=null&&r.volume!=='')q.vol=+r.volume
   if(Object.values(q).every(Number.isFinite)&&q.l>0&&q.h>=q.p&&q.l<=q.p&&q.v>=0&&(q.vol==null||q.vol>=0))saveQuote(i,q)
  }catch(e){
   if(/HTTP (403|418|429|451)/.test(e.message))quoteFeed.retryAt[i]=Date.now()+60000
  }finally{quoteFeed.polling.delete(i)}
 }))
}
function maintainLive(){
 if(!wantsStream())return
 pollQuotes()
 const frame=plotFrame()
 if(frame!==tf&&Date.now()-(frameCache.get(frameKey(frame))?.at||0)>6500)fetchFrame(frame,true)
}
function refreshPanels(candle=false){
 const chart=$('.pricecard')
 if(!chart||typeof chart.querySelector!=='function'||(tab!==0&&tab!==6)||!data.live||chart.querySelector('.legend .gold')&&!failed)return render()
 status()
 if(candle){
  if(tab===0&&$('.radar'))$('.radar').outerHTML=radar()
  if(plotFrame()===tf)draw()
 }else{
  if(tab===0&&$('.grid.bottom'))$('.grid.bottom').innerHTML=newsPanel()+trader()+flow()
  for(let i=0;i<coins.length;i++)if(cachedQuotes[i])quoteFeed.dirty.add(i)
  if(!quoteFeed.paint)quoteFeed.paint=requestAnimationFrame(paintQuotes)
 }
}

// Historical bars, the current candle and the ticker feed can fail independently.
const health={k:'',quotes:'',direct:''}
function reason(e){
 if(e?.name==='AbortError'||e?.name==='TimeoutError')return '请求超时'
 if(e?.name==='SecurityError')return '浏览器阻止连接'
 if(/^HTTP \d{3}$|^K 线数量不足$|^行情时间或格式异常$/.test(e?.message))return e.message
 if(e?.name==='SyntaxError')return '响应格式异常'
 return '网络请求失败'
}
function socketReason(event){
 if(event?.type==='close')return '连接关闭 '+Number(event.code)
 if(event?.name)return reason(event)
 return event?'连接失败':'12 秒未收到有效推送'
}
const freshTick=()=>socket&&latestTick&&Math.abs(Date.now()-latestTick.event)<20000?latestTick:null
const freshQuote=()=>Math.abs(Date.now()-cachedQuotes[idx]?.ts)<20000?cachedQuotes[idx]:null
function wsCount(){
 return quoteFeed.socket?quoteFeed.seen.filter(t=>Date.now()-t<6500).length:0
}
function connectionReport(){
 if(opts.demo)return kv('数据源','演示模式')+'<div class="note">已暂停币安连接。演示行情仅在本次页面内有效。</div>'
 const tick=freshTick(),count=wsCount(),off=!opts.auto?'自动更新已关闭':document.hidden?'已暂停':''
 const chartTick=plotFrame()===tf?tick:frameTicks.get(frameKey(plotFrame()))
 const recent=socket&&chartTick&&Math.abs(Date.now()-chartTick.event)<20000
 return kv('当前状态',$('#status').textContent)+kv('行情通道','本机直连币安')+kv('图表周期',symbol()+' · '+plotFrame())+
 kv('K 线 WS',off||(recent?'已接收 · '+time(chartTick.event,false,true):health.k||'等待推送'))+
 kv('报价 WS',off||(count?count+' / '+coins.length+' 个币种':health.quotes||'等待推送'))+
 (health.direct?kv('本机 HTTP',health.direct):'')+
 '<div class="note">'+(data.live?'行情更新于 '+time(data.updated,true,true)+'。':'行情数据不足，暂不生成技术信号。')+
 (!opts.auto?' 点击下方按钮可恢复自动更新。':' 断线自动重连。')+
 (/403|451/.test(health.direct)?' 币安接口拒绝了本机请求。':health.direct&&health.direct!=='正常'?' 请检查本机网络能否访问币安公开行情。':'')+'</div>'
}
function waitingPanel(){
 return '<section class="panel stack"><div class="between wrap"><h2>'+icon(idx)+coins[idx]+'/USDT 永续 · '+tf+'</h2><button class="pill" data-act="source">连接诊断</button></div>'+
 '<div class="row wrap"><strong class="quote" id="partialPrice">—</strong><span class="sub" id="partialTime"></span></div>'+
 '<div class="row wrap" id="partialBar"></div><div class="note" id="partialNote"></div>'+
 '<div class="row"><button class="primary" data-act="connect">重新连接币安</button></div></section>'
}
function paintPartial(){
 const label=$('#partialPrice')
 if(!label)return
 const tick=freshTick(),k=tick&&!tick.final&&tick.end>=Date.now()?tick:null,q=freshQuote(),useK=k&&(!q||k.event>=q.ts),at=useK?k.event:q?.ts
 label.textContent=price(useK?k.c:q?.p)
 $('#partialTime').textContent=at?'币安 · '+time(at,true,true):'暂无实时报价'
 $('#partialBar').textContent=k?'开 '+price(k.o)+'　高 '+price(k.h)+'　低 '+price(k.l)+'　最新 '+price(k.c):''
 $('#partialNote').textContent=(loading?'正在同步指标。':'指标数据不足'+(error?'（'+error+'）':'')+'，暂不生成技术信号。')+
  (!opts.auto?'自动更新已关闭。':!k&&health.k?' K 线 WS '+health.k+'，正在重连。':'')
}
