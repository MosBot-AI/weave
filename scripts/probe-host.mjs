// Run only in the isolated scratch directory created by scripts/probe.mjs.
import assert from 'node:assert/strict'
import { realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const [, , bin, plugin] = process.argv
const root = realpathSync('.')
for (const key of ['HOME', 'DSH_HOME']) {
  assert.equal(realpathSync(process.env[key]), root, 'Run the host probe in an isolated home')
}

// Resolve the loader and listener from the same DSH installation as the CLI.
const host = createRequire(realpathSync(bin))
const { boot } = await import(pathToFileURL(host.resolve('@deepseek-ai/dsh-app-boot')))
const config = resolve('cordis.yml')
writeFileSync(config, JSON.stringify([
  {
    id: 'server',
    name: host.resolve('@deepseek-ai/dsh-host-webserver'),
    config: { host: '127.0.0.1', port: 0 },
  },
  { id: 'weave', name: realpathSync(plugin) },
]), { flag: 'wx' })

const ctx = await boot('weave-probe', config)
const health = []
const services = {}
try {
  const server = ctx.get('webServer')
  assert.ok(server?.port, 'DSH webServer failed to bind the loopback port')
  const entry = ctx.loader.resolve('include:weave')
  for (const name of ['webServer', 'sessions', 'schedule', 'llm', 'speechToText', 'authorization']) {
    services[name] = Boolean(ctx.get(name))
  }

  const url = new URL('/api/v1/weave/health', server.getOrigin())
  assert.equal(url.hostname, '127.0.0.1')
  for (const disabled of [false, true, false]) {
    if (entry.disabled !== disabled) {
      await entry.update({ disabled })
      await ctx.loader.await()
    }
    assert.equal(entry.disabled, disabled)
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(3000) })
    assert.equal(response.status, disabled ? 404 : 200)
    if (!disabled) assert.deepEqual(await response.json(), { status: 'ok' })
    else await response.body?.cancel()
    health.push(response.status)
  }
} finally {
  await ctx.fiber.dispose()
}

// Only publish success after the loader and listener shut down cleanly.
writeFileSync('host-result.json', JSON.stringify({
  dshPluginLoading: 'passed',
  profile: 'isolated-minimal',
  health,
  services,
}, null, 2) + '\n', { flag: 'wx' })
