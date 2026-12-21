import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {collectCases,decode,eventAgent,experienceOf,messageText,regimeOf,stakeFor} from './event-agent.mjs'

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
assert.equal(regimeOf([1,-0.4,-0.3,-0.2,0,0,0,0,0]),'trend')
assert.equal(regimeOf([1,0.2,-0.3,-0.2,0,0,0,0,0]),'reversal')
assert.equal(regimeOf([1,0.01,0.02,0,0,0,0,0,0]),'chop')
assert.equal(collectCases([{start:1,x:[1,0,0,0,0,0,0,0,0],entry:1,close:2,stake:0},{start:1,x:[1,0,0,0,0,0,0,0,0],entry:1,close:2,stake:5}]).length,1)
assert.equal(experienceOf([{start:1,x:[1,-0.4,-0.3,-0.2,0,0,0.1,0,0],entry:100,close:99,result:'win',direction:'DOWN'}],[1,-0.4,-0.3,-0.2,0,0,0.1,0,0],10).similar.down,1)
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
assert.equal((await agent.status()).goal.latest[0].start,first.start)
assert.equal((await agent.status()).goal.latest[0].stake,0)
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
assert.equal((await agent.status()).goal.balance,10000)
assert.equal((await agent.status()).goal.latest[0].closing,102)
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
agent=make()
await agent.tick()
assert(requests.at(-1).onlineUpScore!==.5)
assert(requests.at(-1).experience?.n>=1)
const kept=requests.length
t+=2000
await agent.tick()
assert.equal(requests.length,kept)
db.prepare('INSERT OR REPLACE INTO event_agent VALUES(1,?)').run(JSON.stringify({ledger:3,books:{BTCUSDT:{enabled:true,term:10,cash:100,weights:{},session:1,version:0},ETHUSDT:{enabled:false,term:10,cash:100,weights:{},session:1,version:0}}}))
agent=make()
await agent.tick()
assert.equal((await agent.status()).active?.direction,'UP')
let storm=0
agent=make({ask:async()=>{storm++;return answer},market:async(pair,start)=>{
 if(start)return [{t:start,o:100}]
 const boundary=Math.floor(t/minute)*minute
 return Array.from({length:62},(_,i)=>({t:boundary-(61-i)*minute,c:200-i,o:200-i,h:201-i,l:199-i}))
}})
await agent.control({reset:true,pair:'BTCUSDT'})
await agent.control({enabled:false,pair:'ETHUSDT'})
await agent.tick()
assert.equal(storm,1)
assert(!(await agent.status()).active)
assert((await agent.status()).train.active)
for(let i=0;i<5;i++){t+=2000;await agent.tick()}
assert.equal(storm,1)
let limited=0
agent=make({ask:async()=>{limited++;throw Error('RPM limit exceeded')}})
await agent.control({reset:true,pair:'BTCUSDT'})
t+=60000
await agent.tick()
assert.equal((await agent.status()).error,'RPM limit exceeded')
assert((await agent.status()).retry>=t+60000)
await agent.tick()
assert.equal(limited,1)
const isolated=new DatabaseSync(':memory:')
const isolatedStore=wrap(isolated),calls=[]
const spaced=()=>eventAgent(isolatedStore,{market,ask:async input=>{calls.push(input.pair);return answer},now:()=>t,spacing:60000})
await spaced().tick()
assert.deepEqual(calls,['BTCUSDT'])
assert.equal((await spaced().status('ETHUSDT')).error,'错峰等待模型调用')
t+=59000
await spaced().tick()
assert.equal(calls.length,1)
t+=2000
await spaced().tick()
assert.deepEqual(calls,['BTCUSDT','ETHUSDT'])
assert.equal((await spaced().status()).goal.latest.length,2)
isolated.close()
db.close()
console.log('事件模拟：自动训练、单笔互斥、定时补价、重启恢复、胜负持平、学习隔离、暂停及模型失败通过')
