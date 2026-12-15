import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Copy,
  ListPlus,
  ShieldCheck,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { UserEmailLink } from '@/components/user-email-link'
import type {
  OnlineConnectionOrderBy,
  OnlineConnectionRow,
  OnlineConnectionsResult,
  RiskLevel,
} from './api'
import { ConnectionActions, type ConnectionAction } from './connection-actions'
import { type ConnectionSearch, normalizedIp } from './search'
import { isSharedIp, riskDevices, riskLabel } from './state'

export type EvidenceTab = 'realtime' | 'usage' | 'subscription' | 'traffic'
type Props = {
  search: ConnectionSearch
  data: OnlineConnectionsResult
  change: (patch: ConnectionSearch) => void
  openDetail: (row: OnlineConnectionRow, tab?: EvidenceTab) => void
  filterByExactIp: (ip: string) => void
  filterByNode: (serverId: number) => void
  onAction: (target: ConnectionAction) => void
  manageIp?: (ip: string) => void
}

const riskColor: Record<RiskLevel, string> = {
  critical: 'text-rose-700 dark:text-rose-300 bg-rose-500/10',
  warning: 'text-amber-800 dark:text-amber-300 bg-amber-500/10',
  low: 'text-sky-700 dark:text-sky-300 bg-sky-500/10',
  normal: 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/10',
}

function seen(ts: number) {
  if (!ts) return '—'
  const elapsed = Math.max(0, Math.floor(Date.now() / 1000) - ts)
  if (elapsed < 5) return '刚刚'
  if (elapsed < 60) return elapsed + ' 秒前'
  if (elapsed < 3600) return Math.floor(elapsed / 60) + ' 分钟前'
  return new Date(ts * 1000).toLocaleTimeString('zh-CN', { hour12: false })
}

async function copyEmail(email: string) {
  try {
    await navigator.clipboard.writeText(email)
    toast.success('已复制邮箱')
  } catch {
    toast.error('无法复制，请检查浏览器剪贴板权限')
  }
}

function Account({ row }: { row: OnlineConnectionRow }) {
  return (
    <>
      <div className='flex items-center gap-1' title={row.user_email}>
        <UserEmailLink
          email={row.user_email}
          className='min-w-0 truncate font-medium [&_svg]:hidden'
        />
        <button
          className='shrink-0 p-0.5 text-muted-foreground hover:text-foreground'
          aria-label={'复制邮箱 ' + row.user_email}
          onClick={(e) => {
            e.stopPropagation()
            void copyEmail(row.user_email)
          }}
        >
          <Copy className='size-3.5' />
        </button>
      </div>
      <div className='mt-1 flex items-center gap-1.5 text-xs text-muted-foreground'>
        <span>#{row.user_id}</span>
        <span className='truncate' title={row.plan_name ?? undefined}>
          {row.plan_name || '无套餐'}
          {row.site_name ? ' · ' + row.site_name : ''}
        </span>
        {!!row.speed_limit && (
          <span className='shrink-0'>{row.speed_limit}M</span>
        )}
        {!!row.banned && <span className='shrink-0 text-rose-600'>已封禁</span>}
      </div>
    </>
  )
}

function Risk({ row }: { row: OnlineConnectionRow }) {
  const reasons = row.risk_reasons
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className='flex flex-wrap items-center gap-1.5 @min-[900px]:block'>
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium tabular-nums',
              riskColor[row.risk_level]
            )}
          >
            {riskLabel(row.risk_level)} <span>{row.risk_score}</span>
          </span>
          {!!reasons.length && (
            <span className='flex min-w-0 items-center gap-1 text-xs text-muted-foreground @min-[900px]:mt-1'>
              <span className='truncate'>{reasons[0].label}</span>
              {reasons.length > 1 && <span>+{reasons.length - 1}</span>}
            </span>
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent className='max-w-xs space-y-1'>
        {reasons.length
          ? reasons.map((r) => (
              <p key={r.code}>
                <strong>
                  {r.label} {r.points != null && '+' + r.points}
                </strong>{' '}
                · {r.detail}
              </p>
            ))
          : '当前未命中风险规则'}
      </TooltipContent>
    </Tooltip>
  )
}

