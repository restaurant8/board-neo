import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

// 在传输层替换测试对象，实际执行页面使用的 API 函数，全程不联网。
const mockUrl = new URL(
  'data:text/javascript,' +
    encodeURIComponent(`
  export const calls = []
  let response
  export function reply(value) { response = value }
  export async function get(url, params) {
    calls.push({ url, params })
    if (response instanceof Error) throw response
    return response
  }
  export const post = get
  export const getPaginated = get
`)
).href

const hooks = registerHooks({
  resolve(id, context, next) {
    if (id === '@/lib/api-client' || id === '@/lib/api-types') {
      return { shortCircuit: true, url: mockUrl }
    }
    if (id === './components/usage-filters') return next(id + '.ts', context)
    return next(id, context)
  },
})
const mock = await import(mockUrl)
const { fetchTicketDetail } = await import('../src/features/ticket/api.ts')
const { clearUsageRecords } = await import('../src/features/user/api.ts')
hooks.deregister()

test('工单详情对成功、失败、超时均只调用一次 fetch 接口', async () => {
  for (const result of [
    { id: 3, messages: [] },
    new Error('403'),
    new Error('timeout'),
    new Error('missing'),
  ]) {
    mock.calls.length = 0
    mock.reply(result)
    if (result instanceof Error)
      await assert.rejects(fetchTicketDetail(3), result)
    else assert.deepEqual(await fetchTicketDetail(3), result)
    assert.deepEqual(mock.calls, [{ url: '/ticket/fetch', params: { id: 3 } }])
  }
})

test('精确清理被旧服务拒绝、返回错误页或缺少能力标识时绝不重试普通清理', async () => {
  const params = { ip: '192.0.2.1', ip_exact: 1, user_id: 7 }
  const result = { deleted: 1, event_deleted: 2 }
  for (const bad of [
    new Error('404'),
    '<html>',
    result,
    { ...result, ip_exact: false },
  ]) {
    mock.calls.length = 0
    mock.reply(bad)
    await assert.rejects(clearUsageRecords(params))
    assert.deepEqual(mock.calls, [
      { url: '/user/clearUsageRecordsExact', params },
    ])
  }
  mock.reply({ ...result, ip_exact: true })
  assert.equal((await clearUsageRecords(params)).deleted, 1)
  mock.reply(result)
  assert.deepEqual(await clearUsageRecords({ ip: '192.0.2' }), result)
  assert.equal(mock.calls.at(-1).url, '/user/clearUsageRecords')
})
