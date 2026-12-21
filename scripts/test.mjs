import {page} from './assemble.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import worker from '../worker/index.js'
import {authEnv,loginCookie} from './test-session.mjs'
const src=page.split('<script>')[1].split('</script>')[0]
const context={assert, ResizeObserver:class{},document:{addEventListener(){},querySelector(){return {}}},console}
vm.runInNewContext(src.split('for(let [a,b] of Object.entries({alerts:')[0]+`
for(idx=0;idx<coins.length;idx++){
 for(tf of Object.keys(tfs)){
  data=fake();compute()
  assert.equal(closed.length,239)
  assert(last(signalSet).k.end<data.updated)
  assert(score>=0&&score<=100)
  assert(events().length>0)
  let before=JSON.stringify(signalSet)
  last(data.ks).c+=100;compute();assert.equal(JSON.stringify(signalSet),before)
  const delta=Math.floor(Date.now()/duration())*duration()-last(data.ks).t
  const rows=data.ks.map(k=>[k.t+delta,k.o,k.h,k.l,k.c,0,k.end+delta,k.v,0,0,k.b])
  rows.pop()
  assert.throws(()=>parseK(rows.slice(0,-1),duration()))
  assert.equal(parseK(rows.concat([[last(rows)[0]+duration(),4,6,3,5,7,last(rows)[6]+duration(),120,0,0,50]]),duration()).length,240)
  assert.equal(last(parseK(rows.concat([[last(rows)[0]+duration(),4,6,3,5,7,last(rows)[6]+duration(),120,0,0,50]]),duration())).vol,7)
  for(let f of [radar,pricePanel,signalPage,moneyPage,newsPage])assert(!f().includes('NaN'))
 }
}
assert.equal(analyze('BTC 资金净流入，机构增持').d,1)
assert.equal(analyze('ETF 净流出，机构减持').d,-1)
assert.equal(analyze('市场保持观望').d,0)
assert.equal(analyze('否认减持').d,0)
`,context)
const cookie=await loginCookie(worker,authEnv)
const req=path=>worker.fetch(new Request('https://local.test'+path,{headers:{cookie}}),authEnv)
assert.equal((await req('/')).status,200)
assert.equal((await req('/api/fapi/v1/klines?symbol=BAD')).status,404)
assert.equal((await req('/api/foo?symbol=BTCUSDT')).status,404)
globalThis.fetch=async url=>url.includes('rss.xml')?new Response('<rss><item><title><![CDATA[市场动态]]></title><link>https://www.panewslab.com/zh/a</link><pubDate>Thu, 04 Dec 2025 12:00:00 GMT</pubDate></item></rss>'):Response.json({url})
assert.equal((await (await req('/api/news')).json())[0].title,'市场动态')
assert.equal((await req('/api/fapi/v1/klines?symbol=BTCUSDT&interval=1h&limit=240')).status,404)
console.log('60 symbol/interval cases, closed bars, sentiment and API routes passed')
