// Independent higher-timeframe, closed-bar strategy. The guide does not specify
// numeric thresholds, so keep the implementation conventions editable.
const maFrames={'1h':['4h',3600000,14400000],'4h':['1d',14400000,86400000],'1d':['1w',86400000,604800000]}
const maDefaults={frame:'4h',entry:'both',width:2,confirm:2,pad:.2,rr:3,target:'rr',add:25,fee:.05,higher:true,alert:true}
let mc={...maDefaults,...read('dualConfig',{})}
if(!Object.hasOwn(maFrames,mc.frame))mc.frame='4h'
let dual={key:'',id:0,series:null,ref:null,lastTry:0,pending:false,model:null,error:'',selected:null,view:'all',show:100}
const maLineDefs=[['MA 20',20,'#da8a1b'],['MA 60',60,'#376bf5'],['MA 120',120,'#9754d9'],['EMA 20',20,'#da8a1b'],['EMA 60',60,'#376bf5'],['EMA 120',120,'#9754d9']]
const maTime=t=>new Date(t+28800000).toISOString().slice(0,16).replace('T',' ')
const maDir=d=>d===1?'买入开多':d===-1?'卖出开空':'等待确认'
const maSide=d=>d===1?'多头':d===-1?'空头':'中性'
const maTick=(i=idx)=>[.1,.01,.01,.01,.0001,.00001,.0001,.001,.001,.0001][i]
const maRound=(p,tick=maTick())=>+(Math.round(p/tick)*tick).toFixed(8)
function maSma(bars,n){
 let total=0
 return bars.map((b,i)=>{total+=b.c;if(i>=n)total-=bars[i-n].c;return i>=n-1?total/n:null})
}
function maSeries(bars){
 const lines=maLineDefs.map(([,n],j)=>j<3?maSma(bars,n):ema(bars,n))
 return bars.map((b,i)=>{
  const v=lines.map(a=>a[i]),lo=Math.min(...v),hi=Math.max(...v)
  return {...b,v,lo,hi,width:i<119?Infinity:(hi-lo)/b.c*100,fastLo:Math.min(v[0],v[3]),fastHi:Math.max(v[0],v[3])}
 })
}
function maReference(bars){
 const a=maSma(bars,20),e=ema(bars,20)
 return bars.map((b,i)=>({end:b.end,side:i<19?0:b.c>Math.max(a[i],e[i])?1:b.c<Math.min(a[i],e[i])?-1:0}))
}
function maPlan(rows,i,d,kind,zone,cfg,tick=maTick(),entry=rows[i].c){
 const b=rows[i],basis=kind==='回踩'?(d>0?b.fastLo:b.fastHi):(d>0?zone.lo:zone.hi)
 const stop=maRound(basis-d*Math.max(basis*cfg.pad/100,tick),tick)
 const risk=d*(entry-stop)
 if(risk<tick*.99||stop<=0)return null
 let dest=entry+d*risk*cfg.rr,method=cfg.rr+'R',fallback=false
 if(cfg.target==='zone'){
  let j=zone.index-1
  while(j>=119&&rows[j].width<=cfg.width)j--
  for(;j>=119;j--){
   if(rows[j].width>cfg.width)continue
   const edge=d>0?rows[j].lo:rows[j].hi
   if((edge-entry)*d>=tick){dest=edge;method='前密集区';break}
  }
  fallback=method!=='前密集区'
 }
 if(cfg.target==='fib'){
  const range=rows.slice(Math.max(0,zone.index-59),zone.index+1)
  const high=Math.max(...range.map(k=>k.h)),low=Math.min(...range.map(k=>k.l))
  const ext=d>0?low+1.618*(high-low):high-1.618*(high-low)
  if(ext>0&&(ext-entry)*d>=tick){dest=ext;method='斐波 1.618'}else fallback=true
 }
 const take=maRound(dest,tick)
 if(take<=0||d*(take-entry)<=0)return null
 return {i,d,kind,zone,ts:b.end+1,entry,risk,stop,take,method,fallback,rr:(take-entry)*d/risk}
}
function maProtection(d,average,fee,tick){
 const border=average*(1+d*fee)/(1-d*fee)
 return maRound((d>0?Math.ceil(border/tick):Math.floor(border/tick))*tick,tick)
}
// Position is expressed as a multiple of the initial base quantity.
function maStep(p,draft,fill,cfg,tick){
 const f=cfg.fee/100,delta=cfg.add/100,units=draft.units+delta,mean=(draft.mean*draft.units+delta*fill)/units
 const stop=maProtection(p.d,mean,f,tick)
 const tightened=p.d>0?Math.max(stop,draft.stop):Math.min(stop,draft.stop)
 if(delta<=0||p.d*(fill-tightened)<tick*.99||p.d*(p.take-fill)<=0)return null
 return {mean,units,stop:tightened,level:draft.level+1,fill}
}
function maInitial(p){return {mean:p.entry,units:1,stop:p.stop,level:0}}
function maReplay(rows,ref,cfg,tick=maTick()){
 const events=[],trades=[]
 let cursor=-1,trend=0,zone=null,attempt=null,retest=null,active=null,streak=0
 const emit=(i,p,type,px,label)=>events.push({i,ts:rows[i].end+1,d:p.d,p,type,px,label,stop:p.state.stop,mean:p.state.mean,units:p.state.units})
 function enter(i,d,kind,z){
  if(cfg.paperStart&&rows[i].end<cfg.paperStart)return
  const p=maPlan(rows,i,d,kind,z,cfg,tick)
  if(!p)return
  p.state=maInitial(p);p.steps=[];trades.push(p)
  emit(i,p,'入场',p.entry,kind+' · '+maDir(d))
  if(!active)active=p
  else {p.alternative=true;last(events).label+='（备选）'}
 }
 function exit(i,p,at,why){
  p.exit={i,price:at,why,ts:rows[i].end+1}
  emit(i,p,'离场',at,(p.d>0?'卖出平多':'买入平空')+' · '+why)
  active=null;retest=null
 }
 for(let i=119;i<rows.length;i++){
  const b=rows[i],prev=rows[i-1]
  while(cursor+1<ref.length&&ref[cursor+1].end<=b.end)cursor++
  trend=cursor>=0?ref[cursor].side:0
  const aligned=d=>!cfg.higher||trend===d
  if(active){
   const p=active,d=p.d,s=p.state
   const hitStop=d>0?b.l<=s.stop:b.h>=s.stop,hitTake=d>0?b.h>=p.take:b.l<=p.take
   const invalid=p.kind==='突破'?d*(b.c-(d>0?p.zone.hi:p.zone.lo))<=0:d*(b.c-(d>0?b.fastLo:b.fastHi))<0
   const locked=cfg.marks?.[p.ts]
   if(locked?.bar===b.t)exit(i,p,locked.price,locked.reason)
   else if(hitStop)exit(i,p,d>0?Math.min(b.o,s.stop):Math.max(b.o,s.stop),hitTake?'同根双触，按止损':s.level?'保护止损':'止损')
   else if(hitTake)exit(i,p,p.take,'止盈')
   else if(invalid)exit(i,p,b.c,'依据失效')
   else if(cfg.frame!=='1h'&&s.level<2&&aligned(d)&&d*(b.c-p.entry)>=(s.level+1)*p.risk){
    const step=maStep(p,s,b.c,cfg,tick)
    if(step){p.state=step;p.steps.push({...step,ts:b.end+1});emit(i,p,'滚仓',b.c,'第 '+step.level+' 次浮盈加仓')}
   }
  }
  if(retest){
   const {d,z,start}=retest
   const touch=d>0?b.l<=b.fastHi:b.h>=b.fastLo
   if(i-start>12||d*(b.c-(d>0?z.lo:z.hi))<=0)retest=null
   else if(touch){
    const holds=d>0?b.c>b.fastHi&&prev.c>prev.fastHi:b.c<b.fastLo&&prev.c<prev.fastLo
    if(cfg.entry!=='break'&&holds&&aligned(d)&&(!active||active.d===d)&&last(events)?.i!==i)enter(i,d,'回踩',z)
    retest=null
   }
  }
  if(zone&&i-zone.index>12){zone=null;attempt=null}
  if(!attempt&&zone&&!active&&!retest){
   const d=b.c>Math.max(zone.hi,b.hi)&&prev.c<=zone.hi?1:b.c<Math.min(zone.lo,b.lo)&&prev.c>=zone.lo?-1:0
   if(d)attempt={d,count:0,z:zone}
  }
  if(attempt){
   const {d,z}=attempt
   const ok=d>0?b.c>Math.max(b.hi,z.hi):b.c<Math.min(b.lo,z.lo)
   if(!ok)attempt=null
   else if(++attempt.count>=cfg.confirm){
    if(aligned(d)){
     if(cfg.entry!=='pull')enter(i,d,'突破',z)
     if(cfg.entry!=='break')retest={d,z,start:i}
    }
    zone=null;attempt=null
   }
  }
  streak=b.width<=cfg.width?streak+1:0
  if(streak>=2&&!attempt&&!active&&!retest)zone={index:i,hi:b.hi,lo:b.lo}
 }
 return {rows,ref,events,trades,active,retest,attempt,zone,trend,streak}
}
function maBuild(series,ref,cfg){
 return maReplay(maSeries(series),maReference(ref),cfg)
}
function maWatch(m){
 const b=last(m.rows),p=m.active,ret=m.retest
 const z=m.zone??ret?.z??p?.zone
 const recent=m.events.filter(e=>e.i===m.rows.length-1)
 const title=recent.length?last(recent).label:p?(p.d>0?'多单跟踪':'空单跟踪'):ret?'等待首次回踩':m.attempt?'突破待确认':z?'等待突破':'等待均线密集'
 const desc=p?'按已收盘 K 线跟踪，未执行真实交易。':ret?'观察双 20 线首次触及后的收盘位置。':m.attempt?'已确认 '+m.attempt.count+' / '+mc.confirm+' 根收盘。':z?'收盘突破区间和六线后，检查大周期方向。':'连续两根六线宽度不超过 '+mc.width+'% 后才观察突破。'
 return {b,z,title,desc,d:recent.length?last(recent).d:p?.d||ret?.d||m.attempt?.d||0}
}
function maKey(){return symbol()+'-'+mc.frame}
function maReady(){
 return dual.key===maKey()&&dual.model&&data.live&&!opts.demo&&!failed&&!waitingGap&&!dual.error&&Math.abs(Date.now()-data.updated)<30000&&
   last(dual.series).end+1===Math.floor(Date.now()/maFrames[mc.frame][1])*maFrames[mc.frame][1]
}
function maNotify(m,prev){
 if(!prev||!mc.alert||!opts.notify||!opts.auto||!maReady())return
 const lines=m.events.filter(e=>e.ts>prev).reverse().map(e=>maTime(e.ts)+' · 双均线 '+symbol()+' '+mc.frame+' · '+e.label+' '+price(e.px)+(e.type==='离场'?'':' · 止损 '+price(e.stop)+' · 止盈 '+price(e.p.take)))
 if(!lines.length)return
 const fresh=lines.filter(l=>!logs.includes(l))
 if(fresh.length){logs=fresh.concat(logs).slice(0,40);save('logs',logs);toast(fresh[0])}
}
async function loadDual(force=false){
 if(opts.demo||!data.live||document.hidden)return
 const key=maKey(),now=Date.now(),[upper,step,hStep]=maFrames[mc.frame]
 if(dual.key!==key){Object.assign(dual,{id:dual.id+1,key,selected:null,focus:null,series:null,model:null,ref:null,error:'',lastTry:0,pending:false})}
 if(dual.pending||(!force&&(now-dual.lastTry<12000||dual.series&&!dual.error&&last(dual.series).end+1===Math.floor(now/step)*step)))return
 const token=++dual.id
 dual.lastTry=now;dual.pending=true
 const getBars=(frame,length)=>dualBars(frame,length,force)
 try{
  const [series,ref]=await Promise.all([getBars(mc.frame,step),getBars(upper,hStep)])
  if(dual.id!==token||key!==maKey()||opts.demo)return
  const prev=dual.series?last(dual.series).end+1:0
  const model=maBuild(series,ref,mc)
  Object.assign(dual,{series,ref,model,error:''})
  maNotify(model,prev)
 }catch{
  if(dual.id===token)dual.error='币安历史数据不完整，双均线信号暂停。'
 }finally{
  if(dual.id===token){
   dual.pending=false
   if(key===maKey()&&!opts.demo)paintDual()
  }
 }
}
const maButton=(name,text,icon='',cls='linky')=>'<button class="'+cls+'" data-ma="'+name+'">'+(icon?ic(icon,16):'')+text+'</button>'
const maData=(key,value,cls='')=>'<div class="maData"><small>'+key+'</small><b class="'+cls+'">'+value+'</b></div>'
function maStatus(){
 if(opts.demo||!data.live)return '仅使用币安实盘行情，演示数据不发信号。'
 if(failed||waitingGap||Date.now()-data.updated>30000)return '行情已暂停，请刷新后查看。'
 if(dual.key===maKey()&&dual.error)return dual.error
 return '正在同步 '+mc.frame+' 与 '+maFrames[mc.frame][0]+' 已收盘 K 线…'
}
function maHome(){
 const ok=maReady(),w=ok?maWatch(dual.model):null
 return '<section class="panel maHome" id="maHome"><div class="row wrap"><h2>'+ic('line',20)+'双均线策略</h2>'+chip(mc.frame,'blue')+(w?chip(w.title,color(w.d)):'')+'</div><span class="hint">'+(w?'六线宽度 '+fm(w.b.width)+'%　·　'+maFrames[mc.frame][0]+' '+maSide(dual.model.trend)+'　·　双 20 线 '+price(w.b.fastLo)+' – '+price(w.b.fastHi):maStatus())+'</span>'+more(5,'模拟交易')+more(4,'买卖点与滚仓')+'</section>'
}
function maPriceCard(m){
 const {b,z,title,desc,d}=maWatch(m),p=m.active
 const label=z?'密集区':'当前六线范围'
 const stats=maData('六线宽度',fm(b.width)+'%',b.width<=mc.width?'up':'')+maData(maFrames[mc.frame][0]+' 方向',maSide(m.trend),color(m.trend))
 const hi=Math.max(b.hi,z?.hi??0),lo=Math.min(b.lo,z?.lo??Infinity)
 const top=price(maRound((Math.floor(hi/maTick())+1)*maTick())),bottom=price(maRound((Math.ceil(lo/maTick())-1)*maTick()))
 const track=p?'<div class="maPairs">'+maData(p.kind+'入场价',price(p.entry))+maData('模拟持仓均价',price(p.state.mean))+maData('止盈 · '+p.method,price(p.take),'up')+maData(p.state.level?'保护止损':'初始止损',price(p.state.stop),'down')+'</div><div class="hint">'+maTime(p.ts)+' 入场 · 已滚仓 '+p.state.level+' 次</div>':
 '<div class="maPairs">'+maData('买入观察价',top,'up')+maData('卖出观察价',bottom,'down')+'</div><div class="hint">'+(m.retest?'等首次触及双 20 线后收回趋势一侧。':z?'观察价随均线变化，等待 '+mc.confirm+' 根收盘确认。':'尚未形成密集区，观察价仅标示六线边界。')+'</div>'
 return '<section class="panel maSide">'+head('radar',dual.focus?'最新双均线信号':'双均线信号',maButton('rules','策略说明','info'))+
 '<div class="maState"><h3 class="'+color(d)+'">'+title+'</h3><p class="hint">'+desc+'</p></div><div class="maPairs">'+stats+'</div>'+
 '<div class="maLevels">'+kv(label,price(z?.lo??b.lo)+' – '+price(z?.hi??b.hi))+kv('双 20 线',price(b.fastLo)+' – '+price(b.fastHi))+'</div>'+
 track+'<div class="between maTools">'+maButton('plan','买卖点位','entry','pill')+maButton('roll','滚仓测算','cash','primary')+'</div></section>'
}
function maPage(){
 const valid=maReady(),m=valid?dual.model:null
 const header='<div class="maTop between wrap"><div class="row wrap"><h2>'+icon(idx,26)+coins[idx]+'/USDT · 双均线</h2><div class="times">'+Object.keys(maFrames).map(t=>'<button data-ma="frame-'+t+'" class="'+(mc.frame===t?'active':'')+'">'+t+'</button>').join('')+'</div></div><div class="row maLinks">'+more(5,'模拟交易')+maButton('config','策略参数','tune')+maButton('alarm',mc.alert&&opts.notify?(opts.auto?'提醒已开':'刷新暂停'):'开启提醒','bell',mc.alert&&opts.notify?'pill':'linky')+maButton('reload','刷新','refresh')+'</div></div>'
 if(!valid)return '<div id="maPage"><section class="panel">'+header+'<div class="empty stack"><p>'+maStatus()+'</p><div class="center">'+maButton('rules','策略说明','info','pill')+maButton('roll','滚仓测算','cash','secondary')+'</div></div></section></div>'
 const focused=m.events.find(e=>e.ts===dual.focus)
 const b=focused?m.rows[focused.i]:last(m.rows)
 const focusRow=focused?'<div class="maFocus">'+chip(focused.label,color(focused.d))+'<span>'+maTime(focused.ts)+' · '+price(focused.px)+'</span>'+maButton('detail-'+m.events.indexOf(focused),'信号详情','info')+maButton('latest','回到最新','clock','pill')+'</div>':''
 const legend=maLineDefs.map(([name,n,col],j)=>'<span style="color:'+col+'"><i class="'+(j>2?'dash':'')+'"></i>'+name+'　'+price(b.v[j])+'</span>').join('')
 const chart='<section class="panel maChart"><div class="between wrap"><h2>'+ic('line',20)+(focused?'历史信号定位':'六线走势')+'</h2><div class="times">'+[60,100,200].map(v=>'<button data-ma="count-'+v+'" class="'+(dual.show===v?'active':'')+'">'+v+' 期</button>').join('')+'</div></div>'+focusRow+'<div class="maLegend">'+legend+'</div><div class="between hint">拖动回看 · 双击复位<button class="linky" data-ma="latest">回到最新</button></div><div class="maPlot"><canvas aria-label="双均线收盘图和买卖信号"></canvas><div class="tip" hidden></div></div><div class="maKey"><span>深色线 · 收盘价</span><span><i></i> 均线密集</span><span class="up">买</span><span class="down">卖</span><span class="blue">加仓</span><span>平仓</span><span>收盘 '+time(b.end+1,true)+'</span></div></section>'
 const filtered=m.events.map((e,i)=>({...e,index:i})).reverse().filter(e=>dual.view==='all'||e.type===dual.view)
 const rows=filtered.map(e=>[maTime(e.ts),chip(e.label,e.type==='离场'?'':e.type==='滚仓'?'blue':color(e.d)),price(e.px),e.type==='离场'?'—':price(e.p.take),e.type==='离场'?'—':price(e.stop),e.p.alternative?'备选入场':e.type==='离场'?'已平仓':fm(e.units)+' 倍','<div class="row">'+maButton('locate-'+e.index,'定位','radar')+maButton('detail-'+e.index,'详情','info')+'</div>'])
 const history='<section class="panel">'+head('clock','信号记录','<div class="times">'+['all','入场','滚仓','离场'].map(v=>'<button class="'+(v===dual.view?'active':'')+'" data-ma="view-'+v+'">'+(v==='all'?'全部':v)+'</button>').join('')+'</div>')+table(['收盘时间 (UTC+8)','触发信号','参考价','止盈价','止损价','相对首仓',''],rows)+'<div class="hint">按当前参数重放最近 '+m.rows.length+' 根已收盘 K 线，前 119 根用于均线预热。历史模拟不会补发首次载入前的提醒。数量以首仓为基准，备选入场不重复开仓。</div></section>'
 return '<div id="maPage" class="stack"><section class="panel maFrame">'+header+'</section><div class="grid">'+chart+maPriceCard(m)+'</div>'+history+'</div>'
}
let maObserver=new ResizeObserver(()=>drawMA())
function mountDual(){
 maObserver.disconnect()
 const el=$('.maPlot canvas')
 if(!el)return
 maObserver.observe(el)
 dragPlot(el,()=>Math.min(dual.show,dual.model.rows.length-119),delta=>{
  dual.focus=null;dual.shift=clamp((dual.shift||0)+delta,0,Math.max(0,dual.model.rows.length-119-dual.show));drawMA()
 },()=>{dual.focus=null;dual.shift=0;paintDual()})
 el.onpointermove=e=>!e.buttons&&drawMA({x:e.offsetX,y:e.offsetY})
 el.onpointerleave=()=>drawMA()
 drawMA()
}
function paintDual(){
 if($('#maHome'))$('#maHome').outerHTML=maHome()
 if(tab===4&&$('#maPage')){$('#maPage').outerHTML=maPage();mountDual()}
}
function drawMA(pointerAt){
 const el=$('.maPlot canvas'),m=dual.model
 if(!el||!m)return
 const w=el.clientWidth,h=el.clientHeight,r=window.devicePixelRatio||1
 if(!w||!h)return
 el.width=w*r;el.height=h*r
 const c=el.getContext('2d');c.scale(r,r);c.font='12px Arial';c.textBaseline='middle'
 const focused=m.events.find(e=>e.ts===dual.focus)
 const count=Math.min(m.rows.length-119,dual.show)
 const offset=focused?clamp(focused.i-Math.floor(count*.65),119,m.rows.length-count):Math.max(119,m.rows.length-count-(dual.shift||0))
 const a=m.rows.slice(offset,offset+count),dx=(w-72)/count
 const hi=Math.max(...a.map(b=>Math.max(b.h,b.hi))),lo=Math.min(...a.map(b=>Math.min(b.l,b.lo)))
 const x=i=>(i+.5)*dx,y=p=>26+(hi-p)/(hi-lo||1)*(h-74)
 function line(x1,y1,x2,y2,col){c.beginPath();c.strokeStyle=col;c.moveTo(x1,y1);c.lineTo(x2,y2);c.stroke()}
 function textAt(s,X,Y,col,align='center'){c.textAlign=align;c.fillStyle=col;c.fillText(s,X,Y)}
 for(let j=0;j<=4;j++){const v=lo+(hi-lo)*j/4;line(0,y(v),w-72,y(v),'#e9edf6');textAt(price(v),w-1,y(v),'#74829c','right')}
 for(let i=count-4;i>=2;i-=Math.ceil(count/(w<501?3:6)))textAt(time(a[i].t,true).slice(0,mc.frame==='1h'?11:5),Math.max(30,x(i)),h-11,'#758299')
 a.forEach((b,i)=>{
  if(b.width<=mc.width){c.fillStyle='#4a79f31a';c.fillRect(dx*i,7,dx,h-34)}
 })
 c.beginPath();c.lineWidth=1.8;c.strokeStyle='#344966'
 a.forEach((b,i)=>c.lineTo(x(i),y(b.c)));c.stroke()
 maLineDefs.forEach(([,n,col],j)=>{
  c.strokeStyle=col;c.lineWidth=1.55;c.setLineDash(j<3?[]:[4,3]);c.beginPath()
  a.forEach((b,i)=>c.lineTo(x(i),y(b.v[j])));c.stroke()
 })
 c.setLineDash([]);c.lineWidth=1
 if(focused){
  const at=x(focused.i-offset)
  c.fillStyle='#386bff15';c.fillRect(at-7,4,14,h-32)
  c.setLineDash([4,4]);line(at,6,at,h-30,'#315ff5');c.setLineDash([])
 }
 m.events.forEach(e=>{
  let i=e.i-offset;if(i<0||i>=count)return
  let label=e.type==='离场'?'平':e.type==='滚仓'?'加':e.d>0?'买':'卖'
  let X=clamp(x(i),10,w-74),Y=e.d>0?y(a[i].l)+13:y(a[i].h)-13
  c.fillStyle=label==='平'?'#5b6681':label==='加'?'#315ff5':e.d>0?'#009675':'#e34459'
  c.beginPath();c.roundRect(X-9,Y-9,18,18,5);c.fill();textAt(label,X,Y,'white')
 })
 const tip=$('.maPlot .tip');tip.hidden=!pointerAt
 if(pointerAt){
  const i=clamp(Math.floor(pointerAt.x/dx),0,count-1),b=a[i]
  c.setLineDash([4,4]);line(x(i),0,x(i),h-27,'#74829c')
  tip.style.left=pointerAt.x>w/2?'2px':'auto';tip.style.right=pointerAt.x>w/2?'auto':'2px'
  tip.innerHTML='<b>'+maTime(b.end+1)+'</b>'+kv('收盘价',price(b.c))+kv('六线宽度',fm(b.width)+'%')+maLineDefs.map(([n],j)=>kv(n,price(b.v[j]))).join('')+m.events.filter(e=>e.i===i+offset).map(e=>chip(e.label,color(e.d))).join('')
 }
}
const maInput=(id,label,value,min,max,step='any')=>'<label class="maField">'+label+'<input id="mm'+id+'" type="number" inputmode="decimal" step="'+step+'" min="'+min+'" max="'+max+'" value="'+(value??'')+'"></label>'
const maSelect=(id,label,options,selected)=>'<label class="maField">'+label+'<select id="mm'+id+'">'+Object.entries(options).map(([v,k])=>'<option value="'+v+'" '+(v===String(selected)?'selected':'')+'>'+k+'</option>').join('')+'</select></label>'
function maConfig(){
 modal('双均线策略参数','<div class="hint">MA 与 EMA 各取 20、60、120。以下数值是 Pulse 的量化设置，可自行调整，修改后会重算历史信号。</div>'+
 '<div class="maForm">'+maInput('width','密集宽度上限 (%)',mc.width,.01,20)+maInput('confirm','站稳根数 (1–5)',mc.confirm,1,5,1)+maInput('pad','止损缓冲 (%)',mc.pad,0,5)+maInput('rr','固定盈亏倍数 R',mc.rr,.5,20)+maSelect('target','止盈依据',{rr:'固定赔率',zone:'前密集区',fib:'斐波那契 1.618'},mc.target)+maSelect('entry','首仓条件',{both:'突破或首次回踩',pull:'只等首次回踩',break:'只等突破'},mc.entry)+maInput('add','每次加首仓 (%)',mc.add,0,100)+maInput('fee','单边费率 (%)',mc.fee,0,1)+'</div>'+
 '<label class="switch">大周期同向过滤<input id="mmhigher" type="checkbox" '+(mc.higher?'checked':'')+'></label><div class="hint">4h 和日线最多加两次，设为 0 可禁用。目标不可用时按固定倍数计算。当前设置保存在本机。</div><div class="between">'+maButton('defaults','恢复默认','','secondary')+maButton('save','应用参数','','primary')+'</div>')
}
function maRules(){
 modal('双均线策略说明','<h3>课程框架</h3><p>MA 与 EMA 分别取 20、60、120 周期。六线聚拢后，等价格站上或跌破均线区，也可以等价格首次返回双 20 线并守住趋势方向。按入场依据失效退出。</p>'+
 '<div class="row wrap"><a href="https://youtu.be/vdCdg4MdwBs" target="_blank" rel="noreferrer">原教学视频</a>　<a href="https://ethbitbrother.com/" target="_blank" rel="noreferrer">作者课程指南 5-1</a>　<a href="https://ethbitbrother.com/faq/" target="_blank" rel="noreferrer">作者答疑</a></div>'+
 '<h3>Pulse 量化约定</h3><p>按作者公开课程笔记实现，未逐帧核对视频。以下阈值、退出与加仓细节为本站设置，没有经过收益验证。</p>'+
 '<p>六线宽度取六线最高与最低之差除以收盘价。连续两根不超过 '+mc.width+'% 后记录密集区，保留 12 根。突破要求从区间另一侧穿越边界，连续 '+mc.confirm+' 根收在密集区和全部均线以外。开启方向过滤时，用最近已收盘的上级 K 线相对该级双 20 线的位置确认方向。1h 看 4h，4h 看日线，日线看周线。</p>'+
 '<p>突破后 12 根内第一次返回双 20 线，需前后收盘都在趋势一侧。已有同向模拟仓时，这个点只列为备选。开仓价取信号收盘价。突破单收回原区间或回踩单收穿双 20 线远端，按收盘退出。</p>'+
 '<p>硬止损设在原密集区或入场时双 20 线远端之外，再留 '+mc.pad+'% 或至少一个价格单位。1R 是首仓入场价到初始止损的距离。止盈可用 '+mc.rr+'R、顺向历史密集区近端，或密集区结束时近 60 根振幅的 1.618 延伸。目标无效则退回固定赔率。触及目标或止损从下一根起判断，同根双触按止损。</p>'+
 '<p>浮盈加仓以收盘确认，按实际信号收盘价重算均价和含示例手续费的保护止损。仅当前所选币种和策略周期在页面可见且自动刷新开启时监测，入场、滚仓和离场均为模拟提醒。未计资金费、滑点、强平和成交限制，止损不能保证成交。</p>'+maButton('config','修改策略参数','tune','primary'))
}
function maPlanBox(p){
 const roll=p.d*(p.take-p.entry)/p.risk
 return '<section class="maSummary"><div class="between">'+chip(maDir(p.d),color(p.d))+'<small>'+p.kind+' · '+p.method+(p.fallback?'（备用）':'')+'</small></div><div class="maPairs">'+maData('参考入场',price(p.entry))+maData('初始止损',price(p.stop),'down')+maData('止盈',price(p.take),'up')+maData('盈亏比',fm(roll,2)+' ∶ 1')+'</div></section>'
}
function maPlans(){
 if(!maReady())return modal('买卖点位','<div class="note">'+maStatus()+'</div>')
 const m=dual.model,w=maWatch(m),b=w.b,z=w.z??{hi:b.hi,lo:b.lo,index:m.rows.length-1},p=m.active
 if(p)return modal('跟踪中的模拟信号',maPlanBox(p)+kv('信号收盘',maTime(p.ts))+kv('当前保护止损',price(p.state.stop))+kv('当前均价',price(p.state.mean))+kv('当前数量',fm(p.state.units)+' 倍首仓')+'<p class="hint">跟踪的是历史信号模拟仓，实际持仓请按自己的成交价重新测算。</p>'+maButton('roll','查看滚仓步骤','cash','primary'))
 const items=[1,-1].map(d=>{
  const plan=maTrial(m,b,z,d)
  if(!plan)return ''
  const hint=!w.z?'尚未出现密集区':mc.higher&&m.trend!==d?'上级方向未通过':mc.entry==='pull'||m.retest?'等待首次回踩确认':'等待突破站稳'
  return maPlanBox(plan)+'<div class="between"><small>'+hint+'</small>'+maButton('trial-'+d,'模拟滚仓','cash')+'</div>'
 })
 modal('买卖点位推演','<div class="note">当前没有已确认的模拟仓。以下按最新已收盘六线边界假设入场，仅供条件测算。信号发出时会按确认收盘价重新计算。</div>'+items.join('')+maButton('rules','查看触发规则','info'))
}
function maEventDetail(e){
 if(!e)return
 const p=e.p
 dual.selected=p
 modal('双均线历史信号',kv('触发时间',maTime(e.ts))+kv('信号',e.label)+maPlanBox(p)+kv('当时参考价',price(e.px))+kv('当时仓位均价',price(e.mean))+kv('当时有效止损',price(e.stop))+
  kv('密集区',price(p.zone.lo)+' – '+price(p.zone.hi))+
  (p.alternative?'<p class="note">同方向已有模拟仓，这个回踩点只作备选，不再开仓。</p>':p.steps.map((s,i)=>'<div class="note">'+maTime(s.ts)+' · 第 '+(i+1)+' 次加仓<br>成交假设 '+price(s.fill)+'，新均价 '+price(s.mean)+'，保护止损 '+price(s.stop)+'</div>').join('')+
  (p.exit?'<div class="note">'+maTime(p.exit.ts)+' · '+p.exit.why+'　'+price(p.exit.price)+'</div>':'<small>该模拟仓仍在跟踪。</small>'))+maButton('historyRoll','按此首仓测算','cash','primary'))
}
function maRollModel(d,entry,stop,take,budget,cfg,tick){
 const f=cfg.fee/100,risk=d*(entry-stop)
 if(!(risk>0&&d*(take-entry)>0&&Math.min(entry,stop,take,budget)>0))return null
 const base=budget/(risk+(entry+stop)*f),p={entry,take,stop,d,risk}
 let s=maInitial(p)
 const steps=[]
 for(let j=1;j<=2;j++){
  const fill=maRound(entry+j*d*risk,tick)
  if(cfg.frame==='1h'||cfg.add===0||d*(take-fill)<=0)break
  const step=maStep(p,s,fill,cfg,tick)
  if(!step)break
  const pnl=(d*(step.stop-step.mean)-f*(step.stop+step.mean))*step.units*base
  steps.push({...step,pnl,quantity:(step.units-s.units)*base,total:base*step.units})
  s=step
 }
 return {base,steps}
}
function maSettlement(d,entry,capital,leverage,fee){
 const rows=[]
 for(let i=0;i<3;i++){
  const target=entry*(1+d/leverage)
  if(!(target>0&&entry>0&&capital>0))return null
  const size=capital*leverage/entry,cost=(target+entry)*size*fee/100
  rows.push({entry,target,size,capital,cost})
  capital*=2;entry=target
 }
 return rows
}
function maRoll(p=null,mode='profit',origin=''){
 if(p)dual.selected=p
 const d=p?.d??1
 const fields=maSelect('side','方向',{1:'做多','-1':'做空'},d)+maInput('open','首仓价格 (USDT)',p?.entry,.00000001,1e10)+
 (mode==='profit'?maInput('stop','初始止损',p?.stop,.00000001,1e10)+maInput('take','计划止盈',p?.take,.00000001,1e10)+maInput('budget','首仓风险预算 (USDT)',10,.01,1e8)+maInput('ratio','每次加首仓 (%)',mc.add,0,100):maInput('capital','示例本金 (USDT)',100,.01,1e8)+maInput('lev','示例杠杆倍数',2,1,100))+
 maInput('fee','单边费率 (%)',mc.fee,0,1)
 modal('滚仓测算 · '+coins[idx]+'/USDT','<div class="times"><button class="'+(mode==='profit'?'active':'')+'" data-ma="profit">浮盈加仓</button><button class="'+(mode==='settle'?'active':'')+'" data-ma="settle">结算滚仓</button></div><p class="hint">'+
  (mode==='profit'?'仅 4h 和日线模拟。盈利达到 1R、2R 时各评估一次，方向仍须符合过滤条件。先确定调整后的保护止损，无法覆盖成本就跳过。亏损时不加仓。':'按作者 U 本位计算器口径，每级达到毛收益 100% 后平仓，毛本金全额滚入下一级。手续费单列。此模式无自动信号，不代表收益可实现。')+
  '</p><div class="note">'+(origin||'请输入自己的模拟价格。')+' 金额、比例与费率均可修改。</div><div class="maForm" id="maCalc" data-mode="'+mode+'">'+fields+'</div><div class="stack" id="maResult"></div><small>不连接真实仓位。未计滑点、资金费、强平与交易所数量步长，实际损失可能高于测算。</small>')
 $('#maCalc').oninput=maCalc
 maCalc()
}
function maCalc(){
 const output=$('#maResult'),mode=$('#maCalc').dataset.mode
 if(all('#maCalc input').some(e=>!e.value||!e.checkValidity())){output.textContent='请填写有效的模拟参数。';return}
 const n=k=>Number($('#mm'+k).value),d=n('side'),fee=n('fee'),entry=n('open')
 if(mode==='settle'){
  const rows=maSettlement(d,entry,n('capital'),n('lev'),fee)
  output.innerHTML=rows?table(['级别','开仓价','目标价','本金','费用'],rows.map((r,i)=>[i+1,price(r.entry),price(r.target),fm(r.capital),fm(r.cost)]))+
   '<small>费用合计 '+fm(sum(rows.map(r=>r.cost)))+' USDT　<a href="https://ethbitbrother.com/tools/rolling-calculator/" target="_blank" rel="noreferrer">作者滚仓计算器</a></small>':'1 倍空单对应零目标价，无法滚动。'
  return
 }
 const model=maRollModel(d,entry,n('stop'),n('take'),n('budget'),{...mc,fee,add:n('ratio')},maTick())
 if(!model){output.textContent='多单需止损价低于入场价、止盈价高于入场价。空单相反。';return}
 output.innerHTML=kv('示例首仓数量',fm(model.base,6)+' '+coins[idx])+kv('1R 价格距离',price(Math.abs(entry-n('stop'))))+
 (model.steps.length?model.steps.map(s=>'<section class="maSummary"><b>第 '+s.level+' 次 · 收盘'+(d>0?'不低于':'不高于')+' '+price(s.fill)+'</b>'+kv('按阈值加仓',fm(s.quantity,6)+' '+coins[idx])+kv('新均价 / 保护止损',price(s.mean)+' / '+price(s.stop))+kv('止损处估算净盈亏',fm(s.pnl)+' USDT')+'</section>').join(''):'<div class="note">当前周期、加仓比例、费用或止盈距离不满足加仓条件。</div>')+
 '<div class="hint">仅按阈值成交演示。实际模拟信号按收盘价逐次重算，每根至多加一次。触发止盈、止损或开仓依据失效时先退出。</div>'
}
function maAction(name){
 if(name==='latest'){dual.shift=0;dual.focus=null;paintDual();return}
 if(name.startsWith('locate-')){
  const e=dual.model?.events[+name.slice(7)]
  if(!e)return
  dual.focus=e.ts;paintDual();$('.maChart')?.scrollIntoView({block:'center',behavior:'smooth'});return
 }
 if(name.startsWith('frame-')){
  chooseDual(name.slice(6));return
 }
 if(name.startsWith('count-')){dual.show=+name.slice(6);paintDual();return}
 if(name.startsWith('view-')){dual.view=name.slice(5);paintDual();return}
 if(name.startsWith('detail-')){maEventDetail(dual.model?.events[+name.slice(7)]);return}
 if(name.startsWith('trial-')){
  if(!maReady())return close()
  const m=dual.model,w=maWatch(m),b=w.b,z=w.z??{hi:b.hi,lo:b.lo,index:m.rows.length-1}
  const plan=maTrial(m,b,z,+name.slice(6))
  if(plan)maRoll(plan,'profit','按观察价推演，尚未触发。')
  return
 }
 switch(name){
 case 'rules':maRules();break
 case 'plan':maPlans();break
 case 'config':maConfig();break
 case 'alarm':
  if(!opts.auto){action('settings');return}
  if(mc.alert&&opts.notify)mc.alert=false
  else {mc.alert=true;opts.notify=true;save('opts',opts)}
  save('dualConfig',mc);paintDual();toast(mc.alert?'已开启当前币种的双均线页面提醒':'双均线页面提醒已关闭');break
 case 'reload':refresh(true);loadDual(true);break
 case 'roll':{
  const m=maReady()?dual.model:null,p=m?.active??m?.trades.at(-1)??null
  dual.selected=p
  dual.origin=p?(m.active?'当前跟踪的模拟首仓。':'沿用最近历史信号，仅用于复盘。')+maTime(p.ts):''
  maRoll(p,'profit',dual.origin);break
 }
 case 'historyRoll':maRoll(dual.selected,'profit','使用历史信号的首仓价。');break
 case 'profit':case 'settle':{
  const seed={d:+$('#mmside').value,entry:+$('#mmopen').value||null,stop:+$('#mmstop')?.value||dual.selected?.stop,take:+$('#mmtake')?.value||dual.selected?.take}
  maRoll(seed,name,'沿用当前测算参数，非交易指令。');break
 }
 case 'save':case 'defaults':{
  if(name==='save'){
   const cc={...mc}
   for(const k of ['width','pad','confirm','rr','target','entry','add','fee']){
    const el=$('#mm'+k)
    if(!el.value||!el.checkValidity()){el.required=true;el.reportValidity();return}
    cc[k]=['target','entry'].includes(k)?el.value:+el.value
   }
   cc.higher=$('#mmhigher').checked;mc=cc
  }else mc={...maDefaults,frame:mc.frame,alert:mc.alert}
  save('dualConfig',mc);dual.selected=null;dual.focus=null
  if(dual.series&&dual.key===maKey())dual.model=maBuild(dual.series,dual.ref,mc)
  close();paintDual();toast('参数已保存，历史信号已重算');break
 }
 }
}
function maTrial(m,b,z,d){
 const tick=maTick(),border=d>0?Math.max(b.hi,z.hi):Math.min(b.lo,z.lo)
 const entry=maRound((d>0?Math.floor(border/tick)+1:Math.ceil(border/tick)-1)*tick)
 return maPlan(m.rows,m.rows.length-1,d,'边界推演',z,mc,tick,entry)
}

