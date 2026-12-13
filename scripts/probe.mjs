import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const fromRoot = path => fileURLToPath(new URL('../' + path, import.meta.url))
const { weave } = JSON.parse(readFileSync(fromRoot('package.json'), 'utf8'))
const reportPath = fromRoot('out/compatibility.json')
mkdirSync(fromRoot('out'), { recursive: true })
const executable = process.env.DSH_BIN || process.env.PATH.split(delimiter)
  .map(dir => join(dir, process.platform === 'win32' ? 'dsh.cmd' : 'dsh')).find(path => existsSync(path))
const report = {
  node: process.version, platform: process.platform, architecture: process.arch,
  dshPluginLoading: 'unverified', dshCli: 'unknown', upstreamRevision: 'unknown',
  wake: 'unverified', deviceIsolation: 'unverified', models: 'unverified',
  audio: 'unverified', sessions: 'unverified',
  command: 'pnpm probe', host: '127.0.0.1', plugins: ['dsh-host-webserver', 'dsh-plugin-weave'],
}
const home = mkdtempSync(join(tmpdir(), 'weave-probe-'))
const options = {
  cwd: home, env: { PATH: process.env.PATH, HOME: home, DSH_HOME: home },
  timeout: 20000, encoding: 'utf8',
}
try {
  assert.ok(executable, 'Set DSH_BIN to the installed DSH Node CLI entry point')
  const bin = realpathSync(resolve(executable))
  const plugin = fromRoot('packages/weave/dist/plugin.js')
  const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex')
  report.cliEntrySha256 = hash(bin)
  report.pluginEntrySha256 = hash(plugin)
  report.dshCli = execFileSync(process.execPath, [bin, '--version'], options).trim()
  assert.equal(report.dshCli, weave.dshVersion, 'Unverified host version. Recheck compatibility first.')
  report.releaseRevision = weave.dshRevision
  execFileSync(process.execPath, [fromRoot('scripts/probe-host.mjs'), bin, plugin], options)
  Object.assign(report, JSON.parse(readFileSync(join(home, 'host-result.json'), 'utf8')))
} finally {
  rmSync(home, { recursive: true, force: true })
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n')
}
console.log(report)
