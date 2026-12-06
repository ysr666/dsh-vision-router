import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { publishWorkspaceArtifact } from '../lib/workspace-artifact-writer.js'

function fixture() {
  const root = '/remote/session'
  const writes = [], deletes = [], files = new Map()
  const policy = { mode: 'workspace' }
  let currentPolicy = policy
  const policyService = { resolve: () => currentPolicy }
  const fs = {
    sandboxMode: 'workspace',
    resolve: async (p, { cwd }) => ({ targetKey: path.posix.resolve(cwd, p) }),
    contains: (a,b) => b.targetKey === a.targetKey || b.targetKey.startsWith(a.targetKey + '/'),
    lstat: async (p, { cwd }) => files.get(path.posix.resolve(cwd,p)),
    stat: async t => t.targetKey === root ? { type:'directory' } : files.get(t.targetKey),
    processPath: t => t.targetKey,
    async writeBytes(t, bytes, expected, signal, p) {
      writes.push({t,bytes,expected,signal,p})
      files.set(t.targetKey, { type:'file',version:'v'+writes.length })
      return {operation:'create',version:'v'+writes.length}
    },
    async deleteFile(...args) { deletes.push(args) },
  }
  const ctx = { get: () => { throw Error('must use scoped filesystem') } }
  const agentContext = { get: k => k === 'fs' ? fs : k === 'sandboxPolicy' ? policyService : undefined }
  const exec = { agent: { ctx: agentContext, session:{header:{cwd:root}} } }
  const publish = (name,options) => publishWorkspaceArtifact(ctx,exec,root,'artifacts',name,Buffer.from([0,255,1]),options)
  return {fs,files,root,writes,deletes,policy,policyService,exec,publish,setPolicy: value => { currentPolicy = value }}
}
test('scoped Host publication and version-bound temporary cleanup', async () => {
  const f=fixture()
  const temp=await f.publish('frame.png',{temporary:true})
  assert.equal(temp.path,f.root+'/artifacts/frame.png')
  assert.deepEqual([...f.writes[0].bytes],[0,255,1])
  assert.deepEqual(f.writes[0].expected,{kind:'createIfAbsent'})
  assert.equal(f.writes[0].p,f.policy)
  await f.publish('frame.png')
  assert.deepEqual(f.writes[1].expected,{kind:'replaceIfVersion',version:'v1'})
  await temp.dispose()
  assert.deepEqual(f.deletes[0][1],{version:'v1'})
})
test('symlink, traversal, cancellation and Host denial never fall back', async () => {
  const f=fixture()
  f.files.set(f.root+'/artifacts/link',{type:'symlink'})
  await assert.rejects(f.publish('link/frame.png'),/symlink/)
  await assert.rejects(f.publish('../escape.png'),/relative|inside/)
  const ctrl=new AbortController()
  ctrl.abort()
  f.exec.signal=ctrl.signal
  await assert.rejects(f.publish('cancel.png'),/abort/i)
  delete f.exec.signal
  assert.equal(f.writes.length,0)
  f.fs.writeBytes=async()=>{throw Error('host denied')}
  await assert.rejects(f.publish('denied.png'),/host denied/)
})

