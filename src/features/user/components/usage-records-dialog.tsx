import { useId, useState } from 'react'
import { z } from 'zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ChevronDown, RefreshCw, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { getCookie, setCookie } from '@/lib/cookies'
import { handleServerError } from '@/lib/handle-server-error'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
import { ConfirmDialog } from '@/components/confirm-dialog'
import { SimplePagination } from '@/features/gift-card/components/simple-pagination'
import {
  type ClearUsageParams,
  type UsageOrderBy,
  type UsageOrderDir,
  type UsageRecord,
  type UsageRecordType,
  clearUsageRecords,
  fetchUsageRecords,
} from '../api'
import { formatTimestamp } from '../format'
import {
  type UsageRange,
  hasUsageScope,
  usageClearPhrase,
  usageTimeRange,
  usageUserFilter,
} from './usage-filters'
import { UsageRecordList } from './usage-record-list'

const MODE_COOKIE = 'usage_records_mode'
const ipAddress = z.union([z.ipv4(), z.ipv6()])

export type UsageRecordsPanelProps = {
  includeForeignLocations: boolean
  onForeignLocationsChange: (enabled: boolean) => void
  active?: boolean
  prefillUser?: { id: number; email?: string }
  /** 从实时连接反查，临时切到原始 IP，不覆盖显示偏好。 */
  prefillIp?: string
  /** 单用户取证时锁定用户，隐藏搜索用户和清理入口。 */
  lockedUser?: { id: number; email?: string }
  onNavigateAway?: () => void
  defaultRange?: Exclude<UsageRange, 'custom'>
}

export function UsageRecordsPanel(props: UsageRecordsPanelProps) {
  if (props.active === false) return null
  const user = props.lockedUser ?? props.prefillUser
  const ip = props.lockedUser ? '' : (props.prefillIp?.trim() ?? '')
  return (
    <UsageRecordsContent
      key={JSON.stringify([
        !!props.lockedUser,
        user?.id,
        user?.email,
        ip,
        props.defaultRange,
      ])}
      {...props}
      prefillIp={ip}
    />
  )
}

