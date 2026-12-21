import fs from 'node:fs'
import {page} from './assemble.mjs'
new Function(page.split('<script>')[1].split('</script>')[0])
const dual=fs.readFileSync('src/dual.js','utf8')
const raw=fs.readFileSync('src/index.html','utf8')
const helpers=['const maDir=', 'const maDefaults=', 'const maLineDefs=','const maTick=', 'const maRound='].map(s=>dual.split('\n').find(line=>line.startsWith(s))).join('\n')
const docs={runbook:fs.readFileSync('PAPER_RUNBOOK.md','utf8'),'sync.py':fs.readFileSync('scripts/paper_sync.py','utf8')}
const engine=['const idx=0,last=a=>a[a.length-1]',raw.split('\n').find(line=>line.startsWith('const ema=')),helpers,dual.slice(dual.indexOf('function maSma('),dual.indexOf('function maWatch(')),fs.readFileSync('src/paper-engine.js','utf8'),fs.readFileSync('src/paper-worker.js','utf8')].join('\n')
const strip=text=>text.replace(/^import .* from '\.\/goal\.mjs'$/gm,'').replace(/^export /gm,'')
fs.writeFileSync('worker/index.js','const page='+JSON.stringify(page)+'\n'+engine+'\nconst paperDocs='+JSON.stringify(docs)+'\n'+strip(fs.readFileSync('src/auth.js','utf8'))+'\n'+strip(fs.readFileSync('scripts/goal.mjs','utf8'))+'\n'+strip(fs.readFileSync('scripts/event-agent.mjs','utf8'))+'\n'+strip(fs.readFileSync('scripts/radar.mjs','utf8'))+'\n'+fs.readFileSync('src/api.js','utf8'))