test('Agent scope fallback uses the shared Host filesystem with the calling Session policy', async () => {
  const f = fixture()
  let rootWrites = 0
  const lookups = []
  const rootFs = {
    ...f.fs,
    async writeBytes(...args) { rootWrites++; return f.fs.writeBytes(...args) },
  }
  const scopedPolicyService = { resolve: ({ session }) => {
    assert.equal(session, noScopedExec.agent.session)
    return f.policy
  } }
  const root = {
    get(key) {
      lookups.push(key)
      if (key === 'fs') return rootFs
      return undefined
    },
  }
  const noScopedFs = { get: key => key === 'sandboxPolicy' ? scopedPolicyService : undefined }
  const noScopedExec = { agent: { ctx: noScopedFs, session: { header: { cwd: f.root } } } }
  const result = await publishWorkspaceArtifact(root, noScopedExec, f.root, 'artifacts', 'fallback.png', Buffer.from('x'))
  assert.equal(result, f.root + '/artifacts/fallback.png')
  assert.equal(rootWrites, 1)
  assert.equal(f.writes[0].p, f.policy, 'shared Host backend must receive this Session’s policy')
  assert.deepEqual(lookups, ['fs', 'sandboxPolicy', 'fs', 'sandboxPolicy'], 'the shared FS and Session policy are refreshed before writing')

  const scopedWithoutByteWrite = {
    get: key => key === 'fs' ? { sandboxMode: 'workspace' } : undefined,
  }
  const incompleteExec = { agent: { ctx: scopedWithoutByteWrite, session: { header: { cwd: f.root } } } }
  await assert.rejects(
    publishWorkspaceArtifact(root, incompleteExec, f.root, 'artifacts', 'escape.png', Buffer.from('x')),
    /Host has no authorized byte-write capability/,
  )
  assert.equal(rootWrites, 1, 'a scoped sandbox backend without writeBytes must not fall back to root or Node')

  const noFsRoot = { get: key => key === 'sandboxPolicy' ? { resolve: () => f.policy } : undefined }
  await assert.rejects(
    publishWorkspaceArtifact(noFsRoot, noScopedExec, f.root, 'artifacts', 'unconfined-bypass.png', Buffer.from('x')),
    /Host has no authorized byte-write capability/,
    'a policy-aware Host with no filesystem provider cannot be bypassed with Node fs',
  )

  const unconfinedWithPolicy = {
    get(key) {
      if (key === 'fs') return { ...f.fs, sandboxMode: undefined }
      if (key === 'sandboxPolicy') return { resolve: () => f.policy }
      return undefined
    },
  }
  await assert.rejects(
    publishWorkspaceArtifact(unconfinedWithPolicy, noScopedExec, f.root, 'artifacts', 'policy-bypass.png', Buffer.from('x')),
    /does not enforce the available sandbox policy/,
    'a plain filesystem must not silently ignore a mounted sandbox policy',
  )

  const scopedPolicyOnly = { get: key => key === 'sandboxPolicy' ? { resolve: () => f.policy } : undefined }
  const noPolicyRoot = { get: () => undefined }
  const scopedPolicyExec = { agent: { ctx: scopedPolicyOnly, session: { header: { cwd: f.root } } } }
  await assert.rejects(
    publishWorkspaceArtifact(noPolicyRoot, scopedPolicyExec, f.root, 'artifacts', 'scoped-policy-bypass.png', Buffer.from('x')),
    /Host has no authorized byte-write capability/,
    'a scoped sandbox policy remains authoritative even if the root has no fs or policy service',
  )
})

test('artifact publication resolves the latest Session policy after asynchronous path preflight', async () => {
  const f = fixture()
  const latestPolicy = { mode: 'read-only' }
  const resolve = f.fs.resolve
  let changed = false
  f.fs.resolve = async (...args) => {
    const target = await resolve(...args)
    if (!changed) { changed = true; f.setPolicy(latestPolicy) }
    return target
  }
  await f.publish('policy-revoked-during-preflight.png')
  assert.equal(f.writes[0].p, latestPolicy, 'writeBytes must receive the policy current at the mutation boundary')
})

test('artifact publication uses a replacement Session policy service after asynchronous preflight', async () => {
  const f = fixture()
  const latestPolicy = { mode: 'read-only' }
  const replacementService = { resolve: () => latestPolicy }
  const resolve = f.fs.resolve
  let replaced = false
  f.fs.resolve = async (...args) => {
    const target = await resolve(...args)
    if (!replaced) {
      replaced = true
      f.exec.agent.ctx.get = key => key === 'fs' ? f.fs : key === 'sandboxPolicy' ? replacementService : undefined
    }
    return target
  }
  await f.publish('replacement-policy-service.png')
  assert.equal(f.writes[0].p, latestPolicy, 'the replacement Session policy service must authorize the write')
})