// Reuse closed bars only within their exchange interval, including Monday UTC weekly boundaries.
const maPool=new Map(),maPending=new Map()
let maChoice=0
function dualBars(frame,step,force=false){
 const key=symbol()+'/'+frame,now=Date.now(),hit=maPool.get(key)
 if(!force&&hit&&last(hit).end<now&&last(hit).end+step>=now)return Promise.resolve(hit)
 if(maPending.has(key))return maPending.get(key)
 const req=market('/fapi/v1/klines?symbol='+symbol()+'&interval='+frame+'&limit=499').then(rows=>{
  const bars=parseK(rows,step).filter(b=>b.end<now)
  if(bars.length<150||last(bars).end+step<Date.now())throw Error('history')
  maPool.set(key,bars);return bars
 }).finally(()=>maPending.delete(key))
 maPending.set(key,req)
 return req
}
function dualPair(frame){
 const [upper,step,long]=maFrames[frame]
 return Promise.all([dualBars(frame,step),dualBars(upper,long)])
}
function warmDual(){
 if(!data.live||opts.demo)return
 for(const frame of Object.keys(maFrames))dualPair(frame).catch(()=>{})
}
async function chooseDual(frame){
 const id=++maChoice,seq=serial
 if(frame===mc.frame||!Object.hasOwn(maFrames,frame))return
 if(!data.live||opts.demo){mc.frame=frame;save('dualConfig',mc);paintDual();return}
 try{
  const [series,ref]=await dualPair(frame)
  if(id!==maChoice||serial!==seq||tab!==4||opts.demo)return
  const model=maBuild(series,ref,{...mc,frame})
  mc.frame=frame;save('dualConfig',mc)
  Object.assign(dual,{key:maKey(),id:dual.id+1,series,ref,model,view:'all',shift:0,focus:null,selected:null,pending:false,lastTry:Date.now(),error:''})
  paintDual()
 }catch{if(id===maChoice&&seq===serial&&tab===4)toast('该周期数据不完整，保留原图')}
}
