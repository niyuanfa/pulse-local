import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import worker from '../worker/index.js'
import {authEnv,loginCookie} from './test-session.mjs'
const db=new DatabaseSync(':memory:')
db.exec(fs.readFileSync('drizzle/0001_paper_session.sql','utf8'))
const env={...authEnv,DB:{prepare(sql){
 let q=db.prepare(sql),a=[]
 const bound={bind(...v){a=v;return bound},first(){return q.get(...a)},all(){return {results:q.all(...a)}},run(){return {meta:q.run(...a)}}}
 return bound
},exec(sql){db.exec(sql)}}}
const cookie=await loginCookie(worker,env,'https://test')
async function api(path,data,code=200){
 const res=await worker.fetch(new Request('https://test/api/paper'+path,data?{method:'POST',headers:{cookie,'Content-Type':'application/json'},body:JSON.stringify(data)}:{headers:{cookie}}),env)
 const val=await res.json()
 assert.equal(res.status,code,JSON.stringify(val).slice(0,150))
 return val
}
const at=Date.now(),step=14400000
const sample=d=>Array.from({length:499},(_,i)=>[Math.floor(at/d)*d-(498-i)*d,100,103,97,101,500+i])
const data=process.argv[2]?JSON.parse(fs.readFileSync(process.argv[2])):{symbol:'BTCUSDT',four:sample(step),daily:sample(86400000)}
data.at=at
await api('',null,404)
await api('/sync',{...data,symbol:'ETHUSDT'},422)
await api('/sync',{...data,at:at-140000},422)
await api('/sync',{...data,four:data.four.slice(0,-1)},422)
const real=await api('/sync',data)
assert.equal(real.ai.equity,10000)
assert.equal(real.base.ledger.length,0)
assert.deepEqual(await api('/sync',data),real)
assert.deepEqual(await api(''),real)
assert.equal(db.prepare('SELECT rev FROM paper_session').get().rev,1)
const date=Object.keys(real.ai.days)[0]
const report=await api('/report?date='+date)
assert.equal(report.complete,false)
assert.equal(report.ai.payoff,null)
const history=await api('?mode=history')
assert.equal(history.at-history.start+1,step*360)
assert.deepEqual(await api(''),real)
for(const asset of ['ETH','SOL','BNB','XRP','DOGE','ADA','LINK','AVAX','SUI']){
 const symbol=asset+'USDT'
 const test=await api('/sync?symbol='+symbol,{...data,symbol,leverage:5})
 assert.equal(test.asset,symbol)
 assert.equal(test.lev,5)
 assert.equal((await api('?symbol='+symbol)).lev,5)
}
assert.equal((await api('')).lev,3)
assert.equal(db.prepare('SELECT COUNT(*) n FROM paper_session').get().n,10)
if(process.argv[2]){
 for(const [key,x] of Object.entries({history,real})){
  fs.writeFileSync('/tmp/paper-'+key+'.json',JSON.stringify(x))
  console.log(key,x.status,x.ai.checked,x.ai.skipped,x.ai.closed,x.base.closed,x.ai.equity,x.base.equity)
 }
}
let source=fs.readFileSync('worker/index.js','utf8')
vm.runInNewContext(source.slice(source.indexOf('\nconst idx=0,last'),source.indexOf('async function paperAPI'))+`
assert.equal(canonical([[0,3.4063,3.4781,.5669,2.5967,100],[DAY,2.5967,3,2,2.8,300]],DAY,DAY+15).length,2)
assert.equal(paperMetrics([{net:30},{net:-10},{net:-20}]).payoff,2)
assert.equal(paperMetrics([{net:30},{net:-10},{net:-20}]).factor,1)
for(const d of [-1,1]){
 const row=(i,n=0)=>({end:(i+1)*H4-1,t:i*H4,o:100+d*n,c:100+d*n,h:100+d*n+.2,l:100+d*n-.2,
 v:[99.7,99.5,100,100.3,100.5,100],width:i<190?1:5,lo:99.5,hi:100.5,fastLo:99.7,fastHi:100.3})
 const pre=Array.from({length:190},(_,i)=>row(i)).concat(row(190,1),row(191,2)),start=189*H4
 const run=(a,marks={})=>maReplay(pre.concat(a),[{end:0,side:d}],{...paperParams,paperStart:start,marks},.1)
 const open=run([]),key=open.active.ts
 const vote=paperVote(open.rows,191,d)
 assert.equal(vote.ok,false)
 const m=run([row(192,5),row(193,8),row(194,11)])
 assert.deepEqual(paperVote(m.rows,191,d),vote)
 const book=paperBook(m,start,195*H4,false,null,{})
 assert.equal(book.closed,1)
 assert.equal(book.ledger.length,4)
 assert(book.fees>0&&book.slippage>0&&book.equity>10000)
 assert(Math.abs(book.equity-10000-book.realized)<1e-6)
 assert.equal(paperBook(m,start,195*H4,true,null,{}).skipped,1)
 const hit={[key]:{bar:key,ts:key+1000,price:open.active.stop,reason:'止损'}}
 const partial=paperBook(open,start,key+1000,false,row(192,-2),hit)
 assert.equal(partial.closed,1)
 assert(partial.realized<0&&partial.realized>=-50.0001)
 const after=paperBook(run([row(192,-2)],hit),start,key+H4,false,null,hit)
 assert.deepEqual(partial.ledger,after.ledger)
 assert.equal(Object.values(after.days).length,2)
 assert.equal(maReplay(pre,[{end:0,side:d}],{...paperParams,paperStart:key},.1).events.length,0)
}
`,{assert})
console.log('Paper simulation OK')
