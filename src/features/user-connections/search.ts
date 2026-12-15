import { z } from 'zod'
import type { OnlineConnectionsParams, OnlineConnectionsResult } from './api'

const positive = z.number().int().positive()
const ipv6 = z.ipv6()
const ipAddress = z.union([z.ipv4(), ipv6])

export const connectionSearch = z.object({
  tab: z.enum(['realtime', 'usage', 'subscription']).optional(),
  keyword: z
    .union([z.string().trim().max(255), positive])
    .transform(String)
    .optional(),
  ip: ipAddress.optional(),
  user_id: positive.optional(),
  server_id: positive.optional(),
  site_id: z
    .union([z.literal('main'), positive, z.string().regex(/^[1-9]\d*$/)])
    .transform(String)
    .optional(),
  risk_level: z
    .enum(['any_risk', 'critical', 'warning', 'low', 'normal'])
    .optional(),
  risk_rule: z
    .enum([
      'high_concurrency',
      'dense_per_ip',
      'multi_region',
      'device_over_limit',
      'multi_node_fanout',
      'shared_client_ip',
    ])
    .optional(),
  min_connections: positive.optional(),
  min_devices: positive.optional(),
  min_risk_devices: positive.optional(),
  min_nodes: positive.optional(),
  min_risk_score: positive.max(100).optional(),
  min_shared_users: positive.min(2).optional(),
  report_status: z.enum(['complete', 'partial', 'missing']).optional(),
  only_over_limit: z.literal(1).optional(),
  only_whitelisted: z.literal(1).optional(),
  order_by: z
    .enum([
      'risk',
      'devices',
      'risk_devices',
      'nodes',
      'connections',
      'last_seen_at',
    ])
    .optional(),
  order_dir: z.enum(['asc', 'desc']).optional(),
  page: positive.optional(),
  page_size: positive.max(200).optional(),
})

export type ConnectionSearch = z.output<typeof connectionSearch>

export function searchTarget(
  input: string
): Pick<ConnectionSearch, 'ip' | 'keyword' | 'user_id'> {
  const text = input.trim()
  const uid = /^#?(\d+)$/.exec(text)
  return {
    keyword: undefined,
    user_id: undefined,
    ip: undefined,
    ...(ipAddress.safeParse(text).success
      ? { ip: text }
      : uid && positive.safeParse(Number(uid[1])).success
        ? { user_id: Number(uid[1]) }
        : { keyword: text || undefined }),
  }
}

export function connectionParams(
  search: ConnectionSearch
): OnlineConnectionsParams {
  const { tab: _tab, ...filters } = search
  return {
    ...filters,
    // 来自用户管理页的邮箱仅供预填。账号查询由 user_id 精确定位。
    keyword: filters.user_id ? String(filters.user_id) : filters.keyword,
    order_by: filters.order_by ?? 'connections',
    order_dir: filters.order_dir ?? 'desc',
    page: filters.page ?? 1,
    page_size: filters.page_size ?? 20,
  }
}

/** 旧接口会忽略 user_id，数字 keyword 还可能命中其他账号的邮箱和 IP。 */
export function unsupportedConnectionFilters(
  params: OnlineConnectionsParams,
  data?: OnlineConnectionsResult
) {
  if (!data) return false
  if (
    params.user_id &&
    (data.total > 1 || data.list.some((row) => row.user_id !== params.user_id))
  )
    return true
  return (
    !data.summary.risk_rule_counts &&
    !!(
      params.user_id ||
      params.min_devices ||
      params.min_risk_devices ||
      params.order_by === 'risk_devices' ||
      params.min_nodes ||
      params.min_shared_users ||
      params.min_risk_score ||
      params.report_status ||
      params.only_whitelisted
    )
  )
}

/** 从任一受限视图进行 IP 反查，都必须能看到全站使用该地址的账号。 */
export function lookupIp(ip: string, pageSize?: number): ConnectionSearch {
  return { ip, page_size: pageSize, order_by: 'risk' }
}

export function parseWhitelistInput(input: string) {
  const ips = [
    ...new Set(
      input
        .trim()
        .split(/[\s,，;；]+/)
        .filter(Boolean)
        .map(normalizedIp)
    ),
  ]
  const invalid = ips.find((ip) => !ipAddress.safeParse(ip).success)
  const error = invalid
    ? `无效 IP「${invalid}」，请填写完整的 IPv4 或 IPv6 地址`
    : ips.length > 100
      ? '每次最多添加 100 个 IP'
      : undefined
  return { ips, error }
}

/** 从单个 IP 打开管理框后，只有处理完该地址才退出。 */
export function matchesQuickEntry(initialIp: string, targets: string[]) {
  return (
    !!initialIp &&
    targets.length === 1 &&
    normalizedIp(initialIp) === normalizedIp(targets[0])
  )
}

/** PHP 和浏览器对同一 IPv6 地址可能分别返回点分和十六进制形式。 */
export function findByIp<T extends { ip: string }>(
  entries: readonly T[] | undefined,
  ip?: string
) {
  if (!ip) return
  const key = normalizedIp(ip)
  return entries?.find((entry) => normalizedIp(entry.ip) === key)
}

/** 用于将节点上报的 IP 对应到后端返回的标准格式地址。 */
export function normalizedIp(ip: string) {
  if (!ip.includes(':') || !ipv6.safeParse(ip).success) return ip
  const host = new URL(`http://[${ip}]/`).hostname.slice(1, -1)
  const mapped = /^::ffff:([a-f0-9]+):([a-f0-9]+)$/.exec(host)
  if (!mapped) return host
  const high = parseInt(mapped[1], 16)
  const low = parseInt(mapped[2], 16)
  return [high >> 8, high & 255, low >> 8, low & 255].join('.')
}
