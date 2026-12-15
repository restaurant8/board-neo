import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildConnectionsCsv,
  exportConnectionsCsv,
  exportLimit,
  fetchExportSnapshot,
} from '../src/features/user-connections/export.ts'
import { connectionParams } from '../src/features/user-connections/search.ts'

const row = {
  user_id: 12,
  user_email: 'alice@example.test',
  site_name: null,
  plan_name: '体验套餐',
  risk_level: 'warning',
  risk_score: 45,
  risk_reasons: [
    { label: '多账号共用', detail: '同一 IP 有 3 个账号', points: 45 },
  ],
  connections_reported: true,
  partial_connections_reported: true,
  total_connections: 100,
  filtered_connections_reported: true,
  filtered_connections: 0,
  online_devices: 2,
  risk_devices: 1,
  device_limit: 2,
  risk_same_province: true,
  online_region_count: 1,
  ips: [
    {
      ip: '203.0.113.5',
      whitelisted: true,
      shared_users: 28,
      location: '上海',
    },
    { ip: '192.0.2.9', shared_users: 3, location: '北京' },
  ],
  node_count: 2,
  nodes: [
    { server_id: 11, server_name: '节点 A', connections: null },
    { server_id: 22, server_name: '节点 B', connections: 0 },
  ],
  last_seen_at: new Date(2026, 10, 6, 10, 42, 12).getTime() / 1000,
}

function readRow(record, serverId, sourceId) {
  const [header, data] = buildConnectionsCsv([record], serverId, sourceId)
    .slice(1)
    .split('\r\n')
  const parse = (line) =>
    [...line.matchAll(/"((?:[^"]|"")*)"(?:,|$)/g)].map((match) =>
      match[1].replaceAll('""', '"')
    )
  const keys = parse(header)
  const values = parse(data)
  assert.equal(values.length, keys.length)
  return Object.fromEntries(keys.map((key, i) => [key, values[i]]))
}

test('导出显示账号和节点的独立并发数，保留 0、部分上报和地区口径', () => {
  const data = readRow(row, 22)
  assert.equal(data['站点'], '主站')
  assert.equal(data['全站并发'], '100')
  assert.equal(data['筛选节点 ID'], '22')
  assert.equal(data['并发来源节点 ID'], '22')
  const mapped = readRow(row, 35, 22)
  assert.equal(mapped['筛选节点 ID'], '35')
  assert.equal(mapped['并发来源节点 ID'], '22')
  assert.equal(data['筛选节点并发'], '0')
  assert.equal(data['账号上报状态'], '部分上报')
  assert.equal(data['节点与并发'], '#11 节点 A (未上报) | #22 节点 B (0)')
  assert.equal(data['最近活跃（本地时间）'], '2026-11-06 10:42:12')
  assert.equal(data['命中规则与加分'], '多账号共用 (+45)')
  assert.equal(data['地域统计口径'], '城市')
  assert.equal(
    readRow({ ...row, filtered_connections_reported: false }, 11)[
      '筛选节点并发'
    ],
    '未上报'
  )
})

test('入口保留原始账号数并标记，排除入口后的共用 IP 与设备计数独立呈现', () => {
  const data = readRow(row)
  assert.equal(data['原始在线 IP 数'], '2')
  assert.equal(data['风控设备数（不含入口）'], '1')
  assert.equal(data['共用 IP 数（不含入口）'], '1')
  assert.equal(
    data['IP、在线账号数与归属地'],
    '203.0.113.5 已知入口 28 个账号 上海 | 192.0.2.9 共用 3 个账号 北京'
  )
  const onlyEntry = readRow({
    ...row,
    risk_devices: 0,
    ips: row.ips.slice(0, 1),
  })
  assert.equal(onlyEntry['共用 IP 数（不含入口）'], '0')
  assert.equal(onlyEntry['风控设备数（不含入口）'], '0')
})

