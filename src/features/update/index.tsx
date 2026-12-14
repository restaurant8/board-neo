import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpCircle, KeyRound, RefreshCw, PanelsTopLeft } from 'lucide-react'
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
import { Input } from '@/components/ui/input'
import { ConfigDrawer } from '@/components/config-drawer'
import { ConfirmDialog } from '@/components/confirm-dialog'
import { Header } from '@/components/layout/header'
import { Main } from '@/components/layout/main'
import { ProfileDropdown } from '@/components/profile-dropdown'
import { ThemeSwitch } from '@/components/theme-switch'
import {
  checkUpdate,
  executeUpdate,
  getUpdateToken,
  setUpdateToken,
} from './api'
import { BackendUpdatePanel } from './backend-update-panel'

export function UpdatePage() {
  const queryClient = useQueryClient()
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [savedToken, setSavedToken] = useState(() => getUpdateToken().trim())
  const [tokenInput, setTokenInput] = useState(() => getUpdateToken().trim())

  const { data, isLoading, isFetching, refetch, error } = useQuery({
    queryKey: ['update', 'check', savedToken],
    queryFn: checkUpdate,
    enabled: savedToken.length > 0,
    retry: false,
    refetchOnWindowFocus: false,
  })

  const executeMutation = useMutation({
    mutationFn: executeUpdate,
    onSuccess: (res) => {
      toast.success(
        `更新完成${res.version ? `（${res.version}）` : ''}，请刷新页面`
      )
      setConfirmOpen(false)
      queryClient.invalidateQueries({ queryKey: ['update', 'check'] })
    },
    onError: handleServerError,
  })

  const saveToken = () => {
    const next = tokenInput.trim()
    setTokenInput(next)
    setUpdateToken(next)
    setSavedToken(next)
    if (next.length > 0 && next === savedToken) {
      void refetch()
    }
  }

  const hasUpdate = data?.has_update === true

  return (
    <>
      <Header fixed>
        <div className='ms-auto flex items-center gap-2'>
          <ThemeSwitch />
          <ConfigDrawer />
          <ProfileDropdown />
        </div>
      </Header>

      <Main className='space-y-4 py-4'>
        <h2 className='text-2xl font-bold tracking-tight'>系统更新</h2>
        <div className='grid min-w-0 gap-4 lg:grid-cols-2'>
          <BackendUpdatePanel />
          <Card className='flex min-w-0 flex-col gap-4 p-4 shadow-sm sm:p-5'>
            <CardHeader className='space-y-2 p-0'>
              <div className='flex flex-wrap items-center justify-between gap-2'>
                <CardTitle className='flex items-center gap-2 leading-snug'>
                  <PanelsTopLeft className='size-5 text-muted-foreground' />
                  独立部署的管理前端更新
                </CardTitle>
                <Button
                  size='sm'
                  variant='outline'
                  onClick={() => refetch()}
                  disabled={isFetching || savedToken.length === 0}
                >
                  <RefreshCw
                    className={`size-4 ${isFetching ? 'animate-spin' : ''}`}
                  />
                  检查更新
                </Button>
              </div>
              <CardDescription>
                从 dist-standalone 更新独立部署的
                board-neo。使用内嵌后台时，无需填写密钥。
              </CardDescription>
            </CardHeader>
            <CardContent className='flex min-w-0 flex-1 flex-col gap-3 p-0 text-sm [overflow-wrap:anywhere]'>
              {savedToken &&
                (isLoading ? (
                  <p role='status'>正在检查前端版本…</p>
                ) : error ? (
                  <p role='alert' className='text-destructive'>
                    检查失败：{(error as Error).message}
                  </p>
                ) : (
                  data && (
                    <>
                      <div className='grid grid-cols-2 gap-3 rounded-lg bg-muted/60 p-3'>
                        <div>
                          <p className='text-muted-foreground'>当前版本</p>
                          <code>{data.current_version || '未知'}</code>
                        </div>
                        <div>
                          <p className='text-muted-foreground'>最新版本</p>
                          <code>{data.latest_version || '未知'}</code>
                        </div>
                      </div>
                      {(data.published_at || data.message) && (
                        <div className='max-h-24 overflow-auto text-muted-foreground'>
                          {data.published_at && (
                            <p>提交时间 {data.published_at}</p>
                          )}
                          <p className='whitespace-pre-wrap'>{data.message}</p>
                        </div>
                      )}
                    </>
                  )
                ))}
              <div className='space-y-2'>
                <label
                  htmlFor='frontend-update-token'
                  className='flex items-center gap-1.5 font-medium'
                >
                  <KeyRound className='size-4' /> 更新密钥
                </label>
                <div className='flex flex-wrap gap-2'>
                  <Input
                    id='frontend-update-token'
                    type='password'
                    placeholder='update.php 的 UPDATE_TOKEN'
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    className='min-w-36 flex-1'
                  />
                  <Button variant='secondary' onClick={saveToken}>
                    {savedToken && !tokenInput.trim()
                      ? '清除密钥'
                      : '保存并检查'}
                  </Button>
                </div>
                <p className='text-xs text-muted-foreground'>
                  密钥仅保存在当前浏览器。
                </p>
              </div>
              {savedToken && data && !error && (
                <div className='mt-auto flex flex-wrap items-center justify-between gap-2'>
                  <Badge variant='secondary'>
                    {hasUpdate ? '有可用更新' : '已是最新'}
                  </Badge>
                  <Button
                    disabled={
                      !hasUpdate || isFetching || executeMutation.isPending
                    }
                    onClick={() => setConfirmOpen(true)}
                  >
                    <ArrowUpCircle className='size-4' /> 更新独立前端
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </Main>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title='执行前端更新'
        desc={
          <div className='space-y-2'>
            <p>
              将从 <code>{data?.current_version}</code> 更新至{' '}
              <code>{data?.latest_version}</code>。
            </p>
            <p className='text-muted-foreground'>
              update.php 会下载最新 dist 并覆盖当前站点目录（保留 settings.js
              等配置）。完成后请刷新页面。
            </p>
          </div>
        }
        confirmText='开始更新'
        isLoading={executeMutation.isPending}
        handleConfirm={() => executeMutation.mutate()}
      />
    </>
  )
}
