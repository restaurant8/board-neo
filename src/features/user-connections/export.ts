import { format } from 'date-fns'
import type {
  OnlineConnectionRow,
  OnlineConnectionsParams,
  OnlineConnectionsResult,
} from './api'
import { isSharedIp, riskDevices, riskLabel } from './state.ts'

type Cell = string | number | null | undefined
type Column = [string, (row: OnlineConnectionRow) => Cell]

function csvCell(value: Cell) {
  // 引号只能保护列边界，Excel 仍会执行公式。先压平换行和控制字符，再保护公式前缀。
  const text = String(value ?? '').replace(/\p{Cc}+/gu, ' ')
  const prefix = /^[\s\p{Cf}]*[=+@＝＋－＠-]/u.test(text) ? "'" : ''
  return `"${prefix}${text.replace(/"/g, '""')}"`
}

export function buildConnectionsCsv(
  rows: readonly OnlineConnectionRow[],
  serverId?: number,
  sourceId = serverId
) {
  const columns: Column[] = [
    ['用户 ID', (r) => r.user_id],
    ['邮箱', (r) => r.user_email],
    ['封禁', (r) => (r.banned ? '是' : '否')],
    [
      '站点',
      (r) => r.site_name ?? (r.site_id == null ? '主站' : `#${r.site_id}`),
    ],
    ['套餐', (r) => r.plan_name ?? (r.plan_id == null ? '' : `#${r.plan_id}`)],
    ['风险等级', (r) => riskLabel(r.risk_level)],
    ['风险分', (r) => r.risk_score],
    [
      '命中规则与加分',
      (r) =>
        r.risk_reasons
          .map((reason) =>
            reason.points == null
              ? reason.label
              : `${reason.label} (+${reason.points})`
          )
          .join(' | '),
    ],
    [
      '风险原因',
      (r) => r.risk_reasons.map((reason) => reason.detail).join(' | '),
    ],
    [
      '账号上报状态',
      (r) =>
        !r.connections_reported
          ? '未上报'
          : r.partial_connections_reported
            ? '部分上报'
            : '完整上报',
    ],
    ['全站并发', (r) => (r.connections_reported ? r.total_connections : null)],
    ['筛选节点 ID', () => serverId],
    ['并发来源节点 ID', () => sourceId],
    [
      '筛选节点并发',
      (r) =>
        serverId == null
          ? null
          : r.filtered_connections_reported
            ? r.filtered_connections
            : '未上报',
    ],
    ['原始在线 IP 数', (r) => r.online_devices],
    ['风控设备数（不含入口）', riskDevices],
    ['设备上限', (r) => r.device_limit ?? '不限'],
    ['设备超限', (r) => (r.is_over_limit ? '是' : '否')],
    ['地域统计口径', (r) => (r.risk_same_province ? '城市' : '省份或地区')],
    ['风控地区数（不含入口）', (r) => r.online_region_count],
    ['共用 IP 数（不含入口）', (r) => r.ips.filter(isSharedIp).length],
    [
      'IP、在线账号数与归属地',
      (r) =>
        r.ips
          .map((item) =>
            [
              item.ip,
              item.whitelisted ? '已知入口' : isSharedIp(item) ? '共用' : '',
              `${item.shared_users} 个账号`,
              item.location || item.city,
            ]
              .filter(Boolean)
              .join(' ')
          )
          .join(' | '),
    ],
    ['节点数', (r) => r.node_count],
    [
      '节点与并发',
      (r) =>
        r.nodes
          .map(
            (node) =>
              `#${node.server_id} ${node.server_name} (${node.connections ?? '未上报'}${node.partial_connections_reported ? '，部分上报' : ''})`
          )
          .join(' | '),
    ],
    [
      '最近活跃（本地时间）',
      (r) =>
        r.last_seen_at
          ? format(r.last_seen_at * 1000, 'yyyy-MM-dd HH:mm:ss')
          : null,
    ],
  ]
  const lines = [columns.map(([name]) => csvCell(name)).join(',')]
  for (const row of rows)
    lines.push(columns.map(([, get]) => csvCell(get(row))).join(','))
  return '\uFEFF' + lines.join('\r\n')
}

export function exportLimit(value?: number) {
  return value != null && Number.isSafeInteger(value) && value > 0
    ? value
    : undefined
}

export type SnapshotRequest = {
  params: OnlineConnectionsParams
  sourceId?: number
  total: number
  limit?: number
}

/** 只取一次服务端快照。轮询中的账号和顺序都会变，不能拼接多次分页查询。 */
export async function fetchExportSnapshot(
  { params, sourceId, total, limit }: SnapshotRequest,
  fetchSnapshot: (
    params: OnlineConnectionsParams
  ) => Promise<OnlineConnectionsResult>
) {
  const max = exportLimit(limit)
  if (!max) throw new Error('当前后端仅支持导出本页')
  if (total > max) throw new Error(`单次最多导出 ${max} 个账号，请缩小筛选范围`)

  const result = await fetchSnapshot({ ...params, page: 1, export_all: 1 })
  const serverLimit = exportLimit(result.summary?.export_limit)
  if (!serverLimit)
    throw new Error('当前后端不支持导出全部结果，请改用导出本页')
  if (
    (result.effective_server_id ?? params.server_id) !==
    (sourceId ?? params.server_id)
  )
    throw new Error('筛选节点的实际数据来源已变化，请刷新核对后再导出')
  const cap = Math.min(serverLimit, max)
  if (result.total > cap)
    throw new Error(`当前结果超过 ${cap} 个账号，请缩小筛选范围`)

  // 校验本次响应的 total，允许点击导出与快照生成之间有账号上线或离线。
  if (
    result.page !== 1 ||
    !Array.isArray(result.list) ||
    result.list.length !== result.total ||
    new Set(result.list.map((row) => row.user_id)).size !== result.total
  ) {
    throw new Error('返回的账号快照不完整或有重复，未导出文件，请刷新重试')
  }
  return result.list
}

/** 下载已取得的单页或完整快照，不在下载阶段发起额外请求。 */
export function exportConnectionsCsv(
  rows: readonly OnlineConnectionRow[],
  serverId?: number,
  scope: '本页' | '全部筛选结果' = '本页',
  sourceId = serverId
): void {
  if (!rows.length) return
  const csv = new Blob([buildConnectionsCsv(rows, serverId, sourceId)], {
    type: 'text/csv;charset=utf-8',
  })
  const url = URL.createObjectURL(csv)
  const link = document.createElement('a')
  link.href = url
  link.download = `连接与风控-${scope}-${format(new Date(), 'yyyyMMdd-HHmmss')}.csv`
  try {
    link.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
