import assert from 'node:assert/strict'
import test from 'node:test'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { defaultParseSearch, defaultStringifySearch } from '@tanstack/react-router'
import {
  connectionParams, connectionSearch, findByIp, lookupIp, matchesQuickEntry, normalizedIp,
  parseWhitelistInput, searchTarget, unsupportedConnectionFilters,
} from '../src/features/user-connections/search.ts'
import {
  isSharedIp,
  riskDevices,
  reconcileDetailSnapshot,
  resolveInitialSpeedInput,
  resolveSpeedDialogSessionKey,
  syncIpWhitelist,
} from '../src/features/user-connections/state.ts'

test('限速弹窗仅在打开或切换用户时更新会话标识，同一用户轮询刷新不重置输入', () => {
  const poll1 = { user_id: 42, speed_limit: 5 }
  const poll2 = { user_id: 42, speed_limit: 5 }
  const otherUser = { user_id: 99, speed_limit: null }

  assert.equal(resolveSpeedDialogSessionKey(false, poll1), null)
  assert.equal(resolveSpeedDialogSessionKey(true, poll1), '42')
  // 下一轮轮询返回全新对象引用但仍是同一用户，sessionKey 保持不变
  assert.equal(
    resolveSpeedDialogSessionKey(true, poll2),
    resolveSpeedDialogSessionKey(true, poll1)
  )
  // 切换至另一用户时 sessionKey 改变
  assert.equal(resolveSpeedDialogSessionKey(true, otherUser), '99')

  assert.equal(resolveInitialSpeedInput(poll1), '5')
  assert.equal(resolveInitialSpeedInput(otherUser), '10')
})

const roundTrip = (search) =>
  connectionSearch.parse(defaultParseSearch(defaultStringifySearch(search)))

test('精确 IP 反查从全站查询，取消上一账号、站点、节点、等级和页码限制，返回后可恢复', () => {
  const original = roundTrip({
    user_id: 42, keyword: 'alice@example.com', server_id: 7, site_id: '2',
    risk_level: 'critical', risk_rule: 'multi_region', min_connections: 300,
    min_shared_users: 5, only_over_limit: 1, page: 3, page_size: 50,
  })
  const ip = '122.248.53.132'
  const next = roundTrip(lookupIp(ip, original.page_size))
  const params = connectionParams(next)
  assert.deepEqual(params, {
    ip, keyword: undefined, order_by: 'risk', order_dir: 'desc', page: 1, page_size: 50,
  })
  assert.equal(connectionParams(original).user_id, 42)
  assert.equal(connectionParams(original).server_id, 7)
  assert.equal(connectionParams(original).page, 3)
  assert.equal(connectionParams(original).site_id, '2')
})

test('搜索可在精确 IP、UID、邮箱与片段之间切换，避免旧条件叠加', () => {
  const ip = '203.0.113.99'
  const before = { keyword: 'alice@example.com', user_id: 2, server_id: 5 }
  const reverse = roundTrip({ ...before, ...searchTarget(' '+ip+' ') })
  assert.deepEqual(reverse, { server_id: 5, ip })
  assert.deepEqual(roundTrip({ ...reverse, ...searchTarget('#42') }), { server_id: 5, user_id: 42 })
  assert.deepEqual(roundTrip(searchTarget('42')), {user_id:42})
  assert.deepEqual(roundTrip(searchTarget('2001:db8::1')), {ip:'2001:db8::1'})
  assert.deepEqual(roundTrip(searchTarget('192.0.')), {keyword:'192.0.'})
  assert.deepEqual(roundTrip({...reverse, ...searchTarget('')}), {server_id:5})
})

