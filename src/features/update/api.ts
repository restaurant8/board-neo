/** 仅同源独立站点接受更新请求。密钥不进入地址、React Query 或持久存储。 */
export type CheckUpdateResult = {
  current_version: string
  latest_version: string
  has_update: boolean
  published_at?: string
  message?: string
}

export type ExecuteUpdateResult = {
  success: boolean
  version: string
}

async function call<T>(token: string, version?: string): Promise<T> {
  const action = version ? 'apply' : 'check'
  const res = await fetch('/update.php?action=' + action, {
    method: version ? 'POST' : 'GET',
    headers: { 'X-Update-Token': token, 'Content-Type': 'application/json' },
    body: version ? JSON.stringify({ version }) : undefined,
    cache: 'no-store',
    redirect: 'error',
    mode: 'same-origin',
  })
  let json: Record<string, unknown>
  try {
    json = await res.json()
  } catch {
    throw new Error('更新接口返回异常，请确认已部署新版 update.php。')
  }
  if (!res.ok || json?.error)
    throw new Error(String(json?.error ?? '更新请求失败'))
  return json as T
}

export async function checkUpdate(token: string) {
  const result = await call<CheckUpdateResult>(token)
  if (!/^[0-9a-f]{40}$/.test(result?.latest_version))
    throw new Error('更新版本无效，请检查 update.php 版本。')
  return result
}

export async function executeUpdate(token: string, version: string) {
  if (!/^[0-9a-f]{40}$/.test(version)) throw new Error('请先检查更新')
  const result = await call<ExecuteUpdateResult>(token, version)
  if (result?.success !== true || result.version !== version)
    throw new Error('更新结果未确认，请重新检查版本。')
  return result
}
