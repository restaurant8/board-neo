import { useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowUpRight,
  ChevronRight,
  Globe,
  ListPlus,
  Server,
  ShieldAlert,
  Info,
  SlidersHorizontal,
  Users,
  Zap,
} from 'lucide-react'
import { toast } from 'sonner'
import { handleServerError } from '@/lib/handle-server-error'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { ConfirmDialog } from '@/components/confirm-dialog'
import {
  RISK_RULE_LABELS,
  type OnlineConnSummary,
  type OnlineNodeStat,
  type RiskRuleCode,
  updateSameProvinceRiskSetting,
} from './api'
import { syncSameProvinceRiskSettingWithStatus } from './risk-setting'
import type { ConnectionSearch } from './search'

type Apply = (filters: ConnectionSearch) => void

const rules: Record<RiskRuleCode, string> = {
  high_concurrency: '账号并发达到 300 加 35 分，达到 800 加 55 分',
  dense_per_ip:
    '可对应到 IP 的并发至少 250，且平均每个 IP 至少 200 条，加 25 分',
  multi_region: '同时在线 2 地加 40 分，3 地及以上加 60 分',
  device_over_limit: '超限加 45 分，满载且上限至少 2 台加 15 分',
  multi_node_fanout: '连接 4 至 5 个节点加 20 分，6 个及以上加 40 分',
  shared_client_ip: '同一 IP 在线 2 个账号加 25 分，3 个及以上加 45 分',
}

export function RiskRules({
  summary,
  showAll,
}: {
  summary?: OnlineConnSummary
  showAll: Apply
}) {
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState<boolean>()
  const mutation = useMutation({
    mutationFn: updateSameProvinceRiskSetting,
    onSuccess: async (_, enabled) => {
      const status = await syncSameProvinceRiskSettingWithStatus(
        client,
        enabled
      )
      setPending(undefined)
      if (status === 'synced') toast.success('已更新全站异地风控规则')
      if (status === 'failed')
        toast.warning('设置已保存，但风控数据刷新失败，请手动刷新')
    },
    onError: handleServerError,
  })
  const sameProvince = !!summary?.risk_same_province
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size='sm' variant='outline'>
          <SlidersHorizontal />
          风控规则
        </Button>
      </DialogTrigger>
      <DialogContent className='w-[calc(100%-1.5rem)] rounded-xl p-4 sm:max-w-xl sm:p-6'>
        <DialogHeader className='text-start'>
          <DialogTitle>实时风控规则</DialogTitle>
          <DialogDescription className='text-xs leading-5'>
            账号风险分按命中项累加，最高 100 分。1–34 分为关注，35–69
            分为预警，70 分起为高危。点击规则查看全站命中账号。
          </DialogDescription>
        </DialogHeader>
        <div className='flex items-center justify-between gap-3 rounded-lg border bg-muted/40 p-3'>
          <div>
            <Label htmlFor='same-province'>同省跨市预警</Label>
            <p className='mt-1 text-xs text-muted-foreground'>
              {sameProvince
                ? '同省不同城市也计为异地'
                : '国内按省份判断，同省不同城市不计为异地'}
            </p>
          </div>
          <Switch
            id='same-province'
            disabled={!summary || mutation.isPending}
            checked={sameProvince}
            onCheckedChange={setPending}
          />
        </div>
        <div className='divide-y'>
          {(Object.keys(rules) as RiskRuleCode[]).map((code) => (
            <button
              key={code}
              type='button'
              onClick={() => {
                setOpen(false)
                showAll({ risk_rule: code, order_by: 'risk' })
              }}
              className='flex w-full items-center justify-between gap-3 py-2.5 text-start hover:bg-muted/40'
            >
              <span>
                <span className='block text-sm font-medium'>
                  {RISK_RULE_LABELS[code]}
                </span>
                <span className='block text-xs leading-5 text-muted-foreground'>
                  {rules[code]}
                </span>
              </span>
              <span className='flex shrink-0 items-center text-sm tabular-nums'>
                {summary?.risk_rule_counts &&
                  `${summary.risk_rule_counts[code] ?? 0} 人`}
                <ChevronRight className='size-4 text-muted-foreground' />
              </span>
            </button>
          ))}
        </div>
        <p className='text-xs leading-5 text-muted-foreground'>
          高并发按已上报的并发总数判断。单 IP 密度只统计同时上报并发和 IP
          的节点实例。使用白名单入口的账号跳过密度检查，仍检查总并发。
        </p>
        <ConfirmDialog
          open={pending !== undefined}
          onOpenChange={(v) =>
            !v && !mutation.isPending && setPending(undefined)
          }
          isLoading={mutation.isPending}
          title={`确认${pending ? '开启' : '关闭'}同省跨市预警？`}
          desc='此操作会改变全站所有账号的异地判断和实时风险分。'
          cancelBtnText='取消'
          confirmText='确认修改'
          handleConfirm={() =>
            pending !== undefined && mutation.mutate(pending)
          }
        />
      </DialogContent>
    </Dialog>
  )
}

