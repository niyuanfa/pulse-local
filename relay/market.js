// Only public futures data and bounded symbol lists. Never accept an upstream URL.
async function publicData(path){
 const r=await fetch('https://fapi.binance.com'+path,{signal:AbortSignal.timeout(6500),headers:{accept:'application/json'}})
 if(!r.ok)throw Error('行情 HTTP '+r.status)
 return r.json()
}
export async function radarMarket(symbols='',get=publicData){
 if(!symbols){
  const [contracts,quotes,fees]=await Promise.all(['/fapi/v1/exchangeInfo','/fapi/v1/ticker/24hr','/fapi/v1/premiumIndex'].map(p=>get(p)))
  const universe=new Set(contracts.symbols.filter(s=>s.contractType==='PERPETUAL'&&s.status==='TRADING'&&s.quoteAsset==='USDT').map(s=>s.symbol))
  const funding=new Map(fees.map(r=>[r.symbol,r.lastFundingRate]))
  return quotes.filter(q=>universe.has(q.symbol)&&/^[A-Z0-9]{1,24}USDT$/.test(q.symbol)).map(q=>{
   const fee=funding.get(q.symbol)
   return {symbol:q.symbol,price:+q.lastPrice,high:+q.highPrice,volume:+q.quoteVolume,day:+q.priceChangePercent,at:+q.closeTime,fee:fee?+fee*100:null}
  })
 }
 const list=[...new Set(symbols.split(','))]
 if(list.length>22||list.some(s=>!/^[A-Z0-9]{1,24}USDT$/.test(s)))throw Error('币种参数无效')
 const out={}
 for(let i=0;i<list.length;i+=5){
  await Promise.all(list.slice(i,i+5).map(async s=>{
   const [k,oi]=await Promise.allSettled([get('/fapi/v1/klines?symbol='+s+'&interval=5m&limit=64'),get('/futures/data/openInterestHist?symbol='+s+'&period=5m&limit=6')])
   out[s]={bars:k.value||[],oi:oi.value||[]}
  }))
 }
 return out
}
