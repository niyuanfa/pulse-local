import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const dir=mkdtempSync(join(tmpdir(),'pulse-test-'))
async function run(check) {
  const child=spawn(process.execPath,['scripts/local.mjs'],{env:{...process.env,PORT:'0',PULSE_DATA_DIR:dir},stdio:['ignore','pipe','inherit']})
  const closed=once(child,'close')
  try {
    const origin=await new Promise((resolve,reject)=>{
      child.stdout.on('data',chunk=>{
        const match=chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/)
        if(match)resolve(match[0])
      })
      child.once('close',()=>reject(Error('服务启动失败')))
      child.once('error',reject)
    })
    await check(origin)
  } finally {
    child.kill()
    await closed
  }
}
try{
  const at=Date.now()
  const bars=d=>Array.from({length:499},(_,i)=>[(Math.floor(at/d)+i-498)*d,100,103,97,101,i+500])
  const four=bars(14400000)
  const payload={symbol:'BTCUSDT',at,four,daily:bars(86400000),markBars:four,rates:[[at-1000,0.0001,101]]}
  const read='/api/paper?symbol=BTCUSDT&brief=1'
  let written
  await run(async url=>{
    const html=await (await fetch(url)).text()
    assert(html.includes('Pulse 本地版')&&html.includes('回到最新')&&html.includes('本地模拟'))
    assert.equal((await fetch(url+read)).status,404)
    assert.equal((await fetch(url+'/data/pulse.sqlite')).status,404)
    const api=url+'/api/events/agent'
    assert.equal((await (await fetch(api)).json()).enabled,false)
    const change=(origin,body)=>fetch(api,{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)})
    assert.equal((await change('https://example.org',{enabled:true})).status,403)
    assert.equal((await change(url,{enabled:true,pair:'BTCUSDT',term:3})).status,400)
    assert.equal((await change(url,{enabled:false})).status,200)
    const post=origin=>fetch(url+'/api/paper/sync?symbol=BTCUSDT&brief=1',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(payload)})
    assert.equal((await post('https://example.org')).status,403)
    const r=await post(url)
    written=await r.json()
    assert.equal(r.status,200,JSON.stringify(written))
    assert.equal(written.asOf,at)
    assert(written.hasMark&&written.hasRates)
  })
  await run(async url=>{
    assert.deepEqual(await (await fetch(url+read)).json(),written)
    assert.equal((await fetch(url+'/api/paper?symbol=ETHUSDT')).status,404)
  })
  console.log('Local HTTP server, isolated test ledger and SQLite restart passed')
}finally{rmSync(dir,{recursive:true,force:true})}