function UsageRecordsContent({
  prefillUser,
  prefillIp = '',
  lockedUser,
  includeForeignLocations,
  onForeignLocationsChange,
  onNavigateAway,
  defaultRange = 'today',
}: UsageRecordsPanelProps) {
  const queryClient = useQueryClient()
  const foreignId = useId()
  const [mode, setMode] = useState<'strict' | 'relaxed'>(() =>
    prefillIp || getCookie(MODE_COOKIE) === 'strict' ? 'strict' : 'relaxed'
  )
  const [detail, setDetail] = useState<{
    record: UsageRecord
    page: number
    pageSize: number
    orderBy: UsageOrderBy
    orderDir: UsageOrderDir
  } | null>(null)
  const relaxed = mode === 'relaxed' && !detail

  const initial = {
    keyword:
      prefillUser && !lockedUser
        ? prefillUser.email || String(prefillUser.id)
        : '',
    ip: prefillIp,
    exact: !!prefillIp,
  }
  const [draft, setDraft] = useState(initial)
  const [applied, setApplied] = useState(initial)
  const [recordType, setRecordType] = useState<UsageRecordType | ''>('')
  const [range, setRange] = useState<UsageRange>(defaultRange)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(50)
  const [orderBy, setOrderBy] = useState<UsageOrderBy>('record_at')
  const [orderDir, setOrderDir] = useState<UsageOrderDir>('desc')
  const [clearTarget, setClearTarget] = useState<ClearUsageParams | null>(null)
  const [confirmText, setConfirmText] = useState('')

  const dirty =
    draft.keyword.trim() !== applied.keyword ||
    draft.ip.trim() !== applied.ip ||
    (!!applied.ip && draft.exact !== applied.exact)
  const time = usageTimeRange(range, start, end)
  const timeError = 'error' in time ? time.error : ''
  const invalidIp =
    applied.exact && applied.ip && !ipAddress.safeParse(applied.ip).success
  const userFilter = usageUserFilter(applied.keyword, lockedUser, prefillUser)

  // 查询与清理使用相同的范围。归属地明细有额外约束，不提供清理。
  const scope: ClearUsageParams = {
    include_foreign_locations: Number(includeForeignLocations),
    ...userFilter,
    ip: applied.ip || undefined,
    ip_exact: applied.ip && applied.exact ? 1 : undefined,
    type: recordType || undefined,
    ...('error' in time ? {} : time),
  }
  const queryParams = {
    ...scope,
    mode: relaxed ? ('relaxed' as const) : ('strict' as const),
    location_record_id: detail?.record.id,
    user_id: detail?.record.user_id ?? scope.user_id,
    order_by: orderBy,
    order_dir: orderDir,
    page,
    page_size: pageSize,
  }
  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ['usage-records', queryParams],
    queryFn: () => fetchUsageRecords(queryParams),
    enabled: !timeError && !invalidIp && !!userFilter,
  })
  const unsupportedIp = !!scope.ip_exact && !!data && data.ip_exact !== true
  const error =
    timeError ||
    (!userFilter && '请输入有效的正整数用户 ID') ||
    (invalidIp
      ? '精确查询需要完整的 IPv4 或 IPv6 地址'
      : unsupportedIp
        ? '当前后端不支持精确 IP 查询，请升级后端或改用模糊匹配。'
        : isError
          ? '使用记录加载失败，请稍后重试。'
          : '')

  const total = data?.total ?? 0
  const rows = data?.data ?? []
  const maxPage = Math.max(1, Math.ceil(total / pageSize))
  if (data && !isFetching && !error && page > maxPage) setPage(maxPage)

  const applySearch = (next: typeof draft) => {
    const search = { ...next, keyword: next.keyword.trim(), ip: next.ip.trim() }
    setDraft(search)
    setApplied(search)
    setPage(1)
  }

  const resetFilters = () => {
    applySearch({ keyword: '', ip: '', exact: false })
    setRecordType('')
    setRange(defaultRange)
    setStart('')
    setEnd('')
  }

  const returnToSummary = () => {
    if (!detail) return
    setPage(detail.page)
    setPageSize(detail.pageSize)
    setOrderBy(detail.orderBy)
    setOrderDir(detail.orderDir)
    setDetail(null)
  }

  const openRecord = (record: UsageRecord) => {
    if (relaxed) {
      setDetail({ record, page, pageSize, orderBy, orderDir })
      setPage(1)
    } else {
      setDetail(null)
      setMode('strict')
      applySearch({ ...applied, ip: record.ip, exact: true })
    }
  }

  const clearMutation = useMutation({
    mutationFn: clearUsageRecords,
    retry: false,
    onSuccess: (res) => {
      toast.success(
        `已清除 ${res.deleted} 条使用记录、${res.event_deleted} 条订阅时间明细`
      )
      setClearTarget(null)
      setPage(1)
      for (const key of [
        'usage-records',
        'subscription-access',
        'subscription-audit',
        'subscription-records',
        'subscription-record-events',
        'users',
      ])
        void queryClient.invalidateQueries({ queryKey: [key] })
    },
    onError: (error) => {
      if (error.message.includes('清理结果') || error.message.includes('完整 IP'))
        toast.error(error.message)
      else handleServerError(error)
    },
  })

  const canClear =
    !lockedUser && !detail && !error && !dirty && !isFetching && !!data
  const scoped = hasUsageScope(scope)
  const clearAll = !!clearTarget && !hasUsageScope(clearTarget)
  const clearPhrase = clearTarget ? usageClearPhrase(clearTarget) : ''
  const canConfirm = canClear && (!clearPhrase || confirmText === clearPhrase)
  const refreshDisabled =
    isFetching || !!timeError || !!invalidIp || !userFilter
  const hasSearch = !!(
    applied.keyword ||
    applied.ip ||
    recordType ||
    range !== defaultRange
  )

  return (
    <div className='@container flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto'>
      <div className='flex flex-wrap items-center gap-2'>
        {detail ? (
          <>
            <Button variant='outline' size='sm' onClick={returnToSummary}>
              <ArrowLeft /> 返回归属地汇总
            </Button>
            <span className='text-sm break-all'>
              #{detail.record.user_id} ·{' '}
              {detail.record.location || '未知归属地'}
            </span>
          </>
        ) : (
          <>
            <div className='inline-flex rounded-lg bg-muted p-1'>
              {(['relaxed', 'strict'] as const).map((key) => (
                <Button
                  key={key}
                  size='sm'
                  className='h-7 px-2 aria-pressed:bg-background aria-pressed:shadow-sm'
                  variant='ghost'
                  aria-pressed={mode === key}
                  onClick={() => {
                    setMode(key)
                    setCookie(MODE_COOKIE, key, 365 * 86400)
                    setPage(1)
                  }}
                >
                  {key === 'relaxed' ? '归属地汇总' : '原始 IP'}
                </Button>
              ))}
            </div>
            <div className='flex items-center gap-2'>
              <Switch
                id={foreignId}
                checked={includeForeignLocations}
                onCheckedChange={(enabled) => {
                  onForeignLocationsChange(enabled)
                  setPage(1)
                }}
              />
              <Label htmlFor={foreignId} className='text-xs'>
                计入其他国家
              </Label>
            </div>
          </>
        )}
        <div className='ms-auto flex items-center gap-2'>
          <Button
            variant='outline'
            size='sm'
            onClick={() => refetch()}
            disabled={refreshDisabled}
          >
            <RefreshCw className={isFetching ? 'animate-spin' : ''} /> 刷新
          </Button>
          {!detail && !lockedUser && (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant='outline'
                  size='sm'
                  disabled={!canClear || clearMutation.isPending}
                >
                  <Trash2 /> 清理记录 <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align='end'>
                <DropdownMenuItem
                  disabled={!scoped || !total}
                  onSelect={() => {
                    if (!scoped || !total) return
                    setConfirmText('')
                    setClearTarget(scope)
                  }}
                  className='flex-col items-start gap-0.5'
                >
                  清理当前筛选范围
                  {!scoped && (
                    <span className='text-xs'>
                      请先限定用户、IP、类型或时间
                    </span>
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant='destructive'
                  onSelect={() => {
                    setConfirmText('')
                    setClearTarget({})
                  }}
                >
                  清空全站记录
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {!detail && (
        <form
          className='flex flex-wrap items-center gap-2'
          onSubmit={(e) => {
            e.preventDefault()
            applySearch(draft)
          }}
        >
          {!lockedUser && (
            <Input
              className='h-9 min-w-0 flex-1 basis-44'
              placeholder='邮箱关键词 / 用户 ID'
              aria-label='邮箱关键词或用户 ID'
              value={draft.keyword}
              maxLength={255}
              onChange={(e) => setDraft({ ...draft, keyword: e.target.value })}
            />
          )}
          <div className='flex min-w-0 flex-1 basis-60'>
            <Select
              value={draft.exact ? 'exact' : 'contains'}
              onValueChange={(v) =>
                setDraft({ ...draft, exact: v === 'exact' })
              }
            >
              <SelectTrigger
                className='w-24 shrink-0 rounded-e-none border-e-0 px-2 text-xs'
                aria-label='IP 匹配方式'
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='contains'>IP 包含</SelectItem>
                <SelectItem value='exact'>IP 精确</SelectItem>
              </SelectContent>
            </Select>
            <Input
              className='h-9 min-w-0 rounded-s-none'
              placeholder={draft.exact ? '完整 IP 地址' : 'IP 或部分地址'}
              aria-label='IP 地址'
              maxLength={64}
              value={draft.ip}
              onChange={(e) => setDraft({ ...draft, ip: e.target.value })}
            />
          </div>
          <Select
            value={recordType || 'all'}
            onValueChange={(v) => {
              setRecordType(v === 'all' ? '' : (v as UsageRecordType))
              setPage(1)
            }}
          >
            <SelectTrigger
              className='w-26 grow @3xl:grow-0'
              aria-label='记录类型'
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='all'>全部类型</SelectItem>
              <SelectItem value='connect'>连接</SelectItem>
              <SelectItem value='subscribe'>订阅</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={range}
            onValueChange={(v) => {
              setRange(v as UsageRange)
              setPage(1)
            }}
          >
            <SelectTrigger
              className='w-30 grow @3xl:grow-0'
              aria-label='时间范围'
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='today'>今天</SelectItem>
              <SelectItem value='7d'>最近 7 天</SelectItem>
              <SelectItem value='15d'>最近 15 天</SelectItem>
              <SelectItem value='30d'>最近 30 天</SelectItem>
              <SelectItem value='all'>全部时间</SelectItem>
              <SelectItem value='custom'>自定义日期</SelectItem>
            </SelectContent>
          </Select>
          {range === 'custom' && (
            <div className='flex min-w-0 flex-1 basis-80 items-center gap-1 text-xs text-muted-foreground'>
              <Input
                type='date'
                aria-label='开始日期'
                className='min-w-0 flex-1 px-1'
                value={start}
                onChange={(e) => {
                  setStart(e.target.value)
                  setPage(1)
                }}
              />
              至
              <Input
                type='date'
                aria-label='结束日期'
                className='min-w-0 flex-1 px-1'
                value={end}
                onChange={(e) => {
                  setEnd(e.target.value)
                  setPage(1)
                }}
              />
            </div>
          )}
          <div className='flex grow gap-1 @3xl:grow-0'>
            <Button type='submit' size='sm' className='h-9 grow'>
              <Search /> 查询
            </Button>
            {(dirty || hasSearch) && (
              <Button
                type='button'
                size='sm'
                variant='ghost'
                className='h-9'
                onClick={resetFilters}
              >
                重置
              </Button>
            )}
          </div>
        </form>
      )}

      {dirty && !detail && (
        <p className='text-xs text-amber-700 dark:text-amber-400' role='status'>
          搜索条件有变化，请点击查询或按回车应用。
        </p>
      )}

      {error ? (
        <div
          role='alert'
          className='flex min-h-28 flex-col items-center justify-center gap-2 rounded-md border p-4 text-sm text-destructive'
        >
          {error}
          {unsupportedIp && (
            <Button
              variant='outline'
              size='sm'
              onClick={() => applySearch({ ...draft, exact: false })}
            >
              改用模糊匹配
            </Button>
          )}
          {isError && !refreshDisabled && (
            <Button variant='outline' size='sm' onClick={() => refetch()}>
              重试
            </Button>
          )}
        </div>
      ) : !rows.length ? (
        <div
          role='status'
          className='flex min-h-36 flex-1 flex-col items-center justify-center gap-2 rounded-md border p-4 text-center text-sm text-muted-foreground'
        >
          {isFetching ? (
            '正在加载使用记录…'
          ) : (
            <>
              <p>当前范围没有使用记录</p>
              {!detail && !includeForeignLocations && (
                <p className='text-xs'>
                  如需查看境外访问，请开启“计入其他国家”。
                </p>
              )}
              {!detail && range === 'today' && (
                <Button
                  variant='outline'
                  size='sm'
                  onClick={() => {
                    setRange('7d')
                    setPage(1)
                  }}
                >
                  查看最近 7 天
                </Button>
              )}
            </>
          )}
        </div>
      ) : (
        <>
          <UsageRecordList
            rows={rows}
            relaxed={relaxed}
            locked={!!lockedUser}
            detail={!!detail}
            dirty={dirty}
            onNavigateAway={onNavigateAway}
            onOpen={openRecord}
            orderBy={orderBy}
            orderDir={orderDir}
            onSort={(key) => {
              setOrderBy(key)
              setOrderDir(
                key === orderBy && orderDir === 'desc' ? 'asc' : 'desc'
              )
              setPage(1)
            }}
          />
          <SimplePagination
            page={page}
            totalPages={maxPage}
            total={total}
            pageSize={pageSize}
            left={relaxed ? `共 ${total} 组归属地` : undefined}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPage(1)
            }}
          />
        </>
      )}

      <ConfirmDialog
        open={!!clearTarget}
        onOpenChange={(open) =>
          !open && !clearMutation.isPending && setClearTarget(null)
        }
        title={clearAll ? '清空全站使用记录？' : '清理当前筛选范围？'}
        desc={
          clearAll
            ? '将忽略所有筛选，删除全站所有用户、所有国家和全部时间的连接记录、订阅汇总与订阅请求明细。此操作无法撤销。'
            : '将删除所有分页中符合下列条件的记录。此操作无法撤销。'
        }
        confirmText={clearAll ? '清空全部' : '确认清理'}
        cancelBtnText='取消'
        destructive
        disabled={!canConfirm}
        isLoading={clearMutation.isPending}
        handleConfirm={() => {
          if (clearTarget && canConfirm) clearMutation.mutate(clearTarget)
        }}
      >
        {!clearAll && clearTarget && (
          <div className='space-y-1 rounded-md bg-muted p-3 text-sm break-all'>
            <p>
              {clearTarget.user_id
                ? `用户 #${clearTarget.user_id}`
                : clearTarget.keyword
                  ? `邮箱包含“${clearTarget.keyword}”`
                  : '所有用户'}
            </p>
            {clearTarget.ip && (
              <p>
                IP {clearTarget.ip_exact ? '精确匹配' : '包含'}“{clearTarget.ip}
                ”
              </p>
            )}
            <p>
              {clearTarget.include_foreign_locations
                ? '所有国家'
                : '中国及未知归属地'}
            </p>
            <p>
              {clearTarget.start_time && clearTarget.end_time
                ? `${formatTimestamp(clearTarget.start_time)} 至 ${formatTimestamp(clearTarget.end_time)}`
                : clearTarget.start_time
                  ? `从 ${formatTimestamp(clearTarget.start_time)} 起`
                  : clearTarget.end_time
                    ? `截至 ${formatTimestamp(clearTarget.end_time)}`
                    : '全部时间'}
            </p>
            <p>
              {clearTarget.type === 'connect'
                ? '仅连接记录'
                : clearTarget.type === 'subscribe'
                  ? '订阅汇总和订阅请求明细'
                  : '连接记录、订阅汇总和订阅请求明细'}
            </p>
            {(clearTarget.start_time || clearTarget.end_time) && (
              <p className='text-destructive'>
                按最近使用时间删除整条汇总，累计次数可能包含所选时间范围外的记录。
                {clearTarget.type !== 'connect' &&
                  '订阅请求明细按每次请求时间删除，范围外的明细会保留。'}
              </p>
            )}
          </div>
        )}
        {clearPhrase && (
          <label className='grid gap-2 text-sm'>
            请输入“{clearPhrase}”确认
            <Input
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
            />
          </label>
        )}
      </ConfirmDialog>
    </div>
  )
}

type DialogProps = {
  includeForeignLocations: boolean
  onForeignLocationsChange: (enabled: boolean) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  prefillUser?: { id: number; email: string }
}

export function UsageRecordsDialog({
  open,
  onOpenChange,
  prefillUser,
  includeForeignLocations,
  onForeignLocationsChange,
}: DialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='flex h-[85dvh] max-h-[85dvh] w-[95vw] max-w-6xl flex-col gap-3 sm:max-w-6xl'>
        <DialogHeader>
          <DialogTitle>使用记录</DialogTitle>
          <DialogDescription>
            查看用户历史连接与订阅 IP 及归属地记录。
          </DialogDescription>
        </DialogHeader>
        <UsageRecordsPanel
          active={open}
          prefillUser={prefillUser}
          includeForeignLocations={includeForeignLocations}
          onForeignLocationsChange={onForeignLocationsChange}
          onNavigateAway={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}
