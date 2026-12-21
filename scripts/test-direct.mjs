import assert from 'node:assert/strict'
import vm from 'node:vm'
import worker from '../worker/index.js'
import {page} from './assemble.mjs'
import {authEnv,loginCookie} from './test-session.mjs'

const paths=['/fapi/v1/klines?symbol=ETHUSDT&interval=1m&limit=1000','/fapi/v1/klines?symbol=BTCUSDT&interval=15m&limit=240',
 '/fapi/v1/ticker/24hr?symbol=ETHUSDT','/fapi/v1/markPriceKlines?symbol=BTCUSDT&interval=4h&limit=499',
 '/fapi/v1/fundingRate?symbol=BTCUSDT&limit=500','/futures/data/topLongShortPositionRatio?symbol=SOLUSDT&period=5m&limit=24',
 '/fapi/v1/depth?symbol=SOLUSDT&limit=20','/fapi/v1/indexPriceKlines?pair=ETHUSDT&interval=1m&limit=1500']
let network=0
globalThis.fetch=async()=>{network++;throw Error('Unexpected proxy call')}
const staleConfig={...authEnv,PULSE_MARKET_ORIGIN:'https://unused.invalid',PULSE_MARKET_TOKEN:'x'.repeat(64)}
const cookie=await loginCookie(worker,staleConfig)
const call=(path)=>worker.fetch(new Request('https://local.test'+path,{headers:{cookie}}),staleConfig)
assert.equal(await (await call('/')).text(),page)
for(const p of [...paths,'/market/stream?symbol=BTCUSDT','/market/snapshot?symbol=BTCUSDT']){
 assert.equal((await call('/api'+p)).status,404)
}
assert.equal(network,0)
assert.doesNotMatch(page,/managedFeed|siteChannel|\/api\/(market|fapi|futures)|PULSE_MARKET_|服务端推送|站点接口/)
const urls=[],sockets=[]
let failure=false
const ctx=vm.createContext({console,Date,AbortController,setTimeout,clearTimeout,
 document:{hidden:false,querySelector(){return {}},addEventListener(){}},ResizeObserver:class{},
 WebSocket:class{constructor(url){sockets.push(url)}close(){}},
 fetch:async(url,opts)=>{
  urls.push(url);assert.equal(opts.credentials,'omit')
  if(failure)throw new TypeError('offline')
  return {ok:true,json:async()=>({url})}
 }})
const run=code=>vm.runInContext(code,ctx)
run(page.split('<script>')[1].split('for(let [a,b] of Object.entries({alerts:')[0])
for(const path of paths){
 const code='market('+JSON.stringify(path)+')'
 assert.equal((await run(code)).url,'https://fapi.binance.com'+path)
}
failure=true
await assert.rejects(run('market("/fapi/v1/ticker/24hr?symbol=ETHUSDT")'),/offline/)
assert.equal(urls.length,paths.length+1)
assert(urls.every(url=>url.startsWith('https://fapi.binance.com/')))
run('connectStream();connectQuotes();stopStream();stopQuotes()')
assert.equal(sockets.length,2)
assert(sockets.every(url=>url.startsWith('wss://fstream.binance.com/market/stream?streams=')))
assert.equal(sockets[0].split('@kline_').length-1,6)
assert.equal(sockets[1].split('@ticker').length-1,10)
assert(run('connectionReport()').includes('本机直连币安'))
console.log('Device-only Binance REST and WS, no relay even on network failure or with old server config passed')
