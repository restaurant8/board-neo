import { useEffect, useRef, useState } from 'react'
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import {
  Activity,
  AlertCircle,
  History,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldPlus,
} from 'lucide-react'
import { toast } from 'sonner'
import { getCookie, setCookie } from '@/lib/cookies'
import { cn } from '@/lib/utils'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ConfigDrawer } from '@/components/config-drawer'
import { Header } from '@/components/layout/header'
import { Main } from '@/components/layout/main'
import { ProfileDropdown } from '@/components/profile-dropdown'
import { ThemeSwitch } from '@/components/theme-switch'
import { SimplePagination } from '@/features/gift-card/components/simple-pagination'
import { fetchResellerSites } from '@/features/reseller/api'
import { SubscriptionRecordsPanel } from '@/features/user/components/subscription-records-dialog'
import { UsageRecordsPanel } from '@/features/user/components/usage-records-dialog'
import {
  type OnlineConnectionRow,
  type OnlineConnectionsResult,
  fetchOnlineConnections,
} from './api'
import {
  ConnectionActionDialog,
  type ConnectionAction,
} from './connection-actions'
import { ConnectionDetailSheet } from './connection-detail-sheet'
import { ConnectionList, type EvidenceTab } from './connection-list'
import { exportConnectionsCsv } from './export'
import { ConnectionFilters } from './filters'
import { IpWhitelist } from './ip-whitelist'
import { ConnectionOverview, RiskRules } from './overview'
import {
  connectionParams,
  connectionSearch,
  lookupIp,
  unsupportedConnectionFilters,
  type ConnectionSearch,
} from './search'
import { reconcileDetailSnapshot, riskDevices } from './state'

const route = getRouteApi('/_authenticated/user/connections')
const FOREIGN = 'usage_records_include_foreign_locations'
const REFRESH = 'online_connections_refresh'
const intervals = [0, 5, 10, 30, 60]
const tabs = [
  { key: 'realtime', label: '实时连接', icon: Activity },
  { key: 'usage', label: '使用记录', icon: History },
  { key: 'subscription', label: '订阅风控', icon: ShieldCheck },
] as const

