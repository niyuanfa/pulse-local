const paper={coin:0,live:null,past:null,hist:false,team:'ai',sel:0,view:'fills',day:'',err:'',busy:false,attempt:0}
const pRun=()=>paper.hist?paper.past:paper.live
const pSide=d=>d>0?'买入':'卖出'
const pNum=v=>'<b class="'+color(v)+'">'+sign(v)+fm(v)+'</b>'
const pBtn=(k,label,active)=>'<button data-paper="'+k+'" class="'+(active?'active':'')+'">'+label+'</button>'
function pOptions(items,sel){return items.map(([v,s])=>'<option value="'+v+'" '+(String(sel)===String(v)?'selected':'')+'>'+s+'</option>').join('')}
function pPosition(book){return book.pos?[...book.trades,book.pos]:book.trades}
function pChosen(book){return pPosition(book).find(x=>x.ts===paper.sel)||book.pos}
function pPrice(r){
 return !r.history&&idx===paper.coin&&tf==='4h'&&streamActive&&!waitingGap&&data.live&&!opts.demo&&last(data.ks)?.t===last(r.chart)[0]?last(data.ks).c:r.mark
}
function pFloat(book,px){return book.pos?(px-book.pos.avg)*book.pos.qty*book.pos.d:0}
function pUrl(path='',q=''){return '/api/paper'+path+'?symbol='+symbol()+q}
function paperBrief(book,hist){
 const pos=book.pos,e=last(book.signals)
 const levels=(entry,take,stop)=>'<div class="planEffects"><span>参考价 <b>'+price(entry)+'</b></span><span>止盈 <b class="up">'+price(take)+'</b></span><span>止损 <b class="down">'+price(stop)+'</b></span></div>'
 const status=pos?maSide(pos.d)+' · '+fm(pos.qty,6)+' '+coins[idx]:'空仓'
 const holding=pos?levels(pos.avg,pos.take,pos.stop).replace('参考价','持仓均价'):'<div class="hint">等待 4h 双均线信号。至少 15 个相似样本中有 8 个支持，且通过强平距离检查，才会模拟开仓。</div>'
 const decision=e?(e.ok?'当时模拟开仓':!e.safe?'跳过 · 强平距离不足':'跳过 · 支持票不足'):'暂无信号'
 return '<section class="panel paperBrief"><div><h2>'+ic('activity',18)+(hist?'回放结束时':'当前模拟持仓')+' · '+coins[idx]+'/USDT '+chip(status,pos?color(pos.d):'blue')+'</h2>'+holding+'</div>'+
 '<div><h2>'+ic('brain',18)+'最近一次 AI 决策 '+chip(decision,e?.ok?'blue':'gold')+'</h2>'+
 (e?'<div class="hint">'+maTime(e.ts)+' · '+esc(e.kind)+' · '+maSide(e.d)+' · 相似样本支持 '+e.vote.hits+' / '+e.vote.n+'</div>'+levels(e.entry,e.take,e.stop):'<div class="hint">当前账本中还没有可评估的入场信号。</div>')+'</div></section>'
}
function paperPage(){
 const r=pRun(),hist=paper.hist
 const top=deskPicker()+'<div class="pHead"><div class="row wrap"><h2>'+ic('activity',20)+''+coins[idx]+' 双均线模拟交易</h2>'+chip('仅模拟','blue')+'</div><div class="times">'+pBtn('live','实时测试',!hist)+pBtn('past','近 60 天回放',hist)+'</div><div class="row"><button class="linky" data-paper="rules">交易规则</button><button class="secondary" data-paper="sync">'+ic('refresh',15)+' 同步账本</button></div></div>'
 const warning=paper.err?'<div class="pHint">'+paper.err+'</div>':''
 const box='<div id="paper"><section class="panel">'+top+warning
 if(!r)return box+'<div class="empty">'+(paper.err?'暂时读不到模拟账本，请稍后同步。':'正在读取云端模拟账本…')+'</div></section></div>'
 const key=paper.team,b=r[key],a=r.ai,c=r.base,pos=pChosen(b),px=pPrice(r),float=pFloat(b,r.markPrice||px),equity=b.cash+float
 const stat=(title,value,desc,id='')=>'<div><span>'+title+'</span><strong id="'+id+'">'+value+'</strong><small>'+desc+'</small></div>'
 const info=hist?'历史回放 · 独立于前向测试，不计入日报':(Date.now()-r.at>15120000?'账本延迟 · 请同步':opts.demo?'云端真实行情快照 · 本地演示行情不参与':'前向测试 · 只统计启动后的交易')
 const header='<div class="pInfo">'+info+'　|　'+maTime(r.start)+' 至 '+maTime(r.at)+'（北京时间）</div><div class="pLev row wrap"><b>逐仓杠杆</b><select aria-label="模拟杠杆" onchange="paperSync(true,+this.value)">'+pOptions([1,2,3,5,10,20,50].map(x=>[x,x+' ×']),r.lev)+'</select><span class="small">'+(hist?'回放整体按该倍数重算，实时只影响新仓':'仅应用于后续新仓')+' · 维持率估算 '+fm(r.mm*100,1)+'%</span></div><div class="between" style="margin-top:14px"><div class="times">'+pBtn('ai','AI 筛选组',key==='ai')+pBtn('base','原策略组',key==='base')+'</div><span class="small">每组初始 10,000 USDT　·　'+(b.pos?maSide(b.pos.d)+'持仓':'空仓')+'</span></div><div class="pStat">'+
 stat('账户权益 · USDT',fm(equity),'含持仓浮动盈亏','pEq')+stat('累计净盈亏',pNum(equity-10000),'已扣交易成本','pNet')+stat('平均盈亏比',fm(b.payoff),b.payoff==null?'需同时有盈利和亏损':'平均盈利 / 平均亏损')+stat('盈利因子',fm(b.factor),'总盈利 / 总亏损')+stat('平仓胜率',b.winRate==null?'—':fm(b.winRate,1)+'%',b.closed+' 笔 · '+b.wins+' 胜 '+b.losses+' 负')+stat('最大回撤',fm(b.dd)+'%','按 4h 收盘及快照')+'</div></section>'
 const positions=pPosition(b).reverse()
 const picks=[[0,b.pos?'当前持仓':'最新行情'],...positions.filter(p=>p.closeTs).map(p=>[p.ts,maTime(p.ts).slice(5)+' · '+maSide(p.d)+' '+sign(p.net)+fm(p.net)])]
 const chart='<div class="grid"><section class="panel"><div class="pChartHead">'+icon(idx)+'<h2>'+coins[idx]+'/USDT</h2>'+chip('永续 · 4h','blue')+'<strong id="pMark">'+(pos?.closeTs?'平仓 '+price(pos.close):price(px))+'</strong><select aria-label="查看持仓或历史交易" onchange="paper.browse=false;paper.offset=0;paper.sel=+this.value;render()">'+pOptions(picks,paper.sel)+'</select></div><canvas class="pChart" aria-label="模拟交易买卖点和止盈止损线"></canvas>'+
 (pos?'<div class="pLevel"><b class="blue">'+maSide(pos.d)+'均价 '+price(pos.avg)+'</b><b class="up">止盈 '+price(pos.take)+'</b><b class="down">止损 '+price(pos.stop)+'</b><span>'+(pos.closeTs?'已平仓 '+price(pos.close):fm(pos.qty,6)+' '+coins[idx])+'</span></div>':'<div class="pLevel"><span>暂无持仓，开仓后显示入场、止盈和止损线。</span>'+(hist?pBtn('example','查看原策略最近一笔 ↗'):pBtn('past','查看历史交易 ↗'))+'</div>')+
 '<div class="pInfo">拖动回看 · 双击复位　深色 价格　橙色 MA20　蓝色 EMA20　<span class="up">▲ 买入</span>　<span class="down">▼ 卖出</span>　'+(pos?('逐仓 '+pos.lev+'× · 保证金 '+fm(pos.margin)+' · 预估强平 '+price(pos.liq)+'<br>')+(pos.closeTs?'已平仓 · ':'')+maTime(pos.ts)+' 开仓，滚仓 '+pos.adds+' 次':'日线'+maSide(r.trend)+' · 六线宽度 '+fm(r.width)+'%')+'</div></section>'
 const compare=(label,fn)=>'<span>'+label+'</span><b>'+fn(a)+'</b><b>'+fn(c)+'</b>'
 const side='<section class="panel">'+head('cash','两组对照',chip(hist?'历史回放':'账本快照','blue'))+'<div class="pCompare"><span>USDT</span><b class="blue">AI 筛选</b><b>原策略</b>'+compare('累计净盈亏',x=>pNum(x.equity-10000))+compare('平仓净额',x=>pNum(x.realized))+compare('持仓浮盈亏',x=>pNum(x.equity-x.cash))+compare('手续费',x=>fm(x.fees))+compare('净资金支出',x=>fm(x.funding,4))+compare('滑点成本',x=>fm(x.slippage))+compare('占用保证金',x=>fm(x.pos?.margin||0))+compare('开仓 / 信号',x=>(x.closed+Number(!!x.pos))+' / '+x.checked)+compare('平均盈亏比',x=>fm(x.payoff))+compare('最大回撤',x=>fm(x.dd)+'%')+'</div><div class="pHint"><b>'+r.status+'</b><br>AI 组拦截 '+a.skipped+' 个信号，较原策略差额 '+pNum(a.equity-c.equity)+' USDT。'+(Math.min(a.closed,c.closed)<20?'平仓样本少，暂不判断优劣。':'')+'</div></section></div>'
 const fills=b.ledger.slice().reverse().map(e=>[maTime(e.ts),'<b class="'+color(e.side)+'">'+pSide(e.side)+' · '+e.type+'</b>',price(e.price),fm(e.qty,6),price(e.take),price(e.stop),fm(e.fee,4),e.net==null?'—':pNum(e.net),e.reason,pBtn('loc'+e.ts,'定位 ↗',false)])
 const signals=b.signals.slice().reverse().map(e=>[maTime(e.ts),maDir(e.d),e.kind,price(e.entry),price(e.take),price(e.stop),e.vote.hits+' / '+e.vote.n,e.ok?'模拟开仓':!e.safe?'强平距离不足':'AI 跳过'])
 const days=Object.keys(b.days).reverse(),date=days.includes(paper.day)?paper.day:days[0]
 const daily=table(['分组','日初权益','期末权益','当日盈亏','已平仓净额','浮盈亏','手续费','平仓数','平均盈亏比','盈利因子','累计盈亏'],[a,c].map((x,i)=>{const d=x.days[date];return [i?'原策略':'AI 筛选',fm(d.begin),fm(d.equity),pNum(d.net),pNum(d.realized),pNum(d.floating),fm(d.fees),d.closed,fm(d.payoff),fm(d.factor),pNum(d.total)]}))
 const tabs='<section class="panel"><div class="between" style="margin-bottom:16px"><div class="times">'+pBtn('fills','买卖记录 '+fills.length,paper.view==='fills')+pBtn('signals','信号决策 '+signals.length,paper.view==='signals')+pBtn('daily','每日盈亏',paper.view==='daily')+'</div><div class="row wrap">'+(paper.view==='daily'?'<select aria-label="日报日期" onchange="paper.day=this.value;render()">'+pOptions(days.map((day,i)=>[day,day+(!i?' · 截至快照':'')]),date)+'</select>':'')+'<button class="pExport" data-paper="csv">导出 CSV ↓</button></div></div>'
 return box+header+(key==='ai'?paperBrief(a,hist):'')+chart+side+tabs+(paper.view==='daily'?daily:paper.view==='fills'?table(['北京时间','操作','成交价','数量（币）','止盈','止损','手续费','平仓净额','依据','图表'],fills):table(['北京时间','方向','信号','参考价','止盈','止损','AI 支持票','决策'],signals))+'<div class="pInfo">按北京时间自然日统计，末日数据以快照为准。每次成交计入 0.05% 手续费和 0.02% 滑点，'+(r.hasRates?'已计可用资金费。':'资金费暂缺。')+(r.hasMark?'标记价模拟强平，按固定维持率估算。':'标记价暂缺，强平未校验。')+'模拟表现不代表未来收益。</div></section></div>'
}
function paperDraw(){
 const el=$('.pChart'),r=pRun()
 if(!el||!r)return
 const b=r[paper.team],p=paper.browse?null:pChosen(b),all=r.chart.map(([t,o,h,l,c])=>({t,o,h,l,c})),w=el.clientWidth,h=el.clientHeight
 if(!w)return
 const scale=window.devicePixelRatio||1,ctx=el.getContext('2d')
 el.width=w*scale;el.height=h*scale;ctx.scale(scale,scale)
 if(!r.history){const k=last(all);k.c=pPrice(r);k.h=Math.max(k.h,k.c);k.l=Math.min(k.l,k.c)}
 const lines=[maSma(all,20),ema(all,20)]
 const id=t=>all.findIndex(k=>t>=k.t&&t<k.t+14400000)
 const anchor=[r.asset,paper.team,r.history,paper.sel].join('-')
 if(paper.anchor!==anchor){paper.browse=false;paper.offset=0;paper.anchor=anchor}
 const end=p?.closeTs?Math.min(all.length,id(p.closeTs)+10):all.length-(p?0:paper.offset||0)
 const first=Math.max(0,Math.min(end-(w<490?42:88),p?id(p.ts)-13:end))
 const bars=all.slice(first,end),n=bars.length
 if(!n)return
 const fills=b.ledger.filter(e=>e.barTime>=bars[0].t&&e.barTime<=last(bars).t&&(!p||e.ts>=p.ts&&e.ts<=(p.closeTs||Infinity)))
 const part=p?b.ledger.filter(e=>e.ts>=p.ts&&e.ts<=(p.closeTs||Infinity)):[]
 const vals=[...bars.flatMap(k=>[k.h,k.l]),...part.flatMap(e=>[e.stop,e.take,e.avg]),...lines.flatMap(a=>a.slice(first,end).filter(Number.isFinite))]
 const high=Math.max(...vals),low=Math.min(...vals),right=w-(p?103:71),dx=right/n,x=i=>dx*(i+.5),y=v=>30+(high-v)/Math.max(.01,high-low)*(h-82)
 function line(x1,y1,x2,y2,c,size=1,dash=[]){ctx.strokeStyle=c;ctx.lineWidth=size;ctx.setLineDash(dash);ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();ctx.setLineDash([])}
 function label(txt,left,top,c,align='left'){ctx.fillStyle=c;ctx.textAlign=align;ctx.font='11px Arial,sans-serif';ctx.fillText(txt,left,top)}
 for(let i=0;i<=5;i++){
  const v=low+(high-low)*i/5
  line(0,y(v),right,y(v),'#ebeff5');if(!p)label(price(v),right+6,y(v)+4,'#78859b')
 }
 bars.forEach((k,i)=>{
  const u=x(i)
  if(i)line(x(i-1),y(bars[i-1].c),u,y(k.c),'#344966',1.8)
  if(i%Math.ceil(n/(w<460?3:6))===0)label(maTime(k.t).slice(5,10),u,h-9,'#76849b')
 })
 lines.forEach((a,j)=>{for(let i=1;i<n;i++)if(a[first+i-1]!=null)line(x(i-1),y(a[first+i-1]),x(i),y(a[first+i]),j?'#3865fa':'#d69222',1.45)})
 if(p){
  const levels=[['均价','avg','#315ff5'],['止盈','take','#008968'],['止损','stop','#e6475e']].sort((a,b)=>p[b[1]]-p[a[1]])
  let lastY=-10
  levels.forEach(([name,key,c],i)=>{
   const price=p[key],target=Math.min(h-38-(2-i)*22,Math.max(y(price),lastY+22));lastY=target
   const phases=part.filter(e=>e.type!=='平仓')
   phases.forEach((e,j)=>{
    const py=y(e[key]),start=Math.max(0,x(id(e.barTime)-first)),to=phases[j+1]?x(id(phases[j+1].barTime)-first):right
    line(start,py,to,py,c,1.25,[5,3])
    if(j)line(start,y(phases[j-1][key]),start,py,c,1,[3,2])
   })
   line(right,y(price),right+7,target,c);ctx.fillStyle=c;ctx.fillRect(right+7,target-9,96,18);label(name+' '+fm(price,[2,2,2,2,4,5,4,3,3,4][idx]),right+54,target+4,'white','center')
  })
 }
 for(const e of fills){
  const i=id(e.barTime)-first,c=e.side>0?'#00896e':'#df3854'
  if(!bars[i])continue
  const yy=y(e.price)
  ctx.beginPath();ctx.arc(x(i),yy,3.7,0,Math.PI*2);ctx.fillStyle=c;ctx.fill();ctx.strokeStyle='white';ctx.stroke()
  label(e.side>0?'▲买':'▼卖',x(i),e.side>0?y(bars[i].l)+15:y(bars[i].h)-8,c,'center')
 }
}
function paperDrag(){
 const el=$('.pChart'),r=pRun()
 if(!el||!r)return
 const b=r[paper.team]
 dragPlot(el,()=>el.clientWidth<490?42:88,n=>{
  if(pChosen(b))paper.browse=true
  paper.offset=clamp((paper.offset||0)+n,0,r.chart.length-(el.clientWidth<490?42:88));paperDraw()
 },()=>{paper.offset=0;paper.browse=false;paperDraw()})
}
function paperOpen(){
 history.replaceState(null,'','?coin='+coins[idx]+'#paper')
 const changed=paper.coin!==idx
 if(changed)Object.assign(paper,{browse:false,offset:0,coin:idx,live:null,past:null,sel:0,err:'',busy:false,attempt:0,day:''})
 if(changed||tf!=='4h'||data.live&&last(data.ks).t%14400000){tf='4h';reset()}else render()
 window.scrollTo(0,0);paperFetch()
}
async function paperFetch(){
 const pair=symbol()
 try{
  const r=await get(pUrl('',paper.hist?'&mode=history':''),14000)
  if(pair!==symbol())return
  if(!r.ai)throw Error()
  if(r.history){paper.past=r;if(!paper.sel&&paper.team==='base'&&!r.base.pos)paper.sel=last(r.base.trades)?.ts||0}
  else if(!paper.live||r.at>=paper.live.at)paper.live=r
  paper.err=''
 }catch{if(pair!==symbol())return;paper.err='云端快照读取失败，等待重新同步。'}
 if(tab===5){render();if(!paper.hist&&opts.auto&&Date.now()-paper.attempt>25000)paperSync()}
}
async function paperSync(manual=false,leverage){
 const pair=symbol()
 if(paper.busy){if(leverage){toast('正在同步，请稍后修改杠杆');render()}return}
 paper.attempt=Date.now()
 if(opts.demo){if(manual)toast('演示行情不会写入账本');render();return}
 paper.busy=true
 try{
  const [four,daily,markBars]=await Promise.all(['klines','klines','markPriceKlines'].map(async (path,i)=>(await market('/fapi/v1/'+path+'?symbol='+pair+'&interval='+(i===1?'1d':'4h')+'&limit=499')).map(k=>k.slice(0,6).map(Number))))
  const rates=await deskRates(pair)
  if(pair!==symbol()||opts.demo)return
  const req=await fetch(pUrl('/sync'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({at:Date.now(),symbol:pair,four,daily,markBars,rates,leverage}),signal:AbortSignal.timeout(18000)})
  if(pair!==symbol())return
  if(!req.ok)throw Error()
  const next=await req.json()
  if(pair!==symbol())return
  if(leverage&&next.lev!==leverage)throw Error()
  if(!next.ai||Date.now()-next.at>120000)throw Error()
  paper.live=next;paper.err=''
  if(paper.hist&&manual)await paperFetch()
  if(manual)toast(leverage?'后续新仓将使用 '+leverage+'×':'模拟账本已同步')
 }catch{if(pair!==symbol())return;paper.err='本次行情同步未完成，仅展示已保存的快照。'}
 finally{if(paper.coin===coins.indexOf(pair.slice(0,-4)))paper.busy=false;if(tab===5)render()}
}
function paperTick(){
 if(paper.hist||!paper.live||!$('.pChart'))return
 const r=paper.live,b=r[paper.team],px=pPrice(r),eq=b.cash+pFloat(b,r.markPrice||px)
 if(!pChosen(b)?.closeTs)$('#pMark').textContent=price(px);$('#pEq').textContent=fm(eq);$('#pNet').innerHTML=pNum(eq-10000)
 paperDraw()
 const p=r.base.pos
 if(opts.auto&&Date.now()-paper.attempt>6000&&(last(data.ks).t>last(r.chart)[0]||p&&((px-p.stop)*p.d<=0||(px-p.take)*p.d>=0)))paperSync()
}
function paperAction(action){
 paper.browse=false;paper.offset=0
 if(action==='sync')return paperSync(true)
 if(action==='rules')return modal('模拟交易规则','<div class="note">每币独立测试 USDT 永续。每组 10,000 USDT，独立于双均线页的自定义参数。运行期间不连接交易账户。</div><p>MA 与 EMA 各取 20、60、120 周期。六线宽度连续两根不超过 2%，再观察连续两根 4h 收盘突破和首次回踩，已收盘日线须同向。</p><p>原策略按信号模拟交易。AI 组用 K 近邻模型比较动量、均线、价格偏离和波动特征。从当时已有结果的历史片段取 15 个邻居，若至少 8 个在随后 12 小时同向涨跌幅超过双边成本，才接受开仓。票数不代表胜率。两组共用信号序列、止盈和退出规则。</p><p>初始风险预算为权益 0.5%，首仓保证金最多占 60%。杠杆只调整新仓的保证金和名义上限。预计止损与强平间距不足入场价 0.3% 时跳过。历史资金费按 K 线内先结算再退出估算，费用从账户现金扣减。同时碰到止损及预估强平时，开盘已穿强平价按强平，否则按止损。止损在密集区或双 20 线外留 0.2%，目标为初始风险的 3 倍。浮盈到 1R、2R 且收盘满足条件，各加首仓数量 25%，按策略均价与手续费收紧止损。滑点可能使保护止损仍有亏损。入场依据失效也会平仓。</p><p>按信号收盘价加不利滑点模拟成交。盘中以首次记录的触价为准，补算同根同时触及止盈和止损时优先止损，跳空可能超过预算。关闭页面后按 4h 快照补算，无法还原逐笔顺序。最大回撤按收盘和最新快照计算。无足够样本的比率显示为 —。</p>')
 if(action==='csv'){
  const rows=[...document.querySelectorAll('#paper tr')].map(tr=>[...tr.cells].map(c=>'"'+c.innerText.replaceAll('"','""')+'"').join(','))
  if(rows.length<2)return toast('暂无可导出的记录')
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+rows.join('\r\n')],{type:'text/csv;charset=utf-8'}));a.download='Pulse-'+(paper.hist?'回放':'模拟')+'-'+paper.team+'-'+paper.view+'-'+($('#paper select[aria-label="日报日期"]')?.value||maTime(pRun().at).slice(0,10))+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);return
 }
 if(action==='past'||action==='live'){
  paper.hist=action==='past';paper.team=paper.hist?'base':'ai';paper.sel=paper.hist?last(paper.past?.base.trades||[])?.ts||0:0;paper.day='';paper.view='fills';paper.err='';render();paperFetch();return
 }
 if(action==='ai'||action==='base'||action==='example'){
  paper.team=action==='ai'?'ai':'base';const b=pRun()[paper.team];paper.sel=paper.hist&&!b.pos?last(b.trades)?.ts||0:0
  if(action==='example'&&!paper.sel&&!b.pos)toast('当前区间没有历史成交')
 }else if(action.startsWith('loc')){
  const ts=+action.slice(3);paper.sel=pPosition(pRun()[paper.team]).find(p=>p.ts<=ts&&(!p.closeTs||p.closeTs>=ts))?.ts||0
 }else paper.view=action
 render()
 if(action.startsWith('loc'))$('.pChart').scrollIntoView({block:'center',behavior:'smooth'})
}
