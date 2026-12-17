import { get, post, getPaginated } from '@/lib/api-client'
import { clearUsageEndpoint } from './components/usage-filters'
import { type Paginated } from '@/lib/api-types'

export type PlanBrief = {
  id: number
  name: string
  site_id: number | null
}

export type UserBrief = {
  id: number
  email: string
}

/**
 * v2_user 行（经 UserController::transformUserData 转换）：
 * - balance / commission_balance 已 /100（元）
 * - subscribe_url 已附加
 * - total_used = u + d（fetch 里 selectRaw 出来）
 */
export type User = {
  id: number
  email: string
  plan_id: number | null
  group_id: number | null
  invite_user_id: number | null
  /** 归属站点 ID，null=主站。 */
  site_id?: number | null
  /** 归属站点名称，null=主站。 */
  site_name?: string | null
  /** 流量上行（字节）。 */
  u: number
  /** 流量下行（字节）。 */
  d: number
  /** 总流量配额（字节）。 */
  transfer_enable: number
  total_used?: number
  /** 到期时间（秒级时间戳），null = 长期有效。 */
  expired_at: number | null
  /** 余额（元）。 */
  balance: number
  /** 佣金余额（元）。 */
  commission_balance: number
  commission_rate: number | null
  commission_type: number
  discount: number | null
  speed_limit: number | null
  device_limit: number | null
  is_admin: number
  is_staff: number
  banned: number
  /** 记录流量审计明细（审计范围为自定义条件时生效）。 */
  traffic_audit_enabled?: number | boolean
  remarks: string | null
  token: string
  uuid: string
  subscribe_url?: string
  /** 在线设备数（v2_user.online_count）。 */
  online_count?: number
  /** 最后在线时间戳（秒），0 = 从未在线（v2_user.t）。 */
  t?: number
  /** 最后登录时间戳（秒）。 */
  last_login_at?: number | null
  /** 最后登录 IP（整数形式存储）。 */
  last_login_ip?: number | null
  created_at: number
  updated_at: number
  plan?: PlanBrief | null
  invite_user?: UserBrief | null
  group?: { id: number; name: string } | null
  /** 订阅类记录的去重城市数（>1 视为异地；同城不同运营商、IPv6 不重复计）。fetch 注入。 */
  subscribe_locations?: number
  /** 连接类记录的去重归属地数量（>1 视为异地）。fetch 注入。 */
  connect_locations?: number
  /** 订阅去重城市明细（国家 省 市，不含运营商；按 IP 数降序，最多 30 条）。 */
  subscribe_cities?: RemoteCity[]
  /** 连接去重城市明细，同上。 */
  connect_cities?: RemoteCity[]
}

/** 异地统计的单个城市：city = 「国家 省份 城市」，count = 该城市出现的 IP 数。 */
export type RemoteCity = { city: string; count: number }

/** 过滤条件项：value 支持 "eq:1"、"like" 默认模糊、数组（in）。 */
export type UserFilter = { id: string; value: unknown; logic?: 'and' | 'or' }
export type UserSort = { id: string; desc: boolean }

export type UserFetchParams = {
  include_foreign_locations?: number
  current?: number
  pageSize?: number
  filter?: UserFilter[]
  sort?: UserSort[]
}

/** GET/POST /user/fetch — 分页用户列表（路由 any）。 */
export function fetchUsers(params: UserFetchParams) {
  return getPaginated<User>('/user/fetch', params as Record<string, unknown>)
}

/** GET /user/getUserInfoById — 单用户详情（含 invite_user）。 */
export function getUserInfoById(id: number) {
  return get<User>('/user/getUserInfoById', { id })
}

