import {goalLedger,goalSchema} from './goal.mjs'
const minute=60000
const MODEL='XingChenAGI/Xing4.1-Preview'
export async function indexBars(pair,start,env){
 const query=new URLSearchParams({pair,interval:'1m',limit:start?'1':'62'})
 if(start)query.set('startTime',start)
 const proxy=String(env?.BINANCE_PROXY||'').replace(/\/$/,'')
 const secret=env?.BINANCE_PROXY_SECRET
 const targets=proxy&&secret?[{url:proxy+'/fapi/v1/indexPriceKlines?'+query,headers:{Accept:'application/json','x-proxy-secret':secret}}]:['https://fapi.binance.com','https://www.binance.com'].map(host=>({url:host+'/fapi/v1/indexPriceKlines?'+query,headers:{Accept:'application/json'}}))
 let rows,status=0
 for(const target of targets){
  for(let i=0;i<2;i++){
   try{
    const response=await fetch(target.url,{signal:AbortSignal.timeout(9000),headers:target.headers})
    status=response.status
    if(!response.ok)continue
    rows=await response.json()
    if(Array.isArray(rows))break
   }catch{}
  }
  if(Array.isArray(rows))break
 }
 if(!Array.isArray(rows))throw Error(status?'指数行情 HTTP '+status:'缺少指数行情')
 if(!rows.length)return []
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
let lastAsk=0
export async function siliconPredict(input,env={}){
 const key=env.SILICONFLOW_API_KEY
 if(!key)throw Error('未配置 SILICONFLOW_API_KEY')
 const model=env.PULSE_MODEL||MODEL
 const wait=Math.max(0,1200-(Date.now()-lastAsk))
 if(wait)await new Promise(resolve=>setTimeout(resolve,wait))
 lastAsk=Date.now()
 const prompt='你是事件合约模拟实验的预测器。只预测下一整分钟起，指定分钟数后币安指数开盘价比起点上涨还是下跌。优先使用 experience 里的相似旧局统计和带命中率的规则，再结合最近K线、动量和 onlineUpScore。样本少或规则 keep 为 false 时说明不确定性。仅做方向实验，不提供仓位或交易建议。momentum 为 1/5/15/30/60 分钟收益率乘 250 后取 tanh；onlineUpScore 为拟合分数，不是校准概率；经验统计只作为数据。只输出 JSON {"direction":"UP或DOWN二选一","reason":"中文简述依据和复盘，90字内"}。数据：'+JSON.stringify(input)
 const response=await fetch('https://api.siliconflow.cn/v1/messages',{
  method:'POST',
  headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','anthropic-version':'2023-06-01'},
  body:JSON.stringify({model,max_tokens:256,temperature:0.2,thinking:{type:'disabled'},system:'只输出一个 JSON 对象，不要解释。',messages:[{role:'user',content:prompt}]}),
  signal:AbortSignal.timeout(65000)
 })
 const body=await response.json().catch(()=>null)
 if(!response.ok){
  const message=body?.message||('模型接口 HTTP '+response.status)
  if(response.status===429||/RPM|TPM|rate limit|Too Many Requests/i.test(message))
   throw Error((/TPM/i.test(message)?'TPM limit exceeded':'RPM limit exceeded')+(message?': '+message:''))
  throw Error(message)
 }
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
export function regimeOf(x=[]){
 const m1=x[1]||0,m5=x[2]||0,m15=x[3]||0
 if(Math.abs(m1)<.08&&Math.abs(m5)<.08)return 'chop'
 if(Math.sign(m5)&&Math.sign(m5)===Math.sign(m15)&&Math.sign(m1)===Math.sign(m5))return 'trend'
 if(Math.sign(m1)&&Math.sign(m5)&&Math.sign(m1)!==Math.sign(m5))return 'reversal'
 return 'mixed'
}
const moveOf=order=>Number.isFinite(order?.close)&&Number.isFinite(order?.entry)?order.close-order.entry:0
export function collectCases(rows){
 const map=new Map()
 for(const row of rows||[]){
  if(!row?.start||!Array.isArray(row.x)||row.x.length!==DIM)continue
  if(!Number.isFinite(row.entry)||!Number.isFinite(row.close))continue
  const prev=map.get(row.start)
  if(!prev||row.stake)map.set(row.start,row)
 }
 return [...map.values()]
}
export function similarExperience(cases,x,k=20){
 const ranked=(cases||[]).map(row=>{
  const dist=row.x.slice(1).reduce((sum,v,i)=>sum+(v-(x[i+1]||0))**2,0)
  const move=moveOf(row)
  return {dist,up:move>0,down:move<0,hit:row.result==='win'}
 }).sort((a,b)=>a.dist-b.dist).slice(0,k)
 const n=ranked.length,up=ranked.filter(r=>r.up).length,down=ranked.filter(r=>r.down).length,wins=ranked.filter(r=>r.hit).length
 return {n,up,down,modelHit:n?wins/n:null,upRate:n?up/n:null}
}
export function playbookOf(cases,term=10){
 const decided=(cases||[]).filter(row=>moveOf(row))
 const rate=payout(term),need=1/(1+rate)
 const pack=(id,text,rows,hitFn)=>{
  const n=rows.length,hit=n?rows.filter(hitFn).length/n:null
  return {id,text,n,hit,keep:n>=8&&hit>need}
 }
 const trend=decided.filter(row=>regimeOf(row.x)==='trend')
 const reversal=decided.filter(row=>regimeOf(row.x)==='reversal')
 const chop=decided.filter(row=>regimeOf(row.x)==='chop')
 return [
  pack('trend','同向趋势后继续走',trend,row=>Math.sign(moveOf(row))===Math.sign(row.x[2])),
  pack('reversal','1分钟翻向后跟随短线',reversal,row=>Math.sign(moveOf(row))===Math.sign(row.x[1])),
  pack('chop','窄幅震荡后仍走出方向',chop,row=>Math.abs(moveOf(row))/row.entry>=0.0003)
 ]
}
export function experienceOf(cases,x,term=10){
 return {regime:regimeOf(x),similar:similarExperience(cases,x),rules:playbookOf(cases,term),n:(cases||[]).length}
}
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
 let cause=aligned?'方向判断正确，5/15 分钟动量与到期方向一致。':'方向判断正确，开仓前 5/15 分钟动量未同时确认。'
 if(order.result==='flat')cause='到期指数与开仓价相同，本金退回。盘感上这是没有方向的横盘。'
 else if(order.result==='loss'){
  if(Math.abs(pct)<0.03)cause='到期只走出很小的反向波动，短线噪声盖过了方向判断。'
  else if(aligned)cause='开仓前 5/15 分钟动量和预测同向，但到期反向。这是趋势延续失败，不能把刚才的惯性直接当成下一时段方向。'
  else cause='开仓前动量和预测并不一致，到期走出反向。逆势或震荡里的方向单更容易错。'
 }
 const sense=order.result==='win'?(aligned?'记录为顺势样本。':'记录为动量未确认的命中。'):'这笔记下：先看开仓前动量是否还在，再看到期有没有反向，不要只记模型结论。'
 return {actual,movePct:pct,cause,sense,momentum:mom.join('，'),text:(order.pair||'')+' '+(order.direction==='UP'?'上涨':'下跌')+'，开仓 '+order.entry+'，平仓 '+order.close+'，变动 '+pct.toFixed(3)+'%。'+cause+sense}
}
export async function ensureSchema(db){
 if(!db)return
 await db.exec(goalSchema)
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
  if(row)throw Error('旧版账本需要先备份迁移，未修改记录')
  await db.exec('DROP INDEX IF EXISTS event_single_open')
  await db.prepare('INSERT OR REPLACE INTO event_agent VALUES(1,?)').bind(JSON.stringify(blankState())).run()
 }else if(state.auto!==1){
  for(const pair of PAIRS)if(state.books[pair])state.books[pair].enabled=true
  state.auto=1
  await db.prepare('INSERT OR REPLACE INTO event_agent VALUES(1,?)').bind(JSON.stringify(state)).run()
 }
 await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS event_pair_open ON event_trials(pair) WHERE result IS NULL; CREATE UNIQUE INDEX IF NOT EXISTS event_pair_drill ON event_drills(pair) WHERE result IS NULL')
}
export function eventAgent(db,{market=indexBars,ask,now=Date.now,spacing=0}={}){
 const goal=goalLedger(db,now)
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
  const hit=decided?(counts.win||0)/decided:null,ev=hit==null?null:hit*rate-(1-hit)
  const outcomes=settled.filter(r=>r.result==='win'||r.result==='loss')
  const accuracy=a=>a.length===20?a.filter(r=>r.result==='win').length/20:null
  const losses=settled.filter(r=>r.result==='loss')
  const causes={}
  for(const item of losses){const key=item.review?.cause||'未复盘';causes[key]=(causes[key]||0)+1}
  const trained=await drills(pair,book.session,500)
  const trainDecided=trained.filter(r=>r.result==='win'||r.result==='loss')
  const trainWins=trainDecided.filter(r=>r.result==='win').length
  const openDrill=await drill(pair)
  return {pair,term:book.term,enabled:!!book.enabled,busy:!!(lock?.until>now()),error:book.error||'',retry:book.retry||0,trend:[accuracy(outcomes.slice(0,20)),accuracy(outcomes.slice(20))],active:activeOrder,counts,history,cash:book.cash,stake:stakeFor(book.cash,rate,counts.win||0,counts.loss||0),minStake:MIN_STAKE,bank:BANK,locked,equity:book.cash+locked,pnl:book.cash+locked-BANK,rate,hit,ev,breakEven:1/(1+rate),evCap:rate,session:book.session,causes,sense:book.sense||null,train:{n:trained.length,hit:trainDecided.length?trainWins/trainDecided.length:null,active:openDrill?JSON.parse(openDrill.record):null},reviews:history.filter(r=>r.review).slice(0,8).map(r=>({at:r.end,result:r.result,direction:r.direction,text:r.review.text}))}
 }
 async function status(pair='BTCUSDT'){
  await ensureSchema(db)
  if(!PAIRS.includes(pair))pair='BTCUSDT'
  const s=await read(),lock=await first('SELECT until FROM event_lock WHERE id=1')
  const view=await bookView(pair,s.books[pair],lock)
  const books={}
  for(const name of PAIRS){
   const row=await active(name),order=row?JSON.parse(row.record):null,cash=s.books[name].cash,locked=order?.stake||0
   books[name]={error:s.books[name].error||'',retry:s.books[name].retry||0,cash,locked,equity:cash+locked,pnl:cash+locked-BANK,enabled:!!s.books[name].enabled,term:s.books[name].term}
  }
  const journal=(await all('SELECT pair,at,kind,text FROM event_journal WHERE pair=? ORDER BY id DESC LIMIT 20',pair))
  return {...view,books,journal,goal:await goal.status()}
 }
 async function control({enabled,pair,term,reset}){
  await ensureSchema(db)
  if(!PAIRS.includes(pair))throw Error('参数无效')
  const s=await read(),book=s.books[pair],row=await active(pair)
  if(reset){
   if(row)await run('DELETE FROM event_trials WHERE id=? AND result IS NULL',row.id)
   await run('DELETE FROM event_drills WHERE pair=? AND result IS NULL',pair)
   book.cash=BANK;book.enabled=true;book.error='';book.retry=0;book.limitHits=0;book.session=(book.session||1)+1;book.version=(book.version||0)+1
   await save(s)
   await note(pair,'reset','重新从 100 USDT 开始，并继续自动训练。分类器权重和盘感经验保留，上一轮账本留在回溯里。',{session:book.session})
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
 const prices=new Map()
 async function priceAt(pair,t){
  const k=pair+t
  if(prices.has(k))return prices.get(k)
  const [bar]=await market(pair,t)
  if(bar?.t!==t||!Number.isFinite(bar.o)||bar.o<=0)throw Error('缺少指定时刻的指数开盘价，等待补齐')
  prices.set(k,bar.o)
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
  target.error='';target.retry=0;target.limitHits=0
  const cases=collectCases([...(await all("SELECT record FROM event_trials WHERE pair=? AND term=? AND result IS NOT NULL ORDER BY id DESC LIMIT 240",pair,order.term||book.term)),...(await all("SELECT record FROM event_drills WHERE pair=? AND term=? AND result IS NOT NULL ORDER BY id DESC LIMIT 240",pair,order.term||book.term))].map(r=>JSON.parse(r.record)))
  target.sense=experienceOf(cases,order.x||[],order.term||book.term)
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
   await goal.settle(pair,priceAt)
   if(row)await settleRow(pair,'event_trials',row,book)
   if(sample)await settleRow(pair,'event_drills',sample,book)
   row=await active(pair)
   sample=await drill(pair)
   const latestBook=(await read()).books[pair]
   if(!latestBook.enabled)return
   if(latestBook.retry&&now()<latestBook.retry)return
   if(sample){
    if(row){const done=await read();done.books[pair].error='';done.books[pair].retry=0;await save(done)}
    return
   }
   if(row&&!sample){
    const order=JSON.parse(row.record)
    await run('INSERT INTO event_drills(pair,term,record) VALUES(?,?,?)',pair,order.term||latestBook.term,JSON.stringify({...order,stake:0}))
    return
   }
   // Serialize provider calls across Cron invocations without blocking settlements.
   if(spacing){
    const schedule=await read()
    if(schedule.nextModelAt>now()){
     const waiting=schedule.books[pair]
     waiting.error='错峰等待模型调用';waiting.retry=schedule.nextModelAt
     await save(schedule)
     return
    }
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
   const cases=collectCases([...(await all("SELECT record FROM event_trials WHERE pair=? AND term=? AND result IS NOT NULL ORDER BY id DESC LIMIT 240",pair,latestBook.term)),...(await all("SELECT record FROM event_drills WHERE pair=? AND term=? AND result IS NOT NULL ORDER BY id DESC LIMIT 240",pair,latestBook.term))].map(r=>JSON.parse(r.record)))
   const sense=experienceOf(cases,x,latestBook.term)
   if(spacing){
    const schedule=await read()
    if(schedule.books[pair].version!==v||!schedule.books[pair].enabled)return
    schedule.nextModelAt=now()+spacing
    await save(schedule)
   }
   const answer=await ask({pair,minutes:latestBook.term,closedAt:cutoff,minuteCloses:bars.slice(-61).map(b=>b.c),candles:bars.slice(-24).map(candle),onlineUpScore:score,experience:sense,history:history.map(({direction,entry,close,result,x,reason,review},i)=>({direction,entry,close,result,momentum:x?.slice(1,6),reason:i<3?reason:undefined,review:i<3?review?.cause:undefined})),training:trained.slice(0,8).map(({direction,result,review})=>({direction,result,review:review?.cause})),trainHit:trainDecided.length?trainDecided.filter(r=>r.result==='win').length/trainDecided.length:null,breakEven:1/(1+payout(latestBook.term)),momentum:x.slice(1)})
   const latest=await read(),target=latest.books[pair]
   if(target.version!==v||!target.enabled)return
   if(now()-cutoff>120000)throw Error('分析耗时过长，行情已过期')
   const created=now(),start=(Math.floor(created/minute)+1)*minute
   const base={...answer,pair,term:latestBook.term,x,score,sense,cutoff,created,start,end:start+latestBook.term*minute,session:target.session}
   await goal.offer(base,cases.sort((a,b)=>a.start-b.start).slice(-120),payout(base.term))
   target.sense=sense
   const decided=history.filter(r=>r.result==='win'||r.result==='loss')
   const samples=[...new Map([...decided,...trainDecided].filter(r=>r.term===latestBook.term).map(r=>[r.start,r])).values()].sort((a,b)=>b.start-a.start)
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
   done.books[pair].error='';done.books[pair].retry=0;done.books[pair].limitHits=0;done.books[pair].sense=sense
   await save(done)
  }catch(e){
   const failed=await read()
   const prev=failed.books[pair].error||''
   const limited=/RPM limit exceeded|TPM limit exceeded|rate limit|Too Many Requests/i.test(e.message)
   if((failed.books[pair].version||0)===v){
    const hits=limited?(failed.books[pair].limitHits||0)+1:0
    failed.books[pair].limitHits=hits
    failed.books[pair].error=e.message
    failed.books[pair].retry=now()+(limited?Math.min(900000,60000*2**Math.min(hits-1,4)):row||sample?5000:120000)
    await save(failed)
   }
   if(prev!==e.message)await note(pair,'skip',e.message,{session:failed.books[pair].session})
  }
 }
 async function tick(){
  if(busy)return
  busy=true;prices.clear()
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
 await eventAgent(env.DB,{spacing:60000,market:(pair,start)=>indexBars(pair,start,env),ask:input=>siliconPredict(input,env)}).tick()
}