test('UID 查询阻止对旧接口的模糊匹配、混合版本误返回的账号执行操作或导出', () => {
  const params = connectionParams(
    roundTrip({ user_id: 1, keyword: 'alice@example.com' })
  )
  const legacy = { summary: {}, list: [{ user_id: 42 }], total: 1 }
  const current = { ...legacy, summary: { risk_rule_counts: {} } }
  assert.equal(unsupportedConnectionFilters(params, legacy), true)
  assert.equal(
    unsupportedConnectionFilters(params, { ...legacy, list: [], total: 0 }),
    true
  )
  assert.equal(unsupportedConnectionFilters(params, current), true)
  assert.equal(
    unsupportedConnectionFilters(params, {
      ...current,
      list: [{ user_id: 1 }],
    }),
    false
  )
  assert.equal(
    unsupportedConnectionFilters(params, { ...current, list: [], total: 0 }),
    false
  )
  assert.equal(
    unsupportedConnectionFilters({ keyword: 'alice' }, legacy),
    false
  )
})

test('组合筛选经路由往返不丢失，切换页签不向实时接口发送 tab', () => {
  const filters = {
    min_devices: 2, min_nodes: 2, min_risk_score: 50, report_status: 'partial',
    min_shared_users: 3, only_whitelisted: 1, site_id: 'main', page_size: 200,
    risk_rule: 'high_concurrency', order_by: 'risk', order_dir: 'asc', page: 3,
  }
  assert.deepEqual(connectionParams(roundTrip({ ...filters, tab:'usage' })), {...filters,keyword:undefined})
  for (const invalid of [{min_shared_users:1},{page_size:201},{page:0},{min_risk_score:101},{report_status:'bad'}]) {
    assert.equal(connectionSearch.safeParse(invalid).success, false)
  }
})

test('入口可批量录入、自动去重，拒绝截断 IP、网段、通配符和超过 100 项的批次', () => {
  assert.deepEqual(parseWhitelistInput('::ffff:192.0.2.1,192.0.2.1,2001:0DB8::1,2001:db8::1').ips, ['192.0.2.1', '2001:db8::1'])
  assert.deepEqual(parseWhitelistInput(' 122.248.53.132，2001:db8::1\n122.248.53.132 ').ips, ['122.248.53.132','2001:db8::1'])
  assert.deepEqual(parseWhitelistInput(' ').ips, [])
  for (const input of ['192.0.2', '192.0.2.0/24', '192.0.2.1, *', 'example.com', '192.0.2.1:443']) {
    assert.ok(parseWhitelistInput(input).error)
  }
  const batch=Array.from({length:101},(_,i) => '192.0.2.' + i)
  assert.ok(parseWhitelistInput(batch.join(' ')).error)
  assert.equal(parseWhitelistInput(batch.slice(0,100).join(' ')).error, undefined)
})

test('快捷白名单操作仅在单独处理原 IP 后退出，管理其他项保留窗口', () => {
  const ip = '122.248.53.132'
  assert.equal(matchesQuickEntry(ip, ['::ffff:7af8:3584']), true)
  assert.equal(matchesQuickEntry('2001:db8::1', ['2001:0DB8::1']), true)
  assert.equal(matchesQuickEntry(ip, [ip, '192.0.2.1']), false)
  assert.equal(matchesQuickEntry(ip, ['192.0.2.1']), false)
  assert.equal(matchesQuickEntry('', [ip]), false)
})

test('白名单和共享排行按等价 IP 查找，保留服务端的地址和原始备注', () => {
  const entry = { ip: '::192.0.2.1', note: '原值' }
  assert.equal(findByIp([entry], '::c000:201'), entry)
  assert.equal(findByIp([entry], '::192.0.2.1'), entry)
  assert.equal(findByIp([entry], '192.0.2.1'), undefined)
  assert.equal(
    findByIp([{ ip: '::c000:201', shared_users: 3 }], entry.ip).shared_users,
    3
  )
})

