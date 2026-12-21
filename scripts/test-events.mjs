import assert from 'node:assert/strict'
import vm from 'node:vm'
import fs from 'node:fs'
import worker from '../worker/index.js'
import {authEnv,loginCookie} from './test-session.mjs'
import {page} from './assemble.mjs'
const prelude=page.split('<script>')[1].split('for(let [a,b] of Object.entries({alerts:')[0]
const ctx={assert,console,document:{addEventListener(){},querySelector(){return {}}},ResizeObserver:class{}}
vm.runInNewContext(prelude+`
assert.equal(coins[0],'BTC');assert.equal(coins[1],'ETH');assert(coins.length>=10)
assert.deepEqual(normalizeWatch(['HOMEUSDT','strk','BTC']),['BTC','ETH','HOME','STRK'])
for(idx=0;idx<coins.length;idx++){
 data=fake();compute()
 assert(Number.isFinite(maTick()))
 assert(!perpPage().includes('NaN'));assert(!eventPage().includes('NaN'))
 assert(eventPage().includes('data-evchart="1h"')&&eventPage().includes('class="tip"'))
 for(const d of [1,-1]){
  const plan=sizePlan(100,100-d*2,100+d*5,d,5,10000,.5,.005,.01)
  assert(plan.safe&&plan.loss<=50.0001&&plan.win>plan.loss)
  assert.equal(plan.margin,100*plan.qty/5)
  assert.equal(sizePlan(100,100-d*2,100+d*5,d,50,10000,.5,.005,.01).safe,false)
 }
}
assert(interval95(95,100)[0]<.95)
assert.equal(eventEV({rate:1,n:10,bounds:interval95(10,10),flat:0},10,18,0).pass,false)
assert.equal(eventEV({rate:1,n:500,bounds:interval95(500,500),flat:0},10,18,0).pass,true)
assert.equal(eventEV({rate:1,n:500,bounds:interval95(500,500),flat:0},10,10.01,0).pass,false)
assert.equal(eventEV({rate:.5,n:100,bounds:interval95(50,100),flat:.1},10,18,0).net,0)
assert.equal(eventEV({n:1},10,null,0),null)
const rows=Array.from({length:6000},(_,i)=>({t:i*60000,c:i+1,o:i+1}))
const v=eventStudy(rows,10)
assert(v.up.n>100&&v.up.rate===1&&v.down.n===0)
assert(v.up.rows.every(x=>x.t>=v.split))
rows.at(-1).c=-1
assert.equal(v.dir,eventStudy(rows,10).dir)
assert.equal(eventStudy(rows.map(x=>({...x,o:1})),10).up.t,v.up.n)
assert.equal(xKnn(rows.slice(0,-1).map(x=>({...x,h:x.c+1,l:x.c-1,v:2,b:1}))).up,21)
`,ctx)
const src=fs.readFileSync('worker/index.js','utf8')
vm.runInNewContext(src.slice(src.indexOf('\nconst idx=0,last'),src.indexOf('async function paperAPI'))+`
for(const d of [1,-1]){
 const row=(i,n=0)=>({end:(i+1)*H4-1,t:i*H4,o:100+d*n,c:100+d*n,h:100+d*n+.2,l:100+d*n-.2,
 v:[99.7,99.5,100,100.3,100.5,100],width:i<190?1:5,lo:99.5,hi:100.5,fastLo:99.7,fastHi:100.3})
 const rows=Array.from({length:190},(_,i)=>row(i)).concat(row(190,1),row(191,2),row(192,2))
 const start=189*H4,m=maReplay(rows,[{end:0,side:d}],{...paperParams,paperStart:start},.1)
 const get=(lev,marks={})=>paperBook(m,start,193*H4,false,null,{},{levs:[[0,lev],[192*H4+1,10]],rates:[[192*H4+2000,.001,102]],markBars:marks})
 const b=get(3)
 assert.equal(b.pos.lev,3);assert.equal(Math.sign(b.funding),d)
 assert(Math.abs(b.pos.margin-b.pos.avg*b.pos.qty/3)<1e-6)
 assert.equal(get(50).ledger.length,0)
 const liq=get(3,{[192*H4]:{o:100,l:50,h:180,c:100}})
 assert.equal(liq.closed,1)
 assert.equal(liq.trades[0].exit,'模拟强平 · 标记价')
}
`,{assert})
for(const x of ['indexPriceKlines?pair=BTCUSDT&interval=1m&limit=1500','premiumIndex?symbol=ADAUSDT','depth?symbol=DOGEUSDT&limit=20','klines?symbol=SOLUSDT&interval=15m&limit=240&endTime=1700000000000']){
 let cookie=await loginCookie(worker,authEnv,'https://test')
 let r=await worker.fetch(new Request('https://test/api/fapi/v1/'+x,{headers:{cookie}}),authEnv)
 assert.equal(r.status,404)
}
console.log('Leverage, funding, liquidation, EV, time split and price routes passed')
