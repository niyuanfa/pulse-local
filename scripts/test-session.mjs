export const authEnv={AUTH_USER:'admin',AUTH_PASSWORD:'test-pass',AUTH_SECRET:'test-secret'}
async function hmacHex(secret,text){
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
  const sig=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(text))
  return [...new Uint8Array(sig)].map(b=>b.toString(16).padStart(2,'0')).join('')
}
export async function loginProof(worker,env,origin='https://local.test',password=env.AUTH_PASSWORD){
  const challengeRes=await worker.fetch(new Request(origin+'/api/login/challenge'),env)
  if(challengeRes.status!==200)throw Error('challenge '+challengeRes.status+' '+await challengeRes.text())
  const {challenge}=await challengeRes.json()
  return {user:env.AUTH_USER,challenge,proof:await hmacHex(password,challenge)}
}
export async function loginCookie(worker,env,origin='https://local.test'){
  const body=await loginProof(worker,env,origin)
  const res=await worker.fetch(new Request(origin+'/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),env)
  if(res.status!==200)throw Error('login '+res.status+' '+await res.text())
  return (res.headers.get('set-cookie')||'').split(';')[0]
}
