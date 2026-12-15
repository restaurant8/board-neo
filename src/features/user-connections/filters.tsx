import { useEffect, useRef, useState } from 'react'
import { AxiosError, isCancel } from 'axios'
import { useMutation } from '@tanstack/react-query'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Download,
  History,
  ListFilter,
  ListPlus,
  Loader2,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import {
  RISK_RULE_LABELS,
  fetchOnlineConnections,
  type OnlineConnSummary,
  type OnlineNodeStat,
} from './api'
import {
  exportConnectionsCsv,
  exportLimit,
  fetchExportSnapshot,
  type SnapshotRequest,
} from './export'
import {
  connectionParams,
  findByIp,
  searchTarget,
  type ConnectionSearch,
} from './search'

const levels = {
  any_risk: '全部告警',
  critical: '高危',
  warning: '预警',
  low: '关注',
  normal: '正常',
}
const reports = { complete: '完整上报', partial: '部分上报', missing: '未上报' }
const sorts = {
  connections: '并发数',
  risk: '风险分',
  devices: '在线 IP',
  risk_devices: '风控设备数',
  nodes: '节点数',
  last_seen_at: '最近活跃',
}
const minimums = {
  min_connections: '并发数',
  min_devices: '在线 IP 数',
  min_risk_devices: '风控设备数',
  min_nodes: '节点数',
  min_risk_score: '风险分',
  min_shared_users: '同 IP 账号数',
}
const numberKeys = Object.keys(minimums) as (keyof typeof minimums)[]
type FiltersProps = {
  search: ConnectionSearch
  summary?: OnlineConnSummary
  nodes: OnlineNodeStat[]
  sites: { id: number; name: string }[]
  change: (patch: ConnectionSearch) => void
  reset: () => void
  manageIp: (ip: string) => void
  exportPage?: () => void
  sourceId?: number
  total?: number
}

