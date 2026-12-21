const response=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}})
function parseRSS(xml){
  let items=xml.split(/<item(?:\s[^>]*)?>/i).slice(1,41)
  let result=[]
  for(let item of items){
    const field=name=>(item.match(new RegExp('<'+name+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+name+'>','i'))?.[1]||'')
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").trim()
    let title=field('title').slice(0,400),ts=Date.parse(field('pubDate')),url=field('link')
    if(title&&Number.isFinite(ts)&&/^https:\/\/(www\.)?(?:panewslab|coindesk)\.com\//.test(url))result.push({title,url,ts})
  }
  return result.sort((a,b)=>b.ts-a.ts)
}
async function eventsAPI(request,env){
  if(!env?.DB)return response({error:'NO_STORE'},503)
  const agent=eventAgent(env.DB,{spacing:60000,market:(pair,start)=>indexBars(pair,start,env),ask:input=>siliconPredict(input,env)})
  const url=new URL(request.url)
  let pair=url.searchParams.get('pair')||'BTCUSDT'
  if(request.method==='POST'){
    if(!request.headers.get('content-type')?.includes('application/json')||request.headers.get('sec-fetch-site')==='cross-site')return new Response('仅允许同站控制',{status:403})
    try{
      const body=await request.json()
      pair=body.pair||pair
      await agent.control(body)
    }catch(e){return new Response(e.message,{status:400})}
    await agent.tick()
  }else if(request.method!=='GET')return new Response(null,{status:405})
  return response(await agent.status(pair))
}
export default {
 async fetch(request,env){
  const url=new URL(request.url)
  if(url.protocol==='http:'&&url.hostname!=='127.0.0.1'&&url.hostname!=='localhost'){
   url.protocol='https:'
   return Response.redirect(url.toString(),302)
  }
  if(url.pathname==='/api/login/challenge'&&request.method==='GET')return issueChallenge(env)
  if(url.pathname==='/api/login'&&request.method==='POST')return login(request,env)
  if(url.pathname==='/api/logout'&&request.method==='POST')return logout(request)
  const blocked=await guard(request,env,url)
  if(blocked)return blocked
  if(url.pathname.startsWith('/api/paper')&&env?.DB)await ensureSchema(env.DB)
  if(request.method==='GET'&&['/api/paper/runbook','/api/paper/sync.py'].includes(url.pathname))return new Response(paperDocs[url.pathname.split('/').pop()],{headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'}})
  if(url.pathname.startsWith('/api/paper'))return paperAPI(request,env,url)
  if(url.pathname==='/api/events/goal'&&request.method==='GET'){
   if(!env?.DB)return response({error:'NO_STORE'},503)
   const after=Number(url.searchParams.get('after')||0)
   if(!Number.isSafeInteger(after)||after<0)return response({error:'INVALID_CURSOR'},400)
   const {results}=await env.DB.prepare('SELECT * FROM event_goal WHERE id>? ORDER BY id LIMIT 201').bind(after).all()
   const records=results.slice(0,200).map(r=>({...r,decision:JSON.parse(r.decision)}))
   return response({unit:'USDT cents',initial:INITIAL_CENTS,target:GOAL_CENTS,records,next:results.length>200?'/api/events/goal?after='+records.at(-1).id:null})
  }
  if(url.pathname==='/api/radar'&&request.method==='GET'){
   if(!env?.DB)return response({error:'NO_STORE'},503)
   return response(await radarStatus(env.DB))
  }
  if(url.pathname==='/api/events/agent')return eventsAPI(request,env)
  if(request.method!=='GET')return new Response(null,{status:405})
  if(url.pathname==='/')return new Response(page,{headers:{'content-type':'text/html; charset=utf-8','referrer-policy':'no-referrer','cache-control':'no-cache'}})
  // Only news and the simulation ledger use site APIs. No market relay.
  if(!['/api/news','/api/coindesk'].includes(url.pathname))return response({},404)
  const upstream=url.pathname==='/api/coindesk'?'https://www.coindesk.com/arc/outboundfeeds/rss/':'https://www.panewslab.com/rss.xml?lang=zh&type=NEWS'
  try{
    const r=await fetch(upstream,{signal:AbortSignal.timeout(7500),cf:{cacheTtl:120,cacheEverything:true}})
    if(!r.ok)return response({},r.status)
    return response(parseRSS(await r.text()))
  }catch{return response({},502)}
 },
 async scheduled(_controller,env){
  await tickEvents(env)
  if(env?.DB)await tickRadar(env)
 }
}
