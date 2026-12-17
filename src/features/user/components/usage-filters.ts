import type { ClearUsageParams } from '../api'

export type UsageRange = 'today' | '7d' | '15d' | '30d' | 'all' | 'custom'

type TimeRange = {
  start_time?: number
  end_time?: number
}

/** 以本地日历日为单位，避免跨夏令时按每 24 小时回退的误差。 */
export function usageTimeRange(
  mode: UsageRange,
  start: string,
  end: string,
  now = new Date()
): TimeRange | { error: string } {
  if (mode === 'all') return {}
  if (mode !== 'custom') {
    const days = { today: 1, '7d': 7, '15d': 15, '30d': 30 }
    const from = new Date(now)
    from.setDate(from.getDate() - days[mode] + 1)
    return { start_time: from.setHours(0, 0, 0, 0) / 1000 }
  }

  if (!start && !end) return { error: '请至少选择开始或结束日期' }
  const range: TimeRange = {}
  if (start) range.start_time = new Date(start + 'T00:00:00').getTime() / 1000
  if (end) range.end_time = new Date(end + 'T23:59:59').getTime() / 1000
  if (
    Object.values(range).some(
      (value) =>
        !Number.isFinite(value) ||
        value < 1_000_000_000 ||
        value > 9_999_999_999
    )
  )
    return { error: '日期超出支持范围，请重新选择' }
  if (range.start_time && range.end_time && range.start_time > range.end_time) {
    return { error: '开始日期不能晚于结束日期' }
  }
  return range
}

type UserRef = { id: number; email?: string }

/** 锁定用户、预填用户和输入的纯数字 ID 均按账号精确查找，避免匹配邮箱中的数字。 */
export function usageUserFilter(
  keyword: string,
  lockedUser?: UserRef,
  prefillUser?: UserRef
): Pick<ClearUsageParams, 'user_id' | 'keyword'> | null {
  if (lockedUser) return { user_id: lockedUser.id }
  if (!keyword) return {}
  if (prefillUser && keyword === prefillUser.email) {
    return { user_id: prefillUser.id }
  }
  const digits = /^#?(\d+)$/.exec(keyword)
  if (digits) {
    const id = Number(digits[1])
    // 不能把无效 ID 退回关键词查询，后端的数字关键词还会匹配邮箱。
    return Number.isSafeInteger(id) && id > 0 ? { user_id: id } : null
  }
  return { keyword }
}

function hasUsageTargetOrTime(scope: ClearUsageParams) {
  return Boolean(
    scope.user_id ||
    scope.keyword?.trim() ||
    scope.ip?.trim() ||
    scope.start_time ||
    scope.end_time
  )
}

/** 地区开关是默认展示偏好，单独切换不能授权局部清理。 */
export function hasUsageScope(scope: ClearUsageParams) {
  return !!scope.type || hasUsageTargetOrTime(scope)
}

/** 仅按记录类型清理时保留类型和地区条件，但同样需要输入确认。 */
export function usageClearPhrase(scope: ClearUsageParams) {
  if (hasUsageTargetOrTime(scope)) return ''
  return scope.type ? '确认清理' : '清空全部'
}

/** 精确清理走单独的接口，旧后端返回 404 时不能重试模糊删除。 */
export function clearUsageEndpoint(scope: ClearUsageParams) {
  if (scope.ip_exact === 1) {
    if (!scope.ip?.trim()) throw new Error('精确清理需要完整 IP')
    return '/user/clearUsageRecordsExact'
  }
  return '/user/clearUsageRecords'
}
