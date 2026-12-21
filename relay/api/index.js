import {radarMarket} from '../market.js'
const PAIRS=new Set(['BTCUSDT','ETHUSDT'])
export default {
 async fetch(request){
  if(request.method!=='GET')return new Response('method',{status:405})
  const secret=process.env.PROXY_SECRET
  if(!secret||request.headers.get('x-proxy-secret')!==secret)return new Response('unauthorized',{status:401})
  const url=new URL(request.url)
  if(url.pathname==='/radar'||url.searchParams.get('scan')==='1'){
   try{return Response.json(await radarMarket(url.searchParams.get('symbols')||''),{headers:{'cache-control':'no-store'}})}
   catch(e){return Response.json({error:e.message},{status:502})}
  }
  const pair=url.searchParams.get('pair'),interval=url.searchParams.get('interval')||'1m',limit=url.searchParams.get('limit')||'62',startTime=url.searchParams.get('startTime')
  if(!PAIRS.has(pair)||interval!=='1m'||!/^\d+$/.test(limit)||+limit<1||+limit>62||startTime&&!/^\d+$/.test(startTime))return new Response('bad request',{status:400})
  const query=new URLSearchParams({pair,interval,limit})
  if(startTime)query.set('startTime',startTime)
  const upstream=await fetch('https://fapi.binance.com/fapi/v1/indexPriceKlines?'+query,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(8000)})
  return new Response(await upstream.text(),{status:upstream.status,headers:{'content-type':'application/json','cache-control':'no-store'}})
 }
}
