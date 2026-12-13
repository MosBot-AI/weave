import { build } from 'esbuild'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import './schema.mjs'

const dist = 'packages/weave/dist'
await build({
  entryPoints: [dist + '/index.js'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node24',
  outfile: dist + '/plugin.js',
  external: ['@deepseek-ai/cordis', 'ws', 'transcribe-cpp'],
})
await mkdir(dist + '/task', { recursive: true })
const { version } = JSON.parse(await readFile('packages/weave/package.json', 'utf8'))
const html = await readFile('packages/ui/src/task/index.html', 'utf8')
await writeFile(dist + '/task/index.html', html.replace('{{VERSION}}', version))
for (const name of ['app.js', 'load.js', 'style.css']) {
  await copyFile('packages/ui/src/task/' + name, dist + '/task/' + name)
}

const home = await readFile('packages/ui/src/home/index.html', 'utf8')
await writeFile(dist + '/task/home.html', home.replace('{{VERSION}}', version))
for (const name of ['home.js', 'home.css', 'voice.js', 'weekly.js', 'work.js','capture.js','live.js','pair.html', 'pair.js', 'session.js', 'devices.js']) {
  await copyFile('packages/ui/src/home/' + name, dist + '/task/' + name)
}
