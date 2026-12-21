import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const dir=mkdtempSync(join(tmpdir(),'pulse-test-'))
const auth={AUTH_USER:'admin',AUTH_PASSWORD:'test-pass',AUTH_SECRET:'test-secret'}
async function run(check) {
  const child=spawn(process.execPath,['scripts/local.mjs'],{env:{...process.env,...auth,PORT:'0',PULSE_DATA_DIR:dir,SILICONFLOW_API_KEY:''},stdio:['ignore','pipe','inherit']})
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
async function hmacHex(secret,text){
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
  const sig=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(text))
  return [...new Uint8Array(sig)].map(b=>b.toString(16).padStart(2,'0')).join('')
}
async function login(origin){
  const challengeRes=await fetch(origin+'/api/login/challenge',{headers:{origin}})
  assert.equal(challengeRes.status,200)
  const {challenge}=await challengeRes.json()
  const res=await fetch(origin+'/api/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({user:auth.AUTH_USER,challenge,proof:await hmacHex(auth.AUTH_PASSWORD,challenge)})})
  assert.equal(res.status,200)
  return (res.headers.get('set-cookie')||'').split(';')[0]
}
try{
  const at=Date.now()
  const bars=d=>Array.from({length:499},(_,i)=>[(Math.floor(at/d)+i-498)*d,100,103,97,101,i+500])
  const four=bars(14400000)
  const payload={symbol:'BTCUSDT',at,four,daily:bars(86400000),markBars:four,rates:[[at-1000,0.0001,101]]}
  const read='/api/paper?symbol=BTCUSDT&brief=1'
  let written
  await run(async url=>{
    assert.match(await (await fetch(url)).text(),/登录 Pulse/)
    assert.equal((await fetch(url+read)).status,401)
    const cookie=await login(url)
    const html=await (await fetch(url,{headers:{cookie}})).text()
    assert(html.includes('Pulse 本地版')&&html.includes('回到最新')&&html.includes('本地模拟'))
    assert.equal((await fetch(url+read,{headers:{cookie}})).status,404)
    assert.equal((await fetch(url+'/data/pulse.sqlite',{headers:{cookie}})).status,404)
    const audit=url+'/api/events/goal'
    assert.equal((await fetch(audit)).status,401)
    const api=url+'/api/events/agent'
    assert.equal((await (await fetch(api,{headers:{cookie}})).json()).enabled,true)
    assert.equal((await (await fetch(audit,{headers:{cookie}})).json()).initial,10000)
    const change=(origin,body)=>fetch(api,{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify(body)})
    assert.equal((await change('https://example.org',{enabled:true})).status,403)
    assert.equal((await change(url,{enabled:true,pair:'BTCUSDT',term:3})).status,400)
    assert.equal((await change(url,{enabled:false,pair:'BTCUSDT'})).status,200)
    const post=origin=>fetch(url+'/api/paper/sync?symbol=BTCUSDT&brief=1',{method:'POST',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify(payload)})
    assert.equal((await post('https://example.org')).status,403)
    const r=await post(url)
    written=await r.json()
    assert.equal(r.status,200,JSON.stringify(written))
    assert.equal(written.asOf,at)
    assert(written.hasMark&&written.hasRates)
  })
  await run(async url=>{
    const cookie=await login(url)
    assert.deepEqual(await (await fetch(url+read,{headers:{cookie}})).json(),written)
    assert.equal((await fetch(url+'/api/paper?symbol=ETHUSDT',{headers:{cookie}})).status,404)
  })
  console.log('Local HTTP server, isolated test ledger and SQLite restart passed')
}finally{rmSync(dir,{recursive:true,force:true})}
