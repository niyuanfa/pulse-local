import {DatabaseSync} from 'node:sqlite'
import assert from 'node:assert/strict'
import {radarFacts,radarPool,radarOutcome,radarDecode,radarStatus,tickRadar} from './radar.mjs'
import {radarMarket} from '../relay/market.js'
import worker from '../worker/index.js'
import {authEnv} from './test-session.mjs'

const step=300000
let now=1800000000000
const quote=symbol=>({symbol,price:101,high:103,volume:2e7,day:2,at:now,fee:.01})
const tape=()=>[quote('BTCUSDT'),quote('ALTUSDT'),{...quote('SMALLUSDT'),volume:1}]
const bars=(rise=true)=>Array.from({length:64},(_,i)=>{
 const t=now-(64-i)*step,move=rise&&i===63
 return [t,100,move?101.1:100.2,99.9,move?101:100,0,t+step-1,move?2200:1000,0,0,move?1500:580]
})
function data(){
 return {bars:bars(),oi:Array.from({length:4},(_,i)=>({symbol:'ALTUSDT',timestamp:now-(3-i)*step,sumOpenInterest:100+i}))}
}
const item=()=>radarFacts(quote('ALTUSDT'),data(),bars(false),now)
assert.equal(item().passed,7)
assert.equal(radarPool(tape(),null,now).chosen.length,1)
assert.throws(()=>radarPool(tape(),null,now+2*step))
assert.throws(()=>radarDecode('{"verdict":"WATCH"}'))
await assert.rejects(()=>radarMarket('BTCUSDT,../../'),/币种/)
assert.equal(radarFacts(quote('ALTUSDT'),{...data(),oi:[]},bars(false),now).passed,6)
assert.equal(radarFacts(quote('ALTUSDT'),data(),bars(false),now+step),null)
const wick=data()
wick.bars.at(-1)[2]=107
assert(radarFacts(quote('ALTUSDT'),wick,bars(false),now).missing.some(x=>x.includes('承接')))
const flop=data()
flop.oi.at(-1).sumOpenInterest=95
assert(radarFacts(quote('ALTUSDT'),flop,bars(false),now).missing.some(x=>x.includes('回补')))
const db=new DatabaseSync(':memory:')
db.exec("CREATE TABLE event_agent(id INTEGER PRIMARY KEY,state TEXT);INSERT INTO event_agent VALUES(1,'{}')")
const env={DB:{exec:s=>db.exec(s),prepare(s){
 const st=db.prepare(s)
 const bound=a=>({first:()=>st.get(...a),all:()=>({results:st.all(...a)}),run:()=>({meta:st.run(...a)})})
 return {...bound([]),bind:(...a)=>bound(a)}
}}}
assert.equal((await worker.fetch(new Request('https://local.test/api/radar'),authEnv)).status,401)
let requests=0
const scan=()=>tickRadar(env,{now:()=>now,market:async(e,s)=>s?{ALTUSDT:data(),BTCUSDT:{bars:bars(false)}}:tape(),review:async()=>{requests++;return {verdict:'WATCH',model:'test',evidence:'test',counter:'test'}}})
await scan();await scan()
assert.equal(requests,1)
const original=(await radarStatus(env.DB)).alerts[0]
assert.equal(original.symbol,'ALTUSDT')
assert.equal(radarOutcome(original,bars(),now),null)
now+=step
await scan()
assert.equal(requests,1)
now+=6*step
await scan()
const complete=await radarStatus(env.DB)
assert.equal(complete.alerts.length,1)
assert.equal(complete.alerts[0].outcome.change,1)
db.close()
console.log('启动雷达：授权、行情时效、放量、长上影、持仓下降、冷却去重和 30 分钟跟踪通过')
