import assert from 'node:assert/strict'
import test from 'node:test'
import {
  uncertainCouponBatch,
  couponCsv,
  couponPlanPatch,
  downloadCouponCsv,
} from '../src/features/coupon/submission.ts'
import {
  canReuseSourceSecret,
  sourceCredentials,
  sameProxyTarget,
} from '../src/features/external-nodes/source-credentials.ts'
import {
  canReviewCommission,
  distributionError,
} from '../src/features/order/commission.ts'
import { clearUsageEndpoint } from '../src/features/user/components/usage-filters.ts'
import {
  userFormValues,
  userEditSchema,
  userPatch,
  formSchema,
} from '../src/features/user/edit-user.ts'
import { formatExpireStatus } from '../src/features/user/format.ts'

const user = {
  id: 1,
  email: 'hello@example.test',
  balance: 1.01,
  commission_balance: 12.34,
  transfer_enable: 125000003,
  u: 235,
  d: 86432198,
  expired_at: 1700000043,
  commission_type: 0,
  invite_user: { email: 'old@example.test' },
  remarks: null,
  is_admin: 0,
}

test('编辑用户只提交实际改变字段，保留原始字节数、时间秒和金额单位', () => {
  const initial = formSchema.parse(userFormValues(user))
  assert.equal(userPatch(user, initial), null)
  assert.deepEqual(userPatch(user, { ...initial, remarks: 'new' }), {
    id: 1,
    remarks: 'new',
    original: { remarks: null },
  })
  const change = {
    balance: 0.29,
    commission_balance: 4.15,
    u_gb: 1.5,
    transfer_enable_gb: 12,
    expired_at: '',
    is_admin: true,
    invite_user_email: 'new@example.test',
  }
  const patch = userPatch(user, formSchema.parse({ ...initial, ...change }))
  assert.equal(patch.u, 1610612736)
  assert.equal(patch.transfer_enable, 12 * 1024 ** 3)
  assert.equal(patch.balance, 0.29)
  assert.equal(patch.commission_balance, 4.15)
  assert.equal(patch.expired_at, null)
  assert.deepEqual(patch.original, {
    balance: 1.01,
    commission_balance: 12.34,
    u: user.u,
    transfer_enable: user.transfer_enable,
    expired_at: user.expired_at,
    is_admin: false,
    invite_user_email: 'old@example.test',
  })
  assert.ok(!('d' in patch))
  assert.equal(formatExpireStatus(0).expired, true)
  assert.equal(formatExpireStatus(null).permanent, true)
})

test('密码只提交新值，空金额与小数分被拒绝', () => {
  const initial = userFormValues(user)
  const password = 'sample123'
  assert.deepEqual(userPatch(user, { ...initial, password }), {
    id: 1,
    password,
  })
  assert.deepEqual(
    userPatch(user, { ...initial, password, balance: 1 }).original,
    { balance: 1.01 }
  )
  assert.equal(formSchema.parse({ ...initial, balance: -1.25 }).balance, -1.25)
  for (const value of ['', ' ', 1.011, -1.011])
    assert.equal(
      formSchema.safeParse({ ...initial, balance: value }).success,
      false
    )
})

test('候选项加载失败、刷新失败或下架不能意外扩大优惠范围', () => {
  const plans = [{ id: 1 }, { id: 2 }]
  for (const list of [plans, []])
    assert.equal(couponPlanPatch([1], ['1'], list, false, false).payload, null)
  const missing = couponPlanPatch([1], ['1'], [{ id: 2 }], true, true)
  assert.deepEqual(missing.unavailable, ['1'])
  assert.equal(missing.payload, null)
  assert.deepEqual(couponPlanPatch([1], ['1'], plans, true, false).payload, {})
  assert.deepEqual(couponPlanPatch([1], ['2'], plans, true, false).payload, {
    limit_plan_ids: [2],
  })
  assert.equal(couponPlanPatch([1], [], plans, true, false).payload, null)
  assert.deepEqual(couponPlanPatch([1], [], plans, true, true).payload, {
    limit_plan_ids: null,
  })
})

test('批量优惠券校验列数、行数、引号和特殊字符，重复下载不再发券', async (t) => {
  const header =
    '名称,类型,金额或比例,开始时间,结束时间,可用次数,可用于订阅,券码,生成时间\r\n'
  const row = '"名字,""引号""\n换行",金额,1,开始,结束,1,1/2,TEST001,生成\r\n'
  const csv = header + row + row.replace('TEST001', 'TEST002')
  assert.equal(couponCsv(true, 2), null)
  assert.equal(couponCsv('<html>', 2), null)
  assert.equal(couponCsv(header + row, 2), null)
  assert.equal(couponCsv(csv.replace('金额,1,', '金额,'), 2), null)
  assert.equal(couponCsv(csv, 2), '\uFEFF' + csv)
  const downloaded = []
  t.mock.method(URL, 'createObjectURL', (blob) => {
    downloaded.push(blob)
    return 'blob:local'
  })
  t.mock.method(globalThis, 'setTimeout', () => 0)
  t.mock.method(globalThis, 'fetch', () => {
    throw new Error('Unexpected request')
  })
  globalThis.document = {
    createElement: () => ({ click() {}, remove() {} }),
    body: { appendChild() {} },
  }
  try {
    for (let i = 0; i < 2; i++) downloadCouponCsv(couponCsv(csv, 2))
    assert.equal(downloaded.length, 2)
    for (const blob of downloaded) assert.equal(await blob.text(), csv)
  } finally {
    delete globalThis.document
  }
})