test('CSV 采用 UTF-8 BOM 和 CRLF，转义双引号、逗号、换行并阻止公式注入', () => {
  const unsafe = {
    ...row,
    user_email: '\t=2+2',
    plan_name: 'a,"quoted"\r\nnext',
    site_name: '  @SUM(A1)',
  }
  const csv = buildConnectionsCsv([unsafe, row])
  assert.ok(csv.startsWith('\uFEFF'))
  assert.equal(csv.split('\r\n').length, 3)
  const data = readRow(unsafe)
  assert.equal(data['邮箱'], "' =2+2")
  assert.equal(data['站点'], "'  @SUM(A1)")
  assert.equal(data['套餐'], 'a,"quoted" next')
  for (const value of ['+2', '-3', '＝1', '\u200b=1']) {
    assert.equal(readRow({ ...row, plan_name: value })['套餐'], "'" + value)
  }
})

test('缺少新字段时使用旧版设备数，不将缺失的分值或并发数写为零', () => {
  const data = readRow({
    ...row,
    risk_devices: undefined,
    risk_reasons: [{ label: '跨省', detail: '两地' }],
    connections_reported: false,
    total_connections: null,
  })
  assert.equal(data['风控设备数（不含入口）'], '2')
  assert.equal(data['命中规则与加分'], '跨省')
  assert.equal(data['账号上报状态'], '未上报')
  assert.equal(data['全站并发'], '')
  assert.equal(data['筛选节点并发'], '')
  assert.doesNotThrow(() => exportConnectionsCsv([]))
})

const snapshotRequest = {
  params: Object.freeze(connectionParams({
    server_id: 22,
    ip: '203.0.113.5',
    report_status: 'partial',
    min_risk_devices: 2,
    order_by: 'risk_devices',
    order_dir: 'asc',
    page: 3,
    page_size: 200,
  })),
  limit: 1000,
  total: 456,
}

const snapshotResponse = {
  summary: { export_limit: 1000 },
  page: 1,
  page_size: 1000,
  total: 2,
  list: [row, { ...row, user_id: 32 }],
}

test('导出全部仅请求一次，保持筛选和排序，普通分页不变，数量按新快照校验', async () => {
  const calls = []
  const records = await fetchExportSnapshot(snapshotRequest, async (params) => {
    calls.push(params)
    return snapshotResponse
  })
  assert.deepEqual(calls, [{ ...snapshotRequest.params, page: 1, export_all: 1 }])
  assert.equal(calls[0].page_size, 200)
  assert.equal(snapshotRequest.params.page, 3)
  assert.equal('export_all' in snapshotRequest.params, false)
  assert.deepEqual(records.map((record) => record.user_id), [12, 32])
  assert.deepEqual(await fetchExportSnapshot(snapshotRequest, async () => ({
    ...snapshotResponse, total: 0, list: [],
  })), [])
})

test('无有效导出能力或已超限时不发请求，恰好达到上限仍允许完整导出', async () => {
  const unexpected = () => assert.fail('不应调用导出接口')
  for (const limit of [undefined, null, 0, -1, '1000', 2.5, Infinity]) {
    assert.equal(exportLimit(limit), undefined)
    await assert.rejects(fetchExportSnapshot({ ...snapshotRequest, limit }, unexpected), /仅支持导出本页/)
  }
  await assert.rejects(fetchExportSnapshot({ ...snapshotRequest, total: 1001 }, unexpected), /缩小筛选范围/)
  const records = await fetchExportSnapshot({ ...snapshotRequest, total: 1000 }, async () => ({
    ...snapshotResponse,
    total: 1000,
    list: Array.from({ length:1000 }, (_,index) => ({...row, user_id:index+1})),
  }))
  assert.equal(records.length, 1000)
})

test('接口切换旧版、超限、返回分页或重复账号时拒绝下载残缺快照', async () => {
  for (const [patch, reason] of [
    [{ summary: {} }, /不支持/],
    [{ effective_server_id: 33 }, /数据来源已变化/],
    [{ total: 1001 }, /缩小筛选范围/],
    [{ page: 2 }, /不完整/],
    [{ total: 3 }, /不完整/],
    [{ list: [row, row] }, /重复/],
    [{ list: undefined }, /不完整/],
  ]) {
    await assert.rejects(fetchExportSnapshot(snapshotRequest, async () => ({
      ...snapshotResponse,
      ...patch,
    })), reason)
  }
})

test('后端超限或请求失败时直接返回错误，不回退为本页内容', async () => {
  const error = new Error('422')
  let calls = 0
  await assert.rejects(fetchExportSnapshot(snapshotRequest, async () => {
    calls++
    throw error
  }), (actual) => actual === error)
  assert.equal(calls, 1)
})
