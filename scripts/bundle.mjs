import { build } from 'esbuild'
import { copyFile, mkdir } from 'node:fs/promises'
import './schema.mjs'

const dist = 'packages/weave/dist'
await build({
  entryPoints: [dist + '/index.js'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  outfile: dist + '/plugin.js',
  external: ['@deepseek-ai/cordis'],
})
await mkdir(dist + '/task', { recursive: true })
for (const name of ['index.html', 'app.js', 'style.css']) {
  await copyFile('packages/ui/src/task/' + name, dist + '/task/' + name)
}
