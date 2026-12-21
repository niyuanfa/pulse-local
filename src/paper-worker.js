async function paperAPI(request,env,url){
 const db=env?.DB
 if(!db)return response({error:'NO_STORE'},503)
 const path=url.pathname
 const symbol=url.searchParams.get('symbol')||'BTCUSDT',id=paperCoins.indexOf(symbol)+1
 if(!id)return response({},404)
 const select=()=>db.prepare('SELECT rev, snapshot FROM paper_session WHERE id=?').bind(id).first()
 const prev=await select()
 let state=prev?JSON.parse(prev.snapshot):null
 if(path==='/api/paper/sync'&&request.method==='POST'){
  if(!request.headers.get('content-type')?.includes('application/json')||request.headers.get('sec-fetch-site')==='cross-site')return response({},403)
  const raw=await request.text()
  if(raw.length>300000)return response({},413)
  try{
   const input=JSON.parse(raw),now=Date.now()
   if(input.symbol!==symbol||!Number.isSafeInteger(input.at)||input.at>now+5000||now-input.at>90000)throw Error('STALE')
   if(!state||state.asOf<input.at){
    const four=extendBars(state?.four,canonical(input.four,H4,input.at))
    const daily=extendBars(state?.daily,canonical(input.daily,DAY,input.at))
    if(four&&daily){
     const levs=state?.levs||[[0,3]]
     if(input.leverage!==undefined){
      if(![1,2,3,5,10,20,50].includes(input.leverage))throw Error('INPUT')
      if(levs.at(-1)[1]!==input.leverage)levs.push([now,input.leverage])
     }
     const markBars=input.markBars?extendBars(state?.markBars,canonical(input.markBars,H4,input.at)):state?.markBars
     if(input.markBars&&!markBars)throw Error('STALE')
     const incoming=input.rates||[]
     if(!Array.isArray(incoming)||incoming.length>500||incoming.some(r=>!Array.isArray(r)||r.length!==3||!r.every(Number.isFinite)||r[0]>input.at||Math.abs(r[1])>.1||r[2]<=0))throw Error('INPUT')
     const rates=Array.from(new Map([...(state?.rates||[]),...incoming].map(r=>[r[0],r])).values()).sort((a,b)=>a[0]-b[0])
     const next={symbol,levs,rates,markBars,start:state?.start??input.at,asOf:input.at,four,daily,marks:state?.marks??{}}
     const result=paperRun(next)
     next.ledger={ai:result.ai.ledger,base:result.base.ledger}
     const value=JSON.stringify(next)
     const update=prev?db.prepare('UPDATE paper_session SET snapshot=?,rev=rev+1 WHERE id=? AND rev=?').bind(value,id,prev.rev):db.prepare('INSERT OR IGNORE INTO paper_session(id,rev,snapshot) VALUES(?,1,?)').bind(id,value)
     const write=await update.run()
     if(write.meta.changes===1)state=next
     else state=JSON.parse((await select()).snapshot)
    }
   }
  }catch(e){return response({error:['GAP','WARMUP','PRICE','FORMAT','STALE','INPUT','MISSING'].includes(e.message)?e.message:'SYNC_FAILED'},422)}
 }else if(request.method!=='GET'||!['/api/paper','/api/paper/report'].includes(path))return response({},404)
 if(!state)return response({error:'NOT_STARTED'},404)
 const run=paperRun(state,url.searchParams.get('mode')==='history'&&path==='/api/paper')
 if(path==='/api/paper/report'){
  const day=url.searchParams.get('date')||pDate(Date.now()-DAY)
  const report=paperReport(run,day)
  return report?response(report):response({error:'NO_REPORT'},404)
 }
 if(url.searchParams.get('brief')==='1')return response({symbol,lev:run.lev,hasMark:run.hasMark,hasRates:run.hasRates,start:state.start,asOf:state.asOf,price:run.mark,signals:run.ai.checked,entries:run.ai.ledger.length,status:run.status})
 return response(run)
}
