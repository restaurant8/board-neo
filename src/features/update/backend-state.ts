import { AxiosError } from 'axios'
import type { BackendUpdateJob } from './backend-api'

export type TrackedBackendJob =
  | Pick<BackendUpdateJob, 'id' | 'state'>
  | null
  | undefined

const MIN_RETRY_MS = 5000
const DEFAULT_RETRY_MS = 15000
const MAX_RETRY_MS = 300000

function isBusinessFailEnvelope(data: unknown): boolean {
  return (
    typeof data === 'object' &&
    data !== null &&
    'status' in data &&
    (data as { status?: unknown }).status === 'fail'
  )
}

function readRetryAfterHeader(headers: unknown): string | number | undefined {
  if (!headers || typeof headers !== 'object') return undefined
  const maybeHeaders = headers as { get?: (name: string) => unknown }
  if (typeof maybeHeaders.get === 'function') {
    const value = maybeHeaders.get('retry-after')
    if (typeof value === 'string' || typeof value === 'number') {
      return value
    }
  }
  for (const [key, value] of Object.entries(
    headers as Record<string, unknown>
  )) {
    if (key.toLowerCase() === 'retry-after') {
      if (typeof value === 'string' || typeof value === 'number') {
        return value
      }
      if (Array.isArray(value) && value.length > 0) {
        const first = value[0]
        if (typeof first === 'string' || typeof first === 'number') {
          return first
        }
      }
    }
  }
  return undefined
}

/** 后端明确返回 `{ status: 'fail' }` 业务信封错误。 */
export function isBusinessFailError(error: unknown): boolean {
  return (
    error instanceof AxiosError &&
    isBusinessFailEnvelope(error.response?.data)
  )
}

/** 认证失效、无权限或旧后端尚未提供该接口（401 / 403 / 404）。 */
export function isAuthOrNotFoundError(error: unknown): boolean {
  if (!(error instanceof AxiosError)) return false
  const status = error.response?.status ?? 0
  return status === 401 || status === 403 || status === 404
}

/**
 * 判断是否为真正的维护模式、服务重启或网络中断错误：
 * - 无 response 的网络断开/超时错误（排除主动取消）；
 * - 502 / 503 / 504 且响应体不包含 `{ status: 'fail' }` 业务信封。
 */
export function isMaintenanceOrRestartError(error: unknown): boolean {
  if (!(error instanceof AxiosError)) return false
  if (!error.response) {
    return error.code !== AxiosError.ERR_CANCELED
  }
  const status = error.response.status
  if (status !== 502 && status !== 503 && status !== 504) {
    return false
  }
  return !isBusinessFailEnvelope(error.response.data)
}

/** Retry-After accepts seconds or an HTTP date; never retry before its deadline (capped at 5 minutes). */
export function backendUpdateRetryInterval(
  error: unknown,
  now = Date.now()
): number | false {
  if (error == null) return false
  if (isAuthOrNotFoundError(error) || isBusinessFailError(error)) {
    return false
  }
  if (error instanceof AxiosError) {
    const raw = readRetryAfterHeader(error.response?.headers)
    if (
      typeof raw === 'number' ||
      (typeof raw === 'string' && raw.trim() !== '')
    ) {
      const seconds = Number(raw)
      const delay = Number.isFinite(seconds)
        ? seconds * 1000
        : Date.parse(String(raw)) - now
      if (Number.isFinite(delay) && delay > 0) {
        return Math.min(MAX_RETRY_MS, Math.max(MIN_RETRY_MS, Math.ceil(delay)))
      }
    }
  }
  return DEFAULT_RETRY_MS
}

/** Initial history is already represented by check; only a newly observed completion needs a refresh. */
export function completedBackendUpdate(
  previous: TrackedBackendJob,
  current: TrackedBackendJob,
  checked?: TrackedBackendJob
): boolean {
  return (
    previous !== undefined &&
    current?.state === 'succeeded' &&
    (previous?.id !== current.id || previous?.state !== 'succeeded') &&
    !(checked?.id === current.id && checked?.state === 'succeeded')
  )
}

/**
 * 跟踪快照中的任务状态迁移：
 * - 首帧尚无快照（hasSnapshot === false）时保持 previous 不变，避免污染为 null；
 * - 仅在 check.error 为 401/403/404 时跳过刷新，避免维护期错误吞掉完成后的版本刷新。
 */
export function resolveBackendUpdateCompletion(params: {
  hasSnapshot: boolean
  previous: TrackedBackendJob
  current: TrackedBackendJob
  checked?: TrackedBackendJob
  checkError?: unknown
}): {
  shouldInvalidateCheck: boolean
  nextPrevious: TrackedBackendJob
} {
  if (!params.hasSnapshot) {
    return {
      shouldInvalidateCheck: false,
      nextPrevious: params.previous,
    }
  }
  const nextPrevious: TrackedBackendJob = params.current
    ? { id: params.current.id, state: params.current.state }
    : null
  const shouldInvalidateCheck =
    completedBackendUpdate(params.previous, params.current, params.checked) &&
    !isAuthOrNotFoundError(params.checkError)
  return {
    shouldInvalidateCheck,
    nextPrevious,
  }
}
