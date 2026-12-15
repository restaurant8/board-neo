import { useState } from 'react'
import { Copy, Search, Server, X } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { type OnlineConnectionRow, type OnlineNodeIp } from './api'
import { isSharedIp } from './state'

type EndpointProps = {
  row: OnlineConnectionRow
  onFilterByNode?: (serverId: number) => void
  onFilterByIp?: (ip: string) => void
  onManageIp?: (ip: string) => void
}

function seenAt(ts: number) {
  if (!ts) return '未知'
  const elapsed = Math.max(0, Math.floor(Date.now() / 1000) - ts)
  if (elapsed < 5) return '刚刚'
  if (elapsed < 60) return `${elapsed} 秒前`
  if (elapsed < 3600) return `${Math.floor(elapsed / 60)} 分钟前`
  return new Date(ts * 1000).toLocaleString('zh-CN', { hour12: false })
}

async function copyIp(ip: string) {
  try {
    await navigator.clipboard.writeText(ip)
    toast.success('已复制 IP')
  } catch {
    toast.error('无法复制 IP，请检查浏览器剪贴板权限')
  }
}

function ClientAddress({
  item,
  onFilterByIp,
  onManageIp,
}: Pick<EndpointProps, 'onFilterByIp' | 'onManageIp'> & {
  item: OnlineNodeIp
}) {
  return (
    <div className='flex flex-wrap items-center justify-between gap-1 text-xs'>
      <div className='min-w-0'>
        <div className='flex flex-wrap items-center gap-x-1.5 gap-y-1'>
          <button
            type='button'
            className='text-start font-mono text-xs font-medium tracking-tight wrap-anywhere enabled:cursor-pointer enabled:hover:text-primary enabled:hover:underline sm:text-sm sm:tracking-normal'
            disabled={!onFilterByIp}
            title='精确反查该 IP 关联的在线账号'
            onClick={() => onFilterByIp?.(item.ip)}
          >
            {item.ip}
          </button>
          <Button
            variant='ghost'
            size='icon'
            className='size-7 text-muted-foreground'
            aria-label={`复制 IP ${item.ip}`}
            onClick={() => copyIp(item.ip)}
          >
            <Copy />
          </Button>
          {item.whitelisted ? (
            <Badge variant='secondary'>
              入口白名单
              {item.shared_users > 1 ? ` · ${item.shared_users} 个账号` : ''}
            </Badge>
          ) : isSharedIp(item) ? (
            <Badge
              variant='outline'
              className='border-amber-500/40 text-amber-700 dark:text-amber-400'
            >
              {item.shared_users} 个账号共用
            </Badge>
          ) : null}
        </div>
        <div className='mt-0.5 wrap-anywhere text-muted-foreground'>
          {item.location || '未知归属地'} ·{' '}
          <span
            title={
              item.last_seen_at
                ? new Date(item.last_seen_at * 1000).toLocaleString('zh-CN')
                : undefined
            }
          >
            {seenAt(item.last_seen_at)}
          </span>
        </div>
      </div>
      {onManageIp && (
        <Button
          variant='ghost'
          size='sm'
          className='px-2 text-primary'
          onClick={() => onManageIp(item.ip)}
        >
          {item.whitelisted ? '管理入口' : '加入白名单'}
        </Button>
      )}
    </div>
  )
}

