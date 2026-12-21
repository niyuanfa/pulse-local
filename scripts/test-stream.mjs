import {page} from './assemble.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const script = page.split('<script>')[1].split('</script>')[0]
const prelude = script.split('for(let [a,b] of Object.entries({alerts:')[0]
class FakeSocket {
  constructor(url){this.url=url}
  close(){this.closed=true}
  sendEvent(payload){this.onmessage({data:JSON.stringify(payload)})}
}
const timers=new Map()
let clock=0
const ctx={
  assert,console,WebSocket:FakeSocket,
  ResizeObserver:class{},document:{hidden:false,querySelector(){return {}},addEventListener(){}},
  setTimeout(fn,ms){timers.set(++clock,{fn,ms});return clock},
  clearTimeout(id){timers.delete(id)},timers
}
const tests=`
let syncRequests=0
refresh=()=>{syncRequests++;lastSync=Date.now()}
render=()=>{}
status=()=>{}
draw=()=>{}
toast=()=>{}
opts.auto=true;opts.demo=false
for(idx=0;idx<coins.length;idx++)for(tf of Object.keys(tfs)){
  let now=Date.now(),step=duration(),t=Math.floor(now/step)*step
  const payload=(start,when,c=101,v=12,final=false)=>({
    e:'kline',E:when,s:symbol(),k:{t:start,T:start+step-1,s:symbol(),i:tf,o:'100',h:'105',l:'95',c:String(c),q:String(v),Q:'8',x:final}
  })
  let p=payload(t,now)
  const bar=parseTick(p)
  assert.equal(bar.v,12);assert.equal(bar.b,8);assert.equal(bar.final,false)
  assert.equal(parseTick({...p,s:'BAD'}),null)
  assert.equal(parseTick({...p,k:{...p.k,i:'90s'}}),null)
  assert.equal(parseTick({...p,k:{...p.k,c:'NaN'}}),null)
  assert.equal(parseTick({...p,E:now-60000}),null)
  assert.equal(parseTick({...p,k:{...p.k,Q:'66'}}),null)
  const seed=start=>Array.from({length:240},(_,i)=>({
    t:start+(i-239)*step,end:start+(i-238)*step-1,o:100,h:103,l:97,c:100,v:10,b:6
  }))
  data=fake();compute();lastSync=now;connectStream()
  const first=socket
  assert.equal(socket.url,'wss://fstream.binance.com/market/stream?streams='+Object.keys(tfs).map(t=>symbol().toLowerCase()+'@kline_'+t).join('/'))
  const delayed=socket.onmessage
  first.sendEvent(p)
  assert(!streamActive)
  installHistory(seed(t),now)
  assert(streamActive)
  assert.equal(last(data.ks).c,101)
  assert.equal(data.quotes[idx].p,101)
  let count=closed.length,signal=last(signalSet)
  first.sendEvent(payload(t,now+1,103,14))
  assert.equal(last(data.ks).c,103)
  assert.equal(data.quotes[idx].p,103)
  assert.equal(last(ma7),last(ema(data.ks,7)))
  assert.equal(last(signalSet),signal)
  assert.equal(closed.length,count)
  first.sendEvent(payload(t,now,99,12))
  assert.equal(last(data.ks).c,103)
  installHistory(seed(t),now)
  assert.equal(last(data.ks).c,103)
  let boundary=t+step
  const finalBar=parseTick(payload(t,boundary,104,18,true),boundary)
  applyTick(finalBar)
  assert.equal(last(closed).c,104)
  assert.equal(closed.length,240)
  let logCount=logs.length
  applyTick(finalBar)
  assert.equal(logs.length,logCount)
  assert.equal(mergeBar(data.ks,bar),'old')
  const next=parseTick(payload(boundary,boundary+1,99),boundary+1)
  applyTick(next)
  assert.equal(data.ks.length,240)
  assert.equal(last(data.ks).t,boundary)
  assert.equal(last(closed).t,t)
  assert.equal(last(closed).c,104)
  lastSync=0
  let expected=syncRequests+1
  const future=boundary+step*3
  latestTick=parseTick(payload(future,future+10,102),future+10)
  applyTick(latestTick)
  assert.equal(syncRequests,expected)
  assert(waitingGap)
  assert.equal(last(data.ks).t,boundary)
  installHistory(seed(future),future+5)
  assert(!waitingGap)
  assert.equal(last(data.ks).c,102)
  assert.equal(last(closed).t,future-step)
  assert.equal(last(data.ks).t,future)
  assert(!installHistory(seed(t),now))
  assert.equal(last(data.ks).t,future)
  lastSync=Date.now()
  first.onclose()
  assert(!streamActive&&first.closed)
  assert(timers.get(reconnectTimer).ms>=1000)
  timers.get(reconnectTimer).fn()
  assert(socket&&socket!==first)
  delayed({data:JSON.stringify(p)})
  assert.equal(latestTick,null)
  assert.equal(timers.get(watchdog).ms,12000)
  timers.get(watchdog).fn()
  assert.equal(socket,null)
  stopStream()
  assert.equal(timers.size,0)
}
opts.auto=false;connectStream();assert.equal(socket,null)
opts.auto=true;opts.demo=true;connectStream();assert.equal(socket,null)
opts.demo=false;document.hidden=true;connectStream();assert.equal(socket,null)
`
vm.runInNewContext(prelude+tests,ctx)
console.log('60 stream subscriptions, initial race, updates, close, rollover, gaps, stale messages, timeout and reconnect passed')
