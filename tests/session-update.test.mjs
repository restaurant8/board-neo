import assert from 'node:assert/strict'
import test from 'node:test'
import { checkUpdate, executeUpdate } from '../src/features/update/api.ts'

function provideCookies() {
  const values = new Map()
  globalThis.document = {
    get cookie() {
      return [...values].map(([key, val]) => key + '=' + val).join('; ')
    },
    set cookie(raw) {
      const [key, value] = raw.split(';')[0].split('=')
      if (value) values.set(key, value)
      else values.delete(key)
    },
  }
  return values
}

test('同源标签退出、切换账号与迟到响应仅影响原来的会话', async () => {
  const cookies = provideCookies()
  const tabA = await import('../src/stores/auth-store.ts?tabA')
  const user = { email: 'test@example.test', is_admin: true }
  const authA = () => tabA.useAuthStore.getState().auth
  authA().signIn('A', user)
  const tabB = await import('../src/stores/auth-store.ts?tabB')
  const authB = () => tabB.useAuthStore.getState().auth
  assert.equal(authB().accessToken, 'A')
  const ended = await tabA.endAdminSession(async () => true)
  assert.deepEqual(ended, { cleared: true, revoked: true })
  tabB.syncSession()
  assert.equal(authB().accessToken, '')
  assert.equal(authB().user, null)
  authA().signIn('C', user)
  authB().signIn('D', user)
  tabA.syncSession()
  assert.equal(authA().accessToken, '')
  assert.equal(
    JSON.parse(decodeURIComponent(cookies.get('xboard_admin_token'))),
    'D'
  )
  assert.equal(tabB.resetSessionIfCurrent('A'), false)
  const delayed = tabB.endAdminSession(async () => true)
  authB().signIn('E', user)
  assert.equal((await delayed).cleared, false)
  assert.equal(authB().accessToken, 'E')
  const offline = await tabB.endAdminSession(async () => {
    throw new Error('offline')
  })
  assert.deepEqual(offline, { cleared: true, revoked: false })
  assert.equal(cookies.size, 0)
  delete globalThis.document
})

test('更新请求仅在请求头使用密钥，执行必须指定已检查的完整提交', async (t) => {
  const sample = 'sample-update-key'
  const version = 'a'.repeat(40)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([url, options])
    return Response.json({ latest_version: version, version, success: true })
  })
  const result = await checkUpdate(sample)
  await executeUpdate(sample, result.latest_version)
  assert.deepEqual(
    calls.map(([url, opts]) => [url, opts.method]),
    [
      ['/update.php?action=check', 'GET'],
      ['/update.php?action=apply', 'POST'],
    ]
  )
  for (const [url, opts] of calls) {
    assert.equal(opts.headers['X-Update-Token'], sample)
    assert.equal(opts.redirect, 'error')
    assert.equal(opts.cache, 'no-store')
    assert.ok(!url.includes(sample) && !opts.body?.includes(sample))
  }
  assert.deepEqual(JSON.parse(calls[1][1].body), { version })
  await assert.rejects(executeUpdate(sample, 'bad'))
  assert.equal(calls.length, 2)
  await assert.rejects(executeUpdate(sample, 'b'.repeat(40)))
})
