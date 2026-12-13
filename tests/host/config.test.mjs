import assert from 'node:assert/strict'
import test from 'node:test'
import { Config, configSchema } from '../../packages/weave/dist/index.js'

test('private defaults and generated schema agree', () => {
  const c = Config.parse()
  assert.equal(c.budgets.dailyCost, 0)
  assert.equal(c.mobile.routePrefix, '/api/v1/weave')
  assert.equal(c.speech.profiles.private.allowCloudAudio, false)
  assert.equal(c.routines.destination, 'private_inbox')
  assert.equal(c.routines.missedRunPolicy, 'skip')
  assert.deepEqual(Config.parse(c), c)
  assert.equal(configSchema().properties.mobile.properties.bind.const, '127.0.0.1')
})
test('reject unsafe, unavailable and malformed settings', () => {
  for (const config of [
    { mobile: { bind: '0.0.0.0' } },
    { timezone: 'Invalid/timezone' },
    { speech: { activeProfile: 'hybrid' } },
    { speech: { profiles: { private: { allowCloudAudio: true } } } },
    { correction: { allowCloudText: true } },
    { routines: { previewExternalWrites: true } },
    { approvals: { bindToRevision: false } },
    { budgets: { dailyCost: -1 } },
    { budgets: { maxRetries: 1.2 } },
    { typo: true },
  ]) assert.equal(Config.safeParse(config).success, false)
})
