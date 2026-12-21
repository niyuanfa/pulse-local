import {page} from './assemble.mjs'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import worker from '../worker/index.js'
import {authEnv,loginCookie} from './test-session.mjs'
const prelude=page.split('<script>')[1].split('for(let [a,b] of Object.entries({alerts:')[0]
const context={assert,console,document:{querySelector(){return {}},addEventListener(){}},ResizeObserver:class{}}
vm.runInNewContext(prelude+`
const cfg={...maDefaults}
const bars=Array.from({length:151},(_,i)=>({c:i+1,h:i+2,l:i+.5,t:i,end:i}))
const lines=maSeries(bars)
assert.equal(lines[118].width,Infinity)
assert.equal(lines[119].v[2],60.5)
assert.equal(lines[119].v[0],110.5)
assert.equal(lines[119].v[1],90.5)
assert.equal(lines[119].v[5],ema(bars,120)[119])
for(const d of [-1,1]){
 const row=(i,change=0,wick=.1)=>({end:i,t:i,o:100+d*change,c:100+d*change,h:100+d*change+wick,l:100+d*change-wick,
   v:[99.7,99.5,100,100.3,100.5,100],width:i<121?1:5,lo:99.5,hi:100.5,fastLo:99.7,fastHi:100.3})
 const base=Array.from({length:121},(_,i)=>row(i))
 const stream=[...base,row(121,1),row(122,2)]
 const ref=[{end:117,side:d},{end:900,side:-d}]
 const run=(after=[],params={},r=ref)=>maReplay(stream.concat(after),r,{...cfg,...params},.1)
 assert.equal(maReplay(stream.slice(0,-1),ref,cfg,.1).events.length,0)
 assert.equal(run([],{},[{end:122,side:-d}]).events.length,0)
 assert.equal(run([],{},[{end:123,side:d}]).events.length,0)
 assert.equal(run([],{higher:false},[]).events.length,1)
 assert.equal(run([],{width:.1}).events.length,0)
 const entry=run().active
 assert.equal(entry.d,d)
 assert.equal(entry.kind,'突破')
 assert(entry.stop*d<entry.entry*d&&entry.entry*d<entry.take*d)
 assert(Math.abs(entry.rr-3)<.001)
 assert.equal(run([],{target:'zone'}).active.fallback,true)
 assert.equal(run([],{target:'fib'}).active.fallback,true)
 const ret=run([row(123,1,.8),row(124,1,.8)],{entry:'pull'})
 assert.equal(ret.events.length,1)
 assert.equal(ret.active.kind,'回踩')
 const wrong=run([row(123,0),row(124,1,.8)],{entry:'pull'})
 assert.equal(wrong.events.length,0)
 const alt=run([row(123,1,.8)])
 assert.equal(alt.active.kind,'突破')
 assert.equal(last(alt.trades).alternative,true)
 const trend=[row(123,5),row(124,8),row(125,9)]
 const rolled=run(trend)
 assert.equal(rolled.active.state.units,1.5)
 assert.equal(rolled.events.length,3)
 assert.equal(rolled.active.state.level,2)
 assert.equal(run(trend,{frame:'1h'}).events.length,1)
 assert.equal(run(trend,{add:0}).events.length,1)
 assert.equal(run(trend.concat(row(126,11))).active,null)
 assert.equal(run([row(123,0)]).trades[0].exit.why,'依据失效')
 assert.equal(run([row(123,-2)]).trades[0].exit.why,'止损')
 const both=run([row(123,1,15)])
 assert.equal(both.events.length,2)
 assert.equal(both.trades[0].exit.why,'同根双触，按止损')
 const f=maRollModel(d,100,100-2*d,100+6*d,10,cfg,.01)
 assert.equal(f.steps.length,2)
 assert(f.steps.every(s=>s.pnl>=-1e-8))
 assert(d*(f.steps[1].stop-f.steps[0].stop)>0)
 assert.equal(maRollModel(d,100,100+2*d,100+6*d,10,cfg,.1),null)
 assert.equal(maRollModel(d,100,100-2*d,100+d,10,cfg,.1).steps.length,0)
 const settled=maSettlement(d,100,10,2,.05)
 assert.equal(settled[0].target,100+50*d)
 assert.equal(settled[1].capital,20)
 assert.equal(settled[1].entry,settled[0].target)
 const before=JSON.stringify(rolled.events.map(e=>[e.ts,e.px,e.label,e.stop]))
 const extended=run(trend.concat(row(126,11)))
 assert.equal(before,JSON.stringify(extended.events.slice(0,3).map(e=>[e.ts,e.px,e.label,e.stop])))
 const step=maFrames[mc.frame][1],t=Math.floor(Date.now()/step)*step
 Object.assign(dual,{key:maKey(),series:[{end:t-1}],model:rolled})
 Object.assign(data,{live:true,updated:Date.now()})
 toast=()=>{}
 logs=[]
 maNotify(rolled,0);assert.equal(logs.length,0)
 maNotify(rolled,123);assert.equal(logs.length,2)
 maNotify(rolled,123);assert.equal(logs.length,2)
 logs=[];opts.demo=true;maNotify(rolled,123);assert.equal(logs.length,0);opts.demo=false
 assert(!maPage().includes('NaN'))
}
assert.equal(maSettlement(-1,100,100,1,.05),null)
`,context)
for(const interval of ['1h','4h','1d','1w']){
 const cookie=await loginCookie(worker,authEnv,'https://site.test')
 const resp=await worker.fetch(new Request('https://site.test/api/fapi/v1/klines?symbol=BTCUSDT&interval='+interval+'&limit=499',{headers:{cookie}}),authEnv)
 assert.equal(resp.status,404)
}
console.log('Dual MA: 6 lines, both sides, timeframe filter, breakout and first retest, levels, exit order, add sizing, fees, event deduplication, history and REST passed')