function Addresses({
  row,
  search,
  filterByExactIp,
  manageIp,
  entryNotes,
}: Pick<Props, 'search' | 'filterByExactIp' | 'manageIp'> & {
  row: OnlineConnectionRow
  entryNotes: Map<string, string>
}) {
  const exact = search.ip && normalizedIp(search.ip)
  const priority = (ip: OnlineConnectionRow['ips'][number]) => {
    if (exact && normalizedIp(ip.ip) === exact) return Infinity
    if (search.only_whitelisted && ip.whitelisted)
      return Number.MAX_SAFE_INTEGER
    return isSharedIp(ip) ? ip.shared_users : 0
  }
  const preview = [...row.ips]
    .sort((a, b) => priority(b) - priority(a))
    .slice(0, 2)
  return preview.length ? (
    <div className='space-y-1.5'>
      {preview.map((item) => (
        <div key={item.ip} className='text-xs'>
          <div className='flex flex-wrap items-center gap-x-1'>
            <button
              type='button'
              className='max-w-full text-left font-mono font-medium wrap-anywhere hover:underline'
              title={item.ip + ' · 查看全站关联账号'}
              onClick={(e) => {
                e.stopPropagation()
                filterByExactIp(item.ip)
              }}
            >
              {item.ip}
            </button>
            <span className='inline-flex items-center gap-0.5'>
              {item.whitelisted ? (
                <span className='shrink-0 text-emerald-700 dark:text-emerald-400'>
                  入口
                </span>
              ) : (
                isSharedIp(item) && (
                  <span className='shrink-0 text-amber-700 dark:text-amber-400'>
                    {item.shared_users} 个账号共用
                  </span>
                )
              )}
              {manageIp && (
                <button
                  className='shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground'
                  aria-label={
                    (item.whitelisted ? '管理入口 ' : '加入白名单 ') + item.ip
                  }
                  title={item.whitelisted ? '管理入口' : '加入入口白名单'}
                  onClick={(e) => {
                    e.stopPropagation()
                    manageIp(item.ip)
                  }}
                >
                  {item.whitelisted ? (
                    <ShieldCheck className='size-3.5' />
                  ) : (
                    <ListPlus className='size-3.5' />
                  )}
                </button>
              )}
            </span>
          </div>
          <div className='truncate text-muted-foreground' title={item.location}>
            {item.whitelisted && entryNotes.get(normalizedIp(item.ip)) && (
              <span className='me-1 font-medium text-emerald-700 dark:text-emerald-400'>
                {entryNotes.get(normalizedIp(item.ip))} ·
              </span>
            )}
            {item.location || item.city || '未知归属地'}
          </div>
        </div>
      ))}
      {row.ips.length > 2 && (
        <div className='text-xs text-muted-foreground'>
          另有 {row.ips.length - 2} 个 IP
        </div>
      )}
    </div>
  ) : (
    <span className='text-xs text-muted-foreground'>暂无在线 IP</span>
  )
}