test('artifact publication refuses a sandbox backend that loses enforcement during preflight', async () => {
  const f = fixture()
  const resolve = f.fs.resolve
  f.fs.resolve = async (...args) => {
    const target = await resolve(...args)
    f.fs.sandboxMode = undefined
    return target
  }
  await assert.rejects(
    f.publish('sandbox-disabled-during-preflight.png'),
    /Host sandbox authority was withdrawn during artifact preparation/,
  )
  assert.equal(f.writes.length, 0)
})

test('artifact publication rejects simultaneous sandbox and policy withdrawal during preflight', async () => {
  const f = fixture()
  const resolve = f.fs.resolve
  f.fs.resolve = async (...args) => {
    const target = await resolve(...args)
    f.fs.sandboxMode = undefined
    f.exec.agent.ctx.get = key => key === 'fs' ? f.fs : undefined
    return target
  }
  await assert.rejects(
    f.publish('sandbox-and-policy-withdrawn.png'),
    /Host sandbox authority was withdrawn during artifact preparation/,
  )
  assert.equal(f.writes.length, 0)
})


test('temporary cleanup resolves fresh policy and never falls back on denial', async () => {
  const f = fixture()
  const temp = await f.publish('temporary.png', { temporary: true })
  const readOnly = { mode: 'read-only' }
  f.setPolicy(readOnly)
  f.fs.deleteFile = async (...args) => {
    f.deletes.push(args)
    throw Error('Host denied')
  }
  await temp.dispose()
  assert.equal(f.deletes.length, 1)
  assert.equal(f.deletes[0][3], readOnly)
  assert.deepEqual(f.deletes[0][1], { version: 'v1' })
  assert.ok(f.files.has(temp.path))
})
test('temporary cleanup stops when its Session or sandbox authority is replaced', async () => {
  const f = fixture()
  const temp = await f.publish('temporary.png', { temporary: true })
  f.exec.agent.ctx.get = key => key === 'fs' ? f.fs : undefined
  await temp.dispose()
  assert.equal(f.deletes.length, 0)
  f.exec.agent.ctx.get = key => key === 'fs' ? f.fs : key === 'sandboxPolicy' ? f.policyService : undefined
  f.exec.agent.session = { header: { cwd: f.root } }
  await temp.dispose()
  assert.equal(f.deletes.length, 0)
})


test('temporary cleanup accepts fresh Cordis proxies but not a replacement filesystem service', async () => {
  const f = fixture()
  let backend = f.fs
  f.exec.agent.ctx.get = key => key === 'fs' ? new Proxy(backend, {
    get(target, prop, receiver) {
      return prop === Symbol.for('cordis.original') ? target : Reflect.get(target, prop, receiver)
    },
  }) : key === 'sandboxPolicy' ? f.policyService : undefined
  const temp = await f.publish('same-backend.png', { temporary: true })
  await temp.dispose()
  assert.equal(f.deletes.length, 1)
  const next = await f.publish('replaced-backend.png', { temporary: true })
  backend = { ...f.fs }
  await next.dispose()
  assert.equal(f.deletes.length, 1)
})


test('publication refuses a replaced filesystem provider after asynchronous path preparation', async () => {
  const f = fixture()
  const resolve = f.fs.resolve
  const replacement = { ...f.fs }
  let changed = false
  f.fs.resolve = async (...args) => {
    const target = await resolve(...args)
    if (!changed) {
      changed = true
      f.exec.agent.ctx.get = key => key === 'fs' ? replacement : key === 'sandboxPolicy' ? f.policyService : undefined
    }
    return target
  }
  await assert.rejects(f.publish('changed-backend.png'), /filesystem authority changed/)
  assert.equal(f.writes.length, 0)
})
test('publication refuses a replaced Session during asynchronous path preparation', async () => {
  const f = fixture()
  const resolve = f.fs.resolve
  f.fs.resolve = async (...args) => {
    const target = await resolve(...args)
    f.exec.agent.session = { header: { cwd: f.root } }
    return target
  }
  await assert.rejects(f.publish('changed-session.png'), /Session identity changed/)
  assert.equal(f.writes.length, 0)
})
