import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {goalSchema,goalLedger,goalVote,goalGate} from './goal.mjs'

const db=new DatabaseSync(':memory:')
assert.equal(goalSchema,readFileSync('drizzle/0005_goal.sql','utf8').trim())
db.exec(goalSchema)
const store={prepare(sql){
 const st=db.prepare(sql)
 return {bind:(...a)=>({run:()=>st.run(...a),first:()=>st.get(...a),all:()=>({results:st.all(...a)})})}
}}
let t=1800000000000
const goal=goalLedger(store,()=>t)
const order=(pair='BTCUSDT')=>({pair,created:t,cutoff:t-10000,start:t+60000,end:t+660000,term:10,model:'test',score:.75,x:[1,.1,.2,.3,.2,.3,0,0,0],direction:'UP',reason:'test'})
const history=Array.from({length:60},(_,i)=>{
 const start=t-(60-i)*720000
 return {...order(),created:start-10000,start,end:start+600000,entry:100,close:99}
})
assert.equal(goalVote(history,order()).direction,'DOWN')
assert.deepEqual(goalVote([...history,{...order(),entry:1,close:2}],order()),goalVote(history,order()))
assert.equal(goalGate(Array.from({length:30},(_,i)=>({hit:i<18})),.8,10000).stake,0)
assert.equal(goalGate(Array(120).fill({hit:1}),.8,1e7).stake,0)
assert.equal(goalGate(Array(120).fill({hit:1}),.8,499).stake,0)
assert.equal(goalGate(Array(120).fill({hit:1}),.8,20000).stake,1000)
const repeat=async (exit,pair='BTCUSDT')=>{
 const r=order(pair)
 await goal.offer(r,[],.8)
 await goal.offer(r,[],.8)
 t=r.end+3000
 const get=async(p,ts)=>{assert.equal(pair,p);assert([r.start,r.end].includes(ts));return ts===r.start?100:exit}
 await goal.settle(pair,get)
 await goal.settle(pair,get)
}
for(let i=0;i<30;i++)await repeat(102)
let s=await goal.status()
assert.equal(s.balance,10000)
assert.equal(s.trades,0)
assert.equal(s.latest[0].decision.gate.n,29)
assert.equal(db.prepare('select count(*) n from event_goal').get().n,30)
const r=order()
await goal.offer(r,[],.8)
s=await goal.status()
assert.equal(s.locked,500)
assert.equal(s.balance,10000)
await goal.offer(order('ETHUSDT'),[],.8)
assert.equal((await goal.status()).locked,500)
t=r.end+3000
await assert.rejects(()=>goal.settle(r.pair,async()=>{throw Error('no data')}))
assert.equal((await goal.status()).locked,500)
await goal.offer(r,[],.8)
await goal.settle(r.pair,async(p,ts)=>ts===r.start?100:101)
assert.equal((await goal.status()).balance,10400)
await repeat(98)
assert.equal((await goal.status()).balance,9880)
await repeat(100)
s=await goalLedger(store,()=>t).status()
assert.equal(s.balance,9880)
assert.equal(s.trades,3)
assert.equal(s.wins,1)
assert.equal(s.losses,1)
assert.equal(s.locked,0)
db.close()
console.log('目标账本通过：未来数据隔离、只训练、去重、共用本金、补价、复利、胜负持平、重启与达标停单')
