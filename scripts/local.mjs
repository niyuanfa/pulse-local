import { eventAgent } from './event-agent.mjs'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Compose the published worker from the current sources before serving it.
process.chdir(fileURLToPath(new URL('../', import.meta.url)))
await import('./compose.mjs')
const {default: worker} = await import('../worker/index.js')
const port = Number(process.env.PORT || 3000)
if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('PORT 必须是有效端口')
const dir = resolve(process.env.PULSE_DATA_DIR || 'data')
mkdirSync(dir, {recursive:true, mode:0o700})
const file = resolve(dir,'pulse.sqlite')
const db = new DatabaseSync(file)
db.exec('PRAGMA busy_timeout=5000')
if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='paper_session'").get()) {
  db.exec(readFileSync('drizzle/0001_paper_session.sql','utf8'))
}
// Adapt just the D1 methods used by the existing paper ledger.
const env = { DB: {
  prepare(sql) {
    const statement = db.prepare(sql)
    return { bind(...args) {
      return {
        first: () => statement.get(...args) ?? null,
        run: () => ({meta:statement.run(...args)})
      }
    } }
  }
} }

const agent=eventAgent(db)
let agentTimer
const server = createServer(async (req,res) => {
  function fail(code, message) {
    res.writeHead(code, {'content-type':'text/plain; charset=utf-8'})
    res.end(message)
  }
  try {
    const host = req.headers.host
    const actual = server.address().port
    if (![('127.0.0.1:'+actual),('localhost:'+actual)].includes(host)) return fail(403,'仅限本机访问')
    const origin = 'http://'+host
    if (!req.url.startsWith('/') || req.url.startsWith('//')) return fail(400,'无效路径')
    const url = new URL(req.url,origin)
    if (url.origin!==origin || (req.headers.origin && req.headers.origin!==origin)) return fail(403,'仅限同源访问')
    if (!['GET','POST','HEAD'].includes(req.method)) return fail(405,'不支持此请求')
    let body
    if (req.method==='POST') {
      if(!['/api/paper/sync','/api/events/agent'].includes(url.pathname)) return fail(404,'接口不存在')
      const parts=[]
      let size=0
      for await (const chunk of req) {
        size+=chunk.length
        if(size>300000) return fail(413,'请求过大')
        parts.push(chunk)
      }
      body=Buffer.concat(parts)
    }
    if(url.pathname==='/api/events/agent'){
      if(req.method==='POST'){
        if(req.headers.origin!==origin||req.headers['content-type']!=='application/json')return fail(403,'仅允许本地页面控制')
        try{agent.control(JSON.parse(body.toString()))}catch(e){return fail(400,e.message)}
        void agent.tick()
      }
      res.writeHead(200,{'content-type':'application/json','cache-control':'no-store'})
      return res.end(JSON.stringify(agent.status()))
    }
    const request = new Request(url, {method:req.method==='HEAD'?'GET':req.method, headers:req.headers, body})
    const response = await worker.fetch(request,env)
    let output = Buffer.from(await response.arrayBuffer())
    if (url.pathname==='/' && response.ok) {
      output=Buffer.from(output.toString('utf8')
        .replaceAll('云端','本地')
        .replace('前向测试 · 只统计启动后的交易','本地模拟 · 只统计启动后的交易')
        .replace('本地快照读取失败，等待重新同步。','本地账本暂无可用快照，请同步账本。')
        .replace('<title>Pulse','<title>Pulse 本地版'))
    }
    res.writeHead(response.status,{...Object.fromEntries(response.headers),'content-length':output.length,'x-content-type-options':'nosniff','x-frame-options':'DENY'})
    res.end(req.method==='HEAD'?undefined:output)
  } catch(error) {
    console.error(error.message)
    if (!res.headersSent) fail(500,'本地服务异常，请检查终端输出')
    else res.destroy()
  }
})
server.once('error', error=>{
  console.error(error.code==='EADDRINUSE'?'端口已占用，请设置 PORT 后重新启动。':error.message)
  db.close()
  process.exitCode=1
})
server.listen(port,'127.0.0.1',()=>{
  agentTimer=setInterval(()=>agent.tick(),2000)
  void agent.tick()
  console.log('Pulse 本地版  http://127.0.0.1:'+server.address().port)
  console.log('模拟账本  '+file+'\n按 Ctrl+C 结束')
})
for (const sig of ['SIGINT','SIGTERM']) process.once(sig,()=>{clearInterval(agentTimer);server.close(()=>process.exit(0))})
