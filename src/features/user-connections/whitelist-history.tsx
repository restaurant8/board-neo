import { useState } from 'react'
import { z } from 'zod'
import { useQuery } from '@tanstack/react-query'
import { History } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { getAuditLog, type AuditLog } from '@/features/system/api'

const change = z.object({
  action: z.enum(['add', 'edit', 'remove']),
  ips: z.array(z.string()),
  note: z.string().nullish(),
  result: z
    .object({
      ips: z.array(z.string()),
      previous_note: z.string().nullable(),
    })
    .nullish(),
})

function parseChange(raw?: string) {
  try {
    return change.parse(JSON.parse(raw ?? ''))
  } catch {
    return undefined
  }
}

function HistoryItem({ log }: { log: AuditLog }) {
  const item = parseChange(log.request_data)
  const date = new Date(
    typeof log.created_at === 'number'
      ? log.created_at * 1000
      : (log.created_at ?? '')
  )
  const result = item?.result
  const ips = result?.ips.length ? result.ips : item?.ips
  return (
    <li className='space-y-1 py-3 text-sm wrap-anywhere'>
      <div className='flex flex-wrap items-baseline justify-between gap-x-2'>
        <strong>{log.admin?.email ?? `管理员 #${log.admin_id}`}</strong>
        <time className='text-xs text-muted-foreground'>
          {Number.isFinite(date.valueOf())
            ? date.toLocaleString('zh-CN')
            : '时间未知'}
        </time>
      </div>
      {item ? (
        <>
          <p>
            {
              { add: '添加入口', edit: '修改备注', remove: '移除入口' }[
                item.action
              ]
            }
            {result == null
              ? ' · 无执行结果'
              : result.ips.length === 0
                ? ' · 无变更'
                : ` · ${result.ips.length} 个 IP`}
          </p>
          <p className='max-h-24 overflow-auto font-mono text-xs leading-5'>
            {ips?.join('、')}
          </p>
          {!!result?.ips.length && (
            <p className='text-xs text-muted-foreground'>
              {item.action !== 'add' &&
                `原备注「${result.previous_note || '无'}」`}
              {item.action === 'edit' && ' → '}
              {item.action !== 'remove' && `备注「${item.note || '无'}」`}
            </p>
          )}
        </>
      ) : (
        <p>未能解析操作内容</p>
      )}
    </li>
  )
}

export function WhitelistHistory({ disabled }: { disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState(1)
  const { data, isError, refetch } = useQuery({
    queryKey: ['audit-log', 'config.connectionIpWhitelist', page],
    queryFn: () =>
      getAuditLog({
        action: 'config.connectionIpWhitelist',
        current: page,
        page_size: 10,
      }),
    enabled: open,
    retry: false,
  })
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value)
        if (value) setPage(1)
      }}
    >
      <DialogTrigger asChild>
        <Button
          type='button'
          size='sm'
          variant='link'
          disabled={disabled}
          className='h-6 gap-1 px-1 text-xs'
        >
          <History /> 操作记录
        </Button>
      </DialogTrigger>
      <DialogContent className='w-[calc(100%-1.5rem)] rounded-xl p-4 sm:p-6'>
        <DialogHeader className='text-start'>
          <DialogTitle>入口白名单操作记录</DialogTitle>
          <DialogDescription>
            按时间倒序显示管理员操作。重复添加已存在的地址不会修改备注。
          </DialogDescription>
        </DialogHeader>
        {isError ? (
          <Button variant='outline' onClick={() => refetch()}>
            加载失败，点击重试
          </Button>
        ) : data?.data?.length ? (
          <ul
            key={page}
            className='max-h-[56dvh] min-w-0 divide-y overflow-y-auto'
          >
            {data.data.map((log) => (
              <HistoryItem log={log} key={log.id} />
            ))}
          </ul>
        ) : (
          <p className='text-sm text-muted-foreground'>
            {data ? '暂无操作记录' : '加载中…'}
          </p>
        )}
        {(page > 1 || (data?.total ?? 0) > 10) && (
          <div className='flex items-center justify-between gap-2 text-xs'>
            <Button
              size='sm'
              variant='outline'
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              上一页
            </Button>
            第 {page} 页
            <Button
              size='sm'
              variant='outline'
              disabled={page * 10 >= (data?.total ?? 0)}
              onClick={() => setPage(page + 1)}
            >
              下一页
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