test('白名单提交后刷新失败仍保留配置和上次风控快照，后续成功查询接管配置', async (t) => {
  const client = new QueryClient()
  const key = ['user-online-connections', { page: 1 }]
  const other = ['user-online-connections', { page: 2 }]
  const entries = [{ ip: '192.0.2.1', note: '' }]
  const previous = {
    summary: { ip_whitelist: [], risk_users: 1, whitelisted_users: 0 },
    list: [
      {
        user_id: 42,
        risk_score: 45,
        ips: [{ ip: entries[0].ip, whitelisted: false }],
      },
    ],
  }
  client.setQueryData(key, previous, { updatedAt: 1234 })
  client.setQueryData(other, previous)
  let finishOldFetch
  let calls = 0
  const current = {
    summary: {
      ip_whitelist: [{ ...entries[0], note: '最新备注' }],
      risk_users: 0,
      whitelisted_users: 1,
    },
    list: [
      {
        user_id: 42,
        risk_score: 0,
        ips: [{ ip: entries[0].ip, whitelisted: true }],
      },
    ],
  }
  const query = new QueryObserver(client, {
    queryKey: key,
    retry: false,
    staleTime: Infinity,
    queryFn: async () => {
      if (++calls === 1)
        return new Promise((resolve) => {
          finishOldFetch = resolve
        })
      if (calls === 2) throw new Error('刷新失败')
      return current
    },
  })
  const unsubscribe = query.subscribe(() => {})
  t.after(() => {
    unsubscribe()
    client.clear()
  })
  const old = query.refetch()
  await assert.rejects(syncIpWhitelist(client, entries), /刷新失败/)
  finishOldFetch(previous)
  await old
  assert.equal(client.getQueryData(other), undefined)
  const fallback = query.getCurrentResult()
  assert.equal(fallback.isError, true)
  assert.equal(fallback.dataUpdatedAt, 1234)
  assert.deepEqual(fallback.data.summary, {
    ...previous.summary,
    ip_whitelist: entries,
  })
  assert.deepEqual(fallback.data.list, previous.list)
  await query.refetch()
  assert.deepEqual(query.getCurrentResult().data, current)
})

test('可同时按在线 IP 数和风控设备数筛选，排序保留到后端请求', () => {
  const filters = { min_devices: 3, min_risk_devices: 2, order_by: 'risk_devices', order_dir: 'asc' }
  assert.deepEqual(connectionParams(roundTrip(filters)), {
    ...filters, keyword: undefined, page: 1, page_size: 20,
  })
  assert.equal(connectionSearch.safeParse({ min_risk_devices: 0 }).success, false)
})

test('入口 55 号共用保留原始人数，不进入共用判断，风控设备数可为 0', () => {
  assert.equal(normalizedIp('::ffff:122.248.53.132'), '122.248.53.132')
  assert.equal(normalizedIp('2001:0DB8:0:0:0:0:0:1'), '2001:db8::1')
  assert.equal(isSharedIp({shared_users:55,whitelisted:true}), false)
  assert.equal(isSharedIp({shared_users:55}), true)
  assert.equal(isSharedIp({shared_users:1}), false)
  assert.equal(riskDevices({online_devices:1,risk_devices:0}),0)
  assert.equal(riskDevices({online_devices:1}),1)
})

test('取证抽屉在用户在线时刷新快照，用户离线或移出当前页时保留快照不断开抽屉', () => {
  const initialAlice = { user_id: 2, user_email: 'alice@example.com', total_connections: 12 }
  const updatedAlice = { user_id: 2, user_email: 'alice@example.com', total_connections: 25 }
  const bobOnlyRows = [{ user_id: 3, user_email: 'bob@example.com', total_connections: 8 }]

  // 1. 用户仍在当前页：刷新为最新实时行且标记在线可见
  const live = reconcileDetailSnapshot(initialAlice, [updatedAlice, ...bobOnlyRows], true)
  assert.equal(live.activeRow, updatedAlice)
  assert.equal(live.nextSnapshot, updatedAlice)
  assert.equal(live.isRealtimePresent, true)

  // 2. 用户离线或移出当前页：保留最后快照（不返回 null 关闭抽屉），标记实时不可见
  const offline = reconcileDetailSnapshot(updatedAlice, bobOnlyRows, true)
  assert.equal(offline.activeRow, updatedAlice)
  assert.equal(offline.nextSnapshot, updatedAlice)
  assert.equal(offline.isRealtimePresent, false)
})