/** UserUpdate 请求类允许的字段（以 Controller 为准）。 */
type UserUpdateFields = {
  id: number
  email?: string
  /** 留空表示不修改。 */
  password?: string
  /** 字节。 */
  transfer_enable?: number
  expired_at?: number | null
  banned?: boolean
  plan_id?: number | null
  commission_rate?: number | null
  discount?: number | null
  is_admin?: boolean
  is_staff?: boolean
  u?: number
  d?: number
  /** 元（Controller 内 *100）。 */
  balance?: number
  commission_type?: number
  /** 元（Controller 内 *100）。 */
  commission_balance?: number
  remarks?: string | null
  speed_limit?: number | null
  device_limit?: number | null
  /** 记录流量审计明细（审计范围为自定义条件时生效）。 */
  traffic_audit_enabled?: boolean
  /** 设置邀请人邮箱，传空则清除邀请人。 */
  invite_user_email?: string
}

export type UserUpdatePayload = UserUpdateFields & {
  original?: Omit<UserUpdateFields, 'id' | 'password' | 'invite_user_email'> & {
    invite_user_email?: string | null
  }
}

/** POST /user/update — 更新用户。 */
export function updateUser(payload: UserUpdatePayload) {
  return post<boolean>('/user/update', payload)
}

/** 批量操作范围。 */
export type BulkScope = 'selected' | 'filtered' | 'all'

/** POST /user/ban — 封禁（按范围）。 */
export function banUsers(params: {
  include_foreign_locations?: number
  scope?: BulkScope
  user_ids?: number[]
  filter?: UserFilter[]
}) {
  return post<boolean>('/user/ban', params)
}

/** POST /user/resetSecret — 重置订阅 token/uuid。 */
export function resetSecret(id: number) {
  return post<boolean>('/user/resetSecret', { id })
}

/** POST /user/setInviteUser — 设置邀请人。 */
export function setInviteUser(id: number, invite_user_email: string) {
  return post<boolean>('/user/setInviteUser', { id, invite_user_email })
}

/** POST /user/destroy — 删除用户及关联数据。 */
export function destroyUser(id: number) {
  return post<boolean>('/user/destroy', { id })
}

export type GeneratePayload = {
  email_prefix?: string
  email_suffix: string
  password?: string
  plan_id?: number | null
  /** null=主站；非空=指定站点。 */
  site_id?: number | null
  expired_at?: number | null
  generate_count?: number
  /** 为真时后端直接以 CSV 流下载（不返回 JSON 列表）。 */
  download_csv?: boolean
}

export type GeneratedUser = {
  email: string
  password: string
  expired_at: string
  uuid: string
  created_at: string
  subscribe_url: string
}

/** POST /user/generate — 生成用户（返回 JSON 列表）。 */
export function generateUsers(payload: GeneratePayload) {
  return post<GeneratedUser[]>('/user/generate', payload)
}

export type SendMailPayload = {
  include_foreign_locations?: number
  subject: string
  content: string
  scope?: BulkScope
  user_ids?: number[]
  filter?: UserFilter[]
  /** filtered 范围时随请求传递的排序列与方向。 */
  sort?: string
  sort_type?: 'ASC' | 'DESC'
}

/** POST /user/sendMail — 群发邮件。 */
export function sendMail(payload: SendMailPayload) {
  return post<boolean>('/user/sendMail', payload)
}

// ----- 资金记录（balanceLogs）-----

export type BalanceLogAccount = 'balance' | 'commission'

/** 一笔余额/佣金变动。金额单位为分（与用户列表的元不同）。 */
export type BalanceLog = {
  id: number
  account: BalanceLogAccount
  /** 变动来源，对齐后端 UserBalanceLog::TYPE_* */
  type: string
  amount: number
  before: number
  after: number
  trade_no: string | null
  related_user_id: number | null
  related_user_email: string | null
  operator_id: number | null
  operator_email: string | null
  remark: string | null
  created_at: number
}

export type BalanceLogsResult = {
  data: BalanceLog[]
  total: number
  page: number
  page_size: number
}

