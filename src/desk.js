function dragPlot(el,count,slide,reset){
 let start=null
 el.onpointerdown=e=>{if(e.button!==0)return;try{el.setPointerCapture(e.pointerId)}catch{}start={x:e.clientX,y:e.clientY,dx:Math.max(1,(el.clientWidth-74)/count()),done:0};el.style.cursor='grabbing'}
 el.addEventListener('pointermove',e=>{
  if(!start||!el.hasPointerCapture(e.pointerId))return
  const steps=Math.trunc((e.clientX-start.x)/start.dx)
  if(steps!==start.done){slide(steps-start.done);start.done=steps}
 })
 el.onpointerup=el.onpointercancel=el.onlostpointercapture=()=>{start=null;el.style.cursor='crosshair'}
 el.ondblclick=reset
}
const rateCache={}
async function deskRates(pair){
 if(rateCache[pair]?.until>Date.now())return rateCache[pair].data
 const a=await market('/fapi/v1/fundingRate?symbol='+pair+'&limit=500')
 const data=a.filter(r=>r.markPrice).map(r=>[+r.fundingTime,+r.fundingRate,+r.markPrice])
 if(!data.length)throw Error()
 rateCache[pair]={data,until:Date.now()+180000};return data
}
const xp={seq:0,asset:'',quote:null,order:null,one:null,pos:null,oi:null,at:0,busy:false,
 leverage:read('deskLev',3),cash:read('deskCash',10000),risk:read('deskRisk',.5),term:10,stake:10,bonus:null,cost:0,quoted:0,series:null,sample:null,task:0,chartFrame:'1m',chartTask:0}
