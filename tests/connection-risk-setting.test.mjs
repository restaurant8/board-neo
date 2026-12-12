import assert from 'node:assert/strict'
import test from 'node:test'
import { AxiosError } from 'axios'
import { MutationObserver, QueryClient, QueryObserver } from '@tanstack/react-query'
import {
  parseOptionalBool,
  syncSameProvinceRiskSetting,
  syncSameProvinceRiskSettingWithStatus,
  withRiskRegionMode,
} from '../src/features/user-connections/risk-setting.ts'
import { reconcileDetailSnapshot } from '../src/features/user-connections/state.ts'

const key = ['user-online-connections', { risk_level: 'any_risk' }]
const row = {
  user_id: 42,
  online_region_count: 2,
  online_cities: ['中国 江苏省 徐州市', '中国 江苏省 南通市'],
}
const response = (mode, list = [row]) => ({
  summary: { risk_same_province: mode }, list,
})

test('地域口径随响应保存，兼容缺少逐行口径和省级开关的旧接口', () => {
  assert.equal(withRiskRegionMode(response(false)).list[0].risk_same_province, false)
  assert.equal(withRiskRegionMode(response(true)).list[0].risk_same_province, true)
  const legacy = withRiskRegionMode(response(undefined))
  assert.equal(legacy.summary.risk_same_province, true)
  assert.equal(legacy.list[0].risk_same_province, true)
  assert.equal(withRiskRegionMode(response(false, [{ ...row, risk_same_province: true }])).list[0].risk_same_province, true)
  assert.equal('risk_same_province' in row, false)
})

test('保存后立即显示已确认值，等待刷新期间禁止重复操作，移出列表的快照仍按城市显示', async (t) => {
  const client = new QueryClient()
  const oldData = withRiskRegionMode(response(true))
  client.setQueryData(key, oldData, { updatedAt: 1234 })
  let finishFetch
  let started
  const fetching = new Promise(resolve => { started = resolve })
  const query = new QueryObserver(client, {
    queryKey: key, staleTime: Infinity, retry: false,
    queryFn: () => new Promise(resolve => { finishFetch = resolve; started() }),
  })
  const unsubscribe = query.subscribe(() => {})
  t.after(() => { unsubscribe(); client.clear() })
  let synced
  const mutation = new MutationObserver(client, {
    mutationFn: async () => true,
    onSuccess: async (_, enabled) => { synced = await syncSameProvinceRiskSetting(client, enabled) },
  })
  const saving = mutation.mutate(false)
  await fetching
  assert.equal(mutation.getCurrentResult().isPending, true)
  assert.equal(query.getCurrentResult().data.summary.risk_same_province, false)
  assert.equal(query.getCurrentResult().data.list[0].risk_same_province, true)
  assert.equal(query.getCurrentResult().dataUpdatedAt, 1234)
  finishFetch(response(false, []))
  await saving
  assert.equal(synced, true)
  assert.equal(mutation.getCurrentResult().isPending, false)
  const snapshot = reconcileDetailSnapshot(oldData.list[0], query.getCurrentResult().data.list, true)
  assert.equal(snapshot.isRealtimePresent, false)
  assert.equal(snapshot.activeRow.online_region_count, 2)
  assert.equal(snapshot.activeRow.risk_same_province ? '城市' : '省份/地区', '城市')
})

test('配置保存成功但刷新失败时保留已确认值，并返回同步失败供页面提示', async (t) => {
  const client = new QueryClient()
  client.setQueryData(['config'], { server: { online_conn_risk_same_province: true } })
  client.setQueryData(key, withRiskRegionMode(response(true)))
  const query = new QueryObserver(client, {
    queryKey: key, staleTime: Infinity, retry: false,
    queryFn: async () => { throw new Error('Refresh failed') },
  })
  const unsubscribe = query.subscribe(() => {})
  t.after(() => { unsubscribe(); client.clear() })
  let synced
  let saveErrors = 0
  const mutation = new MutationObserver(client, {
    mutationFn: async () => true,
    onSuccess: async (_, enabled) => { synced = await syncSameProvinceRiskSetting(client, enabled) },
    onError: () => saveErrors++,
  })
  await mutation.mutate(false)
  assert.equal(synced, false)
  assert.equal(mutation.getCurrentResult().isSuccess, true)
  assert.equal(saveErrors, 0)
  assert.equal(query.getCurrentResult().isError, true)
  assert.equal(query.getCurrentResult().data.summary.risk_same_province, false)
  assert.equal(query.getCurrentResult().data.list[0].risk_same_province, true)
  assert.equal(client.getQueryState(['config']).isInvalidated, true)
})

test('保存失败时不改写当前配置和快照', async () => {
  const client = new QueryClient()
  const oldData = withRiskRegionMode(response(true))
  client.setQueryData(key, oldData)
  const error = new Error('Save failed')
  const mutation = new MutationObserver(client, {
    mutationFn: async () => { throw error },
    onSuccess: (_, enabled) => syncSameProvinceRiskSetting(client, enabled),
  })
  await assert.rejects(mutation.mutate(false), actual => actual === error)
  assert.equal(client.getQueryData(key), oldData)
  client.clear()
})

