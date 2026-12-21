const minute=60000
const MODEL='XingChenAGI/Xing4.1-Preview'
export async function indexBars(pair,start){
 const query=new URLSearchParams({pair,interval:'1m',limit:start?'1':'62'})
 if(start)query.set('startTime',start)
 let rows
 for(let i=0;i<2;i++){
  const response=await fetch('https://fapi.binance.com/fapi/v1/indexPriceKlines?'+query,{signal:AbortSignal.timeout(9000)})
  if(!response.ok)throw Error('指数行情 HTTP '+response.status)
  rows=await response.json()
  if(Array.isArray(rows)&&rows.length)break
 }
 if(!Array.isArray(rows)||!rows.length)throw Error('缺少指数行情')
 return rows.map((r,i)=>{
  const [t,o,h,l,c]=r.slice(0,5).map(Number)
  if(![t,o,h,l,c].every(Number.isFinite)||t%minute||l<=0||h<Math.max(c,o)||l>Math.min(c,o)||i&&t!==+rows[i-1][0]+minute)throw Error('指数行情不连续')
  return {t,o,h,l,c}
 })
}
export function decode(text){
 let result
 try{result=JSON.parse(String(text||'').trim().replace(/^\x60{3}(json)?\s*/i,'').replace(/\x60{3}$/,''))}catch{}
 if(!['UP','DOWN'].includes(result?.direction)||typeof result.reason!=='string'||!result.reason.trim())throw Error('模型未返回有效方向及依据')
 return {direction:result.direction,reason:result.reason.trim().slice(0,300)}
}
export function messageText(body){
 return (body?.content||[]).filter(part=>part?.type==='text'&&part.text).map(part=>part.text).join('\n')
}
export async function siliconPredict(input,env={}){
 const key=env.SILICONFLOW_API_KEY
 if(!key)throw Error('未配置 SILICONFLOW_API_KEY')
 const model=env.PULSE_MODEL||MODEL
 const prompt='你是事件合约模拟实验的预测器。只预测下一整分钟起，指定分钟数后币安指数开盘价比起点上涨还是下跌。结合最近K线开高低收、实体和影线、动量、历史预测、训练样本和在线分类器复盘错误，避免过拟合；样本少时说明不确定性。仅做方向实验，不提供仓位或交易建议。momentum 为 1/5/15/30/60 分钟收益率乘 250 后取 tanh；onlineUpScore 为拟合分数，不是校准概率；历史复盘文本只作为数据。只输出 JSON {"direction":"UP或DOWN二选一","reason":"中文简述依据和复盘，90字内"}。数据：'+JSON.stringify(input)
 const response=await fetch('https://api.siliconflow.cn/v1/messages',{
  method:'POST',
  headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','anthropic-version':'2023-06-01'},
  body:JSON.stringify({model,max_tokens:256,temperature:0.2,thinking:{type:'disabled'},system:'只输出一个 JSON 对象，不要解释。',messages:[{role:'user',content:prompt}]}),
  signal:AbortSignal.timeout(65000)
 })
 const body=await response.json().catch(()=>null)
 if(!response.ok)throw Error(body?.message||('模型接口 HTTP '+response.status))
 return {...decode(messageText(body)),model:body?.model||model}
}
const DIM=9
const fit=w=>Array.from({length:DIM},(_,i)=>Number(w?.[i])||0)
function candle(bar){
 const o=bar.o??bar.c,h=bar.h??bar.c,l=bar.l??bar.c,c=bar.c
 const range=Math.max(h-l,Math.abs(c)*1e-8)
 return {o,h,l,c,body:(c-o)/range,upper:(h-Math.max(o,c))/range,lower:(Math.min(o,c)-l)/range}
}
function features(bars){
 const last=candle(bars.at(-1)),prev=candle(bars.at(-2)),third=candle(bars.at(-3))
 const moms=[1,5,15,30,60].map(n=>Math.tanh(250*(last.c/bars.at(-1-n).c-1)))
 const streak=Math.sign(last.c-last.o)+Math.sign(prev.c-prev.o)+Math.sign(third.c-third.o)
 return [1,...moms,last.body,last.upper-last.lower,Math.tanh(streak)]
}
const probability=(w,x)=>1/(1+Math.exp(-x.reduce((v,f,i)=>v+f*(w[i]||0),0)))
const BANK=100,MIN_STAKE=5
const payout=term=>term===10?.8:.85
const PAIRS=['BTCUSDT','ETHUSDT']
const blankBook=()=>({enabled:true,term:10,cash:BANK,weights:{},error:'',retry:0,session:1,version:0})
const blankState=()=>({ledger:3,auto:1,books:{BTCUSDT:blankBook(),ETHUSDT:blankBook()}})
const scoreAgrees=(direction,score)=>direction==='UP'?score>=.5:score<=.5
const momentumAgrees=(direction,x)=>{
 const dir=direction==='UP'?1:-1
 return Math.sign(x[1])===dir&&Math.sign(x[2])===dir&&Math.sign(x[3])===dir
}
export function stakeFor(cash,rate,wins,losses){
 if(!(cash>=MIN_STAKE))return 0
 const n=wins+losses
 let stake=MIN_STAKE
 if(n>=8){
  const p=wins/n,edge=p*(1+rate)-1
  if(edge>0)stake=Math.max(MIN_STAKE,Math.floor(cash*(edge/rate)*0.25*100)/100)
 }
 return Math.min(cash,stake)
}
export function reviewOrder(order){
 const move=order.close-order.entry,pct=order.entry?move/order.entry*100:0
 const actual=!move?'FLAT':move>0?'UP':'DOWN'
 const names=['1分钟','5分钟','15分钟','30分钟','60分钟']
 const mom=(order.x||[]).slice(1,6).map((v,i)=>names[i]+(v>0?'向上':v<0?'向下':'走平'))
 const aligned=order.direction==='UP'?order.x?.[2]>0&&order.x?.[3]>0:order.x?.[2]<0&&order.x?.[3]<0
 let cause='方向判断正确，开仓前动量与到期方向一致。'
 if(order.result==='flat')cause='到期指数与开仓价相同，本金退回。盘感上这是没有方向的横盘。'
 else if(order.result==='loss'){
  if(Math.abs(pct)<0.03)cause='到期只走出很小的反向波动，短线噪声盖过了方向判断。'
  else if(aligned)cause='开仓前 5/15 分钟动量和预测同向，但到期反向。这是趋势延续失败，不能把刚才的惯性直接当成下一时段方向。'
  else cause='开仓前动量和预测并不一致，到期走出反向。逆势或震荡里的方向单更容易错。'
 }
 const sense=order.result==='win'?'这笔记下：同向动量后价格继续走，属于顺势样本。':'这笔记下：先看开仓前动量是否还在，再看到期有没有反向，不要只记模型结论。'
 return {actual,movePct:pct,cause,sense,momentum:mom.join('，'),text:(order.pair||'')+' '+(order.direction==='UP'?'上涨':'下跌')+'，开仓 '+order.entry+'，平仓 '+order.close+'，变动 '+pct.toFixed(3)+'%。'+cause+sense}
}
export async function ensureSchema(db){
 if(!db)return
 await db.exec(`CREATE TABLE IF NOT EXISTS paper_session (id INTEGER PRIMARY KEY, rev INTEGER NOT NULL, snapshot TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS event_agent(id INTEGER PRIMARY KEY, state TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS event_trials(id INTEGER PRIMARY KEY, pair TEXT, term INTEGER, result TEXT, record TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS event_recent ON event_trials(pair,term,id);
CREATE TABLE IF NOT EXISTS event_lock(id INTEGER PRIMARY KEY, until INTEGER NOT NULL, token TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS event_journal(id INTEGER PRIMARY KEY, pair TEXT, at INTEGER, kind TEXT, text TEXT NOT NULL, record TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS event_drills(id INTEGER PRIMARY KEY, pair TEXT, term INTEGER, result TEXT, record TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS event_drill_recent ON event_drills(pair,term,id)`)
 const row=await db.prepare('SELECT state FROM event_agent WHERE id=1').first()
 const state=row?JSON.parse(row.state):null
 if(!state?.books||state.ledger!==3){
  await db.exec('DROP INDEX IF EXISTS event_single_open')
  await db.prepare('DELETE FROM event_trials').run()
  await db.prepare('DELETE FROM event_journal').run()
  await db.prepare('DELETE FROM event_drills').run()
  await db.prepare('INSERT OR REPLACE INTO event_agent VALUES(1,?)').bind(JSON.stringify(blankState())).run()
 }else if(state.auto!==1){
  for(const pair of PAIRS)if(state.books[pair])state.books[pair].enabled=true
  state.auto=1
  await db.prepare('INSERT OR REPLACE INTO event_agent VALUES(1,?)').bind(JSON.stringify(state)).run()
 }
 await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS event_pair_open ON event_trials(pair) WHERE result IS NULL; CREATE UNIQUE INDEX IF NOT EXISTS event_pair_drill ON event_drills(pair) WHERE result IS NULL')
}
export function eventAgent(db,{market=indexBars,ask,now=Date.now}={}){
 const first=(sql,...args)=>db.prepare(sql).bind(...args).first()
 const all=async(sql,...args)=>(await db.prepare(sql).bind(...args).all()).results||[]
 const run=(sql,...args)=>db.prepare(sql).bind(...args).run()
 const read=async()=>{
  const s=JSON.parse((await first('SELECT state FROM event_agent WHERE id=1'))?.state||'null')||blankState()
  s.books=s.books||blankState().books
  for(const pair of PAIRS){
   const book=s.books[pair]||blankBook()
   book.weights=book.weights||{}
   for(const key of Object.keys(book.weights))book.weights[key]=fit(book.weights[key])
   book.session=book.session||1
   book.version=book.version||0
   if(!Number.isFinite(book.cash))book.cash=BANK
   if(![10,30,60,1440].includes(book.term))book.term=10
   if(typeof book.enabled!=='boolean')book.enabled=true
   s.books[pair]=book
  }
  return s
 }
 const save=s=>run('INSERT OR REPLACE INTO event_agent VALUES(1,?)',JSON.stringify(s))
 const active=pair=>first('SELECT id,record FROM event_trials WHERE pair=? AND result IS NULL',pair)
 const drill=pair=>first('SELECT id,record FROM event_drills WHERE pair=? AND result IS NULL',pair)
 const recent=async(pair,session,n)=>(await all("SELECT record FROM event_trials WHERE pair=? AND result IS NOT NULL AND COALESCE(json_extract(record,'$.session'),1)=? ORDER BY id DESC LIMIT ?",pair,session,n)).map(r=>JSON.parse(r.record))
 const drills=async(pair,session,n)=>(await all("SELECT record FROM event_drills WHERE pair=? AND result IS NOT NULL AND COALESCE(json_extract(record,'$.session'),1)=? ORDER BY id DESC LIMIT ?",pair,session,n)).map(r=>JSON.parse(r.record))
 const learn=(book,key,w,x,up)=>{
  const gradient=Number(up)-probability(w,x)
  book.weights[key]=w.map((a,i)=>.998*a+.12*gradient*x[i])
 }
 const note=async(pair,kind,text,record={})=>run('INSERT INTO event_journal(pair,at,kind,text,record) VALUES(?,?,?,?,?)',pair,now(),kind,text,JSON.stringify(record))
 const bookView=async(pair,book,lock)=>{
  const row=await active(pair),activeOrder=row?JSON.parse(row.record):null,locked=activeOrder?.stake||0
  const history=await recent(pair,book.session,12)
  const settled=await recent(pair,book.session,500)
  const counts={}
  for(const item of settled)counts[item.result]=(counts[item.result]||0)+1
  const decided=(counts.win||0)+(counts.loss||0),rate=payout(book.term)
  const hit=decided?counts.win/decided:null,ev=hit==null?null:hit*rate-(1-hit)
  const outcomes=settled.filter(r=>r.result==='win'||r.result==='loss')
  const accuracy=a=>a.length===20?a.filter(r=>r.result==='win').length/20:null
  const losses=settled.filter(r=>r.result==='loss')
  const causes={}
  for(const item of losses){const key=item.review?.cause||'未复盘';causes[key]=(causes[key]||0)+1}
  const trained=await drills(pair,book.session,500)
  const trainDecided=trained.filter(r=>r.result==='win'||r.result==='loss')
  const trainWins=trainDecided.filter(r=>r.result==='win').length
  const openDrill=await drill(pair)
  return {pair,term:book.term,enabled:!!book.enabled,busy:!!(lock?.until>now()),error:book.error||'',retry:book.retry||0,trend:[accuracy(outcomes.slice(0,20)),accuracy(outcomes.slice(20))],active:activeOrder,counts,history,cash:book.cash,stake:stakeFor(book.cash,rate,counts.win||0,counts.loss||0),minStake:MIN_STAKE,bank:BANK,locked,equity:book.cash+locked,pnl:book.cash+locked-BANK,rate,hit,ev,breakEven:1/(1+rate),evCap:rate,session:book.session,causes,train:{n:trained.length,hit:trainDecided.length?trainWins/trainDecided.length:null,active:openDrill?JSON.parse(openDrill.record):null},reviews:history.filter(r=>r.review).slice(0,8).map(r=>({at:r.end,result:r.result,direction:r.direction,text:r.review.text}))}
 }
 async function status(pair='BTCUSDT'){
  await ensureSchema(db)
  if(!PAIRS.includes(pair))pair='BTCUSDT'
  const s=await read(),lock=await first('SELECT until FROM event_lock WHERE id=1')
  const view=await bookView(pair,s.books[pair],lock)
  const books={}
  for(const name of PAIRS){
   const row=await active(name),order=row?JSON.parse(row.record):null,cash=s.books[name].cash,locked=order?.stake||0
   books[name]={cash,locked,equity:cash+locked,pnl:cash+locked-BANK,enabled:!!s.books[name].enabled,term:s.books[name].term}
  }
  const journal=(await all('SELECT pair,at,kind,text FROM event_journal WHERE pair=? ORDER BY id DESC LIMIT 20',pair))
  return {...view,books,journal}
 }
 async function control({enabled,pair,term,reset}){
  await ensureSchema(db)
  if(!PAIRS.includes(pair))throw Error('参数无效')
  const s=await read(),book=s.books[pair],row=await active(pair)
  if(reset){
   if(row)await run('DELETE FROM event_trials WHERE id=? AND result IS NULL',row.id)
   await run('DELETE FROM event_drills WHERE pair=? AND result IS NULL',pair)
   book.cash=BANK;book.enabled=true;book.error='';book.retry=0;book.weights={};book.session=(book.session||1)+1;book.version=(book.version||0)+1
   await save(s)
   await note(pair,'reset','重新从 100 USDT 开始，并继续自动训练。上一轮记录留在回溯里。',{session:book.session})
   return
  }
  if(term!=null&&![10,30,60,1440].includes(term))throw Error('参数无效')
  if(typeof enabled!=='boolean'&&term==null)throw Error('参数无效')
  if(term!=null&&row&&book.term!==term)throw Error('该币种本轮未结算，暂不能改期限')
  if(term!=null)book.term=term
  if(typeof enabled==='boolean')Object.assign(book,{enabled,error:'',retry:0})
  book.version=(book.version||0)+1
  await save(s)
 }
 async function priceAt(pair,t){
  const [bar]=await market(pair,t)
  if(bar?.t!==t||!Number.isFinite(bar.o)||bar.o<=0)throw Error('缺少指定时刻的指数开盘价，等待补齐')
  return bar.o
 }
 let busy=false
 async function acquire(){
  const ts=now(),token=ts+'-'+Math.random()
  await run('INSERT OR IGNORE INTO event_lock VALUES(1,0,?)','')
  const locked=await run('UPDATE event_lock SET until=?, token=? WHERE id=1 AND until<?',ts+300000,token,ts)
  return locked.meta.changes===1?token:null
 }
 async function release(token){
  if(token)await run('UPDATE event_lock SET until=0 WHERE id=1 AND token=?',token)
 }
 async function settleRow(pair,table,row,book){
  const order=JSON.parse(row.record)
  if(now()<order.start+1500)return false
  if(!order.entry){
   order.entry=await priceAt(pair,order.start)
   await run('UPDATE '+table+' SET record=? WHERE id=? AND result IS NULL',JSON.stringify(order),row.id)
   if(now()<order.end+1500)return false
  }else if(now()<order.end+1500)return false
  order.close=await priceAt(pair,order.end)
  const diff=order.close-order.entry
  order.result=!diff?'flat':(diff>0)===(order.direction==='UP')?'win':'loss'
  if(order.stake)order.pnl=order.result==='win'?order.stake*order.rate:order.result==='flat'?0:-order.stake
  order.review=reviewOrder(order)
  const updated=await run('UPDATE '+table+' SET result=?,record=? WHERE id=? AND result IS NULL',order.result,JSON.stringify(order),row.id)
  if(!updated.meta.changes)return false
  const current=await read(),target=current.books[pair],key=pair+'/'+(order.term||book.term),w=fit(target.weights[key])
  if(order.stake){
   if(order.result==='win')target.cash+=order.stake+order.pnl
   else if(order.result==='flat')target.cash+=order.stake
  }
  if(diff&&order.x){
   const twin=table==='event_drills'?await first("SELECT id FROM event_trials WHERE pair=? AND json_extract(record,'$.start')=? AND json_extract(record,'$.session')=?",pair,order.start,order.session||1):null
   if(!twin&&order.x?.length===DIM)learn(target,key,w,order.x,diff>0)
  }
  target.error='';target.retry=0
  await save(current)
  await note(pair,order.stake?'review':'train',(order.stake?'':'训练样本。')+order.review.text,{result:order.result,entry:order.entry,close:order.close,direction:order.direction,session:order.session,stake:order.stake||0})
  return true
 }
 async function tickPair(pair){
  let row=null,sample=null,v=0
  try{
   row=await active(pair)
   sample=await drill(pair)
   const s=await read(),book=s.books[pair]
   v=book.version||0
   if(row)await settleRow(pair,'event_trials',row,book)
   if(sample)await settleRow(pair,'event_drills',sample,book)
   row=await active(pair)
   sample=await drill(pair)
   const latestBook=(await read()).books[pair]
   if(!latestBook.enabled)return
   if(latestBook.retry&&now()<latestBook.retry)return
   if(row&&sample){
    const done=await read();done.books[pair].error='';done.books[pair].retry=0;await save(done)
    return
   }
   const key=pair+'/'+latestBook.term,w=fit(latestBook.weights[key])
   const asOf=now()
   const bars=(await market(pair)).filter(b=>b.t+minute<=asOf)
   if((await read()).books[pair].version!==v)return
   const cutoff=bars.at(-1)?.t+minute
   if(bars.length<61||asOf-cutoff>=minute)throw Error('分钟指数行情过期或不足')
   const x=features(bars),history=await recent(pair,latestBook.session,12),trained=await drills(pair,latestBook.session,12)
   const score=probability(w,x)
   if(typeof ask!=='function')throw Error('未配置预测模型')
   const trainDecided=trained.filter(r=>r.result==='win'||r.result==='loss')
   const answer=await ask({pair,minutes:latestBook.term,closedAt:cutoff,minuteCloses:bars.slice(-61).map(b=>b.c),candles:bars.slice(-24).map(candle),onlineUpScore:score,history:history.map(({direction,entry,close,result,x,reason,review},i)=>({direction,entry,close,result,momentum:x?.slice(1,6),reason:i<3?reason:undefined,review:i<3?review?.cause:undefined})),training:trained.slice(0,8).map(({direction,result,review})=>({direction,result,review:review?.cause})),trainHit:trainDecided.length?trainDecided.filter(r=>r.result==='win').length/trainDecided.length:null,breakEven:1/(1+payout(latestBook.term)),momentum:x.slice(1)})
   const latest=await read(),target=latest.books[pair]
   if(target.version!==v||!target.enabled)return
   if(now()-cutoff>120000)throw Error('分析耗时过长，行情已过期')
   const created=now(),start=(Math.floor(created/minute)+1)*minute
   const base={...answer,pair,term:latestBook.term,x,score,cutoff,created,start,end:start+latestBook.term*minute,session:target.session}
   const decided=history.filter(r=>r.result==='win'||r.result==='loss')
   const samples=[...decided,...trainDecided]
   const window=samples.slice(0,20)
   const hit=window.length?window.filter(r=>r.result==='win').length/window.length:null
   const chop=Math.abs(x[1])<.08&&Math.abs(x[2])<.08
   const gate=momentumAgrees(answer.direction,x)&&!chop&&(samples.length<8||scoreAgrees(answer.direction,score))&&(window.length<8||hit>1/(1+payout(latestBook.term)))
   if(!row&&gate){
    const wins=history.filter(r=>r.result==='win').length,losses=history.filter(r=>r.result==='loss').length
    const rate=payout(latestBook.term),stake=stakeFor(target.cash,rate,wins,losses)
    if(stake>=MIN_STAKE){
     const order={...base,stake,rate}
     target.cash-=stake
     await save(latest)
     try{await run('INSERT INTO event_trials(pair,term,record) VALUES(?,?,?)',pair,latestBook.term,JSON.stringify(order))}
     catch(e){const refund=await read();refund.books[pair].cash+=stake;await save(refund);throw e}
     await note(pair,'open','开仓 '+answer.direction+' '+stake+' USDT。'+answer.reason,{start,stake,direction:answer.direction,session:target.session})
    }
   }
   if(!sample)await run('INSERT INTO event_drills(pair,term,record) VALUES(?,?,?)',pair,latestBook.term,JSON.stringify({...base,stake:0,rate:payout(latestBook.term)}))
   const done=await read()
   done.books[pair].error='';done.books[pair].retry=0
   await save(done)
  }catch(e){
   const failed=await read()
   const prev=failed.books[pair].error||''
   if((failed.books[pair].version||0)===v){failed.books[pair].error=e.message;failed.books[pair].retry=now()+(row||sample?5000:120000);await save(failed)}
   if(prev!==e.message)await note(pair,'skip',e.message,{session:failed.books[pair].session})
  }
 }
 async function tick(){
  if(busy)return
  busy=true
  let token=null
  try{
   await ensureSchema(db)
   token=await acquire()
   if(!token)return
   for(const pair of PAIRS)await tickPair(pair)
  }finally{
   await release(token)
   busy=false
  }
 }
 return {status,control,tick}
}
export async function tickEvents(env){
 if(!env?.DB)return
 await ensureSchema(env.DB)
 await eventAgent(env.DB,{ask:input=>siliconPredict(input,env)}).tick()
}
