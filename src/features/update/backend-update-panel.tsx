import { useEffect, useRef, useState } from 'react'
import { AxiosError } from 'axios'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpCircle, RefreshCw, Server } from 'lucide-react'
import { toast } from 'sonner'
import { handleServerError } from '@/lib/handle-server-error'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { ConfirmDialog } from '@/components/confirm-dialog'
import {
  type BackendRelease,
  checkBackendUpdate,
  getBackendUpdateStatus,
  queueBackendUpdate,
} from './backend-api'
import {
  type TrackedBackendJob,
  backendUpdateRetryInterval,
  isBusinessFailError,
  isMaintenanceOrRestartError,
  resolveBackendUpdateCompletion,
} from './backend-state'

const checkKey = ['native-update', 'check']
const statusKey = ['native-update', 'status']

function formatEventTime(time: string): string {
  const d = new Date(time)
  return Number.isNaN(d.getTime()) ? time : d.toLocaleTimeString()
}

function formatCheckError(error: unknown): string {
  if (isMaintenanceOrRestartError(error)) {
    return '服务器正在执行更新或处于维护模式，请稍候自动恢复。'
  }
  if (error instanceof AxiosError && error.response?.status === 404) {
    return '当前后端版本尚未支持原生更新接口（HTTP 404）。'
  }
  const message =
    error instanceof Error && error.message ? error.message : '未知错误'
  return `检查失败：${message}`
}

function formatStatusError(error: unknown): {
  message: string
  destructive: boolean
} {
  if (error instanceof AxiosError) {
    const httpStatus = error.response?.status
    if (httpStatus === 401 || httpStatus === 403) {
      return {
        message: '当前账号无权读取后端更新进度，已停止自动轮询。',
        destructive: true,
      }
    }
    if (httpStatus === 404) {
      return {
        message:
          '当前后端版本尚未支持原生更新状态接口（HTTP 404），已停止自动轮询。',
        destructive: true,
      }
    }
  }
  if (isBusinessFailError(error)) {
    const message =
      error instanceof Error && error.message ? error.message : '未知错误'
    return {
      message: `读取更新进度失败：${message}`,
      destructive: true,
    }
  }
  if (isMaintenanceOrRestartError(error)) {
    return {
      message:
        '暂时无法读取进度，正在重试。维护及替换文件期间可能短暂不可用，请勿重复提交。',
      destructive: false,
    }
  }
  const message =
    error instanceof Error && error.message ? error.message : '未知错误'
  return {
    message: `暂时无法读取进度（${message}），正在重试。`,
    destructive: false,
  }
}

