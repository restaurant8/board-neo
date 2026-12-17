import { AxiosError } from 'axios'
import { create } from 'zustand'
import { getCookie, setCookie, removeCookie } from '../lib/cookies.ts'

const ACCESS_TOKEN = 'xboard_admin_token'
const USER_KEY = 'xboard_admin_user'
export const SESSION_EVENT = 'xboard_admin_session_changed'

export interface AuthUser {
  email: string
  is_admin: boolean
}

interface AuthState {
  auth: {
    user: AuthUser | null
    accessToken: string
    signIn: (accessToken: string, user: AuthUser) => void
    reset: () => void
  }
}

function readCookie(key: string): unknown {
  try {
    return JSON.parse(getCookie(key) ?? 'null')
  } catch {
    return null
  }
}

function readToken(): string {
  const token = readCookie(ACCESS_TOKEN)
  return typeof token === 'string' ? token : ''
}

function readUser(): AuthUser | null {
  const user = readCookie(USER_KEY) as AuthUser | null
  if (!user || typeof user.email !== 'string') return null
  const profile = { email: user.email, is_admin: !!user.is_admin }
  if ('token' in user) setCookie(USER_KEY, JSON.stringify(profile))
  return profile
}

function notifyTabs() {
  try {
    // 事件只携带随机数，接收方自行检查 Cookie。禁用存储时仍在窗口激活时复核。
    localStorage.setItem(SESSION_EVENT, String(Math.random()))
  } catch {
    /* Storage may be unavailable. */
  }
}

export const useAuthStore = create<AuthState>()((set) => ({
  auth: {
    user: readUser(),
    accessToken: readToken(),
    signIn: (accessToken, user) => {
      setCookie(ACCESS_TOKEN, JSON.stringify(accessToken))
      setCookie(USER_KEY, JSON.stringify(user))
      set((state) => ({ auth: { ...state.auth, user, accessToken } }))
      notifyTabs()
    },
    reset: () => {
      const token = useAuthStore.getState().auth.accessToken
      // 迟到的注销与 401 不得清掉其他标签刚写入的新会话。
      if (token && token === readToken()) {
        removeCookie(ACCESS_TOKEN)
        removeCookie(USER_KEY)
        notifyTabs()
      }
      set((state) => ({ auth: { ...state.auth, user: null, accessToken: '' } }))
    },
  },
}))

export function syncSession() {
  const { auth } = useAuthStore.getState()
  if (auth.accessToken && auth.accessToken !== readToken()) auth.reset()
}

export function resetSessionIfCurrent(token: unknown) {
  const { auth } = useAuthStore.getState()
  if (token && auth.accessToken === token) {
    auth.reset()
    return true
  }
  return false
}

/** 先尝试撤销服务端会话。离线时仍退出本机，若期间登录了新账号则保留新会话。 */
export async function endAdminSession(revoke: () => Promise<boolean>) {
  const token = useAuthStore.getState().auth.accessToken
  if (!token) return { cleared: false, revoked: false }
  let revoked: boolean
  try {
    revoked = (await revoke()) === true
  } catch (error) {
    revoked = error instanceof AxiosError && error.response?.status === 401
  }
  return { cleared: resetSessionIfCurrent(token), revoked }
}
