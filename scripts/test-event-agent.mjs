import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {decode,eventAgent,messageText,stakeFor} from './event-agent.mjs'

function wrap(db){
  return {
    prepare(sql){
      const statement=db.prepare(sql)
      const bound=args=>({
        first:async()=>statement.get(...args)??null,
        all:async()=>({results:statement.all(...args)}),
        run:async()=>({meta:statement.run(...args)})
      })
      return {bind(...args){return bound(args)},...bound([])}
    },
    exec:async sql=>{db.exec(sql)}
  }
}

const db=new DatabaseSync(':memory:')
const store=wrap(db)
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
const make=(overrides={})=>eventAgent(store,{market,ask,now:()=>t,...overrides})
let agent=make()
const enable={enabled:true,pair:'BTCUSDT',term:10}
await assert.rejects(()=>agent.control({...enable,term:2}))
await assert.rejects(()=>agent.control({...enable,pair:'ABCUSDT'}))
assert.throws(()=>decode('{"direction":"WAIT"}'))
assert.throws(()=>decode('无法回答'))
assert.equal(decode('{"direction":"DOWN","reason":"回落"}').direction,'DOWN')
assert.equal(messageText({content:[{type:'thinking',thinking:'x'},{type:'text',text:'{"direction":"UP","reason":"ok"}'}]}),'{"direction":"UP","reason":"ok"}')
assert.equal(stakeFor(100,.8,0,0),5)
assert.equal(stakeFor(100,.8,4,5),5)
assert.equal(stakeFor(4,.8,8,0),0)
assert(stakeFor(100,.8,8,0)>5)
assert.equal((await agent.status()).enabled,true)
await agent.control({enabled:false,pair:'ETHUSDT'})
await Promise.all([agent.tick(),agent.tick(),agent.tick()])
assert.equal(requests.length,1)
assert.equal(requests[0].minuteCloses.at(-1),160)
assert.equal(requests[0].onlineUpScore,.5)
assert(requests[0].candles.length>=16)
const first=(await agent.status()).active
assert.equal(first.start,origin+minute)
assert.equal(first.end,first.start+10*minute)
assert.equal((await agent.status()).train.active?.direction,'UP')
entries.add(first.start)
t=first.start+2000
bad=true
await agent.tick()
assert((await agent.status()).error&&!(await agent.status()).active.entry)
bad=false;t+=6000
await agent.tick()
assert(!(await agent.status()).error)
assert.equal((await agent.status()).active.entry,100)
await agent.control({enabled:false,pair:'BTCUSDT'})
await agent.control({enabled:true,pair:'ETHUSDT',term:10})
assert.equal((await agent.status('ETHUSDT')).enabled,true)
assert.equal((await agent.status('BTCUSDT')).active?.direction,'UP')
await agent.control({enabled:false,pair:'ETHUSDT'})
t=first.end-1
await agent.tick()
assert((await agent.status()).active)
agent=make()
t+=9000
await agent.tick()
assert.deepEqual((await agent.status()).counts,{win:1})
assert.equal((await agent.status()).history[0].close,102)
assert.equal((await agent.status()).history[0].stake,5)
assert.equal((await agent.status()).history[0].pnl,4)
assert((await agent.status()).history[0].review?.text)
assert.equal((await agent.status()).cash,104)
assert.equal((await agent.status()).pnl,4)
assert.equal((await agent.status()).ev,.8)
assert.equal((await agent.status()).stake,5)
assert.equal((await agent.status('ETHUSDT')).cash,100)
assert.equal((await agent.status()).train.n,1)
await agent.tick()
assert.equal(requests.length,1)
await agent.control(enable)
await agent.tick()
assert.equal(requests[1].history[0].result,'win')
assert(requests[1].onlineUpScore>.5)
for(const [price,result] of [[99,'loss'],[100,'flat']]){
 const o=(await agent.status()).active
 entries.add(o.start)
 exit=price;t=o.end+5000
 await agent.tick()
 assert.equal((await agent.status()).history[0].result,result)
 await agent.tick()
}
assert.deepEqual((await agent.status()).counts,{win:1,loss:1,flat:1})
assert.equal(requests[2].onlineUpScore,requests[3].onlineUpScore)
const pending=(await agent.status()).active
entries.add(pending.start)
t=pending.end+60000
await agent.tick()
assert.equal((await agent.status()).counts.flat,2)
assert.equal((await agent.status()).cash,94)
assert.equal((await agent.status()).equity,99)
await agent.control({enabled:false,pair:'BTCUSDT'})
await agent.control({...enable,pair:'ETHUSDT',term:30})
agent=make({ask:async input=>{
 assert.equal(input.onlineUpScore,.5)
 assert.equal(input.history.length,0)
 throw Error('模型不可用')
}})
await agent.tick()
assert(!(await agent.status('ETHUSDT')).active)
assert.equal((await agent.status('ETHUSDT')).error,'模型不可用')
assert.equal((await agent.status('BTCUSDT')).cash,94)
assert.equal((await agent.status('BTCUSDT')).equity,99)
assert.equal((await agent.status('ETHUSDT')).cash,100)
t+=120000
let resolve
agent=make({ask:()=>new Promise(r=>resolve=r)})
const work=agent.tick()
const started=Date.now()
while(typeof resolve!=='function'){
 if(Date.now()-started>1000)throw Error('模型调用未开始')
 await Promise.resolve()
}
await agent.control({enabled:false,pair:'ETHUSDT'})
resolve(answer)
await work
assert(!(await agent.status('ETHUSDT')).active)
await agent.control({reset:true,pair:'BTCUSDT'})
assert.equal((await agent.status('BTCUSDT')).cash,100)
assert.equal((await agent.status('BTCUSDT')).history.length,0)
assert.equal((await agent.status('BTCUSDT')).enabled,true)
assert((await agent.status('BTCUSDT')).journal.some(j=>j.kind==='reset'))
db.prepare('INSERT OR REPLACE INTO event_agent VALUES(1,?)').run(JSON.stringify({ledger:3,books:{BTCUSDT:{enabled:true,term:10,cash:100,weights:{},session:1,version:0},ETHUSDT:{enabled:false,term:10,cash:100,weights:{},session:1,version:0}}}))
agent=make()
await agent.tick()
assert.equal((await agent.status()).active?.direction,'UP')
db.close()
console.log('事件模拟：自动训练、单笔互斥、定时补价、重启恢复、胜负持平、学习隔离、暂停及模型失败通过')