export function UserConnectionsPage() {
  const client = useQueryClient()
  const navigate = route.useNavigate()
  const search = route.useSearch()
  const tab = search.tab ?? 'realtime'
  const realtime = tab === 'realtime'
  const [foreign, setForeign] = useState(() => getCookie(FOREIGN) === '1')
  const foreignProps = {
    includeForeignLocations: foreign,
    onForeignLocationsChange: (value: boolean) => {
      setForeign(value)
      setCookie(FOREIGN, value ? '1' : '0', 365 * 86400)
    },
  }
  const [seconds, setSeconds] = useState(() => {
    const stored = Number(getCookie(REFRESH))
    return intervals.includes(stored) ? stored : 10
  })
  const [whitelistIp, setWhitelistIp] = useState<string>()
  const [snapshot, setSnapshot] = useState<OnlineConnectionRow | null>(null)
  const [activeAction, setActiveAction] = useState<ConnectionAction | null>(
    null
  )
  const [initialTab, setInitialTab] = useState<EvidenceTab>('realtime')
  const listRef = useRef<HTMLDivElement>(null)
  const params = connectionParams(search)
  const key = ['user-online-connections', params]
  const {
    data,
    isError,
    error,
    isFetching,
    isPlaceholderData,
    dataUpdatedAt,
    refetch,
  } = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchOnlineConnections(params, { signal }),
    enabled: realtime,
    retry: false,
    staleTime: 0,
    refetchInterval: realtime && seconds ? seconds * 1000 : false,
    refetchOnWindowFocus: seconds > 0,
    placeholderData: keepPreviousData,
  })
  const { data: sites } = useQuery({
    queryKey: ['reseller-sites'],
    queryFn: fetchResellerSites,
    enabled: realtime,
    staleTime: 60000,
  })

  // 路由是已应用条件的唯一来源，输入草稿不会在轮询时覆盖查询状态。
  const change = (patch: ConnectionSearch) =>
    navigate({
      search: (prev) => ({ ...prev, page: undefined, ...patch }),
      replace: true,
      resetScroll: false,
    })
  const showAll = (filters: ConnectionSearch) =>
    navigate({
      search: { page_size: search.page_size, ...filters },
      replace: true,
      resetScroll: false,
    })
  const reset = () => showAll({})
  const filterByNode = (server_id: number) => showAll({ server_id })
  const filterByExactIp = (ip: string) => {
    if (!connectionSearch.shape.ip.safeParse(ip).success) {
      toast.error('节点上报的地址格式无效，无法精确反查')
      return
    }
    setSnapshot(null)
    setWhitelistIp(undefined)
    // 反查跨越当前筛选范围，保留浏览器返回到原排查位置的能力。
    navigate({ search: lookupIp(ip, search.page_size), resetScroll: false })
  }

  const summary = data?.summary
  const hasFilters = Object.entries(search).some(
    ([key, value]) =>
      value != null &&
      value !== '' &&
      !['tab', 'order_by', 'order_dir', 'page', 'page_size'].includes(key)
  )
  const advancedUnsupported =
    !isPlaceholderData && unsupportedConnectionFilters(params, data)
  // 翻页或换筛选条件时只复用全站概览，禁止对上一页的账号执行操作。
  const result = isPlaceholderData || advancedUnsupported ? undefined : data
  const rows = result?.list ?? []
  const page = search.page ?? 1
  const pageSize = search.page_size ?? 20
  const totalPages = Math.max(1, Math.ceil((result?.total ?? 0) / pageSize))
  useEffect(() => {
    if (realtime && result && !isFetching && !isError && page > totalPages) {
      navigate({
        search: (prev) => ({ ...prev, page: totalPages }),
        replace: true,
        resetScroll: false,
      })
    }
  }, [realtime, result, isFetching, isError, page, totalPages, navigate])
  const prefillUser = search.user_id
    ? { id: search.user_id, email: search.keyword }
    : undefined
  const { activeRow, nextSnapshot, isRealtimePresent } =
    reconcileDetailSnapshot(snapshot, rows, !!result)
  if (nextSnapshot !== snapshot) setSnapshot(nextSnapshot)
  // 行和明细共用页面级弹窗。按 UID 跟进刷新，离线、重排或清空列表时沿用最后快照。
  const target = reconcileDetailSnapshot(
    activeAction?.row ?? null,
    rows,
    !!result
  )
  if (
    activeAction &&
    target.nextSnapshot &&
    target.nextSnapshot !== activeAction.row
  ) {
    setActiveAction({ ...activeAction, row: target.nextSnapshot })
  }
  const onRowPatch = async (
    id: number,
    patch: Partial<OnlineConnectionRow>
  ) => {
    const scope = { queryKey: ['user-online-connections'] }
    // 等待已发出的轮询取消后再写入，避免迟到的响应覆盖管理员刚保存的值。
    await client.cancelQueries(scope)
    const apply = (row: OnlineConnectionRow) => {
      if (row.user_id !== id) return row
      const next = { ...row, ...patch }
      if (patch.device_limit !== undefined) {
        next.is_over_limit =
          patch.device_limit != null && riskDevices(row) > patch.device_limit
      }
      return next
    }
    setSnapshot((prev) => prev && apply(prev))
    for (const query of client.getQueryCache().findAll(scope)) {
      client.setQueryData<OnlineConnectionsResult>(
        query.queryKey,
        (prev) =>
          prev?.list.some((row) => row.user_id === id)
            ? { ...prev, list: prev.list.map(apply) }
            : undefined,
        { updatedAt: query.state.dataUpdatedAt }
      )
    }
  }
  const current = rows.findIndex((r) => r.user_id === activeRow?.user_id)
  const manageIp = summary?.ip_whitelist
    ? (ip: string) => setWhitelistIp(ip)
    : undefined
  const onPage = (patch: ConnectionSearch) => {
    change(patch)
    listRef.current?.scrollIntoView({ block: 'start' })
  }

  return (
    <>
      <Header fixed>
        <div className='ms-auto flex items-center gap-2'>
          <ThemeSwitch />
          <ConfigDrawer />
          <ProfileDropdown />
        </div>
      </Header>
      <Main className='@container flex min-w-0 flex-1 flex-col gap-3 pt-3'>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <h2 className='text-xl font-bold tracking-tight @sm:text-2xl'>
            连接与风控
          </h2>
          {realtime && (
            <div className='flex flex-wrap items-center gap-2'>
              {dataUpdatedAt > 0 && (
                <span className='me-1 hidden text-xs text-muted-foreground tabular-nums @4xl:inline'>
                  {isError ? '上次成功' : '更新于'}{' '}
                  {new Date(dataUpdatedAt).toLocaleTimeString('zh-CN', {
                    hour12: false,
                  })}
                </span>
              )}
              <Select
                value={String(seconds)}
                onValueChange={(v) => {
                  setSeconds(Number(v))
                  setCookie(REFRESH, v, 365 * 86400)
                }}
              >
                <SelectTrigger
                  size='sm'
                  aria-label='自动刷新频率'
                  className='w-29 px-2 text-xs @sm:w-32'
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {intervals.map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n ? `每 ${n} 秒刷新` : '关闭自动刷新'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                size='sm'
                variant='outline'
                className='px-2'
                onClick={() => refetch()}
                disabled={isFetching}
                aria-label='刷新实时连接'
              >
                <RefreshCw className={cn(isFetching && 'animate-spin')} />
                <span className='hidden @3xl:inline'>刷新</span>
              </Button>
            </div>
          )}
        </div>
        <Tabs
          value={tab}
          onValueChange={(v) =>
            navigate({
              search: (prev) => ({
                ...prev,
                tab:
                  v === 'realtime' ? undefined : (v as ConnectionSearch['tab']),
              }),
              replace: true,
            })
          }
          className='flex min-w-0 flex-1 flex-col gap-3 @3xl:gap-4'
        >
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <TabsList className='grid w-full grid-cols-3 @2xl:w-auto'>
              {tabs.map(({ key, label, icon: Icon }) => (
                <TabsTrigger
                  key={key}
                  value={key}
                  className='gap-1.5 px-2 text-xs @lg:px-4 @lg:text-sm'
                >
                  <Icon className='size-4' />
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
            {realtime && (
              <div className='ms-auto flex items-center gap-2'>
                <RiskRules summary={summary} showAll={showAll} />
                <Button
                  size='sm'
                  variant='outline'
                  disabled={!manageIp}
                  onClick={() => setWhitelistIp('')}
                >
                  <ShieldPlus />
                  入口白名单
                  {summary?.ip_whitelist && (
                    <span className='text-muted-foreground'>
                      {summary.ip_whitelist.length}
                    </span>
                  )}
                </Button>
              </div>
            )}
          </div>
          <TabsContent
            value='realtime'
            className='mt-0 flex min-w-0 flex-col gap-3'
          >
            {isError && (
              <Alert variant='destructive'>
                <AlertCircle />
                <AlertTitle>
                  {data
                    ? '刷新失败，当前显示上次成功的数据'
                    : '实时连接加载失败'}
                </AlertTitle>
                <AlertDescription className='flex flex-wrap items-center gap-2'>
                  {error.message}
                  <Button
                    size='sm'
                    variant='outline'
                    disabled={isFetching}
                    onClick={() => refetch()}
                  >
                    重新加载
                  </Button>
                </AlertDescription>
              </Alert>
            )}
            {summary && !summary.ip_whitelist && (
              <p className='text-xs text-muted-foreground'>
                当前后端尚不支持入口白名单，请同步更新 Xboard 后端。
              </p>
            )}
            {hasFilters && (
              <h3 className='flex flex-wrap items-baseline gap-2 text-sm font-semibold'>
                全站概览
                <span className='text-xs font-normal text-muted-foreground'>
                  以下统计不受列表筛选影响
                </span>
              </h3>
            )}
            <ConnectionOverview
              summary={summary}
              nodes={data?.nodes ?? []}
              showAll={showAll}
              onLookup={filterByExactIp}
              onManageIp={setWhitelistIp}
            />
            <div
              ref={listRef}
              className='min-w-0 scroll-mt-16 overflow-hidden rounded-xl border bg-card'
            >
              <ConnectionFilters
                search={search}
                summary={summary}
                nodes={data?.nodes ?? []}
                sites={sites ?? []}
                change={change}
                reset={reset}
                manageIp={setWhitelistIp}
                total={result?.total}
                sourceId={result?.effective_server_id ?? search.server_id}
                exportPage={
                  rows.length
                    ? () =>
                        exportConnectionsCsv(
                          rows,
                          search.server_id,
                          '本页',
                          result?.effective_server_id ?? undefined
                        )
                    : undefined
                }
              />
              {result && rows.length ? (
                <ConnectionList
                  data={result}
                  search={search}
                  change={change}
                  manageIp={manageIp}
                  filterByExactIp={filterByExactIp}
                  filterByNode={filterByNode}
                  onAction={setActiveAction}
                  openDetail={(row, tab = 'realtime') => {
                    setInitialTab(tab)
                    setSnapshot(row)
                  }}
                />
              ) : (
                !isError && (
                  <div
                    className='flex flex-col items-center gap-2 border-t px-4 py-12 text-center text-sm text-muted-foreground'
                    role='status'
                  >
                    {!result && !advancedUnsupported ? (
                      <>
                        <RefreshCw className='size-5 animate-spin' />
                        正在加载实时连接…
                      </>
                    ) : (
                      <>
                        <Search className='size-6' />
                        {advancedUnsupported
                          ? '当前后端不支持这些筛选条件，请升级后重试。'
                          : summary?.online_users
                            ? '没有匹配的在线账号'
                            : '当前没有在线账号'}
                        <Button size='sm' variant='outline' onClick={reset}>
                          查看全部账号
                        </Button>
                      </>
                    )}
                  </div>
                )
              )}
            </div>
            {result && !!rows.length && (
              <SimplePagination
                page={page}
                totalPages={totalPages}
                total={result.total}
                pageSize={pageSize}
                pageSizeOptions={[10, 20, 30, 50, 100, 200]}
                onPageChange={(page) => onPage({ page })}
                onPageSizeChange={(page_size) => onPage({ page_size })}
              />
            )}
          </TabsContent>
          <TabsContent
            value='usage'
            className='mt-0 flex min-h-[60vh] min-w-0 flex-1 flex-col'
          >
            <UsageRecordsPanel
              active={tab === 'usage'}
              prefillUser={prefillUser}
              prefillIp={search.ip}
              {...foreignProps}
            />
          </TabsContent>
          <TabsContent
            value='subscription'
            className='mt-0 flex min-h-[60vh] min-w-0 flex-1 flex-col'
          >
            <SubscriptionRecordsPanel
              active={tab === 'subscription'}
              prefillUser={prefillUser}
            />
          </TabsContent>
        </Tabs>
      </Main>
      <ConnectionDetailSheet
        row={activeRow}
        open={!!activeRow}
        onOpenChange={(open) => !open && setSnapshot(null)}
        isRealtimePresent={isRealtimePresent && !isError}
        initialTab={initialTab}
        navigation={
          current < 0
            ? undefined
            : {
                index: current,
                total: rows.length,
                hasNextPage: page < totalPages,
                onPrevious: () => setSnapshot(rows[current - 1] ?? snapshot),
                onNext: () => setSnapshot(rows[current + 1] ?? snapshot),
              }
        }
        onAction={setActiveAction}
        {...foreignProps}
        onFilterByNode={filterByNode}
        onFilterByIp={filterByExactIp}
        onManageIp={manageIp}
      />
      {activeAction && target.activeRow && (
        <ConnectionActionDialog
          key={`${activeAction.action}-${activeAction.row.user_id}`}
          row={target.activeRow}
          action={activeAction.action}
          isRealtimePresent={target.isRealtimePresent && !!result && !isError}
          onRowPatch={onRowPatch}
          close={() => setActiveAction(null)}
        />
      )}
      {whitelistIp !== undefined && summary?.ip_whitelist && (
        <IpWhitelist
          summary={summary}
          stale={isError}
          initialIp={whitelistIp}
          onClose={() => setWhitelistIp(undefined)}
          onLookup={(ip) => {
            if (ip) return filterByExactIp(ip)
            setWhitelistIp(undefined)
            setSnapshot(null)
            showAll({ only_whitelisted: 1 })
          }}
        />
      )}
    </>
  )
}
