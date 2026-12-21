import { readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
await import('./compose.mjs')
for (const file of readdirSync('scripts').filter(f=>/^test(-.+)?\.mjs$/.test(f)).sort()) {
  execFileSync(process.execPath,['scripts/'+file],{stdio:'inherit'})
}
