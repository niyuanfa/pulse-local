import {page} from './assemble.mjs'
import assert from 'node:assert/strict'
import vm from 'node:vm'
const pre=page.split('<script>')[1].split('for(let [a,b] of Object.entries({alerts:')[0]
const paint=[],texts=[]
const mock=new Proxy({fillRect(...args){paint.push(args)},fillText(label){texts.push(label)}},{get(o,k){return o[k]??(()=>{})}})
const canvas={clientWidth:344,clientHeight:290,getContext(){return mock}}
const tip={style:{}}
const ctx={assert,paint,texts,canvas,tip,window:{devicePixelRatio:2},document:{addEventListener(){},querySelector(s){return s==='.plot canvas'?canvas:s==='.tip'||s==='.plot .tip'?tip:{}}},ResizeObserver:class{}}
await vm.runInNewContext(pre+`
;(async()=>{
const fixed=1800000000000
Date.now=()=>fixed
for(idx=0;idx<coins.length;idx++)for(tf of Object.keys(tfs)){
 panReset()
 const t=Math.floor(fixed/duration())*duration()
 data=fake()
 const shift=t-last(data.ks).t
 data.ks.forEach(k=>{k.t+=shift;k.end+=shift})
 data.live=true;data.updated=fixed
 compute()
 const k=last(data.ks),before=JSON.stringify(signalSet)
 assert.equal(closed.length,239)
 assert(pricePanel().includes('回到最新'))
 for(canvas.clientWidth of [344,1120]){
  paint.length=0;texts.length=0
  draw()
  assert.equal(paint.filter(v=>v[3]>0).length,240)
  assert.equal(paint.filter(v=>v[3]<0).length,240)
  assert(paint.flat().every(Number.isFinite))
  assert(texts.includes(price(k.c)))
  assert(texts.some(t=>String(t).includes('成交量')))
 }
 draw()
 assert(tip.innerHTML.includes(price(k.c))&&!tip.innerHTML.includes('开='))
 draw({x:1,y:60})
 assert(tip.innerHTML.includes('开=')&&tip.innerHTML.includes(price(data.ks[0].o))&&tip.innerHTML.includes(price(data.ks[0].c)))
 const focus=.37
 const underCursor=()=>pan.last+(focus*(pan.n+1)-.6-pan.shift-pan.n+1)*plotStep()
 const original=underCursor()
 zoomPlot(117,focus)
 assert(Math.abs(underCursor()-original)<1)
 movePlot(.25)
 assert(Math.abs(underCursor()-original+.25*plotStep())<1)
 movePlot(-90)
 assert(pan.shift<0&&!pan.to)
 panAct('now')
 assert.equal(pan.shift,0)
 panAct('in');panScroll(20)
 assert.equal(pan.last,k.t-20*duration())
 panAct('now')
 const previous=data.ks.map(b=>[b.t-240*duration(),b.o,b.h,b.l,b.c,1,b.end-240*duration(),b.v,0,0,b.b])
 market=async path=>{
  assert(path.endsWith('endTime='+(data.ks[0].t-1)))
  return previous
 }
 panAct('left')
 await Promise.resolve()
 assert.equal(pan.last,k.t-156*duration())
 assert.equal(pan.older.length,240)
 assert.equal(data.ks.length,240)
 assert.equal(JSON.stringify(signalSet),before)
 const anchor=pan.last
 k.final=true
 const next={...k,final:false,t:k.t+duration(),end:k.end+duration()}
 assert.equal(mergeBar(data.ks,next),'append')
 draw()
 assert.equal(pan.last,anchor)
 panAct('all')
 assert.equal(pan.n,481)
 assert.equal(pan.last,next.t)
 assert.equal(new Set(chartBars().map(v=>v.t)).size,481)
 panAct('now');assert.equal(pan.n,240)
}
let resolve
market=()=>new Promise(r=>resolve=r)
const obsolete=panEarlier()
panReset();resolve([]);await obsolete
assert(!pan.end&&!pan.older.length)
const moreRows=data.ks.map(b=>[b.t-240*duration(),b.o,b.h,b.l,b.c,1,b.end-240*duration(),b.v,0,0,b.b])
draw();zoomPlot(300,.5);panAct('now');resolve(moreRows);await Promise.resolve()
assert.equal(pan.n,240);assert.equal(pan.shift,0)
panReset();draw();zoomPlot(300,.5);resolve(moreRows);await Promise.resolve()
assert.equal(pan.n,300)
panReset();draw()
market=async()=>{throw Error('network error')}
await panEarlier();assert(pan.error)
assert.equal(chartBars().length,240)
})()
`,ctx)
console.log('60 charts, mobile/desktop, both EMA, volume, zoom, pan, pagination, rollover and independent strategy passed')
