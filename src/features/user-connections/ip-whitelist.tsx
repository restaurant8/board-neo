import { useState } from 'react'
import { AxiosError } from 'axios'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Search, ShieldCheck, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { handleServerError } from '@/lib/handle-server-error'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ConfirmDialog } from '@/components/confirm-dialog'
import {
  changeIpWhitelist,
  type OnlineConnSummary,
  type WhitelistEntry,
} from './api'
import { findByIp, matchesQuickEntry, parseWhitelistInput } from './search'
import { syncIpWhitelist } from './state'
import { WhitelistHistory } from './whitelist-history'

type Props = {
  summary: OnlineConnSummary
  stale: boolean
  initialIp: string
  onClose: () => void
  onLookup: (ip?: string) => void
}

export function IpWhitelist({
  summary,
  stale,
  initialIp,
  onClose,
  onLookup,
}: Props) {
  const client = useQueryClient()
  const entries = summary.ip_whitelist ?? []
  const existing = findByIp(entries, initialIp)
  const [editing, setEditing] = useState<WhitelistEntry | undefined>(existing)
  const [removing, setRemoving] = useState<WhitelistEntry>()
  const [input, setInput] = useState(existing?.ip ?? initialIp)
  const [note, setNote] = useState(existing?.note ?? '')
  const [query, setQuery] = useState('')
  const { ips, error } = parseWhitelistInput(input)
  const affected =
    !stale &&
    !error &&
    ips.length === 1 &&
    findByIp(summary.top_shared_ips, ips[0])
  const visible = entries.filter((entry) =>
    (entry.ip + ' ' + entry.note)
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  )
  const edit = (entry?: WhitelistEntry) => {
    setEditing(entry)
    setInput(entry?.ip ?? '')
    setNote(entry?.note ?? '')
  }

  const mutation = useMutation({
    mutationFn: changeIpWhitelist,
    onSuccess: async ({ changed, entries: savedEntries }, change) => {
      const message =
        change.action === 'remove'
          ? '已移除入口 IP'
          : change.action === 'edit'
            ? '已保存入口备注'
            : changed === 0
              ? '这些地址已在白名单中，保留了原有备注'
              : `已添加 ${changed} 个入口 IP${changed < change.ips.length ? '，已跳过重复地址' : ''}`
      void client.invalidateQueries({ queryKey: ['audit-log'] })
      try {
        await syncIpWhitelist(client, savedEntries)
        toast.success(message)
      } catch (err) {
        if (!(err instanceof AxiosError && err.response?.status === 401)) {
          toast.warning(message + '，但风控数据刷新失败，请手动刷新')
        }
      }
      setRemoving(undefined)
      if (matchesQuickEntry(initialIp, change.ips)) {
        onClose()
        return
      }
      if (
        change.action !== 'remove' ||
        matchesQuickEntry(editing?.ip ?? '', change.ips)
      )
        edit()
      if (change.action === 'add') setQuery('')
    },
    onError: (err) => {
      handleServerError(err)
      if (err instanceof AxiosError && err.response?.status === 422) {
        // 保留编辑时的原备注和草稿，重新选择条目后再基于最新备注提交。
        void client.invalidateQueries({ queryKey: ['user-online-connections'] })
      }
    },
  })
  const busy = mutation.isPending
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className='w-[calc(100%-1.5rem)] gap-4 rounded-xl p-4 sm:max-w-xl sm:p-6'>
        <DialogHeader className='text-start'>
          <div className='flex flex-wrap items-center gap-x-3 pe-6'>
            <DialogTitle className='flex items-center gap-2'>
              <ShieldCheck className='size-5 text-emerald-600' />
              入口 IP 白名单
            </DialogTitle>
            <WhitelistHistory disabled={busy} />
          </div>
          <DialogDescription className='text-xs leading-5'>
            对全站实时风控生效。已知入口不计入共用
            IP、异地和设备数判断。经过入口的账号跳过单 IP
            密度检查，仍检查总并发和多节点。原始记录和节点实际限制不变。
          </DialogDescription>
        </DialogHeader>
        <form
          className='grid min-w-0 gap-2 rounded-lg border bg-muted/25 p-3'
          onSubmit={(e) => {
            e.preventDefault()
            if (busy || error || !ips.length) return
            mutation.mutate({
              action: editing ? 'edit' : 'add',
              ips,
              note: note.trim(),
              expected_note: editing?.note,
            })
          }}
        >
          <Label htmlFor='entry-ips'>
            {editing ? '编辑入口备注' : '添加入口 IP'}
          </Label>
          <Textarea
            id='entry-ips'
            value={input}
            readOnly={!!editing}
            disabled={busy}
            rows={2}
            onChange={(e) => setInput(e.target.value)}
            placeholder='完整 IPv4 或 IPv6，可用换行或逗号分隔'
            aria-invalid={!!error}
            className='resize-y bg-background font-mono text-sm placeholder:font-sans'
          />
          {affected && !editing && (
            <p
              className='text-xs leading-5 text-amber-800 dark:text-amber-300'
              role='status'
            >
              当前有 {affected.shared_users} 个在线账号使用该
              IP。加入后将立即重新计算这些账号的风险分。
            </p>
          )}
          {error && (
            <p role='alert' className='text-xs wrap-anywhere text-destructive'>
              {error}
            </p>
          )}
          <Input
            value={note}
            disabled={busy}
            onChange={(e) => setNote(e.target.value)}
            maxLength={80}
            placeholder='备注（可选），如办公网入口'
            aria-label='入口备注'
            className='bg-background'
          />
          <div className='flex flex-wrap items-center justify-end gap-2'>
            {editing ? (
              <Button
                type='button'
                variant='ghost'
                size='sm'
                disabled={busy}
                onClick={() => edit()}
              >
                取消编辑
              </Button>
            ) : (
              <span className='me-auto text-xs text-muted-foreground'>
                每次最多 100 个，自动去重
              </span>
            )}
            <Button
              size='sm'
              disabled={
                busy ||
                !ips.length ||
                !!error ||
                (editing && editing.note === note.trim())
              }
            >
              {!editing && <Plus />}
              {editing ? '保存备注' : '加入白名单'}
            </Button>
          </div>
        </form>
        <div className='flex flex-wrap items-center justify-between gap-2 text-sm'>
          <strong>已添加 {entries.length} 个入口</strong>
          <Button
            size='sm'
            variant='link'
            className='h-auto p-0'
            disabled={busy || stale || !entries.length}
            onClick={() => onLookup()}
          >
            {stale
              ? '在线数据刷新失败'
              : `在线 ${summary.whitelisted_ip_groups ?? 0} 个 · 查看 ${summary.whitelisted_users ?? 0} 个账号`}
          </Button>
        </div>
        {(entries.length > 5 || !!query) && (
          <Input
            placeholder='搜索 IP 或备注'
            aria-label='搜索入口'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
        <div className='max-h-[30dvh] min-w-0 divide-y overflow-y-auto'>
          {visible.map((entry) => (
            <div key={entry.ip} className='flex items-center gap-1 py-2'>
              <button
                type='button'
                disabled={busy}
                className='group min-w-0 flex-1 text-start'
                title='查看此入口的在线账号'
                onClick={() => onLookup(entry.ip)}
              >
                <span className='font-mono text-sm wrap-anywhere group-hover:underline'>
                  {entry.ip}
                  <Search className='ms-1 inline size-3' />
                </span>
                {entry.note && (
                  <div className='text-xs wrap-anywhere text-muted-foreground'>
                    {entry.note}
                  </div>
                )}
              </button>
              <Button
                variant='ghost'
                size='icon'
                disabled={busy}
                aria-label={`编辑 ${entry.ip} 备注`}
                onClick={() => edit(entry)}
              >
                <Pencil />
              </Button>
              <Button
                variant='ghost'
                size='icon'
                disabled={busy}
                aria-label={`移除 ${entry.ip}`}
                onClick={() => setRemoving(entry)}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          {!visible.length && (
            <p className='py-3 text-center text-sm text-muted-foreground'>
              {entries.length ? '没有匹配的入口' : '还没有添加入口 IP'}
            </p>
          )}
        </div>
        <ConfirmDialog
          open={!!removing}
          onOpenChange={(open) => !open && !busy && setRemoving(undefined)}
          title='从全站白名单移除入口？'
          desc={`移除后，${removing?.ip ?? ''} 将重新参与实时风控判断。`}
          isLoading={busy}
          destructive
          cancelBtnText='取消'
          confirmText='确认移除'
          handleConfirm={() =>
            removing &&
            mutation.mutate({
              action: 'remove',
              ips: [removing.ip],
              expected_note: removing.note,
            })
          }
        />
      </DialogContent>
    </Dialog>
  )
}