/** GET /user/balanceLogs — 单个用户的余额/佣金变动明细。 */
export function fetchBalanceLogs(params: {
  user_id: number
  account?: BalanceLogAccount | ''
  page?: number
  page_size?: number
}) {
  const clean: Record<string, unknown> = {}
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== null) clean[k] = v
  })
  return get<BalanceLogsResult>('/user/balanceLogs', clean)
}

// ----- 使用记录（usageRecords / clearUsageRecords）-----

export type UsageRecordType = 'connect' | 'subscribe'
export type UsageOrderBy = 'record_at' | 'online' | 'count'
export type UsageOrderDir = 'asc' | 'desc'

export type UsageRecord = {
  id: number
  user_id: number
  user_email: string | null
  online_ip_count: number
  type: UsageRecordType | 'mixed'
  ip: string
  ip_count?: number
  region_count?: number
  location: string | null
  server_id?: number
  server_name?: string
  ua?: string | null
  first_at: number
  record_at: number
  count: number
}

export type UsageRecordsResult = {
  data: UsageRecord[]
  /** 旧后端不会回显，不能将返回的模糊结果当成精确命中。 */
  ip_exact?: boolean
  total: number
  page: number
  page_size: number
}

export type UsageRecordsParams = {
  include_foreign_locations?: number
  mode?: 'strict' | 'relaxed'
  location_record_id?: number
  user_id?: number
  keyword?: string
  type?: UsageRecordType | ''
  ip?: string
  ip_exact?: 0 | 1
  start_time?: number
  end_time?: number
  order_by?: UsageOrderBy
  order_dir?: UsageOrderDir
  page?: number
  page_size?: number
}

/** GET /user/usageRecords — 用户连接/订阅真实 IP 记录（自定义分页结构）。 */
export function fetchUsageRecords(params: UsageRecordsParams) {
  const clean: Record<string, unknown> = {}
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== null) clean[k] = v
  })
  return get<UsageRecordsResult>('/user/usageRecords', clean)
}

export type ClearUsageParams = {
  include_foreign_locations?: number
  user_id?: number
  keyword?: string
  type?: UsageRecordType | ''
  ip?: string
  ip_exact?: 0 | 1
  start_time?: number
  end_time?: number
}

/** POST /user/clearUsageRecords — 按筛选清除使用记录，无条件则清空全部。 */
export async function clearUsageRecords(params: ClearUsageParams) {
  const clean: Record<string, unknown> = {}
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== null) clean[k] = v
  })
  const result = await post<{ deleted: number; event_deleted: number; ip_exact?: boolean }>(
    clearUsageEndpoint(params),
    clean
  )
  if (!Number.isSafeInteger(result?.deleted) || !Number.isSafeInteger(result?.event_deleted) ||
    (params.ip_exact === 1 && result.ip_exact !== true)) {
    throw new Error('未收到有效的清理结果，请刷新后核对记录')
  }
  return result
}

// ----- 订阅记录（按用户汇总 + 逐次时间）-----

export type SubscriptionRecordOrderBy =
  | 'user_id'
  | 'count'
  | 'ip_count'
  | 'first_at'
  | 'record_at'

export type SubscriptionEventOrderBy =
  | 'record_at'
  | 'decision'
  | 'ip'
  | 'location'
  | 'ua'

export type SubscriptionRecord = {
  user_id: number
  user_email: string | null
  subscribe_count: number
  ip_count: number
  first_at: number
  record_at: number
  last_ip: string
  last_location: string
  last_ua: string
  event_count: number
}

export type SubscriptionRecordsResult = {
  data: SubscriptionRecord[]
  total: number
  page: number
  page_size: number
  event_history_available: boolean
}

export type SubscriptionRecordsParams = {
  keyword?: string
  order_by?: SubscriptionRecordOrderBy
  order_dir?: UsageOrderDir
  page?: number
  page_size?: number
}

/** GET /user/subscriptionRecords — 按用户汇总订阅次数和时间。 */
export function fetchSubscriptionRecords(params: SubscriptionRecordsParams) {
  const clean: Record<string, unknown> = {}
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== '' && v !== null) clean[k] = v
  })
  return get<SubscriptionRecordsResult>('/user/subscriptionRecords', clean)
}