test('精确清理使用独立路径，禁止空 IP，模糊清理保留原路由', () => {
  assert.equal(
    clearUsageEndpoint({ ip: '192.0.2.1', ip_exact: 1 }),
    '/user/clearUsageRecordsExact'
  )
  assert.throws(() => clearUsageEndpoint({ ip_exact: 1, ip: ' ' }))
  assert.equal(clearUsageEndpoint({ ip: '192.0.2' }), '/user/clearUsageRecords')
  assert.equal(clearUsageEndpoint({}), '/user/clearUsageRecords')
})

test('来源凭据不回填，只有同类型、同模式、同来源允许复用', () => {
  const url = {
    id: 1,
    type: 'subscription',
    subscription_mode: 'url',
    secret_configured: true,
  }
  const manual = { ...url, type: 'manual' }
  const account = {
    ...url,
    subscription_mode: 'xboard_account',
    xboard_email: 'a@example.test',
    xboard_base_url: 'https://a.example.test',
  }
  for (const change of [
    { xboard_email: 'b@example.test' },
    { xboard_base_url: 'https://b.example.test' },
  ]) {
    assert.equal(
      canReuseSourceSecret(account, { ...account, ...change }),
      false
    )
  }
  const proxy = { host: 'proxy.example.test', port: 1080, username: 'test' }
  assert.equal(sameProxyTarget(proxy, proxy), true)
  for (const change of [
    { username: 'other' },
    { host: 'other.example.test' },
    { port: 1081 },
  ]) {
    assert.equal(sameProxyTarget(proxy, { ...proxy, ...change }), false)
  }
  for (const source of [url, manual, account]) {
    assert.equal(canReuseSourceSecret(source, source), true)
    assert.equal(canReuseSourceSecret(source, { ...source, id: 2 }), false)
    assert.equal(
      canReuseSourceSecret({ ...source, secret_configured: false }, source),
      false
    )
    assert.equal(canReuseSourceSecret(null, source), false)
    assert.equal(
      JSON.stringify(
        sourceCredentials({ ...source, subscription_url: ' ', manual_uri: ' ' })
      ),
      '{}'
    )
  }
  assert.equal(canReuseSourceSecret(url, manual), false)
  assert.equal(canReuseSourceSecret(url, account), false)
  const secrets = {
    subscription_url: ' url ',
    manual_uri: ' link ',
    xboard_password: 'pwd',
  }
  assert.deepEqual(
    JSON.parse(JSON.stringify(sourceCredentials({ ...url, ...secrets }))),
    { subscription_url: 'url' }
  )
  assert.deepEqual(
    JSON.parse(JSON.stringify(sourceCredentials({ ...manual, ...secrets }))),
    { manual_uri: 'link' }
  )
})

test('已发放、发放中和无邀请人的订单均不可审核，三级分成按两位小数校验', () => {
  const valid = {
    status: 3,
    invite_user_id: 7,
    commission_balance: 1,
    commission_status: 0,
  }
  assert.equal(canReviewCommission(valid), true)
  assert.equal(canReviewCommission({ ...valid, commission_status: 3 }), true)
  for (const change of [
    { status: 0 },
    { invite_user_id: null },
    { commission_balance: 0 },
    { commission_status: 1 },
    { commission_status: 2 },
    { actual_commission_balance: 1 },
  ]) {
    assert.equal(canReviewCommission({ ...valid, ...change }), false)
  }
  const edited = new Set(['commission_distribution_l1'])
  const form = {
    commission_distribution_l1: 33.34,
    commission_distribution_l2: 33.33,
    commission_distribution_l3: 33.33,
  }
  assert.equal(distributionError(form, edited), null)
  for (const value of [33.35, 33.333, -1, 101])
    assert.ok(
      distributionError({ ...form, commission_distribution_l1: value }, edited)
    )
  assert.equal(
    distributionError(
      { ...form, commission_distribution_l1: 101 },
      new Set(['app_name'])
    ),
    null
  )
})

test('发券校验失败保留表单，超时和断连需先核对', () => {
  for (const status of [400, 403, 422])
    assert.equal(uncertainCouponBatch({ response: { status } }), false)
  for (const status of [408, 500, 502])
    assert.equal(uncertainCouponBatch({ response: { status } }), true)
  assert.equal(uncertainCouponBatch(new Error('offline')), true)
})

test('历史空分佣比例等于零，账户余额不能为负数', () => {
  const key = 'commission_distribution_l2'
  assert.equal(distributionError({ [key]: '' }, new Set([key])), null)
  for (const field of ['balance', 'commission_balance'])
    assert.equal(
      userEditSchema(user).safeParse({ ...userFormValues(user), [field]: -0.01 }).success,
      false
    )
})

test('保留历史负数时仅提交备注，允许纠正为零', () => {
  const current = { ...user, balance: -1.25 }
  const form = userEditSchema(current)
  const values = form.parse({ ...userFormValues(current), remarks: 'legacy' })
  assert.equal(userPatch(current, values).balance, undefined)
  assert.equal(form.safeParse({ ...values, balance: -1 }).success, false)
  assert.equal(form.safeParse({ ...values, balance: 0 }).success, true)
})
