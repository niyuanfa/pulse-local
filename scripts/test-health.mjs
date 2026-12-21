import assert from 'node:assert/strict'
import vm from 'node:vm'
import {page} from './assemble.mjs'
const src=page.split('<script>')[1].split('for(let [a,b] of Object.entries({alerts:')[0]
const nodes=new Map()
const ctx={assert,console,Date,AbortController,setTimeout,clearTimeout,
 ResizeObserver:class{disconnect(){}},WebSocket:class{close(){}},
 localStorage:{getItem(k){return k==='pulse2opts'?'{"demo":true}':null}},
 document:{hidden:false,addEventListener(){},querySelector(s){
  if(!nodes.has(s))nodes.set(s,{textContent:'',innerHTML:''})
  return nodes.get(s)
 }},
 fetch:async url=>{if(url.startsWith('https:'))throw new TypeError('fetch failed');return {ok:false,status:403}}
}
await vm.runInNewContext(src+`
;(async()=>{
 assert.equal(opts.demo,false)
 assert.equal(data.ks.length,0)
 connectStream();connectQuotes()
 await refresh()
 assert(!data.live&&!loading&&!signalSet.length)
 assert.equal(entries().length,0)
 assert(!$('#main').innerHTML.includes('模拟'))
 assert($('#main').innerHTML.includes('连接诊断'))
 assert.equal(health.direct,'网络请求失败')
 assert(!connectionReport().includes('站点接口'))
 fetch=async url=>{assert(url.startsWith('https://fapi.binance.com/'));return {ok:false,status:403}}
 await refresh()
 assert.equal(health.direct,'HTTP 403')
 assert(connectionReport().includes('HTTP 403'))
 const now=Date.now(),step=duration(),t=Math.floor(now/step)*step
 const send=()=>socket.onmessage({data:JSON.stringify({e:'kline',s:symbol(),E:now,k:{s:symbol(),i:tf,x:false,t,T:t+step-1,o:'100',h:'104',l:'97',c:'102',q:'12',Q:'6'}})})
 send()
 assert.equal($('#partialPrice').textContent,'102.00')
 assert($('#partialBar').textContent.includes('高 104.00'))
 assert($('#partialNote').textContent.includes('HTTP 403'))
 assert.equal(data.ks.length,0)
 assert(!signalSet.length&&!streamActive&&connectionReport().includes('已接收'))
 socket.onclose({type:'close',code:1006})
 assert(connectionReport().includes('1006'))
 assert.equal($('#partialPrice').textContent,'—')
 connectStream();send()
 const rows=Array.from({length:240},(_,i)=>[t+(i-239)*step,100,105,97,100,0,t+(i-238)*step-1,10,0,0,6])
 fetch=async()=>({ok:true,json:async()=>rows})
 lastStats=now;loadDual=fetchBTC=warmFrames=refreshPanels=()=>{}
 await refresh()
 assert(data.live&&streamActive&&!failed)
 assert.equal(last(data.ks).c,102)
 assert.equal(health.direct,'正常')
 assert(!connectionReport().includes('403'))
 stopStream();stopQuotes()
})()
`,ctx)
console.log('HTTP 403, WS-only live candle, no demo/signals, WS 1006 and automatic history recovery passed')