function Metric({
  title,
  icon,
  value,
  children,
  onClick,
  className,
}: {
  title: string
  icon: ReactNode
  value: ReactNode
  children: ReactNode
  onClick: () => void
  className?: string
}) {
  return (
    <button
      type='button'
      className='group flex min-w-0 flex-col gap-1 rounded-xl border bg-card p-3 text-start transition-colors hover:border-foreground/25 hover:bg-muted/30 @3xl:p-4'
      onClick={onClick}
    >
      <span className='flex w-full items-center gap-1.5 text-xs font-medium text-muted-foreground [&>svg]:size-4'>
        {icon}
        {title}
        <ArrowUpRight className='ms-auto opacity-50 transition-transform group-hover:translate-x-0.5' />
      </span>
      <span
        className={cn(
          'text-2xl font-semibold tracking-tight tabular-nums',
          className
        )}
      >
        {value}
      </span>
      <span className='w-full truncate text-xs text-muted-foreground'>
        {children}
      </span>
    </button>
  )
}

export function ConnectionOverview({
  summary,
  nodes,
  showAll,
  onLookup,
  onManageIp,
}: {
  summary?: OnlineConnSummary
  nodes: OnlineNodeStat[]
  showAll: Apply
  onLookup: (ip: string) => void
  onManageIp: (ip: string) => void
}) {
  const [dialog, setDialog] = useState<'shared' | 'nodes'>()
  const [search, setSearch] = useState('')
  const close = () => {
    setDialog(undefined)
    setSearch('')
  }
  const count = (n?: number) => n?.toLocaleString() ?? '—'
  const shared = summary?.top_shared_ips ?? []
  const visibleNodes = nodes.filter((n) =>
    `${n.name} #${n.id}`.toLowerCase().includes(search.trim().toLowerCase())
  )
  return (
    <>
      <div className='grid grid-cols-2 gap-2 @min-[680px]:grid-cols-4 @3xl:gap-3'>
        <Metric
          title='全站在线账号'
          icon={<Users />}
          value={count(summary?.online_users)}
          onClick={() => showAll({})}
        >
          在线 IP {count(summary?.total_online_ips)}
          <span className='hidden @xs:inline'> · 按账号去重</span>
        </Metric>
        <Metric
          title='风险告警'
          icon={<ShieldAlert />}
          value={count(summary?.risk_users)}
          className={
            summary?.risk_users ? 'text-rose-600 dark:text-rose-400' : ''
          }
          onClick={() => showAll({ risk_level: 'any_risk', order_by: 'risk' })}
        >
          <span className='me-2 inline-flex items-center gap-1'>
            <span className='size-1.5 rounded-full bg-rose-500' />
            高危 {count(summary?.critical_risk_users)}
          </span>
          <span className='inline-flex items-center gap-1'>
            <span className='size-1.5 rounded-full bg-amber-500' />
            预警 {count(summary?.warning_risk_users)}
          </span>
        </Metric>
        <Metric
          title='共用 IP'
          icon={<Globe />}
          value={count(summary?.shared_ip_groups)}
          onClick={() => setDialog('shared')}
        >
          {summary?.whitelisted_ip_groups
            ? `在线白名单入口 ${count(summary.whitelisted_ip_groups)} 个`
            : '查看排行与关联账号'}
        </Metric>
        <Metric
          title='用户并发'
          icon={<Zap />}
          value={
            summary && !summary.has_connection_report
              ? '未上报'
              : count(summary?.total_user_connections)
          }
          onClick={() => setDialog('nodes')}
        >
          {count(summary?.active_nodes)} 个节点 · 查看负载
        </Metric>
      </div>
      <Dialog open={!!dialog} onOpenChange={(v) => !v && close()}>
        <DialogContent className='w-[calc(100%-1.5rem)] gap-3 rounded-xl p-4 sm:p-6'>
          {dialog === 'shared' ? (
            <>
              <DialogHeader className='text-start'>
                <DialogTitle>共用 IP 排行</DialogTitle>
                <DialogDescription>
                  按同时在线账号数展示全站前 10
                  个地址。已知入口可直接加入白名单，点击 IP 查看关联账号。
                </DialogDescription>
              </DialogHeader>
              <div className='max-h-[55dvh] min-w-0 divide-y overflow-y-auto'>
                {shared.map(({ ip, shared_users }) => (
                  <div key={ip} className='flex items-center gap-2 py-2'>
                    <button
                      className='flex min-w-0 flex-1 flex-wrap items-center justify-between gap-1 text-left text-sm hover:underline'
                      onClick={() => {
                        close()
                        onLookup(ip)
                      }}
                    >
                      <span className='font-mono wrap-anywhere'>{ip}</span>
                      <span className='text-xs tabular-nums'>
                        {shared_users} 个账号
                      </span>
                    </button>
                    {summary?.ip_whitelist && (
                      <Button
                        variant='outline'
                        size='sm'
                        onClick={() => {
                          close()
                          onManageIp(ip)
                        }}
                      >
                        <ListPlus />
                        加入白名单
                      </Button>
                    )}
                  </div>
                ))}
                {!shared.length && (
                  <p className='py-6 text-center text-sm text-muted-foreground'>
                    {summary?.top_shared_ips
                      ? '当前没有需要排查的共用 IP'
                      : '当前后端未提供排行，可查看共用账号列表'}
                  </p>
                )}
              </div>
              <Button
                onClick={() => {
                  close()
                  showAll({ risk_rule: 'shared_client_ip', order_by: 'risk' })
                }}
              >
                查看全部共用账号
              </Button>
            </>
          ) : (
            <>
              <DialogHeader className='text-start'>
                <DialogTitle>全站节点负载</DialogTitle>
                <DialogDescription>
                  节点活跃连接共 {count(summary?.total_node_connections)}{' '}
                  条。按负载从高到低排列，选择节点查看在线账号。
                </DialogDescription>
              </DialogHeader>
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder='搜索节点名称或编号'
                aria-label='搜索节点'
              />
              <div className='max-h-[55dvh] min-w-0 divide-y overflow-y-auto'>
                {visibleNodes.map((node) => (
                  <button
                    className='block w-full space-y-2 rounded-sm py-2 text-start hover:bg-muted/40'
                    key={node.id}
                    onClick={() => {
                      close()
                      showAll({ server_id: node.id })
                    }}
                  >
                    <span className='flex items-center gap-2 text-sm'>
                      <Server
                        className={cn(
                          'size-4 shrink-0',
                          node.is_online
                            ? 'text-emerald-600'
                            : 'text-muted-foreground'
                        )}
                      />
                      <span className='min-w-0 flex-1 truncate'>
                        {node.name}
                      </span>
                      <span className='text-xs tabular-nums'>
                        {node.online_users} 人 ·{' '}
                        {count(node.effective_connections)} 连接
                      </span>
                      <ChevronRight className='size-4' />
                    </span>
                    <span className='block h-1 overflow-hidden rounded-full bg-muted'>
                      <span
                        className='block h-full bg-sky-500'
                        style={{
                          width: `${(node.effective_connections * 100) / (nodes[0].effective_connections || 1)}%`,
                        }}
                      />
                    </span>
                  </button>
                ))}
                {!visibleNodes.length && (
                  <p className='p-4 text-center text-sm text-muted-foreground'>
                    没有匹配的节点
                  </p>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      {summary &&
        (summary.unreported_users > 0 || !!summary.partial_report_users) && (
          <div className='flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground'>
            <Info className='size-4' />
            并发数据不完整
            {(['missing', 'partial'] as const).map((status) => {
              const n =
                status === 'missing'
                  ? summary.unreported_users
                  : summary.partial_report_users
              return n ? (
                <button
                  key={status}
                  disabled={!summary.risk_rule_counts}
                  className='enabled:underline enabled:underline-offset-4'
                  onClick={() => showAll({ report_status: status })}
                >
                  {n} 人{status === 'missing' ? '未上报' : '部分上报'}
                </button>
              ) : null
            })}
            <span>仅统计已上报的连接数</span>
          </div>
        )}
    </>
  )
}
