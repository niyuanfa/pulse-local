import {page} from './assemble.mjs'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import worker from '../worker/index.js'
import {authEnv,loginCookie} from './test-session.mjs'
const prelude=page.split('<script>')[1].split('for(let [a,b] of Object.entries({alerts:')[0]
const ctx={assert,console,document:{querySelector(){return {}},addEventListener(){}},navigator:{onLine:true},ResizeObserver:class{}}
vm.runInNewContext(prelude+`
const now=Math.floor(Date.now()/minute)*minute+30000
const bars=Array.from({length:999},(_,i)=>{
 let t=now-30000-(999-i)*minute,c=50000+Math.sin(i*.12)*60+Math.cos(i*.23)*8
 return {t,end:t+minute-1,o:c,h:c+15,l:c-15,c,v:1000,b:570}
})
const stats=(x,y)=>[{ts:now-16*minute,x},{ts:now-minute,x:y}]
const pos=stats(60,60.5),oi=stats(1000,1002),spot=last(bars).c
const good={ts:now-2000,source:'PANews',url:'https://www.panewslab.com/zh/news/test',title:'BTC 机构增持 净流入'}
const bad={...good,title:'比特币机构减持 净流出'}
const custom={title:'BTC 下跌',ts:now,source:'我的消息',forBTC:true}
const args={now,quoteTime:now-500,bars,spot,pos,oi,items:[good]}
const f=btcForecast(args)
assert(f)
assert.equal(f.expires-f.now,horizon)
assert.equal(f.knn.indices.length,20)
for(const i of f.knn.indices){
 assert(i+15<bars.length)
 for(const j of f.knn.indices)if(i!==j)assert(Math.abs(j-i)>=15)
}
assert(f.priceTarget>=f.band[0]&&f.priceTarget<=f.band[1])
assert(f.netBuy===700&&f.whales>0&&f.sentiment>0&&f.flows>0)
assert(btcForecast({...args,items:[bad]}).priceTarget<f.priceTarget)
assert(btcForecast({...args,pos:stats(61,60)}).priceTarget<f.priceTarget)
assert(btcForecast({...args,oi:stats(1000,995)}).priceTarget<f.priceTarget)
assert(btcForecast({...args,bars:bars.map(b=>({...b,b:410}))}).priceTarget<f.priceTarget)
assert(btcForecast({...args,spot:spot+1}).priceTarget!==f.priceTarget)
const missing=btcForecast({...args,pos:[],oi:[],items:sampleNews})
assert.equal(missing.whales,0);assert.equal(missing.sentiment,0);assert(!missing.position);assert.equal(missing.risk,'高')
const newsExamples=[good,good,custom,{...good,title:'ETH 增持'},{...bad,demo:true},{...bad,ts:now+2},{...bad,ts:now-121*minute},{...custom,forBTC:false,title:'BTC 减持'}]
assert.equal(btcNews(now,newsExamples).items.length,2)
assert.equal(btcHistoryPair(stats(55,60),now+11*minute),null)
assert.equal(btcForecast({...args,quoteTime:now-30000}),null)
assert.equal(btcForecast({...args,bars:bars.slice(0,-1)}),null)
assert.equal(btcForecast({...args,bars:bars.filter((_,i)=>i!==42)}),null)
assert.equal(btcForecast({...args,bars:bars.slice(-300)}),null)
assert.equal(btcForecast({...args,bars:bars.map(b=>({...b,v:0,b:0}))}),null)
const flat=bars.map(b=>({...b,c:50000,o:50000,h:50010,l:49990,b:500}))
const wait=btcForecast({...args,spot:50000,bars:flat,items:[],pos:[]})
assert.equal(wait.side,0);assert.equal(wait.plans.length,2)
for(const p of wait.plans){
 assert((p.entry-wait.spot)*p.side>0)
 assert((p.entry-p.stop)*p.side>0)
 assert((p.take-p.entry)*p.side>0)
 assert(Math.abs((p.take-p.entry)/(p.entry-p.stop)-1.5)<.01)
}
const sell=btcForecast({...args,spot:50000,bars:flat.map(b=>({...b,b:310})),items:[bad],pos:stats(61,60)})
assert.equal(sell.side,-1)
assert.equal(btcForecast({...args,spot:50000,bars:flat.map(b=>({...b,b:720}))}).side,1)
const actualNow=Date.now
Date.now=()=>now
data={live:true,ks:bars,updated:now}
Object.assign(btc,{bars,pos,oi})
opts.demo=false
recalcBTC(true)
btc.locked=true
let captured=btc.snapshot
data.ks=[...bars.slice(0,-1),{...last(bars),c:spot+60}]
recalcBTC(true)
assert.equal(btc.snapshot,captured)
assert(!btcMarkup().includes('NaN'))
assert(btcMarkup().includes('已锁定'))
Date.now=()=>now+horizon
recalcBTC()
assert(!btc.locked&&!btc.snapshot)
assert(!btcMarkup().includes('入场价'))
Date.now=()=>now
for(idx=0;idx<coins.length;idx++){
 const scale=[50000,1600,60,440,.75,.125,.35,10,20,1.3][idx]/50000
 const series=bars.map(k=>({...k,o:k.o*scale,c:k.c*scale,h:k.h*scale,l:k.l*scale}))
 data={live:true,ks:series,updated:now}
 Object.assign(forecasts[idx],{bars:series,pos,oi})
 const html=btcCard()
 assert(html.includes(coins[idx]+'/USDT')&&html.includes('分析依据')&&!html.includes('btcExplain'))
 assert(!html.includes('NaN')&&!html.includes('undefined'))
 if(idx)assert(!html.includes('BTC 消息'))
 for(const p of btc.snapshot.plans){
  assert(p.side*(p.take-p.entry)>0&&p.side*(p.entry-p.stop)>0)
  assert.equal(p.stop,maRound(p.stop))
 }
}
idx=0
assert.equal(btcStats([{symbol:'ETHUSDT',timestamp:now,longAccount:.5}],'longAccount','BTCUSDT').length,0)
const brief=paperBrief({pos:null,signals:[{ts:now,kind:'突破',d:1,ok:false,safe:true,vote:{hits:6,n:15},entry:50000,take:51000,stop:49500}]},false)
assert(brief.includes('支持票不足')&&brief.includes('6 / 15')&&brief.includes('空仓'))
assert(paperBrief({pos:{avg:50000,take:51000,stop:49500,d:1,qty:.1},signals:[]},true).includes('持仓均价'))
Date.now=actualNow
opts.demo=true
assert(forecastBlocked(now))
assert(!btcCard().includes('入场价'))
`,ctx)
const cookie=await loginCookie(worker,authEnv)
const route=async s=>worker.fetch(new Request('https://local.test/api/fapi/v1/klines?symbol='+s+'&interval=1m&limit=1000',{headers:{cookie}}),authEnv)
assert.equal((await route('BTCUSDT')).status,404)
assert.equal((await route('ETHUSDT')).status,404)
console.log('BTC horizon, sample separation, factors, freshness, scenarios, locks, expiry and API tests passed')