export type SubscriptionDecision =
  'allowed' | 'observed' | 'limited' | 'paused' | 'unavailable'

export type SubscriptionRecordEvent = {
  http_status: number | null
  decision: SubscriptionDecision | null
  reason: string | null
  retry_at: number | null
  id: number
  user_id: number
  ip: string
  location: string
  ua: string
  record_at: number
}

export type SubscriptionRecordEventsResult = {
  data: SubscriptionRecordEvent[]
  total: number
  page: number
  page_size: number
}

/** GET /user/subscriptionRecordEvents — 某个用户升级后的逐次订阅时间。 */
export function fetchSubscriptionRecordEvents(params: {
  user_id: number
  order_by?: SubscriptionEventOrderBy
  order_dir?: UsageOrderDir
  page?: number
  page_size?: number
}) {
  return get<SubscriptionRecordEventsResult>(
    '/user/subscriptionRecordEvents',
    params
  )
}

export type SubscriptionTarget = { user_id: number; user_email: string | null }
export type AccessFilter = 'all' | 'observed' | 'limited' | 'paused' | 'review'
export type AccessOrderBy =
  | 'user_id'
  | 'requests'
  | 'observed'
  | 'limited'
  | 'status'
  | 'last_at'
export type AuditOrderBy = 'record_at' | 'admin_email' | 'user_id' | 'action'
export type AccessRow = SubscriptionTarget & {
  requests: number
  limited: number
  observed: number
  last_at: number | null
  paused_until: number | null
  pause_reason: string | null
  retry_at: number | null
  max_requests: number | null
  needs_review: number
  hour_count: number
  previous_count: number
  new_ips: number
  new_clients: number
}
export type SubscriptionRule = {
  mode: 'off' | 'observe' | 'enforce'
  max_requests: number
  window_minutes: number
}
export type SubscriptionPolicy = {
  global: SubscriptionRule
  max_requests?: number | null
  window_minutes?: number | null
  paused_until?: number | null
  pause_reason?: string | null
  retry_at?: number | null
  link_version?: string
}
export type PolicyChange =
  | ({ action: 'global' } & SubscriptionRule)
  | {
      action: 'override'
      user_id: number
      max_requests: number
      window_minutes: number
    }
  | { action: 'inherit' | 'resume'; user_id: number }
  | { action: 'pause'; user_id: number; reason: string; paused_until: number }
  | { action: 'rotate'; user_id: number; link_version: string }
export type SubscriptionAudit = {
  id: number
  user_id: number | null
  action: PolicyChange['action'] | 'clear'
  admin_email: string
  description: string
  paused_until: number | null
  record_at: number
}
export const fetchSubscriptionAccess = (params: {
  keyword: string
  filter: AccessFilter
  order_by?: AccessOrderBy
  order_dir?: UsageOrderDir
  page: number
  page_size: number
}) =>
  get<{ data: AccessRow[]; total: number }>('/user/subscriptionAccess', params)
export const fetchSubscriptionPolicy = (userId?: number) =>
  get<SubscriptionPolicy>('/user/subscriptionPolicy', { user_id: userId })
export const changeSubscriptionPolicy = (change: PolicyChange) =>
  post<boolean>('/user/subscriptionPolicy', change)
export const fetchSubscriptionAudit = (params: {
  page: number
  user_id?: number
  order_by?: AuditOrderBy
  order_dir?: UsageOrderDir
}) =>
  get<{ data: SubscriptionAudit[]; total: number }>(
    '/user/subscriptionAudit',
    params
  )

// ----- 分配订单（OrderController::assign，复用 order 模块语义）-----

/**
 * 订阅周期键（旧版 *_price），assign 接口入参用这些键。
 * 与 order 模块 PERIOD_MAP 保持一致。
 */