export function BackendUpdatePanel() {
  const client = useQueryClient()
  const [selected, setSelected] = useState<BackendRelease | null>(null)
  const check = useQuery({
    queryKey: checkKey,
    queryFn: checkBackendUpdate,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: (query) =>
      query.state.status === 'error'
        ? backendUpdateRetryInterval(query.state.error)
        : false,
  })
  const updateDisabled = check.data?.enabled === false
  const status = useQuery({
    queryKey: statusKey,
    queryFn: getBackendUpdateStatus,
    retry: false,
    refetchInterval: (query) => {
      if (updateDisabled) return false
      if (query.state.status === 'error') {
        return backendUpdateRetryInterval(query.state.error)
      }
      return ['queued', 'running'].includes(query.state.data?.job?.state ?? '')
        ? 5000
        : 30000
    },
  })
  const useStatusSnapshot =
    status.data !== undefined &&
    (check.data === undefined || status.dataUpdatedAt >= check.dataUpdatedAt)
  const latestSnapshot = useStatusSnapshot ? status.data : check.data
  const hasSnapshot = latestSnapshot !== undefined
  const job = latestSnapshot?.job ?? null
  const mode = check.data?.mode ?? status.data?.mode
  const gitMode = mode === 'octane_git'
  const manageWs = gitMode && latestSnapshot?.manage_ws
  const gitJob = (job?.mode ?? mode) === 'octane_git'
  const previousJob = useRef<TrackedBackendJob>(undefined)
  const ready = latestSnapshot?.ready ?? false
  const reasons = latestSnapshot?.reasons ?? []
  const workerOnline = latestSnapshot?.worker_online
  const inProgress = ['queued', 'running'].includes(job?.state ?? '')
  const blocked = inProgress || job?.state === 'recovery_required'

  useEffect(() => {
    if (!hasSnapshot) return
    const { shouldInvalidateCheck, nextPrevious } =
      resolveBackendUpdateCompletion({
        hasSnapshot,
        previous: previousJob.current,
        current: job,
        checked: check.data?.job,
        checkError: check.error,
      })
    if (shouldInvalidateCheck) {
      void client.invalidateQueries({ queryKey: checkKey })
    }
    previousJob.current = nextPrevious
  }, [client, hasSnapshot, job, check.error, check.data?.job])

  const execute = useMutation({
    mutationFn: queueBackendUpdate,
    onSuccess: async (result) => {
      await client.cancelQueries({ queryKey: statusKey })
      client.setQueryData(statusKey, result)
      setSelected(null)
      toast.success('更新任务已提交，服务器将自动执行')
    },
    onError: (error) => {
      handleServerError(error)
      if (isMaintenanceOrRestartError(error)) {
        void status.refetch()
      }
    },
  })

  const executeDisabled =
    !check.data?.enabled ||
    !check.data?.has_update ||
    !ready ||
    workerOnline === false ||
    blocked ||
    check.isError ||
    status.isError ||
    execute.isPending

  const statusErrorInfo = status.error ? formatStatusError(status.error) : null

  return (
    <>
      <Card className='flex min-w-0 flex-col gap-4 p-4 shadow-sm sm:p-5'>
        <CardHeader className='space-y-2 p-0'>
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <CardTitle className='flex flex-wrap items-center gap-2 leading-snug'>
              <Server className='size-5 text-muted-foreground' />
              Xboard 后端更新{' '}
              <Badge variant='secondary'>{check.data?.channel ?? 'dev'}</Badge>
            </CardTitle>
            <Button
              size='sm'
              variant='outline'
              disabled={check.isFetching || inProgress}
              onClick={() => {
                void check.refetch()
                void status.refetch()
              }}
            >
              <RefreshCw
                className={`size-4 ${check.isFetching ? 'animate-spin' : ''}`}
              />
              检查更新
            </Button>
          </div>
          <CardDescription>
            {gitMode
              ? '从 origin/dev 同步后端和内嵌后台。更新前自动备份数据库，完成后检查服务状态。'
              : mode === 'release' || check.data
                ? 'GitHub 构建完成后才会出现新版本。更新包含后端、PHP 依赖和内嵌管理前端，由你确认后安装。'
                : '检查服务器更新配置和任务进度。'}
          </CardDescription>
        </CardHeader>
        <CardContent className='flex min-w-0 flex-1 flex-col gap-3 p-0 text-sm [overflow-wrap:anywhere]'>
          {check.isLoading && <p>正在检查发布版本...</p>}
          {check.error && (
            <p className='text-sm text-destructive'>
              {formatCheckError(check.error)}
            </p>
          )}
          {check.data && !check.isError && (
            <>
              <div className='grid grid-cols-2 gap-3 rounded-lg bg-muted/60 p-3 text-sm'>
                <div className='space-y-1'>
                  <p className='text-muted-foreground'>当前版本</p>
                  <code className='break-all'>
                    {check.data.current_version}
                  </code>
                </div>
                <div className='space-y-1'>
                  <p className='text-muted-foreground'>
                    {gitMode ? 'origin/dev 提交' : '最新构建'}
                  </p>
                  <code className='break-all'>
                    {check.data.latest?.version ??
                      (gitMode && check.data.enabled
                        ? '与当前版本一致'
                        : '暂无可用版本')}
                  </code>
                </div>
              </div>
              {gitMode && check.data.enabled && (
                <dl className='grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5'>
                  <dt className='text-muted-foreground'>Octane</dt>
                  <dd>热重载，保留主进程</dd>
                  <dt className='text-muted-foreground'>Horizon</dt>
                  <dd>自动重启</dd>
                  <dt className='text-muted-foreground'>WebSocket</dt>
                  <dd>{manageWs ? '已启用自动更新' : '未启用自动更新'}</dd>
                </dl>
              )}
              {check.data.latest && (
                <details className='rounded border p-3 text-sm'>
                  <summary className='cursor-pointer'>版本信息</summary>
                  <div className='mt-3 space-y-2 break-all'>
                    <p>后端提交：{check.data.latest.commit}</p>
                    {check.data.latest.admin_commit && (
                      <p>管理前端提交：{check.data.latest.admin_commit}</p>
                    )}
                    {check.data.latest.published_at && (
                      <p>发布时间：{check.data.latest.published_at}</p>
                    )}
                    <p className='whitespace-pre-wrap'>
                      {check.data.latest.notes || '暂无更新说明'}
                    </p>
                  </div>
                </details>
              )}
              {!check.data.enabled && (
                <p className='text-sm text-amber-600 dark:text-amber-500'>
                  服务器未启用原生更新功能，已暂停自动状态轮询，请在服务器更新配置中开启后再操作。
                </p>
              )}
              {!!reasons.length && (
                <ul className='list-inside list-disc text-sm text-muted-foreground'>
                  {reasons.map((reason, index) => (
                    <li key={`${reason}-${index}`}>{reason}</li>
                  ))}
                </ul>
              )}
              <div className='mt-auto flex flex-wrap items-center justify-between gap-2'>
                {workerOnline !== undefined && (
                  <span className='flex items-center gap-2 text-sm'>
                    <span
                      aria-hidden
                      className={`size-2 rounded-full ${workerOnline ? 'bg-emerald-500' : 'bg-amber-500'}`}
                    />
                    {workerOnline ? '更新器在线' : '更新器离线'}
                  </span>
                )}
                <Button
                  disabled={executeDisabled}
                  onClick={() => setSelected(check.data?.latest ?? null)}
                >
                  <ArrowUpCircle className='size-4' /> 确认更新后端
                </Button>
              </div>
              {check.data.enabled &&
                !check.data.has_update &&
                !gitMode &&
                check.data.latest && (
                  <p className='text-sm text-muted-foreground'>
                    已是最新发布版本。
                  </p>
                )}
            </>
          )}
          {job && (
            <div
              className={
                job.state === 'recovery_required'
                  ? 'space-y-2 rounded border border-destructive/60 bg-destructive/10 p-3 text-sm'
                  : 'space-y-2 rounded border p-3 text-sm'
              }
              aria-live='polite'
            >
              <p
                className={
                  job.state === 'recovery_required'
                    ? 'font-semibold text-destructive'
                    : 'font-medium'
                }
              >
                {job.state === 'succeeded'
                  ? '更新成功'
                  : job.state === 'recovery_required'
                    ? '更新失败 · 需要人工恢复'
                    : job.state === 'failed'
                      ? '更新失败'
                      : '更新进度'}
              </p>
              <code className='block break-all'>{job.version}</code>
              <p>{job.message}</p>
              {job.state === 'recovery_required' && (
                <div className='space-y-2 text-destructive'>
                  {gitJob ? (
                    <>
                      <p>
                        请保持维护模式，核对任务目录中的 git.json、commands.log
                        和数据库备份。恢复代码、子模块、依赖和数据库后，先在服务器校正版本。
                      </p>
                      <code className='block break-all'>
                        php artisan native-update:finish-recovery {job.id}{' '}
                        --sync-git-version
                      </code>
                      <p>
                        然后执行 <code>php artisan octane:reload</code> 热重载
                        Octane，重启 Horizon
                        {manageWs && '，检查 WebSocket 是否恢复'}
                        。验证服务后开放网站，再去掉 --sync-git-version
                        执行一次上面的命令解除阻塞。
                      </p>
                    </>
                  ) : (
                    <p>
                      请登录服务器检查数据库与代码备份，完成人工恢复后点击「检查更新」刷新状态。
                    </p>
                  )}
                </div>
              )}
              {job.state === 'succeeded' && (
                <Button size='sm' onClick={() => window.location.reload()}>
                  刷新面板
                </Button>
              )}
              <div className='max-h-36 overflow-y-auto'>
                {(job.events ?? []).map((event, index) => (
                  <p
                    className='text-muted-foreground'
                    key={`${event.time}-${index}`}
                  >
                    {formatEventTime(event.time)} {event.message}
                  </p>
                ))}
              </div>
              <p className='text-muted-foreground'>任务编号：{job.id}</p>
            </div>
          )}
          {statusErrorInfo && (
            <p
              className={
                statusErrorInfo.destructive
                  ? 'text-sm text-destructive'
                  : 'text-sm text-muted-foreground'
              }
            >
              {statusErrorInfo.message}
            </p>
          )}
        </CardContent>
      </Card>
      <ConfirmDialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open && !execute.isPending) setSelected(null)
        }}
        title='确认更新 Xboard 后端'
        desc={
          <div className='space-y-2'>
            <p className='break-all'>目标版本：{selected?.version}</p>
            <p>
              {gitMode
                ? '服务器会进入维护模式，备份数据库并记录原 Git 提交，再同步后台子模块、迁移数据库和重载服务。'
                : '服务器会进入维护模式，备份数据库和代码，再安装发布包并迁移数据库。更新期间网站及队列任务会暂停。'}
            </p>
            {manageWs && (
              <p>
                维护期间 WebSocket
                会断开，节点需在服务恢复后重连。请确认守护进程已开启自动重启。更新器会验证新版
                WebSocket 进程就绪后再开放网站。
              </p>
            )}
            <p>
              {gitMode
                ? '从开始合并 Git 提交起，任何步骤失败都会保留维护模式，包括同步子模块和安装依赖。服务器不会自动回滚，需要人工检查并恢复。'
                : '数据库迁移开始后若发生失败，网站将保留维护模式，需要在服务器检查备份并恢复。'}
            </p>
          </div>
        }
        confirmText='备份并开始更新'
        cancelBtnText='取消'
        disabled={executeDisabled || !selected}
        isLoading={execute.isPending}
        handleConfirm={() => {
          if (selected && !executeDisabled) execute.mutate(selected)
        }}
      />
    </>
  )
}