test('其他分页缓存同步配置值，但保留各自快照的地域口径和更新时间', async () => {
  const client = new QueryClient()
  for (const [page, mode] of [[1, false], [2, true]]) {
    client.setQueryData(['user-online-connections', { page }], response(mode), { updatedAt: page * 1000 })
  }
  assert.equal(await syncSameProvinceRiskSetting(client, true), true)
  for (const [page, mode] of [[1, false], [2, true]]) {
    const queryKey = ['user-online-connections', { page }]
    const data = client.getQueryData(queryKey)
    assert.equal(data.summary.risk_same_province, true)
    assert.equal(data.list[0].risk_same_province, mode)
    assert.equal(client.getQueryState(queryKey).dataUpdatedAt, page * 1000)
    assert.equal(client.getQueryState(queryKey).isInvalidated, true)
  }
  client.clear()
})

test('保存期间开始的旧请求被取消，迟到响应不会把开关改回旧值', async (t) => {
  const client = new QueryClient()
  client.setQueryData(key, withRiskRegionMode(response(true)))
  let finishOldFetch
  let fetchCount = 0
  const query = new QueryObserver(client, {
    queryKey: key, staleTime: Infinity, retry: false,
    queryFn: () => ++fetchCount === 1
      ? new Promise(resolve => { finishOldFetch = resolve })
      : Promise.resolve(withRiskRegionMode(response(false, []))),
  })
  const unsubscribe = query.subscribe(() => {})
  t.after(() => { unsubscribe(); client.clear() })
  const oldFetch = query.refetch()
  assert.equal(await syncSameProvinceRiskSetting(client, false), true)
  finishOldFetch(withRiskRegionMode(response(true)))
  await oldFetch
  await new Promise(setImmediate)
  assert.equal(query.getCurrentResult().data.summary.risk_same_province, false)
  assert.deepEqual(query.getCurrentResult().data.list, [])
})

test('parseOptionalBool 严格解析布尔、数字、字符串及 null/undefined，withRiskRegionMode 防御缺字段', () => {
  assert.equal(parseOptionalBool(true, false), true)
  assert.equal(parseOptionalBool(false, true), false)
  assert.equal(parseOptionalBool(1, false), true)
  assert.equal(parseOptionalBool(0, true), false)
  assert.equal(parseOptionalBool('1', false), true)
  assert.equal(parseOptionalBool('0', true), false)
  assert.equal(parseOptionalBool('true', false), true)
  assert.equal(parseOptionalBool('TRUE', false), true)
  assert.equal(parseOptionalBool('false', true), false)
  assert.equal(parseOptionalBool(' FALSE ', true), false)
  assert.equal(parseOptionalBool(null, true), false)
  assert.equal(parseOptionalBool(undefined, true), true)
  assert.equal(parseOptionalBool(undefined, false), false)

  // 字符串 '0'/'false' 及 null 在 summary 与 row 上均按关闭处理，不误判为 true
  assert.equal(withRiskRegionMode(response('0')).summary.risk_same_province, false)
  assert.equal(withRiskRegionMode(response('false')).list[0].risk_same_province, false)
  assert.equal(withRiskRegionMode(response(null)).summary.risk_same_province, false)
  assert.equal(
    withRiskRegionMode(response(true, [{ ...row, risk_same_province: '0' }])).list[0].risk_same_province,
    false
  )
  assert.equal(
    withRiskRegionMode(response(true, [{ ...row, risk_same_province: 'false' }])).list[0].risk_same_province,
    false
  )
  assert.equal(
    withRiskRegionMode(response(true, [{ ...row, risk_same_province: null }])).list[0].risk_same_province,
    false
  )

  // 缺 summary / list 或非数组 list 时不抛 TypeError
  const missingSummary = withRiskRegionMode({ list: [row] })
  assert.equal(missingSummary.summary.risk_same_province, true)
  assert.equal(missingSummary.list[0].risk_same_province, true)

  const missingList = withRiskRegionMode({ summary: { risk_same_province: '0' }, list: null })
  assert.equal(missingList.summary.risk_same_province, false)
  assert.deepEqual(missingList.list, [])
})

test('刷新遭遇 401 时 syncSameProvinceRiskSettingWithStatus 返回 unauthorized，供页面跳过 warning toast', async (t) => {
  const client = new QueryClient()
  client.setQueryData(key, withRiskRegionMode(response(true)))
  const err401 = new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', undefined, undefined, {
    status: 401,
    data: {},
    headers: {},
    config: {},
  })
  const query = new QueryObserver(client, {
    queryKey: key,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      throw err401
    },
  })
  const unsubscribe = query.subscribe(() => {})
  t.after(() => {
    unsubscribe()
    client.clear()
  })

  const status = await syncSameProvinceRiskSettingWithStatus(client, false)
  assert.equal(status, 'unauthorized')
})
