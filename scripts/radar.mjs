const scanStep=300000
export const scanSchema=`CREATE TABLE IF NOT EXISTS radar_state(id INTEGER PRIMARY KEY,slot INTEGER NOT NULL,snapshot TEXT,prices TEXT,error TEXT);
CREATE TABLE IF NOT EXISTS radar_alerts(id INTEGER PRIMARY KEY, symbol TEXT, at INTEGER, item TEXT, outcome TEXT);
CREATE INDEX IF NOT EXISTS radar_recent ON radar_alerts(symbol,at)`
const radarChange=(a,b)=>100*(a/b-1)
const radarMean=values=>values.reduce((a,b)=>a+b,0)/values.length
const roundRadar=n=>Math.round(n*1000)/1000
export function radarPool(tape,previous,now){
 const prices={},liquid=[]
 for(const q of tape){
  const s=q.symbol
  if(!/^[A-Z0-9]{1,24}USDT$/.test(s)||!Number.isFinite(q.at)||Math.abs(q.at-now)>90000||!(q.price>0&&q.high>=q.price&&Number.isFinite(q.volume)&&Number.isFinite(q.day)))continue
  prices[s]=q.price
  if(q.volume>=10000000&&q.day<25&&q.day>-20&&s!=='BTCUSDT')liquid.push(q)
 }
 if(!prices.BTCUSDT||!liquid.length)throw Error('缺少新鲜市场报价')
 const prev=previous&&now-previous.at>180000&&now-previous.at<450000?previous.prices:{}
 const ranked=liquid.map(q=>{
  const gain=prev[q.symbol]?radarChange(q.price,prev[q.symbol]):0
  return {...q,gain}
 })
 const near=[...ranked].sort((a,b)=>b.price/b.high-a.price/a.high)
 const fast=ranked.sort((a,b)=>b.gain-a.gain||b.volume-a.volume)
 const chosen=[...new Set([...fast.slice(0,10),...near,...fast])].slice(0,16)
 return {prices:{at:now,prices},count:Object.keys(prices).length,liquid:liquid.length,chosen}
}
function scanCandles(rows,now){
 const a=rows.filter(k=>+k[6]<now).map(k=>({t:+k[0],o:+k[1],h:+k[2],l:+k[3],c:+k[4],end:+k[6],v:+k[7],b:+k[10]}))
 if(a.length<32||now-a.at(-1).end>scanStep||a.some((k,i)=>!Object.values(k).every(Number.isFinite)||k.t%scanStep||k.end!==k.t+scanStep-1||i&&k.t!==a[i-1].t+scanStep||k.l<=0||k.l>Math.min(k.o,k.c)||k.h<Math.max(k.o,k.c)||k.v<=0||k.b<0||k.b>k.v))return null
 return a
}
export function radarFacts(q,detail,btc,now){
 const a=scanCandles(detail?.bars||[],now),base=scanCandles(btc||[],now)
 if(!a||!base)return null
 const k=a.at(-1),prior=a.slice(-25,-1),recent=a.slice(-3)
 const resistance=Math.max(...prior.map(b=>b.h)),flow=100*radarMean(recent.map(b=>b.b))/radarMean(recent.map(b=>b.v))
 const volume=k.v/radarMean(prior.map(b=>b.v))
 const position=(k.c-k.l)/(k.h-k.l||1)
 const change=radarChange(k.c,a.at(-4).c),relative=change-radarChange(base.at(-1).c,base.at(-4).c)
 const distance=radarChange(k.c,resistance)
 const open=(detail.oi||[]).filter(v=>v.symbol===q.symbol&&+v.timestamp<=now&&+v.sumOpenInterest>0)
 const tail=open.at(-1),start=open.find(v=>+v.timestamp===+tail?.timestamp-3*scanStep)
 const oi=start&&now-tail.timestamp<=2*scanStep?roundRadar(radarChange(+tail.sumOpenInterest,+start.sumOpenInterest)):null
 const checks=[
  [distance>=0&&distance<=2&&q.price>=resistance,'未站稳前两小时高点或已涨离超过 2%'],
  [change>0&&change<5&&relative>=.3,'15 分钟相对 BTC 不够强或短线过热'],
  [volume>=1.8,'5 分钟成交额不足均值 1.8 倍'],
  [flow>=55&&recent.filter(b=>b.b/b.v>.5).length>=2,'主动买盘未持续占优'],
  [position>=.7&&k.c>k.o,'收盘承接不足'],
  [oi!=null&&oi>=.5,oi==null?'缺少有效持仓数据':oi<0?'持仓减少，可能是空头回补':'未平仓量增幅不足 0.5%'],
  [Number.isFinite(q.fee)&&Math.abs(q.fee)<=.05,'资金费率过热或缺失']
 ]
 const missing=checks.filter(c=>!c[0]).map(c=>c[1])
 return {symbol:q.symbol,at:k.end+1,price:k.c,resistance,volume:roundRadar(volume),flow:roundRadar(flow),oi,fee:q.fee,
  change:roundRadar(change),relative:roundRadar(relative),distance:roundRadar(distance),missing,passed:checks.length-missing.length,
  candles:a.slice(-12).map(v=>[v.o,v.h,v.l,v.c,Math.round(v.v),roundRadar(v.b/v.v)])}
}
export function radarOutcome(item,bars,now){
 const start=(Math.floor(item.at/scanStep)+1)*scanStep
 if(now<start+6*scanStep)return null
 const slice=bars.filter(k=>+k[0]>=start&&+k[0]<start+6*scanStep)
 if(slice.length!==6||slice.some((k,i)=>+k[0]!==start+i*scanStep||+k[6]!==+k[0]+scanStep-1||!(+k[3]>0&&+k[2]>=Math.max(+k[1],+k[4])&&+k[3]<=Math.min(+k[1],+k[4]))))return null
 const entry=+slice[0][1],close=+slice.at(-1)[4]
 return {start,entry,close,change:roundRadar(radarChange(close,entry)),worst:roundRadar(radarChange(Math.min(...slice.map(k=>+k[3])),entry)),lost:slice.some(k=>+k[4]<item.resistance)}
}
export function radarDecode(raw){
 const r=JSON.parse(raw.trim().replace(/^\x60{3}(json)?\s*/i,'').replace(/\x60{3}$/,''))
 if(!['WATCH','REJECT'].includes(r.verdict)||!['evidence','counter'].every(k=>typeof r[k]==='string'&&r[k].trim()&&r[k].length<=220))throw Error('分析格式无效')
 return {verdict:r.verdict,evidence:r.evidence,counter:r.counter}
}
async function radarReview(env,item){
 if(!env.SILICONFLOW_API_KEY)throw Error('缺少模型密钥')
 const model=env.PULSE_MODEL||'XingChenAGI/Xing4.1-Preview'
 const prompt='对币安永续启动异动做中文证据审查。收益、费率、OI和买方占比均为百分数，volume是成交额倍数，candles为12根已收盘5分钟线[开高低收,成交额,主动买入比例]。用K线和持仓解释主动需求或回补等可能机制，不可断言主力身份意图、必涨、收益，不给买卖指令。缺条件只能REJECT，条件齐全且支持持续需求才WATCH。仅输出JSON {"verdict":"WATCH或REJECT","evidence":"关键观察及推断，60字内","counter":"最有力的其他解释与反证，60字内"}。'+JSON.stringify(item)
 const r=await fetch('https://api.siliconflow.cn/v1/messages',{method:'POST',headers:{Authorization:'Bearer '+env.SILICONFLOW_API_KEY,'Content-Type':'application/json','anthropic-version':'2023-06-01'},body:JSON.stringify({model,max_tokens:380,temperature:.1,thinking:{type:'disabled'},messages:[{role:'user',content:prompt}]}),signal:AbortSignal.timeout(35000)})
 if(!r.ok)throw Error('模型 HTTP '+r.status)
 const body=await r.json()
 return {...radarDecode(body.content.filter(x=>x.type==='text').map(x=>x.text).join('')),model:body.model||model}
}
async function radarRemote(env,symbols){
 if(env.radarMarket)return env.radarMarket(symbols)
 if(!env.BINANCE_PROXY||!env.BINANCE_PROXY_SECRET)throw Error('行情中继未配置')
 const url=env.BINANCE_PROXY.replace(/\/$/,'')+'/radar?symbols='+encodeURIComponent(symbols||'')
 const r=await fetch(url,{headers:{'x-proxy-secret':env.BINANCE_PROXY_SECRET},signal:AbortSignal.timeout(45000)})
 if(!r.ok)throw Error('行情中继 HTTP '+r.status)
 return r.json()
}
export async function radarStatus(db){
 const state=await db.prepare('SELECT snapshot,error FROM radar_state WHERE id=1').first()
 const alerts=await db.prepare('SELECT item,outcome FROM radar_alerts ORDER BY id DESC LIMIT 20').all()
 return {scan:JSON.parse(state?.snapshot||'null'),error:state?.error,alerts:alerts.results.map(r=>({...JSON.parse(r.item),outcome:JSON.parse(r.outcome||'null')}))}
}
export async function tickRadar(env,{now=Date.now,review=radarReview,market=radarRemote}={}){
 const db=env.DB,at=now(),slot=Math.floor(at/scanStep)
 const stmt=(sql,...args)=>db.prepare(sql).bind(...args)
 await db.exec(scanSchema)
 await db.prepare('INSERT OR IGNORE INTO radar_state(id,slot) VALUES(1,0)').run()
 const state=await db.prepare('SELECT * FROM radar_state WHERE id=1').first()
 if(state.slot>slot)return
 let snapshot=JSON.parse(state.snapshot||'null')
 if(state.slot<slot){
  const locked=await stmt('UPDATE radar_state SET slot=? WHERE id=1 AND slot<?',slot,slot).run()
  if(!locked.meta.changes)return
  try{
   const pool=radarPool(await market(env,''),JSON.parse(state.prices||'null'),at)
   const due=await stmt('SELECT id,item,symbol FROM radar_alerts WHERE outcome IS NULL AND at<=? AND at>? ORDER BY id LIMIT 5',at-6*scanStep,at-59*scanStep).all()
   const symbols=[...new Set(['BTCUSDT',...pool.chosen.map(v=>v.symbol),...due.results.map(v=>v.symbol)])]
   const detail=await market(env,symbols.join(','))
   for(const row of due.results){
    const result=radarOutcome(JSON.parse(row.item),detail[row.symbol]?.bars||[],at)
    if(result)await stmt('UPDATE radar_alerts SET outcome=? WHERE id=? AND outcome IS NULL',JSON.stringify(result),row.id).run()
   }
   const facts=pool.chosen.map(q=>radarFacts(q,detail[q.symbol],detail.BTCUSDT?.bars,at)).filter(Boolean)
    .sort((a,b)=>b.passed-a.passed||b.relative-a.relative)
   if(!facts.length)throw Error('已收盘 K 线不足或行情过期')
   const recent=await stmt('SELECT symbol FROM radar_alerts WHERE at>?',at-12*scanStep).all()
   const pick=facts.find(r=>r.passed>=4&&!recent.results.some(x=>x.symbol===r.symbol))
   snapshot={at,slot,count:pool.count,liquid:pool.liquid,requested:pool.chosen.length,checked:facts.length,
    rows:facts.slice(0,6),pick:pick?.symbol||null,pending:!!pick}
   if(pick&&!snapshot.rows.includes(pick))snapshot.rows.push(pick)
   await stmt("UPDATE radar_state SET snapshot=?,prices=?,error='' WHERE id=1 AND slot=?",JSON.stringify(snapshot),JSON.stringify(pool.prices),slot).run()
  }catch(e){
   await stmt('UPDATE radar_state SET error=? WHERE id=1 AND slot=?','扫描失败 · '+e.message.slice(0,120),slot).run()
   return
  }
 }
 if(!snapshot?.pending||snapshot.slot!==slot||now()-snapshot.at>=scanStep)return
 // Events take priority. Reserve one provider minute across Worker instances.
 const reserved=await stmt("UPDATE event_agent SET state=json_set(state,'$.nextModelAt',?) WHERE id=1 AND COALESCE(json_extract(state,'$.nextModelAt'),0)<=?",now()+60000,now()).run()
 if(!reserved.meta.changes)return
 const item=snapshot.rows.find(v=>v.symbol===snapshot.pick)
 snapshot.pending=false
 try{
  const analysis=await review(env,item)
  item.analysis=analysis
  const time=now()
  if(!item.missing.length&&analysis.verdict==='WATCH'&&time-item.at<scanStep&&Math.floor(time/scanStep)===slot){
   item.alerted=time
   await stmt('INSERT INTO radar_alerts(symbol,at,item) VALUES(?,?,?)',item.symbol,time,JSON.stringify({...item,barEnd:item.at,at:time})).run()
  }
 }catch(e){snapshot.modelError='AI 复核未完成 · '+e.message.slice(0,90)}
 await stmt('UPDATE radar_state SET snapshot=? WHERE id=1 AND slot=?',JSON.stringify(snapshot),slot).run()
}
