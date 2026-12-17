import type { ExternalNodeSource, ExternalNodeSourcePayload } from './api'

/** 仅当编辑同一来源且来源类型、获取方式均未改变时，才允许后端沿用凭据。 */
export function canReuseSourceSecret(
  current: ExternalNodeSource | null,
  form: ExternalNodeSourcePayload
) {
  return (
    !!current?.secret_configured &&
    current.id === form.id &&
    current.type === form.type &&
    current.subscription_mode === form.subscription_mode &&
    (form.type !== 'subscription' ||
      form.subscription_mode !== 'xboard_account' ||
      (!!form.xboard_base_url?.trim() &&
        !!form.xboard_email?.trim() &&
        current.xboard_base_url?.trim().replace(/\/+$/, '') ===
          form.xboard_base_url.trim().replace(/\/+$/, '') &&
        current.xboard_email?.trim().toLowerCase() ===
          form.xboard_email.trim().toLowerCase()))
  )
}

export function sourceCredentials(form: ExternalNodeSourcePayload) {
  const account =
    form.type === 'subscription' && form.subscription_mode === 'xboard_account'
  return {
    subscription_url:
      form.type === 'subscription' && !account
        ? form.subscription_url?.trim() || undefined
        : undefined,
    manual_uri:
      form.type === 'manual' ? form.manual_uri?.trim() || undefined : undefined,
    xboard_password:
      account && form.xboard_password?.trim()
        ? form.xboard_password
        : undefined,
  }
}

type ProxyTarget = {
  username?: string | null
  host?: string | null
  port?: number | null
}

export function sameProxyTarget(previous: ProxyTarget, next: ProxyTarget) {
  return (
    !!next.username?.trim() &&
    !!next.host?.trim() &&
    !!next.port &&
    next.username.trim() === previous.username?.trim() &&
    next.host.trim() === previous.host?.trim() &&
    next.port === previous.port
  )
}
