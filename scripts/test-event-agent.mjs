import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {decode,eventAgent} from './event-agent.mjs'

const db=new DatabaseSync(':memory:')
const minute=60000,origin=1800000000000
let t=origin+1234,bad=false,exit=102,requests=[]
const entries=new Set()
const market=async(pair,start)=>{
 if(start){
  if(bad)return [{t:start+minute,o:999}]
  return [{t:start,o:entries.has(start)?100:exit}]
 }
 const boundary=Math.floor(t/minute)*minute
 return Array.from({length:62},(_,i)=>({t:boundary-(61-i)*minute,c:i===61?1e9:100+i}))
}
const answer={direction:'UP',reason:'测试方向',model:'test'}
const ask=async input=>{requests.push(input);return answer}
const make=(overrides={})=>eventAgent(db,{market,ask,now:()=>t,...overrides})
let agent=make()
const enable={enabled:true,pair:'BTCUSDT',term:10}
assert.throws(()=>agent.control({...enable,term:2}))
assert.throws(()=>agent.control({...enable,pair:'ABCUSDT'}))
assert.throws(()=>decode('{"direction":"WAIT"}'))
assert.throws(()=>decode('无法回答'))
assert.equal(decode('{"direction":"DOWN","reason":"回落"}').direction,'DOWN')
await agent.tick()
assert(!requests.length)
agent.control(enable)
await Promise.all([agent.tick(),agent.tick(),agent.tick()])
assert.equal(requests.length,1)
assert.equal(requests[0].minuteCloses.at(-1),160)
assert.equal(requests[0].onlineUpScore,.5)
const first=agent.status().active
assert.equal(first.start,origin+minute)
assert.equal(first.end,first.start+10*minute)
entries.add(first.start)
t=first.start+2000
bad=true
await agent.tick()
assert(agent.status().error&&!agent.status().active.entry)
bad=false;t+=6000
await agent.tick()
assert(!agent.status().error)
assert.equal(agent.status().active.entry,100)
agent.control({enabled:false})
assert.throws(()=>agent.control({...enable,pair:'ETHUSDT'}))
t=first.end-1
await agent.tick()
assert(agent.status().active)
agent=make()
t+=9000
await agent.tick()
assert.deepEqual(agent.status().counts,{win:1})
assert.equal(agent.status().history[0].close,102)
await agent.tick()
assert.equal(requests.length,1)
agent.control(enable)
await agent.tick()
assert.equal(requests[1].history[0].result,'win')
assert(requests[1].onlineUpScore>.5)
for(const [price,result] of [[99,'loss'],[100,'flat']]){
 const o=agent.status().active
 entries.add(o.start)
 exit=price;t=o.end+5000
 await agent.tick()
 assert.equal(agent.status().history[0].result,result)
 await agent.tick()
}
assert.deepEqual(agent.status().counts,{win:1,loss:1,flat:1})
assert.equal(requests[2].onlineUpScore,requests[3].onlineUpScore)
const pending=agent.status().active
entries.add(pending.start)
t=pending.end+60000
await agent.tick()
agent.control({enabled:false})
agent.control({...enable,pair:'ETHUSDT',term:30})
agent=make({ask:async input=>{
 assert.equal(input.onlineUpScore,.5)
 assert.equal(input.history.length,0)
 throw Error('模型不可用')
}})
await agent.tick()
assert(!agent.status().active)
assert.equal(agent.status().error,'模型不可用')
let resolve
agent=make({ask:()=>new Promise(r=>resolve=r)})
const work=agent.tick()
await Promise.resolve()
agent.control({enabled:false})
resolve(answer)
await work
assert(!agent.status().active)
db.close()
console.log('事件模拟：单笔互斥、定时补价、重启恢复、胜负持平、学习隔离、暂停及模型失败通过')
