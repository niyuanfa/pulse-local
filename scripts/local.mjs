import {tickRadar,scanSchema} from './radar.mjs'
import {radarMarket} from '../relay/market.js'
import { tickEvents } from './event-agent.mjs'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

function loadEnv(file) {
  if (!existsSync(file)) return
  for (const line of readFileSync(file, 'utf8').split(/\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (match && process.env[match[1]] == null) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '')
  }
}

// Compose the published worker from the current sources before serving it.
process.chdir(fileURLToPath(new URL('../', import.meta.url)))
loadEnv('.env')
loadEnv('.dev.vars')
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
if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='event_agent'").get()) {
  db.exec(readFileSync('drizzle/0002_event_agent.sql','utf8'))
}
// Adapt the D1 methods used by the paper ledger and event agent.
const env = {
  AUTH_USER: process.env.AUTH_USER,
  AUTH_PASSWORD: process.env.AUTH_PASSWORD,
  AUTH_SECRET: process.env.AUTH_SECRET,
  SILICONFLOW_API_KEY: process.env.SILICONFLOW_API_KEY,
  PULSE_MODEL: process.env.PULSE_MODEL,
  DB: {
    prepare(sql) {
      const statement = db.prepare(sql)
      const bound = args => ({
        first: async () => statement.get(...args) ?? null,
        all: async () => ({results: statement.all(...args)}),
        run: async () => ({meta: statement.run(...args)})
      })
      return {
        bind(...args) { return bound(args) },
        first: async () => statement.get() ?? null,
        all: async () => ({results: statement.all()}),
        run: async () => ({meta: statement.run()})
      }
    },
    exec: async sql => { db.exec(sql) }
  }
}

db.exec(scanSchema)
let agentTimer,radarTimer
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
      if(!['/api/paper/sync','/api/events/agent','/api/login','/api/logout'].includes(url.pathname)) return fail(404,'接口不存在')
      const parts=[]
      let size=0
      for await (const chunk of req) {
        size+=chunk.length
        if(size>300000) return fail(413,'请求过大')
        parts.push(chunk)
      }
      body=Buffer.concat(parts)
    }
    const request = new Request(url, {method:req.method==='HEAD'?'GET':req.method, headers:req.headers, body})
    const response = await worker.fetch(request,env)
    let output = Buffer.from(await response.arrayBuffer())
    if (url.pathname==='/' && response.ok && output.includes('Pulse')) {
      output=Buffer.from(output.toString('utf8')
        .replaceAll('云端','本地')
        .replace('前向测试 · 只统计启动后的交易','本地模拟 · 只统计启动后的交易')
        .replace('本地快照读取失败，等待重新同步。','本地账本暂无可用快照，请同步账本。')
        .replace('<title>Pulse','<title>Pulse 本地版'))
    }
    const headers = {...Object.fromEntries(response.headers),'content-length':output.length,'x-content-type-options':'nosniff','x-frame-options':'DENY'}
    const cookie = response.headers.get('set-cookie')
    if (cookie) headers['set-cookie'] = cookie
    res.writeHead(response.status, headers)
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
  if(process.env.SILICONFLOW_API_KEY){
    const scan=()=>tickRadar({...env,radarMarket}).catch(e=>console.error('启动扫描失败',e.message))
    radarTimer=setInterval(scan,60000)
    void scan()
  }
  agentTimer=setInterval(()=>tickEvents(env),2000)
  void tickEvents(env)
  console.log('Pulse 本地版  http://127.0.0.1:'+server.address().port)
  console.log('模拟账本  '+file+'\n按 Ctrl+C 结束')
})
for (const sig of ['SIGINT','SIGTERM']) process.once(sig,()=>{clearInterval(agentTimer);clearInterval(radarTimer);server.close(()=>process.exit(0))})
