import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import { AxiosError, isCancel } from 'axios'
import {
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import { RouterProvider, createRouter } from '@tanstack/react-router'
import { toast } from 'sonner'
import {
  resetSessionIfCurrent,
  SESSION_EVENT,
  syncSession,
  useAuthStore,
} from '@/stores/auth-store'
import { createAuthMutationCache } from '@/lib/auth-mutation-cache'
// Generated Routes
import { config, routeBasePath } from '@/lib/config'
import { handleServerError } from '@/lib/handle-server-error'
import { DirectionProvider } from './context/direction-provider'
import { FontProvider } from './context/font-provider'
import { ThemeProvider } from './context/theme-provider'
import { routeTree } from './routeTree.gen'
// Styles
import './styles/index.css'

function onUnauthorized(error: AxiosError) {
  if (resetSessionIfCurrent(error.config?.headers.Authorization))
    toast.error('登录已失效，请重新登录')
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => {
        if (isCancel(error) || import.meta.env.DEV) return false
        if (failureCount > 3 && import.meta.env.PROD) return false

        return !(
          error instanceof AxiosError &&
          [401, 403].includes(error.response?.status ?? 0)
        )
      },
      refetchOnWindowFocus: import.meta.env.PROD,
      staleTime: 10 * 1000, // 10s
    },
    mutations: {
      onError: (error) => {
        if (error instanceof AxiosError && error.response?.status === 401) {
          return
        }

        handleServerError(error)

        if (error instanceof AxiosError) {
          if (error.response?.status === 304) {
            toast.error('Content not modified!')
          }
        }
      },
    },
  },
  mutationCache: createAuthMutationCache(onUnauthorized),
  queryCache: new QueryCache({
    onError: (error) => {
      if (error instanceof AxiosError) {
        if (error.response?.status === 401) {
          onUnauthorized(error)
        }
        // 单个数据接口 500/403 只提示，不要把整个面板跳转到错误页
        // （仪表盘有多个并行查询，某个统计接口失败不应接管整个 UI）。
      }
    },
  }),
})

// Create a new router instance
const router = createRouter({
  routeTree,
  basepath: routeBasePath,
  context: { queryClient },
  defaultPreload: 'intent',
  defaultPreloadStaleTime: 0,
})

useAuthStore.subscribe(({ auth }, previous) => {
  if (auth.accessToken === previous.auth.accessToken) return
  // clear() 会销毁在途查询，清除查询和写操作的缓存。
  queryClient.clear()
  if (
    !auth.accessToken &&
    !router.history.location.pathname.endsWith('/sign-in')
  ) {
    void router.navigate({
      to: '/sign-in',
      search: { redirect: router.history.location.href },
      replace: true,
    })
  }
})
window.addEventListener('storage', (event) => {
  if (event.key === SESSION_EVENT || event.key === null) syncSession()
})
window.addEventListener('pageshow', syncSession)
window.addEventListener('focus', syncSession)
try {
  localStorage.removeItem('bn_update_token')
} catch {
  /* Storage may be unavailable. */
}

// Register the router instance for type safety
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

// 自动使用后端注入的站点名称作为网页标题（embedded 由 admin.blade 注入 app_name，
// standalone 由 settings.js 的 XBOARD_CONFIG.title 提供；缺省回退 'Xboard'）。
if (config.title) document.title = config.title

// Render the app
const rootElement = document.getElementById('root')!
if (!rootElement.innerHTML) {
  const root = ReactDOM.createRoot(rootElement)
  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <FontProvider>
            <DirectionProvider>
              <RouterProvider router={router} />
            </DirectionProvider>
          </FontProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </StrictMode>
  )
}
