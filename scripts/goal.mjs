// A single forward-only account. All money is in integer cents. No reset or top-up.
const INITIAL_CENTS=10000,GOAL_CENTS=10000000,GOAL_MIN=30
export const goalSchema=`
CREATE TABLE IF NOT EXISTS event_goal (id INTEGER PRIMARY KEY, pair TEXT NOT NULL, term INTEGER NOT NULL, start INTEGER NOT NULL, expiry INTEGER NOT NULL, recorded INTEGER NOT NULL CHECK(recorded<start), stake INTEGER NOT NULL CHECK(stake>=0), decision TEXT NOT NULL, entry REAL, closing REAL, settled INTEGER, pnl INTEGER, UNIQUE(pair,start));
CREATE UNIQUE INDEX IF NOT EXISTS goal_one_open ON event_goal((1)) WHERE settled IS NULL AND stake>0;
CREATE INDEX IF NOT EXISTS goal_sample ON event_goal(pair,term,start);
CREATE INDEX IF NOT EXISTS goal_pending ON event_goal(expiry) WHERE settled IS NULL;
`.trim()
const sideValue=d=>d==='UP'?1:-1
function votes(r){
 const m=Math.sign(r.x[2])
 return [sideValue(r.direction),Math.sign(r.score-.5),m,-m]
}
// Exponential weighting based on outcomes available before this decision.
export function goalVote(rows,current){
 const performance=[0,0,0,0]
 let n=0,previousEnd=0
 for(const r of rows){
  if(!(r.created<r.start&&r.start>=previousEnd&&r.end<=current.created&&r.entry>0&&r.close>0&&r.close!==r.entry&&r.term===current.term&&r.pair===current.pair&&r.x?.length>=6&&Number.isFinite(r.score)))continue
  previousEnd=r.end;n++
  const label=Math.sign(r.close-r.entry)
  votes(r).forEach((v,i)=>performance[i]=performance[i]*.97+v*label)
 }
 const mass=performance.map((p,i)=>Math.exp(.12*p)*(i===0?2:1))
 const weights=mass.map(v=>v/mass.reduce((a,b)=>a+b,0))
 const edge=votes(current).reduce((a,v,i)=>a+v*weights[i],0)
 return {direction:edge===0?current.direction:edge>0?'UP':'DOWN',weights,n}
}
export function goalGate(samples,rate,balance){
 const n=samples.length,wins=samples.filter(s=>s.hit).length
 const p=n?wins/n:0,z=1.96,z2=z*z
 const lower=n?(p+z2/(2*n)-z*Math.sqrt((p*(1-p)+z2/(4*n))/n))/(1+z2/n):0
 const need=1/(1+rate)
 const reason=balance>=GOAL_CENTS?'目标已达成':balance<500?'余额不足 5 U':n<GOAL_MIN?'前向验证样本不足':lower<=need?'命中率下界未过保本线':''
 return {wins,n,lower,need,reason,stake:reason?0:Math.max(500,Math.floor(balance*.05))}
}
export function goalLedger(db,now){
 const query=(sql,...args)=>db.prepare(sql).bind(...args)
 const rows=async(sql,...args)=>(await query(sql,...args).all()).results
 async function totals(){
  const t=await query('SELECT sum(pnl) net,sum(case when settled is null then stake else 0 end) locked,count(pnl) trades,sum(pnl>0) wins,sum(pnl<0) losses FROM event_goal WHERE stake>0').first()
  const balance=INITIAL_CENTS+(t?.net||0)
  return {balance,locked:t?.locked||0,trades:t?.trades||0,wins:t?.wins||0,losses:t?.losses||0,target:GOAL_CENTS,initial:INITIAL_CENTS}
 }
 async function offer(order,cases,rate){
  if(now()>=order.start||!['UP','DOWN'].includes(order.direction)||!order.model)return
  const {pair,term,start,end}=order
  const vote=goalVote(cases,order)
  const validation=await rows(`SELECT (closing>entry)=(json_extract(decision,'$.direction')='UP') AS hit FROM event_goal
    WHERE pair=? AND term=? AND settled<=? AND closing<>entry ORDER BY start DESC LIMIT 120`,pair,term,order.created)
  const {balance,locked}=await totals()
  const gate=goalGate(validation,rate,balance)
  if(locked){gate.reason='共用本金已有未结算单';gate.stake=0}
  const decision={strategy:1,direction:vote.direction,ai:order.direction,model:order.model,reason:order.reason,weights:vote.weights,
   trained:vote.n,cutoff:order.cutoff,x:order.x,score:order.score,rate,gate,balance}
  const at=now()
  if(at>=start)return
  await query('INSERT OR IGNORE INTO event_goal(pair,term,start,expiry,recorded,stake,decision) VALUES(?,?,?,?,?,?,?)',
   pair,term,start,end,at,gate.stake,JSON.stringify(decision)).run()
 }
 async function settle(pair,priceAt){
  const pending=await rows('SELECT * FROM event_goal WHERE pair=? AND settled IS NULL AND start<=? ORDER BY start LIMIT 4',pair,now()-1500)
  for(const r of pending){
   if(!r.entry){
    r.entry=await priceAt(pair,r.start)
    await query('UPDATE event_goal SET entry=? WHERE id=? AND entry IS NULL',r.entry,r.id).run()
   }
   if(now()<r.expiry+1500)continue
   const close=await priceAt(pair,r.expiry),d=JSON.parse(r.decision)
   const result=Math.sign(close-r.entry)*sideValue(d.direction)
   const pnl=result===0?0:result>0?Math.round(r.stake*d.rate):-r.stake
   await query('UPDATE event_goal SET closing=?,settled=?,pnl=? WHERE id=? AND settled IS NULL',close,now(),pnl,r.id).run()
  }
 }
 async function status(){
  const t=await totals()
  const unpack=r=>({...r,decision:JSON.parse(r.decision)})
  const latest=await Promise.all(['BTCUSDT','ETHUSDT'].map(pair=>query('SELECT * FROM event_goal WHERE pair=? ORDER BY start DESC LIMIT 1',pair).first()))
  const orders=await rows('SELECT * FROM event_goal WHERE stake>0 ORDER BY id DESC LIMIT 10')
  return {...t,minimum:GOAL_MIN,latest:latest.filter(Boolean).map(unpack),orders:orders.map(unpack)}
 }
 return {offer,settle,status}
}
