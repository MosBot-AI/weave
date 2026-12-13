import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, link, symlink, rename, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DirectorySourceProvider } from '../../packages/core/dist/sources/index.js'
import { compare } from '../../packages/core/dist/research/index.js'

async function grant(t) {
  const home = await mkdtemp(join(tmpdir(), 'weave-source-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const directory = join(home, 'approved')
  await mkdir(directory)
  const files = ['此前.txt', 'current.txt']
  await writeFile(join(directory, files[0]), 'A1: 交期6周')
  await writeFile(join(directory, files[1]), 'A1: 交期7周')
  await writeFile(join(directory, 'not-granted.txt'), 'ignored')
  const ctrl = new AbortController()
  const ctx = {
    owner: 'owner', scope: 'weekly', deadline: Date.now() + 30_000,
    signal: ctrl.signal, trace_id: 'test', destinations: [],
  }
  const open = names => new DirectorySourceProvider({ directory, owner: ctx.owner, scope: ctx.scope, files: names })
  const provider = open(files)
  return { ctx, provider, home, directory, files, open, ctrl }
}

test('source list exposes only granted leaf names, records carry exact content and revision', async t => {
  const { ctx, provider, home, directory, files } = await grant(t)
  files.push('not-granted.txt')
  const refs = await Array.fromAsync(provider.list(ctx))
  assert.deepEqual(refs.map(r => r.source_id), ['此前.txt', 'current.txt'])
  const [previous, current] = await Promise.all(refs.map(ref => provider.read(ctx, ref)))
  assert.equal(previous.revision, 'sha256:' + previous.digest)
  assert.ok(Number.isFinite(Date.parse(current.observed_at)))
  assert.ok(!previous.locator.includes(home))
  assert.equal(current.quote, await readFile(join(directory, 'current.txt'), 'utf8'))
  const result = compare({ text: '只看交期', previous, current })
  assert.equal(result.summary, 'A1 交期延长 1 周。')
  assert.deepEqual(Object.keys(result.citations[0]).sort(), ['locator', 'period', 'quote'])
  await writeFile(join(directory, 'current.txt'), 'A1: 交期8周')
  await assert.rejects(provider.read(ctx, refs[1]), { code: 'revision_conflict' })
})

test('denies wrong principals, cancelled, expired and revoked requests at every read', async t => {
  const { ctx, provider, ctrl } = await grant(t)
  const iterator = provider.list(ctx)
  const ref = (await iterator.next()).value
  for (const mismatch of [{ owner: 'other' }, { scope: 'other' }]) {
    await assert.rejects(provider.read({ ...ctx, ...mismatch }, ref), { code: 'permission_revoked' })
  }
  await assert.rejects(provider.read({ ...ctx, deadline: 0 }, ref), { code: 'deadline_exceeded' })
  await assert.rejects(provider.read(ctx, { ...ref, source_id: 'not-granted.txt' }), { code: 'permission_revoked' })
  await assert.rejects(provider.read(ctx, { ...ref, source_id: '../outside' }), { code: 'permission_revoked' })
  const pending = provider.read(ctx, ref)
  ctrl.abort()
  await assert.rejects(pending, { code: 'cancelled' })
  provider.revoke()
  await assert.rejects(iterator.next(), { code: 'permission_revoked' })
  await assert.rejects(provider.read(ctx, ref), { code: 'permission_revoked' })
})

test('refuses traversal, links, malformed files and replacement of the granted root', async t => {
  const { ctx, provider, home, directory, open } = await grant(t)
  for (const name of ['.', '..', 'nested/file', '/absolute', 'file:stream', 'dir\\file']) {
    assert.throws(() => open([name]), { code: 'invalid_source' })
  }
  const outside = join(home, 'outside.txt')
  await writeFile(outside, 'confidential')
  await symlink(outside, join(directory, 'symbolic'))
  await link(outside, join(directory, 'hard'))
  for (const [name, contents] of [['bad', Buffer.from([255])], ['blank', ' '], ['long', 'a'.repeat(32_769)]]) {
    await writeFile(join(directory, name), contents)
  }
  for (const name of ['missing', 'symbolic', 'hard', 'bad', 'blank', 'long']) {
    await assert.rejects(Array.fromAsync(open([name]).list(ctx)), error =>
      ['invalid_source', 'source_unavailable'].includes(error.code) && !error.message.includes(home))
  }
  await rename(directory, join(home, 'old'))
  await mkdir(directory)
  await assert.rejects(Array.fromAsync(provider.list(ctx)), { code: 'permission_revoked' })
})
