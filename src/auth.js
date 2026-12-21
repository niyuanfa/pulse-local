const COOKIE='pulse_session',WEEK=604800
const loginPage=error=>`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>登录 Pulse</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#f5f7fb;color:#151e32;font:14px/1.5 Inter,-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft Yahei",sans-serif}
form{width:min(380px,92vw);background:#fff;border:1px solid #e4e8f0;border-radius:16px;padding:28px 26px;box-shadow:0 10px 40px #1a2e5014}
h1{margin:0 0 6px;font-size:24px}p{margin:0 0 18px;color:#65728a}label{display:grid;gap:6px;margin:12px 0;color:#495870;font-size:13px}
input{height:42px;border:1px solid #e4e8f0;border-radius:10px;padding:0 12px;font:inherit}input:focus{outline:2px solid #315ff5;outline-offset:1px}
.pw{position:relative;display:block}.pw input{width:100%;padding-right:42px}
form>button{width:100%;margin-top:10px;height:42px;border:0;border-radius:10px;background:#315ff5;color:#fff;font:600 15px inherit;cursor:pointer}
.eye{position:absolute;right:4px;top:50%;transform:translateY(-50%);width:34px;height:34px;margin:0;padding:0;border:0;border-radius:8px;background:transparent;color:#65728a;cursor:pointer}
.eye:hover{color:#315ff5}.err{min-height:20px;color:#eb485c;font-size:13px}
</style></head><body>
<form id="login"><h1>Pulse</h1><p>登录后查看行情、模拟账本和自动开单。</p>
<label>账号<input name="user" autocomplete="username" required></label>
<label>密码<span class="pw"><input name="password" type="password" autocomplete="current-password" required><button class="eye" id="eye" type="button" aria-label="显示密码" aria-pressed="false"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg></button></span></label>
<div class="err" id="err">${error||''}</div>
<button type="submit">登录</button></form>
<script>
const eyeOn='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>'
const eyeOff='<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 10.6A3 3 0 0 0 12 15a3 3 0 0 0 2.4-4.4"/><path d="M9.9 5.1A11 11 0 0 1 12 5c6.5 0 10 7 10 7a18 18 0 0 1-3.2 3.8"/><path d="M6.1 6.1C3.8 7.8 2 12 2 12s3.5 7 10 7a10.5 10.5 0 0 0 4.2-.8"/></svg>'
document.getElementById('eye').onclick=()=>{
 const input=document.querySelector('[name=password]'),show=input.type==='password',eye=document.getElementById('eye')
 input.type=show?'text':'password'
 eye.setAttribute('aria-pressed',show)
 eye.setAttribute('aria-label',show?'隐藏密码':'显示密码')
 eye.innerHTML=show?eyeOff:eyeOn
}
async function hmacHex(secret,text){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
 const sig=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(text))
 return [...new Uint8Array(sig)].map(b=>b.toString(16).padStart(2,'0')).join('')
}
document.getElementById('login').onsubmit=async e=>{
 e.preventDefault()
 const user=e.target.user.value.trim(),password=e.target.password.value,err=document.getElementById('err')
 err.textContent='正在登录…'
 const submit=async()=>{
  const challengeRes=await fetch('/api/login/challenge?t='+Date.now(),{cache:'no-store'})
  if(!challengeRes.ok)throw Error(await challengeRes.text()||'登录失败')
  const {challenge}=await challengeRes.json()
  if(!challenge)throw Error('登录失败')
  const proof=await hmacHex(password,challenge)
  return fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({user,challenge,proof})})
 }
 try{
  let r=await submit()
  if(!r.ok){
   const message=await r.text()
   if(message.includes('过期')||message.includes('刷新'))r=await submit()
   else{err.textContent=message||'登录失败';return}
  }
  if(r.ok){location.reload();return}
  err.textContent=await r.text()||'登录失败'
 }catch(e){err.textContent=e.message||'登录失败'}
}
</script></body></html>`
const text=(body,status=200,headers={})=>new Response(body,{status,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store',...headers}})
const cookieValue=(request,name)=>((request.headers.get('cookie')||'').split(/;\s*/).find(v=>v.startsWith(name+'='))||'').slice(name.length+1)
const safeEqual=(a,b)=>{
 if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false
 let diff=0
 for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i)
 return diff===0
}
async function hmac(secret,text){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
 const sig=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(text))
 return [...new Uint8Array(sig)].map(b=>b.toString(16).padStart(2,'0')).join('')
}
function authReady(env){
 return env?.AUTH_USER&&env?.AUTH_PASSWORD&&(env.AUTH_SECRET||env.AUTH_PASSWORD)
}
function cookieHeader(request,value,maxAge){
 const secure=new URL(request.url).protocol==='https:'?'; Secure':''
 return COOKIE+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+maxAge+secure
}
async function issueSession(env,user){
 const exp=Date.now()+WEEK*1000,payload=user+'.'+exp
 return payload+'.'+await hmac(env.AUTH_SECRET||env.AUTH_PASSWORD,payload)
}
async function readSession(request,env){
 if(!authReady(env))return null
 const raw=cookieValue(request,COOKIE),parts=raw.split('.')
 if(parts.length!==3)return null
 const [user,exp,sig]=parts
 if(!/^\d+$/.test(exp)||+exp<Date.now()||user!==env.AUTH_USER)return null
 return safeEqual(sig,await hmac(env.AUTH_SECRET||env.AUTH_PASSWORD,user+'.'+exp))?user:null
}
const usedChallenges=new Map()
function challengeSecret(env){
 return env.AUTH_SECRET||env.AUTH_PASSWORD
}
async function issueChallenge(env){
 if(!authReady(env))return text('未配置登录账号或密码',503)
 const nonce=[...crypto.getRandomValues(new Uint8Array(16))].map(b=>b.toString(16).padStart(2,'0')).join('')
 const exp=String(Date.now()+60000),payload=nonce+'.'+exp
 return Response.json({challenge:payload+'.'+await hmac(challengeSecret(env),payload)},{headers:{'cache-control':'no-store','pragma':'no-cache'}})
}
async function readChallenge(env,challenge){
 const parts=String(challenge||'').split('.')
 if(parts.length!==3)return null
 const [nonce,exp,sig]=parts
 if(!/^[0-9a-f]{32}$/.test(nonce)||!/^\d+$/.test(exp)||+exp<Date.now())return null
 if(!safeEqual(sig,await hmac(challengeSecret(env),nonce+'.'+exp)))return null
 const now=Date.now()
 for(const [id,until] of usedChallenges)if(until<now)usedChallenges.delete(id)
 if(usedChallenges.has(nonce))return null
 usedChallenges.set(nonce,+exp)
 if(env?.DB){
  await env.DB.exec('CREATE TABLE IF NOT EXISTS login_nonce (id TEXT PRIMARY KEY, exp INTEGER NOT NULL)')
  await env.DB.prepare('DELETE FROM login_nonce WHERE exp<?').bind(now).run()
  const inserted=await env.DB.prepare('INSERT OR IGNORE INTO login_nonce VALUES(?,?)').bind(nonce,+exp).run()
  if(Number(inserted?.meta?.changes)!==1)return null
 }
 return nonce
}
async function login(request,env){
 if(!authReady(env))return text('未配置登录账号或密码',503)
 if(!request.headers.get('content-type')?.includes('application/json'))return text('仅接受 JSON',415)
 let body
 try{body=await request.json()}catch{return text('账号或密码错误',400)}
 if(body?.password!=null)return text('页面已更新，请刷新后重试',401)
 const user=String(body?.user||''),challenge=String(body?.challenge||''),proof=String(body?.proof||'')
 if(!await readChallenge(env,challenge)){
  console.error('login challenge rejected',JSON.stringify({parts:challenge.split('.').length,len:challenge.length}))
  return text('登录校验已过期，请再试一次',401)
 }
 const userOk=safeEqual(user,env.AUTH_USER),proofOk=safeEqual(proof,await hmac(env.AUTH_PASSWORD,challenge))
 if(!userOk||!proofOk){
  console.error('login rejected',JSON.stringify({userOk,proofOk,userLen:user.length,proofLen:proof.length,challengeParts:challenge.split('.').length}))
  return text('账号或密码错误',401)
 }
 return Response.json({ok:true},{headers:{'cache-control':'no-store','set-cookie':cookieHeader(request,await issueSession(env,user),WEEK)}})
}
function logout(request){
 return Response.json({ok:true},{headers:{'cache-control':'no-store','set-cookie':cookieHeader(request,'',0)}})
}
async function guard(request,env,url){
 if(!authReady(env)){
  if(url.pathname==='/'&&request.method==='GET')return new Response(loginPage('未配置登录账号或密码'),{status:503,headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}})
  return text('未配置登录账号或密码',503)
 }
 if(await readSession(request,env))return null
 if(url.pathname==='/'&&request.method==='GET')return new Response(loginPage(''),{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store'}})
 return text('需要登录',401)
}
