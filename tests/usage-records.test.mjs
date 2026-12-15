import assert from 'node:assert/strict'
import test from 'node:test'
import {
  hasUsageScope,
  usageClearPhrase,
  usageTimeRange,
  usageUserFilter,
} from '../src/features/user/components/usage-filters.ts'

test('预填 ID 可以彻底清除，锁定用户不受输入影响，数字只匹配用户 ID', () => {
  const user = { id: 14, email: 'mark@example.com' }
  assert.deepEqual(usageUserFilter('', undefined, { id: 14 }), {})
  assert.deepEqual(usageUserFilter(user.email, undefined, user), {
    user_id: 14,
  })
  assert.deepEqual(usageUserFilter('72', user), { user_id: 14 })
  assert.deepEqual(usageUserFilter('72', undefined, user), { user_id: 72 })
  assert.deepEqual(usageUserFilter('0002'), { user_id: 2 })
  assert.deepEqual(usageUserFilter('#0002'), { user_id: 2 })
  assert.equal(usageUserFilter('0000'), null)
  assert.equal(usageUserFilter('9007199254740992'), null)
  assert.deepEqual(usageUserFilter('mark'), { keyword: 'mark' })
})

test('仅按类型清理需额外输入确认，并保留类型与国家条件', () => {
  assert.equal(usageClearPhrase({}), '清空全部')
  for (const type of ['connect', 'subscribe']) {
    for (const include_foreign_locations of [0, 1]) {
      const scope = { type, include_foreign_locations }
      assert.equal(hasUsageScope(scope), true)
      assert.equal(usageClearPhrase(scope), '确认清理')
      assert.deepEqual(scope, { type, include_foreign_locations })
      for (const filter of [
        { user_id: 2 },
        { ip: '192.0.2.1' },
        { keyword: 'user' },
        { end_time: 1_765_000_000 },
        { start_time: 1_765_000_000 },
      ]) {
        assert.equal(usageClearPhrase({ ...scope, ...filter }), '')
      }
    }
  }
})

test('自定义日期至少填一端，拒绝范围倒置和超出服务端支持范围', () => {
  const custom = (start, end) => usageTimeRange('custom', start, end)
  assert.ok(custom('', '').error)
  assert.ok(custom('2026-01-10', '2026-01-03').error)
  assert.ok(custom('2000-01-01', '').error)
  assert.ok(custom('', '3000-01-01').error)
  assert.ok(custom('bad-date', '').error)
  assert.deepEqual(custom('2026-03-08', ''), {
    start_time: new Date(2026, 2, 8).getTime() / 1000,
  })
  assert.deepEqual(custom('', '2026-03-08'), {
    end_time: new Date(2026, 2, 8, 23, 59, 59).getTime() / 1000,
  })
})

test('最近 7 天包含今天，切回全部时间不带旧的自定义日期', () => {
  const now = new Date(2026, 2, 11, 1)
  assert.deepEqual(usageTimeRange('7d', '', '', now), {
    start_time: new Date(2026, 2, 5).getTime() / 1000,
  })
  assert.deepEqual(usageTimeRange('all', '2026-03-08', '', now), {})
})

test('全部时间下单独切换地区不能作为局部清理条件', () => {
  for (const include_foreign_locations of [0, 1, undefined]) {
    const scope = { include_foreign_locations, ...usageTimeRange('all', '', '') }
    assert.equal(hasUsageScope(scope), false)
    assert.equal(hasUsageScope({ ...scope, keyword: ' ', ip: ' ', ip_exact: 1 }), false)
    assert.equal(hasUsageScope({ ...scope, type: 'connect' }), true)
    assert.equal(hasUsageScope({ ...scope, keyword: 'alice' }), true)
  }
  assert.equal(hasUsageScope({ keyword: '', ip: '', type: '' }), false)
  assert.equal(hasUsageScope({}), false)
  assert.equal(hasUsageScope({ end_time: 1_765_000_000 }), true)
  assert.equal(hasUsageScope({ ip: '203.0.113.9', ip_exact: 1 }), true)
  assert.equal(hasUsageScope({ user_id: 12 }), true)
  assert.equal(hasUsageScope({ start_time: 1_765_000_000 }), true)
})
