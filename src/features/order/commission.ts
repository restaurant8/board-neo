import type { Order } from './api'

export function canReviewCommission(order: Order) {
  return (
    order.status === 3 &&
    !!order.invite_user_id &&
    (order.commission_balance ?? 0) > 0 &&
    !(order.actual_commission_balance ?? 0) &&
    (order.commission_status === 0 || order.commission_status === 3)
  )
}

export function distributionError(
  form: Record<string, unknown>,
  dirty: Set<string>
): string | null {
  const keys = [
    'commission_distribution_l1',
    'commission_distribution_l2',
    'commission_distribution_l3',
  ]
  if (
    ![...keys, 'commission_distribution_enable'].some((key) => dirty.has(key))
  )
    return null

  let sum = 0
  for (const key of keys) {
    const raw = String(form[key] ?? 0).trim() || '0'
    if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(raw) || Number(raw) > 100)
      return '三级分销比例必须在 0 到 100 之间，最多保留两位小数'
    sum += Math.round(Number(raw) * 100)
  }
  return sum <= 10000 ? null : '三级分销比例合计不能超过 100%'
}
