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
export default {
 async fetch(request,env){
  const url=new URL(request.url)
  if(request.method==='GET'&&['/api/paper/runbook','/api/paper/sync.py'].includes(url.pathname))return new Response(paperDocs[url.pathname.split('/').pop()],{headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'}})
  if(url.pathname.startsWith('/api/paper'))return paperAPI(request,env,url)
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
 }
}