function deskPicker(){
 return '<div class="xCoins">'+coins.map((v,i)=>'<button data-coin="'+i+'" class="'+(i===idx?'chosen':'')+'">'+v+'</button>').join('')+'</div>'
}
function deskOpen(force=false){
 if(tab===7&&idx>1){idx=0;force=true;toast('事件合约目前只分析 BTC 与 ETH')}
 history.replaceState(null,'','?coin='+coins[idx]+(tab===7?'#events':'#perp'))
 if(tab===7&&xp.seriesPair&&xp.seriesPair!==symbol())Object.assign(xp,{series:null,sample:null,seriesPair:'',quote:null,chartSeries:null,chartPair:'',chartShown:''})
 if(tab===7&&typeof pollTrials==='function'){trialState=null;pollTrials()}
 const next=tab===7?'1m':force?plotFrame():'5m'
 if(force||tf!==next){tf=next;reset()}else render()
 deskLoad(true);window.scrollTo(0,0)
}
function deskAction(k){
 if(k==='trial'){pollTrials(true);return}
 if(k==='resetBank'){resetBank();return}
 if(k==='refresh'){deskLoad(true);loadNews();refresh();return}
 if(k==='risk')return modal('风险与逐仓杠杆','<p class="hint">参数保存在本机，只影响永续策略测算。模拟交易页单独设置各币种杠杆。</p><div class="xForm">'+xField('模拟权益 USDT','cash',xp.cash)+xField('风险预算 %','risk',xp.risk)+xField('杠杆倍数','lev',xp.leverage)+'</div><button class="primary" data-desk="save">应用参数</button>')
 if(k==='save'){
  const [a,b,c]=['cash','risk','lev'].map(k=>+$('#x'+k).value)
  if(!(a>=10&&a<=1e7&&b>=.05&&b<=5&&Number.isInteger(c)&&c>=1&&c<=50))return toast('权益 10 至 1000 万，风险 0.05% 至 5%，杠杆 1 至 50 的整数')
  xp.cash=a;xp.risk=b;xp.leverage=c;save('deskCash',a);save('deskRisk',b);save('deskLev',c);close();render();return
 }
 if(k.startsWith('lev')){xp.leverage=+k.slice(3);save('deskLev',xp.leverage);deskPaint();return}
 if(k.startsWith('term')){chooseTerm(+k.slice(4));return}
 if(k==='quote')return modal('输入币安当前合约报价','<p class="hint">按当前研究方向输入合约金和猜对时到账的总奖金（含本金）。例如投入 10、净赚 8，总奖金填 18。报价 60 秒后失效，方向或期限切换后需重新输入。</p><div class="xForm">'+xField('合约金 USDT','stake',xp.stake)+xField('总奖金 USDT','bonus',xp.bonus||'')+xField('额外成本 USDT','cost',xp.cost)+'</div><button class="primary" data-desk="calc">计算 EV</button>')
 if(k==='calc'){
  const [s,b,c]=['stake','bonus','cost'].map(k=>+$('#x'+k).value)
  if(![s,b,c].every(Number.isFinite)||s<5||b<=s||c<0)return toast('合约金至少 5，总奖金需超过合约金，成本不得为负')
  Object.assign(xp,{stake:s,bonus:b,cost:c,quoted:Date.now(),quoteFor:eventKey()});close();deskPaint();return
 }
 if(k==='method')return modal('事件策略与验证','<div class="note">方向来自币安价格指数。比较 EMA 6 与 EMA 20，要求近三根动量同向。先用最早 30% 数据学习顺势或反向，再在其余数据上按时间检验，训练集与检验集之间不共用未来结果。</div><p>只统计同币种、同期限、同方向的合格信号，按合约期限间隔采样。用指数 K 线开盘至到期的开盘作近似，持平退还合约金。实际成交时间与结算可能不同。</p><p>置信度显示为样本外命中率和 Wilson 95% 区间。至少 100 个检验样本、命中率区间下界不低于 95%、当前报价下保守 EV 大于 0、指数与消息等数据有效，才给出模拟候选。保守 EV 把持平按亏损处理。</p><p>EV = 胜率 × 总奖金 + 持平率 × 合约金 − 合约金 − 额外成本。历史频率按本次报价重估。相关性、策略选择与行情变化会使区间失准，无法确保未来胜率或盈利。</p>')
}
const xField=(label,id,val)=>'<label>'+label+'<input type="number" min="0" step="any" id="x'+id+'" value="'+val+'"></label>'
async function deskLoad(force=false){
 if(tab<6||opts.demo)return
 const pair=symbol()
 if(xp.asset!==pair){
  Object.assign(xp,{asset:pair,quote:null,one:null,order:null,pos:null,oi:null,busy:false,at:0,series:null,seriesPair:'',sample:null,bonus:null,quoted:0,chartSeries:null,chartPair:'',chartShown:''});xp.task++;eventResetView()
 }
 if(tab===7&&(force||(Date.now()-(xp.sample?.at||0)>60000||Date.now()-(xp.sample?.end||0)>=eventFrames[xp.term][1]*60000))&&(!xp.loading||force))eventLoad()
 if(tab===7)eventChartLoad(force)
 if(xp.busy||!force&&Date.now()-xp.at<13000)return
 const id=++xp.seq;xp.at=Date.now();xp.busy=true
 const take=async(k,path,f)=>{
  try{const r=await market(path);if(id===xp.seq&&pair===symbol())xp[k]=f(r)}catch{}
 }
 const stats=(type,k,key)=>take(k,'/futures/data/'+type+'?symbol='+pair+'&period=5m&limit=24',a=>{if(a.length<2||Math.abs(+last(a).timestamp-Date.now())>690000)throw Error();return {v:+last(a)[key],prev:+a.at(-2)[key],t:+last(a).timestamp}})
 const todo=[take('quote','/fapi/v1/premiumIndex?symbol='+pair,q=>{if(q.symbol!==pair||!(+q.markPrice>0&&+q.indexPrice>0&&Number.isFinite(+q.lastFundingRate))||Math.abs(q.time-Date.now())>30000)throw Error();return q}),
 take('order','/fapi/v1/depth?symbol='+pair+'&limit=20',q=>{const total=a=>sum(a.map(v=>v[0]*v[1])),b=total(q.bids),s=total(q.asks);return {v:(b-s)/(b+s),t:+q.T}})]
 if(force||!xp.one||last(xp.one).end<Date.now())todo.push(take('one','/fapi/v1/klines?symbol='+pair+'&interval=1m&limit=1000',a=>parseK(a,60000)))
 if(force||!xp.pos||Date.now()-xp.pos.t>310000)todo.push(stats('topLongShortPositionRatio','pos','longAccount'),stats('openInterestHist','oi','sumOpenInterest'))
 await Promise.allSettled(todo);if(id===xp.seq){xp.busy=false;deskPaint()}
}
function deskPaint(){
 if(tab===6&&$('#xBody')){$('#xBody').innerHTML=perpBody();draw()}
 if(tab===7&&$('#xEvent')){$('#xEvent').innerHTML=eventBody();eventPaint()}
}
function xNews(){
 const names=coins.map(c=>coinNames[c]||c)
 const re=new RegExp('(^|[^a-z])'+coins[idx]+'(?![a-z])|'+names[idx]+'|美联储|美国非农|通胀|FOMC|CPI|加密市场|加密货币|利率决议','i')
 const rows=newsLive?news.filter(n=>!n.demo&&Date.now()-n.ts<6*36e5&&re.test(n.title)):[]
 const ok=newsLive&&Date.now()-newsAt<600000&&news.some(n=>Date.now()-n.ts<6*36e5)
 return {ok,rows,d:ok&&rows.length?avg(rows.map(n=>analyze(n.title).d)):0,shock:rows.some(n=>Date.now()-n.ts<1800000&&/被盗|攻击|暂停交易|非农|CPI|利率决议|紧急|破产/i.test(n.title))}
}
function xFactors(){
 const current=xp.asset===symbol()&&!opts.demo,age=(t,ms)=>current&&Math.abs(Date.now()-t)<ms
 const q=age(xp.quote?.time,35000)?xp.quote:null,book=age(xp.order?.t,35000)?xp.order.v:null,pos=age(xp.pos?.t,690000)?xp.pos.v:null,oi=age(xp.oi?.t,690000)&&xp.oi.prev>0?(xp.oi.v/xp.oi.prev-1)*100:null
 const a=current&&xp.one&&last(xp.one).end>=Date.now()-10000?xp.one.slice(0,-1):[]
 const flow=a.length?sum(a.slice(-15).map(k=>k.b))/sum(a.slice(-15).map(k=>k.v)):null
 const rate=q?+q.lastFundingRate*100:null,basis=q?(q.markPrice/q.indexPrice-1)*100:null
 return {a,q,book,pos,oi,flow:precise(flow),rate,basis,news:xNews()}
}
function precise(v){return Number.isFinite(v)?v:null}
function xSignals(f){
 const p=(v,n=2)=>v==null?'—':pct(v,n)
 const list=[['标记价格',price(+f.q?.markPrice||null)],['价格指数',price(+f.q?.indexPrice||null)],['资金费率',p(f.rate,4)],['标记溢价',p(f.basis,3)],['大户多仓占比',f.pos==null?'—':fm(f.pos*100,1)+'%'],['持仓量变化 · 5m',p(f.oi)],['主动买入 · 15m',f.flow==null?'—':fm(f.flow*100,1)+'%'],['盘口失衡 · 20 档',p(f.book==null?null:f.book*100,1)]]
 return '<section class="panel">'+head('radar','实时因子',chip('币安 · '+coins[idx],'blue'))+'<div class="xGrid">'+list.map(([k,v])=>'<div><small>'+k+'</small><b>'+v+'</b></div>').join('')+'</div><div class="hint">上次资金费率 · '+(f.q?'下次结算 '+maTime(+f.q.nextFundingTime):'价格源暂缺')+'　|　盘口为瞬时快照</div></section><section class="panel">'+head('news','消息面',chip(!f.news.ok?'消息源待更新':f.news.shock?'突发风险':f.news.d>0?'偏多':f.news.d<0?'偏空':'中性',color(f.news.d)))+(f.news.rows.slice(0,3).map(n=>'<a class="xNews" href="'+esc(n.url)+'" target="_blank" rel="noopener noreferrer">'+esc(n.source)+' · '+time(n.ts)+'　'+esc(n.title)+'</a>').join('')||'<p class="hint">'+(f.news.ok?'近 6 小时没有匹配的币种或宏观标题。':'未取得新鲜快讯，停发可执行信号。')+'</p>')+'<div class="hint">PANews / CoinDesk · 标题分类，未使用演示快讯</div></section>'
}
function xKnn(a){
 const i=a.length-1
 if(i<450)return null
 const feat=j=>{const k=a[j],sub=a.slice(j-14,j+1),atr=avg(sub.map(x=>x.h-x.l))||k.c*.0001
 return [(k.c-a[j-3].c)/atr,(k.c-a[j-15].c)/atr/2,(k.c-a[j-45].c)/atr/4,(sum(sub.map(x=>x.b))/(sum(sub.map(x=>x.v))||1)-.5)*5,Math.log(atr/k.c)]}
 const now=feat(i),pool=[]
 for(let j=45;j+15<=i;j++)pool.push({j,dist:sum(feat(j).map((v,k)=>(v-now[k])**2)),r:a[j+15].c/a[j].c-1})
 const neighbors=[]
 for(const r of pool.sort((a,b)=>a.dist-b.dist)){
  if(neighbors.every(x=>Math.abs(x.j-r.j)>=15))neighbors.push(r)
  if(neighbors.length===21)break
 }
 return {up:neighbors.filter(k=>k.r>0).length,n:neighbors.length,ret:avg(neighbors.map(k=>k.r))}
}
function sizePlan(px,stop,take,d,lev,cash,risk,mm,rate){
 const liq=px*(1-d/lev)/(1-d*mm),cost=(px+stop)*.0007,carry=Math.max(0,rate*d/100*px)
 const qty=Math.min(cash*risk/100/(Math.abs(px-stop)+cost+carry),cash*.6*lev/px)
 const loss=(Math.abs(px-stop)+cost+carry)*qty,win=(Math.abs(take-px)-(px+take)*.0007-carry)*qty
 return {qty,loss,win,liq,margin:px*qty/lev,safe:d*(stop-liq)>px*.003&&win>loss&&take>0}
}
function perpModel(f){
 if(!opts.auto||!f.q||!data.live||failed||waitingGap||Math.abs(Date.now()-data.updated)>35000||opts.demo)return null
 const a=f.a,k=xKnn(a)
 if(!k)return null
 const px=last(data.ks).c,trend=Math.sign(last(ema(a,20))-last(ema(a,60))),flow=clamp(((f.flow??.5)-.5)*6,-1,1)
 const mi=(k.up/k.n-.5)*2
 const score=mi*.38+trend*.17+flow*.14+clamp(((f.pos??.5)-.5)*3,-1,1)*.07+(f.book||0)*.06+Math.sign(f.oi||0)*trend*.04+f.news.d*.10-clamp(f.rate*15+f.basis*4,-1,1)*.04
 const d=score>=0?1:-1,atr=avg(a.slice(-15).map(x=>x.h-x.l)),level=maRound(px),risk=Math.max(atr*2.2,px*.0045,maTick()*3)
 const stop=maRound(level-d*risk),take=maRound(level+d*risk*2.2)
 const cost=+f.q.nextFundingTime<=Date.now()+900000?f.rate:0
 const plan=sizePlan(level,stop,take,d,xp.leverage,xp.cash,xp.risk,idx<2?.005:.01,cost)
 const reasons=[]
 if([f.book,f.oi,f.pos,f.flow].some(v=>!Number.isFinite(v))||!f.news.ok)reasons.push('等待完整行情与消息')
 if(!plan.safe||d*(+f.q.markPrice-stop)<=0)reasons.push('止损保护距离或净盈亏比不足')
 if(f.news.shock||Math.abs(f.basis)>.4||Math.abs(f.rate)>.1)reasons.push('突发消息或溢价风险')
 if(Math.abs(score)<.28||d*mi<.14||trend!==d||d*k.ret<=0||d*flow<0)reasons.push('模型、趋势或主动资金未共振')
 return {...plan,d,level,stop,take,k,reasons,trend,score}
}
function perpPage(){
 return '<div class="stack xDesk"><section class="panel">'+deskPicker()+'<div class="between wrap"><h2>'+ic('activity',21)+'AI 永续策略 · 未来 15 分钟</h2><div class="row wrap"><button class="linky" data-desk="risk">风险参数</button><button class="secondary" data-desk="refresh">刷新分析</button></div></div></section><div id="xBody" class="stack">'+perpBody()+'</div>'+(data.live?pricePanel():'<div class="panel hint">等待实时行情，暂不显示永续图表。</div>')+'</div>'
}
function perpBody(){
 const f=xFactors(),p=perpModel(f)
 xp.plan=p?{asset:symbol(),at:Date.now(),levels:[['止盈',p.take,'#008968'],['入场',p.level,'#315ff5'],['止损',p.stop,'#e6475e']]}:null
 const lever='<div class="row wrap"><b>逐仓测算</b><div class="times">'+[1,3,5,10,20,50].map(v=>'<button class="'+(xp.leverage===v?'active':'')+'" data-desk="lev'+v+'">'+v+'×</button>').join('')+'</div></div>'
 const title=p&&!p.reasons.length?maDir(p.d)+' · 模拟参考':'观望'
 return '<section class="panel xLead"><div class="between wrap"><div class="row">'+icon(idx,28)+'<h2>'+symbol()+'</h2>'+chip(title,p&&!p.reasons.length?color(p.d):'gold')+'</div>'+lever+'</div>'+
 (p?'<div class="xGrid">'+[['参考入场',price(p.level)],['止盈',price(p.take),'up'],['止损',price(p.stop),'down'],['预估强平',price(p.liq)],['模拟数量 · '+coins[idx],fm(p.qty,6)],['初始保证金',fm(p.margin)],['止盈净额',fm(p.win),'up'],['止损净额',fm(-p.loss),'down']].map(([l,v,c])=>'<div><small>'+l+'</small><b class="'+(c||'')+'">'+v+'</b></div>').join('')+'</div><div class="pHint"><b>'+maSide(p.d)+'情景 · '+(p.reasons.join('，')||'模拟计划有效，15 分钟后重新评估，先触及止盈或止损则退出')+'</b><br>近邻模型有 '+(p.d>0?p.k.up:p.k.n-p.k.up)+' / '+p.k.n+' 个历史片段同向，EMA 20 / 60 '+maSide(p.trend)+'。'+(p.reasons.length?'上方价位仅供推演，暂不开仓。':'')+'</div>':'<div class="pHint">等待币安实时 K 线、标记价格与足够的分钟样本，暂不生成价位。</div>')+
 '<p class="hint">权益 '+fm(xp.cash)+' USDT · '+xp.leverage+'× 逐仓 · 单笔预算 '+fm(xp.risk)+'% · 维持保证金率假设 '+(idx<2?'0.5':'1')+'%。止损距离取 2.2 倍平均振幅、0.45% 与 3 跳中的最大值，目标 2.2R。计入单边费率 0.05%、滑点 0.02% 和预计跨期资金支出。按当前价动态推演，与 4h 自动模拟账本独立。</p></section><div class="xPair">'+xSignals(f)+'</div>'
}
const eventFrames={10:['1m',1],30:['5m',5],60:['5m',5],1440:['1h',60]}
const eventKey=()=>symbol()+'-'+xp.term+'-'+xp.sample?.dir
function interval95(w,n){
 if(!n)return [null,null]
 const z=1.95996398454,p=w/n,k=1+z*z/n,m=(p+z*z/(2*n))/k,d=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/k
 return [Math.max(0,m-d),Math.min(1,m+d)]
}
// Fixed chronological split, forecasts generated from completed index bars only.
function eventStudy(a,h){
 if(a.length<300||a.length<10*h)throw Error('样本不足')
 const fast=ema(a,6),slow=ema(a,20),split=Math.floor(a.length*.3)
 const signAt=i=>{const d=Math.sign(fast[i-1]-slow[i-1]);return (a[i-1].c-a[i-4].c)*d>0?d:0}
 const cases=(from,to)=>{
  const out=[]
  for(let i=from;i+h<to;i+=h){
   const s=signAt(i)
   if(s)out.push({t:a[i].t,end:a[i+h].t,s,open:a[i].o,close:a[i+h].o,y:Math.sign(a[i+h].o-a[i].o)})
  }
  return out
 }
 const train=cases(40,split),bias=sum(train.map(v=>v.s*v.y))>=0?1:-1
 const sample=cases(split,a.length),dir=signAt(a.length-1)*bias
 const stats=d=>{
  const set=sample.filter(c=>c.s*bias===d),w=set.filter(v=>v.y===d).length,t=set.filter(v=>!v.y).length,n=set.length
  return {d,w,t,n,rate:n?w/n:null,flat:n?t/n:0,bounds:interval95(w,n),rows:set.slice(-10).reverse()}
 }
 return {dir,bias,train:train.length,split:a[split].t,up:stats(1),down:stats(-1),at:Date.now(),end:last(a).t}
}
function eventEV(stat,stake,bonus,cost){
 if(!stat?.n||!(stake>=5&&bonus>stake&&cost>=0)||![stake,bonus,cost].every(Number.isFinite))return null
 const net=stat.rate*bonus+stat.flat*stake-stake-cost,low=stat.bounds[0]*bonus-stake-cost
 return {net,low,breakEven:(stake+cost)/bonus,pass:stat.n>=100&&stat.bounds[0]>=.95&&low>0}
}
const eventPool=new Map(),eventPending=new Map()
let termChoice=0
function eventBars(frame){
 const pair=symbol(),mins=tfs[frame],step=mins*60000,key=pair+'/'+frame
 if(!mins)return Promise.reject(Error())
 const previous=eventPool.get(key)
 if(previous&&Date.now()-previous.at<55000&&last(previous.bars).t+step>Date.now())return Promise.resolve(previous.bars)
 if(eventPending.has(key))return eventPending.get(key)
 const pull=async end=>{
  const rows=await market('/fapi/v1/indexPriceKlines?pair='+pair+'&interval='+frame+'&limit=1500'+(end?'&endTime='+end:''))
  const bars=rows.map(r=>({t:+r[0],o:+r[1],h:+r[2],l:+r[3],c:+r[4]}))
  if(!bars.length||bars.some((k,i)=>!Object.values(k).every(Number.isFinite)||k.t%step||k.l<=0||k.l>Math.min(k.o,k.c)||k.h<Math.max(k.o,k.c)||i&&k.t!==bars[i-1].t+step))throw Error()
  return bars
 }
 const work=(async()=>{
  let bars=await pull()
  if(last(bars).t>Date.now()||Date.now()-last(bars).t>=step+5000)throw Error()
  const prior=previous?.bars
  if(prior&&prior[0].t<bars[0].t&&prior.some(x=>x.t===bars[0].t))bars=prior.filter(x=>x.t<bars[0].t).concat(bars)
  else for(let i=0;i<3;i++){
   if(pair!==symbol()||opts.demo||tab!==7)break
   try{const prev=await pull(bars[0].t-1);if(last(prev).t+step!==bars[0].t)break;bars=prev.concat(bars)}catch{break}
  }
  bars=bars.slice(-6000)
  try{
   const volRows=await market('/fapi/v1/klines?symbol='+pair+'&interval='+frame+'&limit=1500')
   const volMap=new Map(volRows.map(r=>[+r[0],[+r[5],+r[7]]]))
   bars=bars.map(k=>{const hit=volMap.get(k.t);return hit&&hit.every(Number.isFinite)?{...k,vol:hit[0],v:hit[1]}:k})
  }catch{}
  eventPool.set(key,{bars,at:Date.now()});return bars
 })().finally(()=>eventPending.delete(key))
 eventPending.set(key,work)
 return work
}
async function eventLoad(){
 const key=++xp.task,pair=symbol(),term=xp.term
 xp.loading=true;xp.err=''
 try{
  const bars=await eventBars(eventFrames[term][0])
  if(key!==xp.task||pair!==symbol()||term!==xp.term||opts.demo)return
  xp.series=bars;xp.seriesPair=pair;xp.sample=eventStudy(bars,term/eventFrames[term][1])
  if(eventFrame()===eventFrames[term][0]){xp.chartSeries=bars;xp.chartPair=pair;xp.chartShown=eventFrame();xp.chartAt=Date.now()}
  if(tab===7)for(const t of [10,30,1440])if(!eventPool.has(pair+'/'+eventFrames[t][0]))eventBars(eventFrames[t][0]).catch(()=>{})
 }catch{if(key===xp.task)xp.err='指数 K 线不可用，暂缓分析。'}
 finally{if(key===xp.task){xp.loading=false;deskPaint()}}
}
async function chooseTerm(term){
 const id=++termChoice,seq=serial
 if(!Object.hasOwn(eventFrames,term)||term===xp.term)return
 try{
  const bars=opts.demo?null:await eventBars(eventFrames[term][0])
  if(id!==termChoice||seq!==serial||tab!==7)return
  const sample=bars?eventStudy(bars,term/eventFrames[term][1]):null
  Object.assign(xp,{term,series:bars,seriesPair:symbol(),sample,bonus:null,quoted:0,err:'',loading:false,task:xp.task+1})
  for(const b of all('.xTerm [data-desk]'))b.classList.toggle('active',b.dataset.desk==='term'+term)
  if(typeof pollTrials==='function')fetch('/api/events/agent',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({pair:symbol(),term})}).then(async r=>{if(!r.ok)toast(await r.text());else pollTrials()}).catch(()=>{})
  deskPaint()
 }catch{if(id===termChoice&&tab===7&&seq===serial)toast('指数数据暂缺，保留原期限')}
}
function eventQuote(pair=symbol()){
 const q=xp.indexQuotes?.[pair]||(xp.asset===pair?xp.quote:null)
 return q&&+q.indexPrice>0&&Math.abs(Date.now()-q.time)<20000?q:null
}
function eventSeries(){return xp.seriesPair===symbol()?xp.series:null}
const eventFrame=()=>xp.chartFrame||'1m'
function eventChartSeries(){
 const pair=symbol(),frame=eventFrame()
 if(xp.chartPair===pair&&xp.chartShown===frame&&xp.chartSeries?.length)return xp.chartSeries
 if(frame===eventFrames[xp.term][0])return eventSeries()
 return null
}
const ev={inspect:false,pointer:null,scale:null,count:90,view:null}
function eventResetView(){
 ev.inspect=false;ev.pointer=null;ev.scale=null;ev.count=90;xp.offset=0
}
async function eventChartLoad(force=false){
 if(tab!==7||opts.demo||xp.chartWant)return
 const pair=symbol(),frame=eventFrame()
 if(!force&&xp.chartPair===pair&&xp.chartShown===frame&&xp.chartSeries?.length&&Date.now()-(xp.chartAt||0)<50000)return
 const id=++xp.chartTask
 try{
  const bars=await eventBars(frame)
  if(id!==xp.chartTask||pair!==symbol()||frame!==eventFrame()||tab!==7||opts.demo)return
  xp.chartSeries=bars;xp.chartPair=pair;xp.chartShown=frame;xp.chartAt=Date.now()
  if(tab===7)eventPaint()
 }catch{}
}
async function chooseEventChart(frame){
 if(!Object.hasOwn(tfs,frame)||frame===eventFrame()&&!xp.chartWant)return
 const pair=symbol(),id=++xp.chartTask
 xp.chartWant=frame
 for(const b of all('.eventChart [data-evchart]'))b.classList.toggle('active',b.dataset.evchart===frame)
 try{
  const bars=opts.demo?null:await eventBars(frame)
  if(id!==xp.chartTask||pair!==symbol()||xp.chartWant!==frame||tab!==7)return
  xp.chartFrame=frame;xp.chartWant='';xp.chartSeries=bars;xp.chartPair=pair;xp.chartShown=frame;xp.chartAt=Date.now()
  eventResetView();eventPaint()
 }catch{
  if(id===xp.chartTask&&tab===7){xp.chartWant='';for(const b of all('.eventChart [data-evchart]'))b.classList.toggle('active',b.dataset.evchart===eventFrame());toast(frame+' 指数 K 线暂缺，已保留原图')}
 }
}
function eventLivePx(pair=symbol()){
 const q=eventQuote(pair)
 if(q)return +q.indexPrice
 return pair===symbol()&&xp.seriesPair===pair?last(xp.series||[])?.c||null:null
}
function eventEntryPx(){
 const o=trialState?.active||trialState?.train?.active
 return o&&o.pair===symbol()&&o.entry>0?o.entry:null
}
function eventMarks(){
 const entry=eventEntryPx()
 return '<span class="live">实时指数</span>'+(entry?'<span class="entry">开仓 '+fm(entry,4)+'</span>':'<span>开仓后显示开仓价线</span>')
}
function eventChart(){
 const live=eventLivePx(),frame=xp.chartWant||eventFrame()
 return '<section class="panel eventChart"><div class="between wrap"><div class="row wrap">'+icon(idx,28)+'<h2>'+coins[idx]+'USDT</h2><strong id="eventLive">'+(live?fm(live,4):'—')+'</strong></div><div class="eventMarks" id="eventMarks">'+eventMarks()+'</div></div><div class="times">'+Object.keys(tfs).map(t=>'<button data-evchart="'+t+'" class="'+(frame===t?'active':'')+'">'+t+'</button>').join('')+'</div><div class="evPlot"><canvas id="evPlot" aria-label="指数K线，实时价格与开仓价格"></canvas><div class="tip" hidden></div></div><div class="hint">绿虚线是实时指数，灰虚线是本轮开仓价。点一下打开开高低收，拖动十字线；关闭后拖动回看，双击复位。</div></section>'
}
function eventPage(){
 return '<div class="stack xDesk"><section class="panel"><div class="between wrap"><div class="row wrap"><h2>'+ic('clock',21)+'事件合约</h2>'+chip('仅模拟','blue')+'<div class="times">'+['BTC','ETH'].map((s,i)=>'<button data-coin="'+i+'" class="'+(i===idx?'active':'')+'">'+s+'/USDT</button>').join('')+'</div></div><div class="row"><button data-desk="method" class="linky">验证方法</button><button data-desk="refresh" class="secondary">刷新分析</button></div></div><div class="xTerm between wrap"><div class="times">'+[10,30,60,1440].map((v,i)=>'<button data-desk="term'+v+'" class="'+(xp.term===v?'active':'')+'">'+['10 分钟','30 分钟','1 小时','1 天'][i]+'</button>').join('')+'</div><span class="small">指数价结算 · 持平退回合约金 · 到期前不平仓</span></div></section><section class="panel goalPanel" id="goalLedger">'+goalMarkup()+'</section>'+eventChart()+'<section class="panel" id="trialAgent">'+trialMarkup()+'</section><div class="stack" id="xEvent">'+eventBody()+'</div></div>'
}
function eventBody(){
 const f=xFactors(),s=xp.seriesPair===symbol()&&!opts.demo?xp.sample:null
 const top='<section class="panel xLead"><div class="between wrap"><div class="row wrap">'+icon(idx,28)+'<h2>'+coins[idx]+' 价格指数</h2><strong>'+fm(eventLivePx(),4)+'</strong></div><button class="primary" data-desk="quote">输入合约报价</button></div>'
 if(!s)return top+'<div class="pHint">观望 · '+(opts.demo?'演示数据不参与事件预测':xp.err||'正在读取指数历史，按时间分离训练与检验样本…')+'</div></section><div class="xPair">'+xSignals(f)+'</div>'
 const st=s.dir>0?s.up:s.dir<0?s.down:null,valid=xp.quoteFor===eventKey()&&Date.now()-xp.quoted<60000
 const ev=valid?eventEV(st,xp.stake,xp.bonus,xp.cost):null,fmt=v=>v==null?'—':fm(v*100,1)+'%'
 const why=[]
 if(!s.dir)why.push('均线和动量分歧')
 if(!opts.auto||!data.live||failed||waitingGap||Math.abs(Date.now()-data.updated)>35000)why.push('实时行情未就绪')
 if(!f.q||xp.err||Date.now()-s.end>eventFrames[xp.term][1]*60000+5000||Date.now()-s.at>120000)why.push('指数待更新')
 if(!f.news.ok||f.news.shock)why.push('消息缺失或存在突发风险')
 if(f.book==null||f.flow==null||!f.a.length||f.pos==null||f.oi==null)why.push('市场因子未齐')
 if(s.dir&&(f.news.d*s.dir<-.3||s.dir*(f.flow-.5)<-.08||s.dir*f.book<-.5))why.push('消息或资金方向冲突')
 if(s.train<30)why.push('训练样本不足')
 if(!st||st.n<100)why.push('同向样本不足 100')
 if(st?.bounds[0]==null||st.bounds[0]<.95)why.push('命中率下界未达 95%')
 if(!ev)why.push('缺少当前方向的有效报价')
 else if(!(ev.low>0))why.push('保守 EV 未大于零')
 const label=why.length?'观望 · 未通过':'模拟候选 · '+(s.dir>0?'上涨':'下跌')
 const point=(l,v,t)=>'<div><small>'+l+'</small><b>'+v+'</b><small>'+t+'</small></div>'
 const row=(v,n)=>[n,v.n,v.w,v.n-v.w-v.t,v.t,fmt(v.rate),fmt(v.bounds[0])+' – '+fmt(v.bounds[1])]
 return top+'<div class="xGrid">'+point('当前决策',label,s.bias>0?'顺势模型':'反向模型')+point('研究方向',s.dir>0?'上涨':s.dir<0?'下跌':'中性','仅作模拟观察')+point('置信度参考',fmt(st?.rate),'同向样本外命中率')+point('95% 区间下界',fmt(st?.bounds[0]),'门槛 ≥ 95%')+'</div><div class="pHint">'+(why.length?why.join('　·　'):'本次估算通过筛选，实际胜率与收益仍不确定。')+'</div><div class="hint">指数 '+eventFrames[xp.term][0]+' · 数据截至 '+maTime(s.end)+'</div></section>'+
 '<section class="panel">'+head('cash','期望值 · USDT',chip(valid?'手动报价 · '+Math.ceil((xp.quoted+60000-Date.now())/1000)+' 秒':'等待新报价','gold'))+'<div class="xGrid">'+point('合约金 / 总奖金',valid?fm(xp.stake)+' / '+fm(xp.bonus):'—','奖金包含本金')+point('保本胜率',fmt(ev?.breakEven),'按无持平估算')+point('样本 EV',ev?pNum(ev.net):'—','计入持平和成本')+point('保守 EV',ev?pNum(ev.low):'—','需严格大于零')+'</div><div class="hint">仅按手动输入的当次报价估算。验证使用指数 K 线近似成交与到期价，实际逐秒价格可能不同。命中率和正 EV 均无法保证。</div></section>'+
 '<section class="panel">'+head('line','样本外验证',chip(s.train+' 组训练样本','blue'))+table(['方向','样本','命中','未命中','持平','历史命中率','Wilson 95% 区间'],[row(s.up,'上涨'),row(s.down,'下跌')])+'<p class="hint">检验期 '+maTime(s.split)+' 至 '+maTime(s.end)+'，每个期限只采一次。消息及盘口只用于实时风险拦截，未纳入历史命中率。样本可能相关。</p>'+(st?'<details><summary>最近同向检验记录</summary>'+table(['起始时间','到期时间','起始指数','到期指数','结果'],st.rows.map(v=>[maTime(v.t),maTime(v.end),fm(v.open,4),fm(v.close,4),!v.y?'持平':v.y===st.d?'命中':'未命中']))+'</details>':'')+'</section><div class="xPair">'+xSignals(f)+'</div>'
}
let eventQuoteAt={},eventQuoteBusy=false
async function eventLive(){
 if(tab!==7||opts.demo||document.hidden||eventQuoteBusy)return
 const pair=symbol(),orderPair=(trialState?.active||trialState?.train?.active)?.pair
 const need=[pair,orderPair].filter((v,i,a)=>v&&a.indexOf(v)===i&&Date.now()-(eventQuoteAt[v]||0)>=900)
 if(!need.length)return
 eventQuoteBusy=true
 try{
  xp.indexQuotes=xp.indexQuotes||{}
  await Promise.all(need.map(async item=>{
   const q=await market('/fapi/v1/premiumIndex?symbol='+item)
   if(q.symbol!==item||!(+q.indexPrice>0)||Math.abs(q.time-Date.now())>30000)return
   xp.indexQuotes[item]=q;eventQuoteAt[item]=Date.now()
   if(item===symbol()){xp.quote=q;xp.asset=item}
  }))
  if(tab!==7)return
  const live=$('#eventLive'),trial=$('#trialLive'),chart=eventLivePx(),order=eventLivePx((trialState?.active||trialState?.train?.active)?.pair||symbol())
  if(live&&chart)live.textContent=fm(chart,4)
  if(trial&&order)trial.textContent=trialPrice(order)
  eventPaint()
 }catch{}
 finally{eventQuoteBusy=false}
}
function eventPaint(){
 const marks=$('#eventMarks');if(marks)marks.innerHTML=eventMarks()
 const liveTag=$('#eventLive'),liveNow=eventLivePx()
 if(liveTag)liveTag.textContent=liveNow?fm(liveNow,4):'—'
 const el=$('#evPlot'),tip=$('.eventChart .tip'),series=eventChartSeries()
 if(el&&!series?.length){const ctx=el.getContext('2d');ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,el.width,el.height);if(tip)tip.hidden=true;return}
 if(!el||!series?.length)return
 const key=symbol()+'/'+(xp.chartShown||eventFrame())
 if(xp.chartKey!==key){xp.chartKey=key;eventResetView()}
 const w=el.clientWidth,h=el.clientHeight,dpr=window.devicePixelRatio||1
 if(w<80||!h)return
 el.width=w*dpr;el.height=h*dpr
 const ctx=el.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h)
 const live=eventLivePx(),entry=eventEntryPx(),count=Math.min(series.length,ev.count||90)
 const end=series.length-(xp.offset||0),a=series.slice(Math.max(0,end-count),end).map(k=>({...k}))
 if(!a.length)return
 if(!xp.offset&&live){const k=a[a.length-1];k.c=live;k.h=Math.max(k.h,live);k.l=Math.min(k.l,live)}
 let lo=Math.min(...a.map(k=>k.l),live??Infinity,entry??Infinity),hi=Math.max(...a.map(k=>k.h),live??-Infinity,entry??-Infinity)
 const pad=(hi-lo)*.08||hi*.001||1;lo-=pad;hi+=pad
 const auto=hi-lo
 if(ev.scale){hi=ev.scale.mid+ev.scale.range/2;lo=hi-ev.scale.range}
 const axis=w<560?78:108,volH=opts.volume?50:0,floor=h-32-volH,y=v=>16+(hi-v)/(hi-lo||1)*(floor-16),dx=(w-axis-8)/a.length,m=w-axis
 ev.view={a,dx,m,w,h,lo,hi,axis,auto,y,volH,floor}
 ctx.font='12px Arial';ctx.textBaseline='middle'
 for(let i=0;i<4;i++){const v=lo+(hi-lo)*i/3,yy=y(v);ctx.strokeStyle='#e8eef8';ctx.beginPath();ctx.moveTo(0,yy);ctx.lineTo(m,yy);ctx.stroke();if([live,entry].every(p=>!(p>0)||Math.abs(y(p)-yy)>14)){ctx.fillStyle='#687997';ctx.textAlign='left';ctx.fillText(fm(v,2),m+6,yy)}}
 a.forEach((k,i)=>{
  const x=(i+.5)*dx,up=k.c>=k.o,col=up?'#0bb48a':'#f45164',bw=Math.max(2,dx*.62)
  ctx.strokeStyle=col;ctx.fillStyle=col;ctx.lineWidth=1
  ctx.beginPath();ctx.moveTo(x,y(k.h));ctx.lineTo(x,y(k.l));ctx.stroke()
  ctx.fillRect(x-bw/2,y(Math.max(k.o,k.c)),bw,Math.max(1,y(Math.min(k.o,k.c))-y(Math.max(k.o,k.c))))
  if(i%(w<550?45:18)===0){ctx.fillStyle='#687997';ctx.textAlign='center';ctx.fillText(maTime(k.t).slice(5),x,h-10)}
 })
 if(opts.volume){
  const maxVol=Math.max(1,...a.map(k=>barVol(k))),base=h-27
  ctx.strokeStyle='#ebeff5';ctx.beginPath();ctx.moveTo(0,h-78);ctx.lineTo(m,h-78);ctx.stroke()
  ctx.fillStyle='#7b889e';ctx.textAlign='left';ctx.fillText('成交量  '+unit(barVol(last(a)))+' '+coins[idx],0,h-68)
  ctx.globalAlpha=.55
  a.forEach((k,i)=>{const x=(i+.5)*dx,bw=Math.max(2,dx*.62);ctx.fillStyle=k.c>=k.o?'#0bb48a':'#f45164';ctx.fillRect(x-bw/2,base,bw,-barVol(k)/maxVol*31)})
  ctx.globalAlpha=1
 }
 const tags=[]
 const mark=(v,col)=>{
  if(!(v>0))return
  const yy=clamp(y(v),16,floor)
  ctx.setLineDash([5,4]);ctx.strokeStyle=col;ctx.lineWidth=1.4;ctx.beginPath();ctx.moveTo(0,yy);ctx.lineTo(m,yy);ctx.stroke();ctx.setLineDash([])
  tags.push({v,col,yy})
 }
 mark(entry,'#687997')
 mark(live,'#0bb48a')
 if(tags.length===2&&Math.abs(tags[0].yy-tags[1].yy)<22){tags[0].yy=clamp(tags[0].yy+12,16,floor);tags[1].yy=clamp(tags[1].yy-12,16,floor)}
 for(const tag of tags){
  const text=fm(tag.v,w<560?2:4),tw=Math.min(axis-8,ctx.measureText(text).width+10),tx=m+4
  ctx.fillStyle=tag.col;ctx.fillRect(tx,tag.yy-10,tw,20)
  ctx.fillStyle='#fff';ctx.textAlign='left';ctx.fillText(text,tx+5,tag.yy)
 }
 const legend=k=>{
  const ch=k.c-k.o,tone=color(ch),move=(ch>0?'+':'')+price(ch)+' ('+pct(k.o?ch/k.o*100:0)+')'
  return ev.pointer?'<div class="ohlc"><span>开=<b class="'+tone+'">'+price(k.o)+'</b></span><span>高=<b>'+price(k.h)+'</b></span><span>低=<b>'+price(k.l)+'</b></span><span>收=<b class="'+tone+'">'+price(k.c)+'</b></span><span>量=<b>'+unit(barVol(k))+'</b></span></div><div class="'+tone+'">'+move+'</div>':'<div class="'+tone+'">'+price(k.c)+' '+move+'　量 '+unit(barVol(k))+'</div>'
 }
 if(tip){
  tip.hidden=false
  if(ev.pointer){
   const i=clamp(Math.floor(ev.pointer.x/dx),0,a.length-1),k=a[i],cx=(i+.5)*dx,cy=clamp(ev.pointer.y,0,h-25)
   ctx.setLineDash([4,3]);ctx.strokeStyle='#7b889e';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(cx,0);ctx.lineTo(cx,h-24);ctx.moveTo(0,cy);ctx.lineTo(m,cy);ctx.stroke();ctx.setLineDash([])
   const tag=(label,x,yy,width)=>{ctx.fillStyle='#34445d';ctx.fillRect(x,yy-10,width,20);ctx.fillStyle='#fff';ctx.textAlign='center';ctx.fillText(label,x+width/2,yy)}
   tag(maTime(k.t),clamp(cx-57,0,m-114),h-11,114)
   if(cy<=floor)tag(price(hi-(cy-16)/(floor-16)*(hi-lo)),m,Math.max(10,cy),axis-4)
   tip.innerHTML=legend(k)
  }else tip.innerHTML=legend(last(a))
 }
 if(!el.dataset.pan){el.dataset.pan='1';mountEventChart(el)}
}
function mountEventChart(el){
 const points=new Map()
 const point=e=>{const r=el.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}}
 const width=()=>el.clientWidth-(ev.view?.axis||78)
 const zone=p=>p.x>=width()?'price':p.y>=el.clientHeight-25?'time':'plot'
 const cursor={price:'ns-resize',time:'ew-resize',plot:'crosshair'}
 let mode,origin,initial,span,center,moved=false,hold=null,touching=false,held=false
 const clearHold=()=>{if(hold){clearTimeout(hold);hold=null}}
 const slide=delta=>{
  const n=eventChartSeries()?.length||0,count=Math.min(n,ev.count||90)
  xp.offset=clamp((xp.offset||0)+delta,0,Math.max(0,n-count));eventPaint()
 }
 const zoom=size=>{
  const n=eventChartSeries()?.length||0
  ev.count=clamp(Math.round(size),20,Math.max(20,n));eventPaint()
 }
 function start(){
  const [a,b]=points.values()
  origin=a;initial=ev.count||90;mode=b?'pinch':zone(a)
  if(b){span=Math.max(10,Math.hypot(a.x-b.x,a.y-b.y));center=(a.x+b.x)/2}
  el.style.cursor=cursor[mode]==='crosshair'?'grabbing':cursor[mode]||'grabbing'
 }
 el.onpointerdown=e=>{
  if((e.pointerType!=='touch'&&e.button!==0)||!ev.view||points.size>=2)return
  try{el.setPointerCapture(e.pointerId)}catch{}
  points.set(e.pointerId,point(e));start()
  moved=false;held=false;touching=e.pointerType==='touch';clearHold()
  if(mode!=='plot')return
  if(touching){
   if(ev.inspect){ev.pointer=origin;eventPaint()}
   else hold=setTimeout(()=>{
    hold=null
    if(!moved&&points.size===1&&mode==='plot'){ev.inspect=true;held=true;ev.pointer=origin;eventPaint()}
   },280)
  }else{ev.pointer=origin;eventPaint()}
 }
 el.onpointermove=e=>{
  const pos=point(e),prev=points.get(e.pointerId)
  if(!prev){
   if(points.size||e.pointerType==='touch')return
   el.style.cursor=cursor[zone(pos)]
   ev.pointer=zone(pos)==='plot'?pos:null;eventPaint();return
  }
  points.set(e.pointerId,pos)
  if(mode==='pinch'){
   ev.pointer=null;ev.inspect=false;clearHold()
   const [a,b]=points.values(),mid=(a.x+b.x)/2
   zoom(initial*span/Math.max(10,Math.hypot(a.x-b.x,a.y-b.y)))
   if(ev.view)slide(Math.round((mid-center)/ev.view.dx))
   center=mid
  }else if(mode==='time'){if(!ev.inspect)ev.pointer=null;clearHold();zoom(initial*Math.exp((origin.x-pos.x)/200));if(ev.inspect)eventPaint()}
  else if(mode==='price'){
   if(!ev.inspect)ev.pointer=null
   clearHold()
   const view=ev.view;if(!view)return
   ev.scale={mid:(view.lo+view.hi)/2,range:clamp((view.hi-view.lo)*Math.exp((pos.y-prev.y)/150),view.auto/12,view.auto*15)}
   eventPaint()
  }else{
   if(Math.hypot(pos.x-origin.x,pos.y-origin.y)>6)moved=true
   if(touching&&ev.inspect){clearHold();ev.pointer=pos;eventPaint();return}
   if(touching&&!moved)return
   clearHold();ev.pointer=null;ev.inspect=false
   if(ev.view)slide(Math.round((pos.x-prev.x)/ev.view.dx))
  }
 }
 function end(e){
  if(!points.delete(e.pointerId))return
  clearHold()
  if(points.size){start();return}
  el.style.cursor=cursor[zone(point(e))]
  if(touching&&mode==='plot'){
   if(!moved){
    ev.inspect=held?true:!ev.inspect
    ev.pointer=ev.inspect?point(e):null
    eventPaint()
   }else if(ev.inspect){ev.pointer=point(e);eventPaint()}
   else{ev.pointer=null;eventPaint()}
   touching=false
   return
  }
  touching=false
  ev.pointer=ev.inspect?ev.pointer:e.type==='pointerup'&&e.pointerType==='mouse'&&mode==='plot'?point(e):null
  eventPaint()
 }
 el.onpointerup=el.onpointercancel=el.onlostpointercapture=end
 el.onpointerleave=()=>{if(!points.size&&!ev.inspect){ev.pointer=null;eventPaint()}}
 el.ondblclick=e=>{
  ev.inspect=false;ev.pointer=null
  if(zone(point(e))==='price')ev.scale=null
  else eventResetView()
  eventPaint()
 }
 el.addEventListener('wheel',e=>{
  e.preventDefault()
  if(!ev.view||points.size)return
  const pos=point(e),unit=e.deltaMode===1?16:e.deltaMode===2?el.clientHeight:1
  if(!e.ctrlKey&&(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY))){
   ev.pointer=null;slide(Math.round(-(e.deltaX||e.deltaY)*unit/ev.view.dx));return
  }
  ev.pointer=zone(pos)==='plot'?pos:null
  zoom((ev.count||90)*Math.exp(clamp(e.deltaY*unit*(e.ctrlKey?.01:.002),-.45,.45)))
 },{passive:false})
}

