import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Ban,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Gauge,
  History,
  MoreHorizontal,
  RotateCw,
  ScrollText,
  Smartphone,
} from 'lucide-react'
import { toast } from 'sonner'
import { handleServerError } from '@/lib/handle-server-error'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { resetSecret, updateUser } from '@/features/user/api'
import { type OnlineConnectionRow } from './api'
import { SpeedLimitDialog } from './speed-limit-dialog'
import { riskDevices } from './state'

// Xboard 使用有符号 INT 保存账号设备上限。
const MAX_DEVICE_LIMIT = 2_147_483_647

const confirmations = {
  reset: {
    title: '重置 UUID 和订阅链接？',
    detail: '旧链接将立即失效，节点同步后旧凭据将失效。用户需要重新导入订阅。',
    button: '确认重置',
  },
  ban: {
    title: '封禁账号？',
    detail: '系统会注销该账号的登录会话，节点同步后将阻止连接。',
    button: '确认封禁',
  },
  unban: {
    title: '解除封禁？',
    detail: '该账号将恢复登录权限，并可在套餐有效时重新连接。',
    button: '确认解封',
  },
}

export type ConnectionAction = {
  action: keyof typeof confirmations | 'speed' | 'devices'
  row: OnlineConnectionRow
}

export function ConnectionActions({
  row,
  onAction,
  onInspect,
}: {
  row: OnlineConnectionRow
  onAction: (target: ConnectionAction) => void
  onInspect?: (tab: 'usage' | 'subscription' | 'traffic') => void
}) {
  const choose = (action: ConnectionAction['action']) =>
    onAction({ action, row })
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        {onInspect ? (
          <Button
            variant='ghost'
            size='icon'
            className='size-8'
            aria-label='账号操作'
          >
            <MoreHorizontal />
          </Button>
        ) : (
          <Button size='sm' variant='outline' className='ms-auto gap-1 px-2'>
            账号操作 <ChevronDown />
          </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        {onInspect && (
          <>
            <DropdownMenuItem onSelect={() => onInspect('usage')}>
              <ScrollText />
              历史 IP
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onInspect('subscription')}>
              <History />
              订阅策略
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onInspect('traffic')}>
              <BarChart3 />
              流量去向
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onSelect={() => choose('speed')}>
          <Gauge />
          调整限速
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => choose('devices')}>
          <Smartphone />
          调整设备上限
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => choose('reset')}>
          <RotateCw />
          重置 UUID 和订阅链接
        </DropdownMenuItem>
        {row.banned ? (
          <DropdownMenuItem onSelect={() => choose('unban')}>
            <CheckCircle2 />
            解除封禁
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            className='text-rose-700 focus:text-rose-700 dark:text-rose-400 dark:focus:text-rose-400'
            onSelect={() => choose('ban')}
          >
            <Ban />
            封禁账号
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function ConnectionActionDialog({
  row,
  onRowPatch,
  action,
  close,
  isRealtimePresent,
}: ConnectionAction & {
  onRowPatch: (id: number, patch: Partial<OnlineConnectionRow>) => Promise<void>
  close: () => void
  isRealtimePresent: boolean
}) {
  const [deviceInput, setDeviceInput] = useState<string | null>(
    row.device_limit?.toString() ?? '2'
  )
  const queryClient = useQueryClient()
  const refresh = () => {
    close()
    queryClient.invalidateQueries({ queryKey: ['user-online-connections'] })
    queryClient.invalidateQueries({ queryKey: ['users'] })
  }

  const reset = useMutation({
    mutationFn: resetSecret,
    onSuccess: () => {
      toast.success('已重置 UUID 和订阅链接')
      refresh()
    },
    onError: handleServerError,
  })

  const update = useMutation({
    mutationFn: updateUser,
    onSuccess: async (_, vars) => {
      if (vars.banned !== undefined) {
        toast.success(vars.banned ? '已封禁账号' : '已解除封禁')
        await onRowPatch(vars.id, { banned: vars.banned ? 1 : 0 })
      } else if (vars.speed_limit !== undefined) {
        toast.success(
          vars.speed_limit == null
            ? '已取消账号限速'
            : `账号限速已调整为 ${vars.speed_limit} Mbps`
        )
        await onRowPatch(vars.id, { speed_limit: vars.speed_limit })
      } else if (vars.device_limit !== undefined) {
        toast.success(
          vars.device_limit == null
            ? '已解除设备限制'
            : `设备上限已调整为 ${vars.device_limit} 台`
        )
        await onRowPatch(vars.id, { device_limit: vars.device_limit })
      }
      refresh()
    },
    onError: handleServerError,
  })

  const saving = reset.isPending || update.isPending
  const snapshotNotice = !isRealtimePresent && (
    <span
      role='status'
      className='mt-1 block text-xs text-amber-700 dark:text-amber-400'
    >
      当前账号仅有上次快照。操作仍会对 UID #{row.user_id} 生效。
    </span>
  )
  const target = `${row.user_email}（UID #${row.user_id}）`
  const nextLimit = deviceInput == null ? null : Number(deviceInput)
  const valid =
    deviceInput == null ||
    (/^[1-9]\d*$/.test(deviceInput) && Number(deviceInput) <= MAX_DEVICE_LIMIT)

  if (action === 'speed')
    return (
      <SpeedLimitDialog
        row={row}
        open
        onOpenChange={(open) => !open && close()}
        saving={saving}
        snapshotNotice={snapshotNotice}
        onSave={(speed_limit) =>
          update.mutate({ id: row.user_id, speed_limit })
        }
      />
    )
  if (action === 'devices')
    return (
      <ConfirmDialog
        open
        onOpenChange={(open) => !open && !saving && close()}
        isLoading={saving}
        disabled={!valid || nextLimit === row.device_limit}
        className='max-h-[95dvh] overflow-auto'
        title='调整设备上限'
        desc={
          <p className='wrap-anywhere'>
            {target} 当前上限为{' '}
            {row.device_limit == null ? '不限' : `${row.device_limit} 台`}，在线
            IP 共 {row.online_devices} 个，计入风控 {riskDevices(row)} 个。
            {snapshotNotice}
          </p>
        }
        cancelBtnText='取消'
        confirmText={nextLimit == null ? '确认解除限制' : '保存上限'}
        handleConfirm={() => {
          if (valid) update.mutate({ id: row.user_id, device_limit: nextLimit })
        }}
      >
        <div className='space-y-2'>
          <Label htmlFor='connection-device-limit'>新的设备上限</Label>
          <Input
            id='connection-device-limit'
            inputMode='numeric'
            value={deviceInput ?? ''}
            placeholder='不限'
            aria-invalid={!valid}
            disabled={saving}
            onChange={(event) => setDeviceInput(event.target.value)}
          />
          <div className='flex flex-wrap gap-1.5'>
            {['1', '2', '3', '5', null].map((value) => (
              <Button
                key={value ?? 'unlimited'}
                size='sm'
                variant={deviceInput === value ? 'default' : 'outline'}
                disabled={saving}
                onClick={() => setDeviceInput(value)}
              >
                {value == null ? '不限' : `${value} 台`}
              </Button>
            ))}
          </div>
          {!valid && (
            <p
              role='alert'
              className='text-xs text-rose-700 dark:text-rose-400'
            >
              请填写不超过 {MAX_DEVICE_LIMIT.toLocaleString()}{' '}
              的正整数，或选择「不限」解除限制。
            </p>
          )}
          {valid && nextLimit != null && nextLimit < row.online_devices && (
            <p className='text-xs text-amber-700 dark:text-amber-400'>
              新上限低于在线 IP 数，可能影响正常使用。
            </p>
          )}
        </div>
      </ConfirmDialog>
    )
  const confirmation = confirmations[action]
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && !saving && close()}
      destructive={action !== 'unban'}
      isLoading={saving}
      className='max-h-[95dvh] overflow-auto'
      title={confirmation.title}
      desc={
        <p className='wrap-anywhere'>
          {target}。{confirmation.detail}
          {snapshotNotice}
        </p>
      }
      cancelBtnText='取消'
      confirmText={confirmation.button}
      handleConfirm={() => {
        if (action === 'reset') reset.mutate(row.user_id)
        else update.mutate({ id: row.user_id, banned: action === 'ban' })
      }}
    />
  )
}