function ExportMenu({
  exportPage,
  search,
  summary,
  sourceId,
  total,
}: Pick<
  FiltersProps,
  'exportPage' | 'search' | 'summary' | 'sourceId' | 'total'
>) {
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const snapshot = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (request: SnapshotRequest & { signal: AbortSignal }) => {
      const rows = await fetchExportSnapshot(request, (params) =>
        fetchOnlineConnections(params, { signal: request.signal })
      )
      if (request.signal.aborted) return
      exportConnectionsCsv(
        rows,
        request.params.server_id,
        '全部筛选结果',
        request.sourceId
      )
      return rows.length
    },
    onSuccess: (count) => {
      if (count === 0) toast.info('当前筛选已无在线账号，未生成文件')
      else if (count) toast.success(`已生成 CSV，共 ${count} 个账号`)
    },
    onError: (error) => {
      if (isCancel(error)) return
      if (error instanceof AxiosError) {
        if (error.response?.status === 401) return
        if (error.response?.status === 422) {
          const message = error.response.data?.message
          toast.error(
            typeof message === 'string' && message
              ? message
              : '请检查筛选条件或缩小导出范围'
          )
        } else {
          toast.error('获取导出快照失败，请稍后重试')
        }
        return
      }
      toast.error(error.message || '导出失败，请稍后重试')
    },
    onSettled: () => {
      controller.current = null
    },
  })
  const limit = exportLimit(summary?.export_limit)
  const multiplePages = total != null && total > (search.page_size ?? 20)
  const buttonClass = 'ms-auto h-7 px-1.5 text-muted-foreground'

  if (snapshot.isPending)
    return (
      <Button variant='ghost' size='sm' className={buttonClass} disabled>
        <Loader2 className='animate-spin' /> 正在导出…
      </Button>
    )

  if (!exportPage || !multiplePages || !limit) {
    return (
      <Button
        variant='ghost'
        size='sm'
        className={buttonClass}
        onClick={exportPage}
        disabled={!exportPage}
        title={multiplePages && !limit ? '当前后端仅支持导出本页' : undefined}
      >
        <Download />
        导出本页
      </Button>
    )
  }
  const overLimit = total > limit
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant='ghost' size='sm' className={buttonClass}>
          <Download />
          导出 CSV
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end' className='w-60 max-w-[92vw]'>
        <DropdownMenuItem onSelect={() => exportPage()}>
          导出本页
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={overLimit}
          onSelect={() => {
            if (controller.current || overLimit) return
            controller.current = new AbortController()
            snapshot.mutate({
              params: connectionParams(search),
              sourceId,
              total,
              limit,
              signal: controller.current.signal,
            })
          }}
        >
          导出全部筛选结果
          <span className='ms-auto text-xs text-muted-foreground tabular-nums'>
            {total.toLocaleString()} 个
          </span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <p className='px-2 py-1.5 text-xs leading-relaxed text-muted-foreground'>
          {overLimit
            ? `单次最多导出 ${limit.toLocaleString()} 个账号，请缩小筛选范围。`
            : '导出全部时会重新获取实时快照，账号数可能变化。'}
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Options<T extends string>({
  label,
  value,
  options,
  select,
  className,
}: {
  label: string
  value?: T
  options: Record<T, string>
  select: (value?: T) => void
  className?: string
}) {
  return (
    <Select
      value={value ?? 'all'}
      onValueChange={(v) => select(v === 'all' ? undefined : (v as T))}
    >
      <SelectTrigger
        aria-label={label}
        className={cn('min-w-0 gap-1 [&>svg]:shrink-0', className)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value='all'>{label}</SelectItem>
        {Object.entries<string>(options).map(([key, text]) => (
          <SelectItem key={key} value={key}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function MoreFilters({
  search,
  change,
  sites,
  summary,
}: Pick<FiltersProps, 'search' | 'change' | 'sites' | 'summary'>) {
  const [open, setOpen] = useState(false)
  const advanced = !!summary?.risk_rule_counts
  const [draft, setDraft] = useState<ConnectionSearch>({})
  const available = numberKeys.filter(
    (key) => advanced || key === 'min_connections'
  )
  const siteOptions = Object.fromEntries([
    ['main', '主站'],
    ...sites.map((s) => [String(s.id), s.name]),
  ])
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v)
        if (v) setDraft(search)
      }}
    >
      <DialogTrigger asChild>
        <Button variant='outline' className='gap-1 px-3'>
          <ListFilter />
          更多筛选
        </Button>
      </DialogTrigger>
      <DialogContent className='w-[calc(100%-1.5rem)] rounded-xl p-4 sm:p-6'>
        <DialogHeader className='text-start'>
          <DialogTitle>组合筛选</DialogTitle>
          <DialogDescription>
            结果需同时满足所有条件。并发数按所选节点计算，其余条件按账号统计。
          </DialogDescription>
        </DialogHeader>
        <form
          className='grid grid-cols-2 gap-4'
          onSubmit={(e) => {
            e.preventDefault()
            const values = new FormData(e.currentTarget)
            const patch: ConnectionSearch = {
              site_id: draft.site_id,
              report_status: draft.report_status,
              only_whitelisted: draft.only_whitelisted,
              only_over_limit: draft.only_over_limit,
            }
            for (const key of available)
              patch[key] = Number(values.get(key)) || undefined
            change(patch)
            setOpen(false)
          }}
        >
          <div className='grid min-w-0 gap-1.5'>
            <Label>归属站点</Label>
            <Options
              label='全部站点'
              value={draft.site_id}
              options={siteOptions}
              select={(site_id) => setDraft({ ...draft, site_id })}
            />
          </div>
          {advanced && (
            <div className='grid min-w-0 gap-1.5'>
              <Label>并发上报</Label>
              <Options
                label='全部状态'
                value={draft.report_status}
                options={reports}
                select={(report_status) =>
                  setDraft({ ...draft, report_status })
                }
              />
            </div>
          )}
          {available.map((key) => (
            <div className='grid gap-1.5' key={key}>
              <Label htmlFor={key}>{minimums[key]} ≥</Label>
              <Input
                id={key}
                name={key}
                defaultValue={search[key]}
                type='number'
                inputMode='numeric'
                step={1}
                min={key === 'min_shared_users' ? 2 : 1}
                max={key === 'min_risk_score' ? 100 : 2147483647}
                placeholder='不限'
              />
            </div>
          ))}
          <div className='col-span-2 flex flex-wrap items-center gap-5'>
            <Label className='flex items-center gap-2'>
              <Switch
                checked={!!draft.only_over_limit}
                onCheckedChange={(value) =>
                  setDraft({ ...draft, only_over_limit: value ? 1 : undefined })
                }
              />
              设备已超限
            </Label>
            {summary?.ip_whitelist && (
              <Label className='flex items-center gap-2'>
                <Switch
                  checked={!!draft.only_whitelisted}
                  onCheckedChange={(value) =>
                    setDraft({
                      ...draft,
                      only_whitelisted: value ? 1 : undefined,
                    })
                  }
                />
                使用白名单入口
              </Label>
            )}
          </div>
          {advanced && (
            <p className='col-span-2 text-xs leading-5 text-muted-foreground'>
              在线 IP 数包括入口。风控设备数、同 IP
              账号数和设备超限判断均排除白名单入口。
            </p>
          )}
          <div className='col-span-2 flex justify-end gap-2'>
            <Button
              variant='outline'
              type='button'
              onClick={() => setOpen(false)}
            >
              取消
            </Button>
            <Button type='submit'>应用筛选</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function ConnectionFilters(props: FiltersProps) {
  const { search, summary, nodes, change, reset, sites, total, manageIp } =
    props
  const term =
    search.ip ??
    (search.user_id ? '#' + search.user_id : (search.keyword ?? ''))
  const chips: { label: string; patch: ConnectionSearch }[] = []
  const selectedNode = nodes.find((n) => n.id === search.server_id)
  const source =
    props.sourceId && props.sourceId !== search.server_id
      ? (nodes.find((n) => n.id === props.sourceId)?.name ??
        '#' + props.sourceId)
      : undefined
  const nodeLabel = source
    ? `子节点 #${search.server_id} · 按父节点 ${source} 统计`
    : '节点 ' + (selectedNode?.name ?? '#' + search.server_id)
  if (term)
    chips.push({
      label: search.ip ? '精确 IP ' + term : term,
      patch: searchTarget(''),
    })
  if (search.server_id)
    chips.push({
      label: nodeLabel,
      patch: { server_id: undefined },
    })
  if (search.site_id)
    chips.push({
      label:
        search.site_id === 'main'
          ? '主站'
          : '分站 ' +
            (sites.find((s) => String(s.id) === search.site_id)?.name ??
              search.site_id),
      patch: { site_id: undefined },
    })
  if (search.risk_level)
    chips.push({
      label: levels[search.risk_level],
      patch: { risk_level: undefined },
    })
  if (search.risk_rule)
    chips.push({
      label: RISK_RULE_LABELS[search.risk_rule],
      patch: { risk_rule: undefined },
    })
  if (search.report_status)
    chips.push({
      label: reports[search.report_status],
      patch: { report_status: undefined },
    })
  if (search.only_over_limit)
    chips.push({ label: '设备超限', patch: { only_over_limit: undefined } })
  if (search.only_whitelisted)
    chips.push({
      label: '使用白名单入口',
      patch: { only_whitelisted: undefined },
    })
  for (const key of numberKeys)
    if (search[key])
      chips.push({
        label: `${minimums[key]} ≥ ${search[key]}`,
        patch: { [key]: undefined },
      })
  const shortcuts = [
    {
      label: '高危',
      count: summary?.critical_risk_users,
      active: search.risk_level === 'critical',
      patch: {
        risk_level: search.risk_level === 'critical' ? undefined : 'critical',
      },
    },
    {
      label: '异地在线',
      count: summary?.multi_region_users,
      active: search.risk_rule === 'multi_region',
      patch: {
        risk_rule:
          search.risk_rule === 'multi_region' ? undefined : 'multi_region',
      },
    },
    {
      label: '共用 IP',
      count: summary?.risk_rule_counts?.shared_client_ip,
      active: search.risk_rule === 'shared_client_ip',
      patch: {
        risk_rule:
          search.risk_rule === 'shared_client_ip'
            ? undefined
            : 'shared_client_ip',
      },
    },
    {
      label: '设备超限',
      count: summary?.over_limit_users,
      active: !!search.only_over_limit,
      patch: { only_over_limit: search.only_over_limit ? undefined : 1 },
    },
  ] satisfies {
    label: string
    count?: number
    active: boolean
    patch: ConnectionSearch
  }[]
  const listed = findByIp(summary?.ip_whitelist, search.ip)
  const ascend = search.order_dir === 'asc'
  return (
    <div className='space-y-3 px-3 py-3 @3xl:px-4'>
      <div className='flex flex-wrap items-center gap-2'>
        <div className='contents'>
          <h3 className='me-1 text-sm font-semibold'>
            {chips.length ? '筛选结果' : '在线账号'}{' '}
            <span className='ms-1 text-muted-foreground tabular-nums'>
              {total?.toLocaleString() ?? '—'}
            </span>
          </h3>
          <div className='order-last flex w-full flex-wrap gap-1 @lg:order-none @lg:w-auto'>
            {shortcuts.map((s) => (
              <Button
                key={s.label}
                size='sm'
                variant={s.active ? 'default' : 'secondary'}
                aria-label={s.label}
                aria-pressed={s.active}
                className='h-7 grow px-1.5 font-normal shadow-none @lg:grow-0 @lg:px-2'
                onClick={() =>
                  change(
                    s.active
                      ? s.patch
                      : { ...s.patch, order_by: 'risk', order_dir: 'desc' }
                  )
                }
              >
                {s.label}
                {!chips.length && s.count != null && (
                  <span className='hidden text-muted-foreground tabular-nums @min-[720px]:inline'>
                    {s.count}
                  </span>
                )}
              </Button>
            ))}
          </div>
        </div>
        <ExportMenu {...props} />
      </div>
      <div className='grid min-w-0 grid-cols-2 gap-2 @2xl:grid-cols-4 @4xl:flex'>
        <form
          className='col-span-2 flex min-w-0 gap-1.5 @2xl:col-span-4 @4xl:flex-1'
          onSubmit={(e) => {
            e.preventDefault()
            change(
              searchTarget(
                String(new FormData(e.currentTarget).get('keyword') ?? '')
              )
            )
          }}
        >
          <Input
            key={term}
            type='search'
            aria-label='搜索账号或 IP'
            name='keyword'
            maxLength={255}
            className='min-w-0'
            defaultValue={term}
            placeholder='邮箱、UID 或客户端 IP'
          />
          <Button type='submit' className='gap-1 px-3'>
            <Search />
            查询
          </Button>
        </form>
        <Options
          className='@4xl:w-30'
          label='全部等级'
          options={levels}
          value={search.risk_level}
          select={(risk_level) =>
            change({
              risk_level,
              ...(risk_level ? { order_by: 'risk', order_dir: 'desc' } : {}),
            })
          }
        />
        <Options
          className='@4xl:w-36'
          label='全部规则'
          options={RISK_RULE_LABELS}
          value={search.risk_rule}
          select={(risk_rule) =>
            change({
              risk_rule,
              ...(risk_rule ? { order_by: 'risk', order_dir: 'desc' } : {}),
            })
          }
        />
        <Select
          value={search.server_id ? String(search.server_id) : 'all'}
          onValueChange={(v) =>
            change({ server_id: v === 'all' ? undefined : Number(v) })
          }
        >
          <SelectTrigger
            aria-label='所连节点'
            className='min-w-0 gap-1 @4xl:w-40'
          >
            <SelectValue placeholder='全部节点' />
          </SelectTrigger>
          <SelectContent className='max-w-[90vw]'>
            <SelectItem value='all'>全部节点</SelectItem>
            {search.server_id && !selectedNode && (
              <SelectItem value={String(search.server_id)} disabled>
                {source ? `子节点 #${search.server_id}` : nodeLabel}
              </SelectItem>
            )}
            {nodes.map((n) => (
              <SelectItem key={n.id} value={String(n.id)}>
                {n.name} · {n.online_users} 人
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <MoreFilters {...props} />
      </div>
      {chips.length > 0 && (
        <div className='flex flex-wrap items-center gap-1.5'>
          {chips.map(({ label, patch }) => (
            <button
              key={Object.keys(patch)[0]}
              className='flex max-w-full items-center gap-1.5 rounded-md border border-sky-500/20 bg-sky-500/5 px-2 py-1 text-xs text-sky-800 hover:bg-sky-500/15 dark:text-sky-300'
              onClick={() => change(patch)}
              aria-label={`取消${label}`}
              title={label}
            >
              <span className='truncate'>{label}</span>
              <X className='size-3 shrink-0' />
            </button>
          ))}
          <Button
            size='sm'
            variant='link'
            className='h-7 px-1.5'
            onClick={reset}
          >
            重置筛选
          </Button>
          {search.ip && (
            <>
              <Button
                variant='outline'
                size='sm'
                className='h-7'
                onClick={() => change({ tab: 'usage' })}
              >
                <History />
                历史记录
              </Button>
              {summary?.ip_whitelist && (
                <Button
                  variant='outline'
                  size='sm'
                  className='h-7'
                  onClick={() => manageIp(search.ip!)}
                >
                  {listed ? <ShieldCheck /> : <ListPlus />}
                  {listed ? '管理入口' : '加入白名单'}
                </Button>
              )}
            </>
          )}
        </div>
      )}
      <div className='flex items-center gap-2 @min-[900px]:hidden'>
        <span className='text-xs text-muted-foreground'>排序</span>
        <Select
          value={search.order_by ?? 'connections'}
          onValueChange={(v) =>
            change({ order_by: v as keyof typeof sorts, order_dir: 'desc' })
          }
        >
          <SelectTrigger aria-label='排序依据' size='sm' className='w-32'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(sorts).map(([k, v]) => (
              <SelectItem
                key={k}
                value={k}
                disabled={k === 'risk_devices' && !summary?.risk_rule_counts}
              >
                {v}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          size='sm'
          variant='outline'
          onClick={() => change({ order_dir: ascend ? 'desc' : 'asc' })}
        >
          {ascend ? <ArrowUp /> : <ArrowDown />}
          {ascend ? '升序' : '降序'}
        </Button>
      </div>
    </div>
  )
}