// The chart owns its history. Its time cursor must never move the live signals.
let pan,pointer,inspect
function panReset(){
 pointer=undefined
 inspect=false
 pan={shift:0,scale:null,older:[],previous:[],to:0,count:240,pending:false,end:false,error:false}
}
panReset()
function chartBars(){
 const ks=chartState().ks
 if(!ks.length)return []
 // Save candles displaced by a WebSocket rollover or a REST refresh.
 if(pan.previous[0]?.t!==ks[0].t){
  const moved=pan.previous.filter(k=>k.t<ks[0].t)
  if(moved.length&&last(moved).end+1!==ks[0].t)panReset()
  pan.older=pan.older.concat(moved).filter(k=>k.t<ks[0].t)
 }
 pan.previous=ks.slice()
 return pan.older.concat(ks)
}
function barClock(){
 const label=$('#barClock')
 if(!label)return
 const tail=last(chartState().ks)
 const left=tail?Math.ceil((tail.end+1-Date.now())/1000):0
 label.textContent=pan.to?'历史回看':opts.demo?'':left>0&&!tail.final?
  [Math.floor(left/3600),Math.floor(left/60)%60,left%60].map(n=>String(n).padStart(2,'0')).join(':')+' 后收盘':'等待新 K 线'
}
function panWindow(w){
 const bars=chartBars(),n=Math.min(bars.length,pan.count||bars.length)
 const offset=pan.to?Math.max(0,Math.round((last(bars).t-pan.to)/plotStep())):0
 const end=Math.max(n,bars.length-offset),a=bars.slice(end-n,end)
 pan.n=n;pan.step=w/(n+1);pan.last=last(a).t
 if(!pan.target)pan.to=end===bars.length?0:pan.last
 const tag=$('#panRange'),left=$('[data-pan="left"]')
 if(tag){
  const fmt=t=>plotFrame()==='1d'?maTime(t).slice(0,10):time(t,true)
  const first=Math.max(0,Math.ceil(-pan.shift-.6))
  tag.textContent=(n-first)+' 根 · '+fmt(a[first].t)+' – '+fmt(pan.last)+(pan.error?' · 获取失败，可重试':pan.end&&end===n?' · 已到最早':'')
 }
 if(left)left.disabled=end===n&&(pan.end||opts.demo)
 barClock()
 // Limit EMA warmup work when inspecting a small window in a long history.
 const series=bars.slice(Math.max(0,end-n-500),end)
 const fast=ema(series,7).slice(-n),slow=ema(series,25).slice(-n)
 for(const [p,v] of [[7,fast],[25,slow]]){const el=$('#ema'+p);if(el)el.textContent=price(last(v))}
 return {a,n,fast,slow}
}
async function panEarlier(){
 const p=pan
 if(!data.live||opts.demo||p.pending||p.end)return
 const first=chartBars()[0].t,step=plotStep(),key=frameKey(plotFrame())
 p.pending=true;p.error=false
 try{
  const rows=await market('/fapi/v1/klines?symbol='+symbol()+'&interval='+plotFrame()+'&limit=240&endTime='+(first-1))
  if(p!==pan||key!==frameKey(plotFrame())||chartBars()[0].t!==first)return
  if(!Array.isArray(rows))throw Error()
  if(!rows.length){p.end=true;return}
  const ks=rows.map(k=>({t:+k[0],o:+k[1],h:+k[2],l:+k[3],c:+k[4],end:+k[6],v:+k[7],b:+k[10]}))
  if(last(ks).end!==first-1||ks.some((k,i)=>!Object.values(k).every(Number.isFinite)||k.end!==k.t+step-1||i&&ks[i-1].end+1!==k.t||k.l<=0||k.h<Math.max(k.o,k.c)||k.l>Math.min(k.o,k.c)||k.v<0))throw Error()
  p.older=ks.concat(p.older);p.end=rows.length<240
 }catch{p.error=true}finally{
  p.pending=false
  if(p===pan){
   if(p.target&&!p.error){
    const bars=chartBars()
    p.to=Math.max(p.target,bars[p.n-1].t)
   }
   const zoom=p.zoomRequest
   p.zoomRequest=null;p.target=0;draw()
   if(zoom&&!p.error)zoomPlot(Math.min(zoom.size,chartBars().length),zoom.anchor)
  }
 }
}
function panScroll(delta){
 if(!delta)return
 const bars=chartBars()
 if(!bars.length)return
 pointer=undefined
 const step=plotStep(),latest=last(bars).t,n=pan.n||bars.length
 const goal=(pan.target||pan.last||latest)-delta*step,min=bars[n-1].t
 pan.count=n
 pan.to=goal>=latest?0:Math.max(min,goal)
 pan.target=goal<min&&!pan.end&&data.live&&!opts.demo?goal:0
 if(pan.target)pan.to=pan.target
 if(delta>0&&goal<=min+step*30)panEarlier()
 draw()
}
function panAct(v){
 pan.zoomRequest=null
 if(v==='left'){pan.shift=0;return panScroll(Math.ceil(pan.n*.65))}
 pointer=undefined;pan.target=0
 if(v==='now'||v==='all'){pan.shift=0;pan.scale=null;pan.to=0;pan.count=v==='all'?0:240;pan.error=false}
 else return zoomPlot(pan.n*(v==='in'?.7:1/.7),1)
 draw()
}
// Fractional candles keep slow trackpad movements smooth. Negative offsets leave space after the latest bar.
function movePlot(delta){
 pan.zoomRequest=null
 const n=pan.n,current=pan.to?(last(chartState().ks).t-pan.to)/plotStep():0
 const offset=current+pan.shift
 const goal=clamp(offset+delta,-n*.65,chartBars().length-n+240)
 const whole=Math.max(0,Math.floor(goal))
 pan.shift=goal-whole
 if(whole!==current)panScroll(whole-current)
 else draw()
}
function zoomPlot(size,anchor){
 const bars=chartBars(),p=pan,n=p.n
 const next=clamp(Math.round(size),12,bars.length)
 p.zoomRequest=null
 if(Math.round(size)>bars.length&&!p.end&&data.live&&!opts.demo){
  p.zoomRequest={size:Math.min(Math.round(size),bars.length+240),anchor}
  panEarlier()
 }
 if(next===n)return
 // Keep the same timestamp under the cursor as candle spacing changes.
 const latest=last(bars).t
 const offset=(latest-p.last)/plotStep()+p.shift+(n-next)*(1-anchor)
 const goal=clamp(offset,-next*.65,bars.length-next),whole=Math.max(0,Math.floor(goal))
 p.shift=goal-whole;p.count=next;p.target=0;p.to=whole?latest-whole*plotStep():0
 draw()
}
function mountPan(el){
 const points=new Map()
 const point=e=>{const r=el.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top}}
 const width=()=>el.clientWidth-74
 const zone=p=>p.x>=width()?'price':p.y>=el.clientHeight-25?'time':'plot'
 const cursor={price:'ns-resize',time:'ew-resize',plot:'crosshair'}
 const fraction=x=>clamp(x/width(),0,1)
 let mode,origin,initial,span,center,carry=0,moved=false,hold=null,touching=false,held=false
 const clearHold=()=>{if(hold){clearTimeout(hold);hold=null}}
 function start(){
  const [a,b]=points.values()
  origin=a;initial=pan.n;mode=b?'pinch':zone(a)
  if(b){span=Math.max(10,Math.hypot(a.x-b.x,a.y-b.y));center=(a.x+b.x)/2}
  el.style.cursor=cursor[mode]==='crosshair'?'grabbing':cursor[mode]||'grabbing'
 }
 el.onpointerdown=e=>{
  if((e.pointerType!=='touch'&&e.button!==0)||!pan.n||points.size>=2)return
  try{el.setPointerCapture(e.pointerId)}catch{}
  points.set(e.pointerId,point(e));start()
  moved=false;held=false;touching=e.pointerType==='touch';clearHold()
  if(mode!=='plot')return
  if(touching){
   if(inspect)draw(pointer=origin)
   else hold=setTimeout(()=>{
    hold=null
    if(!moved&&points.size===1&&mode==='plot'){inspect=true;held=true;draw(pointer=origin)}
   },280)
  }else draw(pointer=origin)
 }
 el.onpointermove=e=>{
  const pos=point(e),prev=points.get(e.pointerId)
  if(!prev){
   if(points.size||e.pointerType==='touch')return
   el.style.cursor=cursor[zone(pos)]
   draw(pointer=zone(pos)==='plot'?pos:undefined);return
  }
  points.set(e.pointerId,pos)
  if(mode==='pinch'){
   pointer=undefined;inspect=false;clearHold()
   const [a,b]=points.values(),mid=(a.x+b.x)/2
   zoomPlot(initial*span/Math.max(10,Math.hypot(a.x-b.x,a.y-b.y)),fraction(center))
   if(mid!==center)movePlot((mid-center)/pan.step)
   center=mid
  }else if(mode==='time'){if(!inspect)pointer=undefined;clearHold();zoomPlot(initial*Math.exp((pos.x-origin.x)/200),1);if(inspect)draw()}
  else if(mode==='price'){
   if(!inspect)pointer=undefined
   clearHold()
   const {mid,range,auto}=pan.axis
   pan.scale={mid,range:clamp(range*Math.exp((pos.y-prev.y)/150),auto/12,auto*15)}
   draw()
  }else{
   if(Math.hypot(pos.x-origin.x,pos.y-origin.y)>6)moved=true
   if(touching&&inspect){clearHold();draw(pointer=pos);return}
   if(touching&&!moved)return
   clearHold();pointer=undefined;inspect=false
   const {mid,range,height}=pan.axis
   if(pan.scale||Math.abs(pos.y-origin.y)>6&&Math.abs(pos.y-origin.y)>Math.abs(pos.x-origin.x))
    pan.scale={mid:mid+(pos.y-prev.y)*range/height,range}
   movePlot((pos.x-prev.x)/pan.step)
  }
 }
 function end(e){
  if(!points.delete(e.pointerId))return
  clearHold()
  if(points.size){start();return}
  el.style.cursor=cursor[zone(point(e))]
  if(touching&&mode==='plot'){
   if(!moved){
    inspect=held?true:!inspect
    draw(pointer=inspect?point(e):undefined)
   }else if(inspect)draw(pointer=point(e))
   else{pointer=undefined;draw()}
   touching=false
   return
  }
  touching=false
  draw(pointer=inspect?pointer:e.type==='pointerup'&&e.pointerType==='mouse'&&mode==='plot'?point(e):undefined)
 }
 el.onpointerup=el.onpointercancel=el.onlostpointercapture=end
 el.onpointerleave=()=>{if(!points.size&&!inspect){pointer=undefined;draw()}}
 el.ondblclick=e=>{
  inspect=false
  if(zone(point(e))==='price'){pan.scale=null;draw()}
  else panAct('now')
 }
 el.addEventListener('wheel',e=>{
  e.preventDefault()
  if(!pan.n||points.size)return
  const pos=point(e),unit=e.deltaMode===1?16:e.deltaMode===2?el.clientHeight:1
  if(!e.ctrlKey&&(e.shiftKey||Math.abs(e.deltaX)>Math.abs(e.deltaY))){
   pointer=undefined;movePlot(-(e.deltaX||e.deltaY)*unit/pan.step);return
  }
  pointer=zone(pos)==='plot'?pos:undefined
  const size=(pan.zoomRequest?.size||pan.n)*Math.exp(clamp(e.deltaY*unit*(e.ctrlKey?.01:.002),-.45,.45))+carry
  carry=size-Math.round(size)
  zoomPlot(size,fraction(pos.x))
 },{passive:false})
}
