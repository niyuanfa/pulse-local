import vm from 'node:vm'
import assert from 'node:assert/strict'
import {page} from './assemble.mjs'
const src=page.split('<script>')[1].split('for(let [a,b] of Object.entries({alerts:')[0]
const sockets=[],raf=[],timers=new Map()
let next=0
const controls=['1m','5m','15m','1h','4h','1d'].map(chart=>({dataset:{chart},classList:{toggle(){}},setAttribute(name,value){this.pressed=value}}))
const ctx={navigator:{onLine:true},assert,console,Date,controls,sockets,raf,timers,
 document:{hidden:false,querySelectorAll(){return controls},querySelector(){return {}},addEventListener(){}},
 ResizeObserver:class{},WebSocket:class{constructor(url){this.url=url;sockets.push(this)}close(){this.closed=true}},
 requestAnimationFrame(f){raf.push(f);return raf.length},
 setTimeout(f){timers.set(++next,f);return next},clearTimeout(id){timers.delete(id)}}
await vm.runInNewContext(src+`
;(async()=>{
 const now=Date.now(),seeds={}
 for(const frame of Object.keys(tfs)){
  const step=tfs[frame]*60000,t=Math.floor(now/step)*step
  seeds[frame]=Array.from({length:240},(_,i)=>({t:t+(i-239)*step,end:t+(i-238)*step-1,o:100,h:110,l:95,c:100,v:10,b:6}))
  if(frame!==tf)keepFrame(frameKey(frame),seeds[frame],now)
 }
 data={live:true,updated:now,ks:seeds[tf],quotes:[]};compute()
 let draws=0,renders=0
 status=()=>{};draw=()=>draws++;render=()=>renders++
 const strategy=data.ks,model=signalSet
 connectQuotes();connectStream()
 const stream=socket,feed=quoteFeed.socket
 assert.equal(sockets.length,2)
 for(const p of pairs)assert(feed.url.includes(p.toLowerCase()+'@ticker'))
 for(const frame of Object.keys(tfs)){
  chooseChart(frame)
  assert.equal(plotFrame(),frame)
  assert.equal(chartState().ks,seeds[frame])
  assert.equal(controls.find(b=>b.pressed==='true').dataset.chart,frame)
  assert.equal(last(chartState().ks).end-last(chartState().ks).t+1,plotStep())
  assert.equal(socket,stream);assert.equal(quoteFeed.socket,feed);assert.equal(data.ks,strategy)
  assert.equal(signalSet,model);assert(!loading||data.live)
 }
 assert.equal(draws,6);assert.equal(renders,0)
 const send=(i,c,t=now)=>feed.onmessage({data:JSON.stringify({stream:pairs[i].toLowerCase()+'@ticker',data:{e:'24hrTicker',s:pairs[i],c,P:2.1,h:500,l:1,q:100,E:t,C:t}})})
 for(let i=0;i<10;i++)send(i,50+i)
 assert.equal(raf.length,1)
 for(let i=0;i<10;i++)assert.equal(data.quotes[i].p,50+i)
 send(7,42,now-10);send(8,-1);send(9,80,now-90000)
 assert.equal(data.quotes[7].p,57);assert.equal(data.quotes[8].p,58);assert.equal(data.quotes[9].p,59)
 assert(!quotePacket({s:'UNKNOWN'},'unknown@ticker'))
 const daily=last(seeds['1d'])
 stream.onmessage({data:JSON.stringify({stream:'btcusdt@kline_1d',data:{e:'kline',s:'BTCUSDT',E:now,k:{s:'BTCUSDT',i:'1d',o:100,h:106,l:95,c:105,q:99,Q:80,x:false,t:daily.t,T:daily.end}}})})
 assert.equal(last(chartState().ks).c,105);assert.equal(last(data.ks).c,100)
 let resolve;market=()=>new Promise(done=>{resolve=done})
 frameCache.delete(frameKey('1m'));chooseChart('1m');chooseChart('4h')
 resolve(seeds['1m'].map(b=>[b.t,b.o,b.h,b.l,b.c,1,b.end,b.v,0,0,b.b]))
 await Promise.resolve();await Promise.resolve();await Promise.resolve()
 assert.equal(plotFrame(),'4h');assert.equal(renders,0)
 stopStream();assert(!feed.closed);send(9,70,now+1);assert.equal(data.quotes[9].p,70)
 const delayed=feed.onmessage;feed.onclose();assert(feed.closed)
 timers.get(quoteFeed.retry)();assert(quoteFeed.socket!==feed&&quoteFeed.socket)
 delayed({data:'bad'});stopQuotes();assert(!quoteFeed.socket)
 opts.demo=true;connectQuotes();assert(!quoteFeed.socket);opts.demo=false
 const requests=new Map(),views=[]
 fetchFrame=(frame,force,pair)=>new Promise(done=>requests.set(pair,done))
 strip=()=>{};toast=()=>{};render=()=>views.push([idx,tf,data.live])
 warmFrames=loadDual=connectStream=connectQuotes=()=>{}
 const seed={ks:seeds['4h'],at:now}
 const slow=switchOverviewCoin(1),fast=switchOverviewCoin(3)
 assert.equal(idx,0);assert.equal(data.ks,strategy);assert.equal(views.length,0)
 assert.equal(requests.size,2)
 requests.get(pairs[3])(seed);await fast
 requests.get(pairs[1])(seed);await slow
 assert.equal(idx,3);assert.equal(tf,'4h');assert(data.live)
 assert.deepEqual(views,[[3,'4h',true]])
 const failure=switchOverviewCoin(2)
 requests.get(pairs[2])();await failure
 assert.equal(idx,3);assert.equal(pendingCoin,null);assert.equal(views.length,1)

})()
`,ctx)
console.log('10 concurrent tickers, 6 chart-only switches, independent series, out-of-order data and reconnect passed')