export function ConnectionList({
  data,
  search,
  openDetail,
  change,
  filterByNode,
  onAction,
  filterByExactIp,
  manageIp,
}: Props) {
  const { list, nodes, summary } = data
  const entryNotes = new Map(
    summary.ip_whitelist?.map(({ ip, note }) => [normalizedIp(ip), note])
  )
  const sourceId = data.effective_server_id ?? search.server_id
  const node = nodes.find((n) => n.id === sourceId)
  const denominator = search.server_id
    ? node?.user_connections
    : summary.total_user_connections
  const showRiskDevices = !!summary.risk_rule_counts
  const ascending = search.order_dir === 'asc'
  const sortable = (
    key: OnlineConnectionOrderBy,
    title: string,
    width: string
  ) => {
    const selected = (search.order_by ?? 'connections') === key
    const Icon = selected ? (ascending ? ArrowUp : ArrowDown) : ArrowUpDown
    return (
      <th
        className={width}
        aria-sort={selected ? (ascending ? 'ascending' : 'descending') : 'none'}
      >
        <button
          title={
            key === 'risk_devices' ? '风控设备数不含白名单入口' : undefined
          }
          onClick={() =>
            change({
              order_by: key,
              order_dir: selected && !ascending ? 'asc' : 'desc',
            })
          }
          className={cn(
            'inline-flex items-center gap-1 hover:text-foreground',
            selected && 'text-foreground'
          )}
        >
          {title}
          <Icon className={cn('size-3.5', !selected && 'opacity-40')} />
        </button>
      </th>
    )
  }
  return (
    <table className='block w-full table-fixed text-start text-sm @min-[900px]:table'>
      <thead className='hidden border-y bg-muted/40 text-xs text-muted-foreground @min-[900px]:table-header-group [&_th]:px-2 [&_th]:py-3 [&_th]:text-start [&_th]:font-medium'>
        <tr>
          <th className='w-[18%] ps-4!'>账号 / 套餐</th>
          {sortable('risk', '风险', 'w-[10%]')}
          {sortable(
            'connections',
            search.server_id ? '节点并发' : '并发数',
            'w-[10%]'
          )}
          {sortable('devices', '在线 IP', 'w-[8%]')}
          {showRiskDevices && sortable('risk_devices', '风控设备', 'w-[10%]')}
          {sortable('nodes', '所连节点', 'w-[10%]')}
          <th>客户端 IP / 归属地</th>
          {sortable('last_seen_at', '活跃时间', 'w-22')}
          <th className='w-23 pe-4! text-end!'>操作</th>
        </tr>
      </thead>
      <tbody className='block divide-y border-t @min-[900px]:table-row-group @min-[900px]:border-t-0'>
        {list.map((row) => {
          const connections = search.server_id
            ? row.filtered_connections
            : row.total_connections
          const reported = search.server_id
            ? row.filtered_connections_reported
            : row.connections_reported
          const share =
            denominator && reported && connections
              ? Math.min(100, (connections / denominator) * 100)
              : 0
          const devices = riskDevices(row)
          const visibleNode =
            row.nodes.find((n) => n.server_id === sourceId) ?? row.nodes[0]
          return (
            <tr
              key={row.user_id}
              onClick={() => openDetail(row)}
              className='grid cursor-pointer grid-cols-6 items-center gap-x-2 gap-y-2 px-3 py-3 transition-colors hover:bg-muted/30 @min-[900px]:table-row [&>td]:min-w-0 @min-[900px]:[&>td]:table-cell @min-[900px]:[&>td]:px-2 @min-[900px]:[&>td]:py-3'
            >
              <td className='col-span-4 @min-[900px]:ps-4! @lg:col-span-2'>
                <Account row={row} />
              </td>
              <td className='col-span-6 @lg:col-span-2'>
                <Risk row={row} />
              </td>
              <td className='col-span-2'>
                <div className='mb-1 text-xs text-muted-foreground @min-[900px]:hidden'>
                  {search.server_id ? '节点并发' : '并发数'}
                </div>
                {reported && connections != null ? (
                  <>
                    <div className='flex flex-wrap items-baseline gap-x-1 font-medium tabular-nums'>
                      {connections.toLocaleString()}
                      {share > 0 && (
                        <span className='text-[11px] font-normal text-muted-foreground'>
                          {share.toFixed(1)}%
                        </span>
                      )}
                    </div>
                    {share > 0 && (
                      <div className='mt-1 h-1 max-w-20 overflow-hidden rounded-full bg-muted'>
                        <div
                          className='h-full rounded-full bg-sky-500'
                          style={{ width: Math.max(2, share) + '%' }}
                        />
                      </div>
                    )}
                    {search.server_id &&
                      row.total_connections !== connections && (
                        <div className='mt-1 text-xs text-muted-foreground'>
                          全站 {row.total_connections}
                        </div>
                      )}
                  </>
                ) : (
                  <span className='text-xs text-muted-foreground'>未上报</span>
                )}
                {row.partial_connections_reported && (
                  <div className='mt-1 text-xs text-muted-foreground'>
                    部分上报
                  </div>
                )}
              </td>
              <td className='col-span-2'>
                <div className='mb-1 text-xs text-muted-foreground @min-[900px]:hidden'>
                  在线 IP
                </div>
                <div className='font-medium tabular-nums'>
                  {row.online_devices}
                </div>
                <div
                  className={cn(
                    'text-xs text-muted-foreground tabular-nums',
                    row.is_over_limit && 'text-rose-600 dark:text-rose-400',
                    showRiskDevices && '@min-[900px]:hidden'
                  )}
                >
                  风控 {devices}/{row.device_limit ?? '∞'}
                </div>
                {row.online_region_count >= 2 && (
                  <div className='mt-1 text-xs text-amber-700 dark:text-amber-400'>
                    {row.online_region_count}{' '}
                    {row.risk_same_province ? '城' : '省/区'}
                  </div>
                )}
              </td>
              {showRiskDevices && (
                <td
                  className={cn(
                    'hidden font-medium tabular-nums',
                    row.is_over_limit && 'text-rose-600 dark:text-rose-400'
                  )}
                  title='风控设备数（不含白名单入口）/ 设备上限'
                >
                  {devices}{' '}
                  <span className='font-normal text-muted-foreground'>
                    / {row.device_limit ?? '∞'}
                  </span>
                </td>
              )}
              <td className='col-span-2'>
                <div className='mb-1 text-xs text-muted-foreground @min-[900px]:hidden'>
                  所连节点
                </div>
                {visibleNode && (
                  <button
                    className='block max-w-full truncate rounded bg-muted px-1.5 py-1 text-xs hover:underline'
                    title={
                      '查看此节点的全站在线账号 · ' + visibleNode.server_name
                    }
                    onClick={(e) => {
                      e.stopPropagation()
                      filterByNode(visibleNode.server_id)
                    }}
                  >
                    {visibleNode.server_name}
                  </button>
                )}
                {row.node_count > 1 && (
                  <div className='mt-1 text-xs text-muted-foreground'>
                    共 {row.node_count} 个节点
                  </div>
                )}
              </td>
              <td className='col-span-5 @lg:col-span-4'>
                <Addresses
                  row={row}
                  entryNotes={entryNotes}
                  search={search}
                  filterByExactIp={filterByExactIp}
                  manageIp={manageIp}
                />
              </td>
              <td
                className='col-span-1 text-end text-xs text-muted-foreground @min-[900px]:text-start @lg:col-span-2'
                title={
                  row.last_seen_at
                    ? new Date(row.last_seen_at * 1000).toLocaleString('zh-CN')
                    : undefined
                }
              >
                {seen(row.last_seen_at)}
              </td>
              <td
                className='col-span-2 col-start-5 row-start-1 text-end @min-[900px]:pe-3!'
                onClick={(e) => e.stopPropagation()}
              >
                <div className='inline-flex items-center'>
                  <Button
                    size='sm'
                    variant='ghost'
                    className='px-2'
                    onClick={() => openDetail(row)}
                  >
                    明细
                  </Button>
                  <ConnectionActions
                    row={row}
                    onAction={onAction}
                    onInspect={(tab) => openDetail(row, tab)}
                  />
                </div>
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
