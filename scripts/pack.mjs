import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

// Pack a clean, explicit file list. pnpm may rewrite dev workspace dependencies
// in traversal order, which makes identical checkouts hash differently.
const source = resolve('packages/weave')
const out = resolve('out')
const pkg = JSON.parse(await readFile(join(source,'package.json'),'utf8'))
const {devDependencies: _dev, ...manifest} = pkg
if (JSON.stringify(manifest).includes('workspace:')) throw new Error('Unbundled workspace dependency')
await mkdir(out, {recursive:true})
const stage = await mkdtemp(join(out,'stage-'))
try {
  await mkdir(join(stage,'dist/task'),{recursive:true})
  const files = [
    'cordis.patch.yml','dist/plugin.js','dist/config.d.ts','dist/index.d.ts','dist/weave.schema.json',
    ...['index.html','app.js','load.js','style.css','home.html','home.css','home.js','voice.js','weekly.js',
      'work.js','capture.js','live.js','pair.html','pair.js','devices.js','session.js'].map(name=>'dist/task/'+name),
  ]
  for(const file of files) await copyFile(join(source,file),join(stage,file))
  await copyFile('LICENSE',join(stage,'LICENSE'))
  await writeFile(join(stage,'package.json'), JSON.stringify(manifest,null,2)+'\n')
  execFileSync('npm',['pack','--ignore-scripts','--offline','--pack-destination',out,'--silent'],
    {cwd:stage,stdio:'inherit'})
} finally { await rm(stage,{recursive:true,force:true}) }
