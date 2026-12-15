import { useState } from 'react'
import {
  Activity,
  BarChart3,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Globe,
  History,
  Network,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { UserEmailLink } from '@/components/user-email-link'
import { SubscriptionRecordsPanel } from '@/features/user/components/subscription-records-dialog'
import { UsageRecordsPanel } from '@/features/user/components/usage-records-dialog'
import { type OnlineConnectionRow, type RiskLevel } from './api'
import { ConnectionActions, type ConnectionAction } from './connection-actions'
import { ConnectionEndpoints } from './connection-endpoints'
import { isSharedIp, riskDevices, riskLabel } from './state'
import { UserTrafficEvidence } from './user-traffic-evidence'

const riskStyles: Record<RiskLevel, string> = {
  critical: 'border-rose-500/40 bg-rose-500/5 text-rose-700 dark:text-rose-400',
  warning:
    'border-amber-500/40 bg-amber-500/5 text-amber-700 dark:text-amber-400',
  low: 'border-blue-500/40 bg-blue-500/5 text-blue-700 dark:text-blue-400',
  normal:
    'border-emerald-500/40 bg-emerald-500/5 text-emerald-700 dark:text-emerald-400',
}

const tabs = [
  { value: 'realtime', icon: Activity, label: '实时连接' },
  { value: 'usage', icon: ScrollText, label: '历史 IP' },
  { value: 'subscription', icon: History, label: '订阅策略' },
  { value: 'traffic', icon: BarChart3, label: '流量去向' },
] as const

type EvidenceTab = (typeof tabs)[number]['value']

function activeTime(row: OnlineConnectionRow) {
  if (!row.last_seen_at) return '未知'
  return new Date(row.last_seen_at * 1000).toLocaleString('zh-CN', {
    hour12: false,
  })
}

function concurrency(row: OnlineConnectionRow) {
  if (!row.connections_reported || row.total_connections == null)
    return '未上报'
  return row.total_connections.toLocaleString()
}

// 仅复制可用于交接的账号编号和汇总数字。规则详情可能包含客户端 IP。
async function copySummary(row: OnlineConnectionRow, live: boolean) {
  const text = [
    `UID #${row.user_id} · ${live ? '实时连接' : '保留快照'} · 最近活跃 ${activeTime(row)}`,
    `${riskLabel(row.risk_level)} ${row.risk_score}/100 · ${
      row.risk_reasons
        .map((r) => (r.points == null ? r.label : `${r.label} +${r.points}`))
        .join('、') || '未命中规则'
    }`,
    `并发 ${concurrency(row)}${row.partial_connections_reported ? '（部分上报）' : ''} · 在线 IP ${row.online_devices} · 风控设备 ${riskDevices(row)}/${row.device_limit ?? '不限'} · ${row.node_count} 个节点`,
    `${row.online_region_count} 个${row.risk_same_province ? '城市' : '省份或地区'} · ${row.ips.filter(isSharedIp).length} 个共用 IP · ${row.ips.filter((item) => item.whitelisted).length} 个白名单入口`,
  ]
  try {
    await navigator.clipboard.writeText(text.join('\n'))
    toast.success('已复制排查摘要，不含邮箱和 IP 明细')
  } catch {
    toast.error('无法复制摘要，请检查浏览器剪贴板权限')
  }
}

type ConnectionDetailProps = {
  row: OnlineConnectionRow | null
  isRealtimePresent?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  onAction: (target: ConnectionAction) => void
  includeForeignLocations: boolean
  onForeignLocationsChange: (enabled: boolean) => void
  onFilterByNode?: (serverId: number) => void
  onFilterByIp?: (ip: string) => void
  onManageIp?: (ip: string) => void
  initialTab?: EvidenceTab
  navigation?: {
    index: number
    total: number
    hasNextPage: boolean
    onPrevious: () => void
    onNext: () => void
  }
}

export function ConnectionDetailSheet({
  row,
  isRealtimePresent = true,
  open,
  onOpenChange,
  onAction,
  includeForeignLocations,
  onForeignLocationsChange,
  onFilterByNode,
  onFilterByIp,
  onManageIp,
  initialTab = 'realtime',
  navigation,
}: ConnectionDetailProps) {
  // 只在重新打开时重置页签。连续核查时保留页签，但按 UID 隔离表单、弹窗和记录。
  const [evidenceTab, setEvidenceTab] = useState<EvidenceTab>(initialTab)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setEvidenceTab(initialTab)
  }

  if (!row) return null
  const close = () => onOpenChange(false)
  const lockedUser = { id: row.user_id, email: row.user_email }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        className='w-full gap-0 overflow-y-auto p-0 sm:max-w-4xl'
        onPointerDownOutside={(event) => {
          // 页级弹窗关闭后，Radix 仍会把该次点击传给抽屉。只响应抽屉自己的遮罩。
          const target = event.detail.originalEvent.target
          if (
            target instanceof Element &&
            !target.closest('[data-slot="sheet-overlay"]')
          )
            event.preventDefault()
        }}
      >
        <SheetHeader className='shrink-0 gap-2 px-3 py-3 sm:px-6 sm:py-4'>
          <SheetTitle
            className='flex flex-wrap items-center gap-1.5 pe-7 text-base'
            aria-live='polite'
          >
            <UserEmailLink
              email={row.user_email}
              onNavigate={close}
              className='min-w-0 truncate font-semibold'
            />
            <span className='text-xs font-normal text-muted-foreground'>
              UID #{row.user_id}
            </span>
            <Badge
              variant='outline'
              className={cn('tabular-nums', riskStyles[row.risk_level])}
            >
              {riskLabel(row.risk_level)} · {row.risk_score} 分
            </Badge>
            {row.banned ? <Badge variant='destructive'>已封禁</Badge> : null}
          </SheetTitle>
          <SheetDescription className='text-xs wrap-anywhere'>
            {row.site_name || '主站'} · {row.plan_name || '无套餐'} · 权限组{' '}
            {row.group_name || '未设置'} ·{' '}
            {row.speed_limit ? `${row.speed_limit} Mbps` : '不限速'}
          </SheetDescription>
          {!isRealtimePresent && (
            <p
              role='status'
              className='text-xs text-amber-700 dark:text-amber-400'
            >
              当前无法在本页核实此账号，以下为上次快照。最近活跃于{' '}
              {activeTime(row)}
            </p>
          )}
          <div className='flex flex-wrap items-center gap-2'>
            {navigation && navigation.index >= 0 && navigation.total > 1 && (
              <div className='flex items-center gap-2'>
                <Button
                  variant='outline'
                  size='icon'
                  className='size-8'
                  disabled={navigation.index === 0}
                  aria-label='上一个账号'
                  onClick={navigation.onPrevious}
                >
                  <ChevronLeft />
                </Button>
                <span className='text-xs text-muted-foreground tabular-nums'>
                  本页 {navigation.index + 1}/{navigation.total}
                </span>
                <Button
                  variant='outline'
                  size='icon'
                  className='size-8'
                  disabled={navigation.index >= navigation.total - 1}
                  aria-label='下一个账号'
                  onClick={navigation.onNext}
                >
                  <ChevronRight />
                </Button>
              </div>
            )}
            <Button
              size='sm'
              variant='ghost'
              className='gap-1 px-2'
              title='仅复制 UID、风险与连接汇总'
              onClick={() => copySummary(row, isRealtimePresent)}
            >
              <Copy />
              <span className='max-[370px]:sr-only'>复制摘要</span>
            </Button>
            {open && (
              <ConnectionActions
                key={row.user_id}
                row={row}
                onAction={onAction}
              />
            )}
          </div>
          {navigation?.hasNextPage &&
            navigation.index === navigation.total - 1 && (
              <p role='status' className='text-xs text-muted-foreground'>
                本页最后一条，返回列表可翻到下一页。
              </p>
            )}
        </SheetHeader>

        <Tabs
          value={evidenceTab}
          onValueChange={(value) => setEvidenceTab(value as EvidenceTab)}
          className='flex min-h-48 flex-1 flex-col px-3 sm:px-6'
        >
          <TabsList
            aria-label='账号明细'
            className='grid h-10 w-full shrink-0 grid-cols-4'
          >
            {tabs.map(({ value, icon: Icon, label }) => (
              <TabsTrigger
                key={value}
                value={value}
                className='h-8 gap-1.5 px-1 text-xs sm:text-sm'
              >
                <Icon className='hidden size-4 sm:block' />
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
          {tabs.map(({ value }) => (
            <TabsContent
              key={`${row.user_id}-${value}`}
              value={value}
              className='mt-3 min-h-0 flex-1 overflow-auto pb-5'
            >
              {value === 'realtime' && (
                <>
                  <RiskOverview row={row} />
                  <ConnectionEndpoints
                    row={row}
                    onManageIp={onManageIp}
                    onFilterByNode={
                      onFilterByNode &&
                      ((id) => {
                        onFilterByNode(id)
                        close()
                      })
                    }
                    onFilterByIp={
                      onFilterByIp &&
                      ((ip) => {
                        onFilterByIp(ip)
                        close()
                      })
                    }
                  />
                </>
              )}
              {value === 'usage' && (
                <UsageRecordsPanel
                  active={open && evidenceTab === value}
                  lockedUser={lockedUser}
                  defaultRange='7d'
                  includeForeignLocations={includeForeignLocations}
                  onForeignLocationsChange={onForeignLocationsChange}
                  onNavigateAway={close}
                />
              )}
              {value === 'subscription' && (
                <SubscriptionRecordsPanel
                  active={open && evidenceTab === value}
                  lockedUser={lockedUser}
                  onNavigateAway={close}
                />
              )}
              {value === 'traffic' && (
                <UserTrafficEvidence
                  userId={row.user_id}
                  userEmail={row.user_email}
                  active={open && evidenceTab === value}
                  onNavigateAway={close}
                />
              )}
            </TabsContent>
          ))}
        </Tabs>
      </SheetContent>
    </Sheet>
  )
}

function RiskOverview({ row }: { row: OnlineConnectionRow }) {
  const regionUnit = row.risk_same_province ? '城市' : '省份或地区'
  const entrances = row.ips.filter((item) => item.whitelisted).length
  const hasReasons = row.risk_reasons.length > 0
  return (
    <section className='mb-4 space-y-3 border-b pb-4'>
      <dl className='grid grid-cols-3 divide-x rounded-lg border bg-muted/30 py-3 text-xs'>
        <div className='px-2 sm:px-4'>
          <dt className='flex items-center gap-1 text-muted-foreground'>
            <Zap className='hidden size-3.5 sm:block' />
            TCP/UDP 并发
          </dt>
          <dd className='my-1 text-lg font-semibold tabular-nums'>
            {concurrency(row)}
          </dd>
          <dd className='text-muted-foreground'>
            {entrances > 0
              ? '含白名单入口'
              : row.connections_reported &&
                  row.online_devices > 0 &&
                  row.avg_connections_per_ip != null
                ? `平均 ${row.avg_connections_per_ip} 条/IP`
                : '暂无均值'}
          </dd>
        </div>
        <div className='px-2 sm:px-4'>
          <dt className='flex items-center gap-1 text-muted-foreground'>
            <Globe className='hidden size-3.5 sm:block' />
            风控设备/上限
          </dt>
          <dd
            className={cn(
              'my-1 text-lg font-semibold tabular-nums',
              row.is_over_limit && 'text-rose-700 dark:text-rose-400'
            )}
          >
            {riskDevices(row)} / {row.device_limit ?? '∞'}
          </dd>
          <dd className='text-muted-foreground'>
            共 {row.online_devices} 个在线 IP
          </dd>
        </div>
        <div className='px-2 sm:px-4'>
          <dt className='flex items-center gap-1 text-muted-foreground'>
            <Network className='hidden size-3.5 sm:block' />
            所连节点
          </dt>
          <dd className='my-1 text-lg font-semibold tabular-nums'>
            {row.node_count}
          </dd>
          <dd className='text-muted-foreground' title={activeTime(row)}>
            <span className='max-[370px]:sr-only'>最近活跃 </span>
            {row.last_seen_at
              ? new Date(row.last_seen_at * 1000).toLocaleTimeString('zh-CN', {
                  hour12: false,
                })
              : '未知'}
          </dd>
        </div>
      </dl>

      <div className='flex flex-wrap items-center gap-1.5'>
        {hasReasons ? (
          <ShieldAlert className='size-4' />
        ) : (
          <ShieldCheck className='size-4 text-emerald-600' />
        )}
        <h3 className='text-sm font-semibold'>
          {hasReasons
            ? `命中 ${row.risk_reasons.length} 条规则`
            : '未命中风险规则'}
        </h3>
        {hasReasons && (
          <span className='text-xs text-muted-foreground'>
            总分上限 100 分，展开查看依据
          </span>
        )}
      </div>
      <p className='text-xs leading-relaxed text-muted-foreground'>
        {row.online_region_count
          ? `识别到 ${row.online_region_count} 个${regionUnit}。`
          : '暂无可识别的风控地区。'}
        {row.partial_connections_reported &&
          (entrances > 0 || row.avg_connections_per_ip == null
            ? '仅部分节点上报并发数。'
            : '仅部分节点上报并发数。均值只计入同时上报并发和活跃 IP 的节点实例，IP 按账号去重。')}
        {entrances > 0 &&
          `${entrances} 个白名单入口不计入共用、异地和设备风险。`}
        {!row.connections_reported
          ? '节点未上报并发数，已跳过高并发和单 IP 密度检测。'
          : entrances > 0
            ? '包含入口流量，已跳过单 IP 密度检测。高并发和多节点规则仍生效。'
            : null}
      </p>
      {hasReasons && (
        <div className='grid items-start gap-2 sm:grid-cols-2'>
          {row.risk_reasons.map((reason) => (
            <details
              key={reason.code}
              className={cn(
                'group rounded-md border text-xs',
                riskStyles[reason.level]
              )}
            >
              <summary className='flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 font-semibold [&::-webkit-details-marker]:hidden'>
                {reason.label}
                <span className='ms-auto font-mono tabular-nums'>
                  {reason.points != null && `+${reason.points} 分`}
                </span>
                <ChevronDown className='size-3.5 shrink-0 transition-transform group-open:rotate-180' />
              </summary>
              <p className='px-3 pb-3 leading-relaxed wrap-anywhere text-foreground'>
                {reason.detail}
              </p>
            </details>
          ))}
        </div>
      )}
    </section>
  )
}