export function ConnectionEndpoints({
  row,
  onFilterByNode,
  onFilterByIp,
  onManageIp,
}: EndpointProps) {
  const [view, setView] = useState<'nodes' | 'ips'>('nodes')
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState<'all' | 'shared' | 'entrance'>('all')
  const search = query.trim().toLowerCase()
  const matches = (value: string) => value.toLowerCase().includes(search)
  const nodeNames = new Map(
    row.nodes.map((node) => [node.server_id, node.server_name])
  )
  const nodeName = (id: number) => nodeNames.get(id) ?? `节点 #${id}`
  const matchesIp = (item: OnlineNodeIp, nodeMatches: boolean) => {
    if (scope === 'shared' && !isSharedIp(item)) return false
    if (scope === 'entrance' && !item.whitelisted) return false
    return (
      !search || nodeMatches || matches(item.ip) || matches(item.location || '')
    )
  }
  const ips = row.ips.filter((item) =>
    matchesIp(
      item,
      item.node_ids.some((id) => matches(nodeName(id)))
    )
  )
  const nodes = row.nodes.flatMap((node) => {
    const byName = matches(node.server_name)
    const visibleIps = node.ips.filter((item) => matchesIp(item, byName))
    if (!visibleIps.length && !(scope === 'all' && byName)) return []
    return [{ ...node, visibleIps }]
  })
  const filtered = scope !== 'all' || !!search
  const addressActions = { onFilterByIp, onManageIp }
  const empty = (view === 'nodes' ? nodes : ips).length === 0
  const showEntrance =
    scope === 'entrance' || row.ips.some((item) => item.whitelisted)

  return (
    <section className='space-y-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex gap-1'>
          <Button
            size='sm'
            variant={view === 'nodes' ? 'secondary' : 'ghost'}
            aria-pressed={view === 'nodes'}
            onClick={() => setView('nodes')}
          >
            按节点 ({nodes.length})
          </Button>
          <Button
            size='sm'
            variant={view === 'ips' ? 'secondary' : 'ghost'}
            aria-pressed={view === 'ips'}
            onClick={() => setView('ips')}
          >
            按 IP ({ips.length})
          </Button>
        </div>
        <div className='flex w-full flex-wrap items-center gap-1 sm:w-auto'>
          <div className='relative min-w-32 flex-1 sm:w-56'>
            <Search className='absolute start-2.5 top-2 size-4 text-muted-foreground' />
            <Input
              type='search'
              className='h-8 ps-8 text-xs'
              placeholder='节点、IP 或归属地'
              aria-label='在账号内查找节点、IP 或归属地'
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <Button
            size='sm'
            variant={scope === 'shared' ? 'secondary' : 'outline'}
            className='px-2'
            aria-pressed={scope === 'shared'}
            onClick={() => setScope(scope === 'shared' ? 'all' : 'shared')}
          >
            仅共用 IP
          </Button>
          {showEntrance && (
            <Button
              size='sm'
              variant={scope === 'entrance' ? 'secondary' : 'outline'}
              className='px-2'
              aria-pressed={scope === 'entrance'}
              onClick={() =>
                setScope(scope === 'entrance' ? 'all' : 'entrance')
              }
            >
              仅入口
            </Button>
          )}
        </div>
      </div>
      {empty ? (
        <div className='flex flex-wrap items-center justify-center gap-2 py-10 text-sm text-muted-foreground'>
          {filtered
            ? '没有匹配的记录'
            : view === 'nodes'
              ? '暂无所连节点'
              : '暂无在线 IP'}
          {filtered && (
            <Button
              size='sm'
              variant='ghost'
              onClick={() => {
                setScope('all')
                setQuery('')
              }}
            >
              <X /> 清除筛选
            </Button>
          )}
        </div>
      ) : view === 'nodes' ? (
        nodes.map((node) => {
          const total = row.total_connections ?? 0
          const reported = node.connections_reported && node.connections != null
          const pct =
            reported && total > 0
              ? Math.round(((node.connections ?? 0) / total) * 100)
              : 0
          return (
            <article
              key={node.server_id}
              className='space-y-2.5 rounded-lg border bg-card p-3'
            >
              <div className='flex flex-wrap items-center justify-between gap-2'>
                <div className='flex min-w-0 flex-wrap items-center gap-2'>
                  <span
                    className={cn(
                      'size-2 shrink-0 rounded-full',
                      node.is_online
                        ? 'bg-emerald-500'
                        : 'bg-muted-foreground/40'
                    )}
                    title={node.is_online ? '在线' : '离线'}
                  />
                  <button
                    type='button'
                    className='text-start text-sm font-medium wrap-anywhere enabled:cursor-pointer enabled:hover:text-primary enabled:hover:underline'
                    disabled={!onFilterByNode}
                    title='查看此节点的全站在线账号'
                    onClick={() => onFilterByNode?.(node.server_id)}
                  >
                    {node.server_name}
                  </button>
                  {node.server_type && (
                    <Badge variant='outline' className='uppercase'>
                      {node.server_type}
                    </Badge>
                  )}
                </div>
                <div className='flex flex-wrap items-center gap-2 text-xs tabular-nums'>
                  {reported ? (
                    <span className='font-medium'>
                      {node.connections?.toLocaleString()} 条连接
                      {node.partial_connections_reported ? '（部分上报）' : ''}
                      {total > 0 ? ` · ${pct}%` : ''}
                    </span>
                  ) : (
                    <span className='text-muted-foreground'>并发数未上报</span>
                  )}
                  <Badge variant='secondary'>
                    {node.visibleIps.length < node.ip_count
                      ? `${node.visibleIps.length}/`
                      : ''}
                    {node.ip_count} IP
                  </Badge>
                </div>
              </div>
              {pct > 0 && (
                <div className='h-1 overflow-hidden rounded-full bg-secondary'>
                  <div
                    className='h-full rounded-full bg-primary'
                    style={{ width: `${Math.min(100, pct)}%` }}
                  />
                </div>
              )}
              {node.visibleIps.length > 0 ? (
                <div className='divide-y rounded-md bg-muted/40 px-2.5 [&>div]:py-2'>
                  {node.visibleIps.map((item) => (
                    <ClientAddress
                      key={item.ip}
                      item={item}
                      {...addressActions}
                    />
                  ))}
                </div>
              ) : (
                <p className='text-xs text-muted-foreground'>
                  暂无客户端 IP · 更新于 {seenAt(node.updated_at)}
                </p>
              )}
            </article>
          )
        })
      ) : (
        ips.map((item) => (
          <article
            key={item.ip}
            className='space-y-2 rounded-lg border bg-card p-3'
          >
            <ClientAddress item={item} {...addressActions} />
            <div className='flex flex-wrap items-center gap-1.5'>
              <Server className='size-3.5 text-muted-foreground' />
              {item.node_ids.map((id) => (
                <Badge key={id} variant='secondary' asChild>
                  <button
                    type='button'
                    disabled={!onFilterByNode}
                    className='max-w-full text-start wrap-anywhere whitespace-normal enabled:cursor-pointer'
                    title='查看此节点的全站在线账号'
                    onClick={() => onFilterByNode?.(id)}
                  >
                    {nodeName(id)}
                  </button>
                </Badge>
              ))}
            </div>
          </article>
        ))
      )}
    </section>
  )
}
