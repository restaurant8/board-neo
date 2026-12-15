import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronRight,
  Search,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { UserEmailLink } from '@/components/user-email-link'
import type { UsageOrderBy, UsageOrderDir, UsageRecord } from '../api'
import { formatTimestamp } from '../format'

const sortKeys: Record<UsageOrderBy, string> = {
  record_at: '最近时间',
  count: '累计次数',
  online: '在线 IP',
}

export function UsageRecordList({
  rows,
  relaxed,
  locked,
  detail,
  dirty,
  onNavigateAway,
  onOpen,
  orderBy,
  orderDir,
  onSort,
}: {
  rows: UsageRecord[]
  relaxed: boolean
  locked: boolean
  detail: boolean
  dirty: boolean
  onNavigateAway?: () => void
  onOpen: (row: UsageRecord) => void
  orderBy: UsageOrderBy
  orderDir: UsageOrderDir
  onSort: (key: UsageOrderBy) => void
}) {
  const sortButton = (key: UsageOrderBy) => {
    const Icon =
      orderBy !== key ? ArrowUpDown : orderDir === 'asc' ? ArrowUp : ArrowDown
    return (
      <button
        type='button'
        className='inline-flex items-center gap-1 whitespace-nowrap hover:text-foreground aria-pressed:text-foreground'
        aria-pressed={key === orderBy}
        aria-label={`按${sortKeys[key]}${orderBy === key && orderDir === 'desc' ? '升序' : '降序'}排列`}
        onClick={() => onSort(key)}
      >
        {sortKeys[key]}
        <Icon className='size-3.5' />
      </button>
    )
  }

  return (
    <>
      <div className='flex flex-wrap justify-between gap-2 text-xs text-muted-foreground'>
        <p>
          {relaxed
            ? '按账号与归属地合并，点击 IP 查看该地区明细。'
            : detail
              ? '点击 IP 返回列表并按该地址精确查询。'
              : '点击 IP 可在当前范围内精确查询。'}
        </p>
        <div className='flex items-center gap-3 @3xl:hidden'>
          {sortButton('record_at')}
          {sortButton('count')}
          {sortButton('online')}
        </div>
      </div>
      <div className='min-h-48 flex-1 overflow-auto rounded-md border [&>[data-slot=table-container]]:overflow-visible'>
        <Table className='block @3xl:table'>
          <TableHeader className='sticky top-0 z-10 hidden bg-background @3xl:table-header-group'>
            <TableRow>
              {!locked && <TableHead>用户</TableHead>}
              <TableHead>IP 与归属地</TableHead>
              <TableHead>类型</TableHead>
              {!relaxed && <TableHead>节点与客户端</TableHead>}
              <TableHead>{sortButton('online')}</TableHead>
              <TableHead>{sortButton('count')}</TableHead>
              <TableHead>{sortButton('record_at')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className='block @3xl:table-row-group'>
            {rows.map((r) => (
              <TableRow
                key={r.id}
                className='grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 p-3 @3xl:table-row [&>td]:p-0 @3xl:[&>td]:p-2'
              >
                {!locked && (
                  <TableCell className='order-first min-w-0 @3xl:max-w-52'>
                    <UserEmailLink
                      email={r.user_email}
                      fallback={`用户 #${r.user_id}`}
                      onNavigate={onNavigateAway}
                    />
                    <div className='flex flex-wrap gap-2 text-xs text-muted-foreground'>
                      {r.user_email && <span>#{r.user_id}</span>}
                      {relaxed && r.region_count != null && (
                        <span
                          className={
                            r.region_count > 1
                              ? 'font-medium text-amber-700 dark:text-amber-400'
                              : ''
                          }
                        >
                          {r.region_count
                            ? `涉及 ${r.region_count} 个地区`
                            : '地区未知'}
                        </span>
                      )}
                    </div>
                  </TableCell>
                )}
                <TableCell className='col-span-2 min-w-0 @3xl:max-w-60'>
                  <Button
                    variant='link'
                    size='sm'
                    className='h-auto max-w-full justify-start gap-1 p-0 text-start font-mono text-xs break-all whitespace-normal'
                    disabled={dirty || (!relaxed && !r.ip)}
                    title={relaxed ? '查看归属地明细' : '按此 IP 精确查询'}
                    onClick={() => onOpen(r)}
                  >
                    {(r.ip_count ?? 0) > 1
                      ? `${r.ip_count} 个 IP`
                      : r.ip || '未知 IP'}
                    {relaxed ? <ChevronRight /> : <Search />}
                  </Button>
                  <p className='mt-1 text-xs break-words text-muted-foreground'>
                    {r.location || '未知归属地'}
                  </p>
                </TableCell>
                <TableCell
                  className={
                    locked
                      ? 'order-first col-span-2'
                      : 'order-first justify-self-end'
                  }
                >
                  <div className='flex flex-wrap gap-1'>
                    {r.type !== 'connect' && (
                      <Badge
                        variant='secondary'
                        className='text-blue-700 dark:text-blue-400'
                      >
                        订阅
                      </Badge>
                    )}
                    {r.type !== 'subscribe' && (
                      <Badge
                        variant='secondary'
                        className='text-emerald-700 dark:text-emerald-400'
                      >
                        连接
                      </Badge>
                    )}
                  </div>
                </TableCell>
                {!relaxed && (
                  <TableCell className='col-span-2 min-w-0 text-xs break-all text-muted-foreground @3xl:max-w-52'>
                    {r.server_name ||
                      (!r.ua && <span className='hidden @3xl:inline'>—</span>)}
                    {r.ua && (
                      <details className='group'>
                        <summary
                          className='cursor-pointer truncate text-xs group-open:whitespace-normal'
                          title={r.ua}
                        >
                          {r.ua}
                        </summary>
                      </details>
                    )}
                  </TableCell>
                )}
                <TableCell className='text-xs text-muted-foreground @3xl:text-sm'>
                  <span className='@3xl:hidden'>在线 IP </span>
                  <span
                    className={
                      r.online_ip_count > 0
                        ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                        : ''
                    }
                  >
                    {r.online_ip_count}
                  </span>
                </TableCell>
                <TableCell className='text-xs @3xl:text-sm'>
                  <span className='text-muted-foreground @3xl:hidden'>
                    累计次数{' '}
                  </span>
                  {r.count || 1}
                </TableCell>
                <TableCell className='col-span-2 text-xs whitespace-nowrap @3xl:text-sm'>
                  <div>
                    <span className='@3xl:hidden'>最近 </span>
                    {formatTimestamp(r.record_at)}
                  </div>
                  <div className='text-xs text-muted-foreground'>
                    首次 {formatTimestamp(r.first_at)}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  )
}