export const ASSIGN_PERIOD_MAP: Record<string, string> = {
  month_price: '月付',
  quarter_price: '季付',
  half_year_price: '半年付',
  year_price: '年付',
  two_year_price: '两年付',
  three_year_price: '三年付',
  onetime_price: '一次性',
  reset_price: '流量重置包',
}

export type AssignOrderPayload = {
  user_id?: number
  email?: string
  /** null=主站；非空=按该站点消歧邮箱。 */
  site_id?: number | null
  plan_id: number
  /** 周期键，如 month_price。 */
  period: string
  /** 单位：分。 */
  total_amount: number
}

/** POST /order/assign — 为指定用户分配订单（返回 trade_no）。 */
export function assignOrder(payload: AssignOrderPayload) {
  return post<string>('/order/assign', payload)
}

// ----- TA的订单（OrderController::fetch 按 user_id 过滤）-----

export const ORDER_STATUS_MAP: Record<number, string> = {
  0: '待支付',
  1: '开通中',
  2: '已取消',
  3: '已完成',
  4: '已折抵',
}

export type UserOrder = {
  id: number
  trade_no: string
  plan_id: number
  /** 旧版周期键。 */
  period: string | null
  /** 分。 */
  total_amount: number
  type: number
  status: number
  created_at: number
  plan?: PlanBrief | null
}

/** GET /order/fetch — 按 user_id 过滤该用户订单。 */
export function fetchUserOrders(userId: number, current = 1, pageSize = 20) {
  return getPaginated<UserOrder>('/order/fetch', {
    current,
    pageSize,
    filter: [{ id: 'user_id', value: `eq:${userId}` }],
  })
}

// ----- TA的邀请（UserController::fetch 按 invite_user_id 过滤）-----

export type InvitedUser = {
  id: number
  email: string
  created_at: number
  expired_at: number | null
  banned: number
  plan?: PlanBrief | null
}

/** GET /user/fetch — 按 invite_user_id 过滤该用户邀请的下级。 */
export function fetchInvitedUsers(userId: number, current = 1, pageSize = 20) {
  return getPaginated<User>('/user/fetch', {
    current,
    pageSize,
    filter: [{ id: 'invite_user_id', value: `eq:${userId}` }],
  })
}

// ----- TA的流量记录（StatController::getStatUser）-----

/** v2_stat_user 行（每日流量聚合）。 */
export type StatUserRecord = {
  id: number
  user_id: number
  /** 上行（已按倍率计费的字节）。 */
  u: number
  /** 下行（已按倍率计费的字节）。 */
  d: number
  /** 节点倍率（展示时 u/d 需除以它还原实际流量）。 */
  server_rate: string | number
  /** 记录时间（秒级时间戳）。 */
  record_at: number
}

/** getStatUser 返回结构（非标准信封：{ data, total }）。 */
export type StatUserResult = {
  data: StatUserRecord[]
  total: number
}

/**
 * GET /stat/getStatUser — 按 user_id 的每日流量记录。
 * 返回非标准信封 { data, total }，api-client 不会拆包，原样返回。
 */
export function fetchUserTraffic(userId: number, page = 1, pageSize = 20) {
  return get<StatUserResult>('/stat/getStatUser', {
    user_id: userId,
    page,
    pageSize,
  })
}

// ----- 重置流量（TrafficResetController::resetUser）-----

/** POST /traffic-reset/reset-user — 手动重置用户流量。 */
export function resetUserTraffic(userId: number, reason?: string) {
  return post<{ user_id: number; email: string }>('/traffic-reset/reset-user', {
    user_id: userId,
    reason: reason || undefined,
  })
}

// ----- 套餐下拉（来自 PlanController::fetch）-----

export type Plan = {
  id: number
  name: string
  group_id: number
  site_id: number | null
}

/** GET /plan/fetch — 套餐列表（用于编辑/筛选下拉）。 */
export function fetchPlans() {
  return get<Plan[]>('/plan/fetch')
}

export type { Paginated }
