/** A known rejection leaves the form editable. Timeouts and partial results need reconciliation. */
export function uncertainCouponBatch(error: unknown) {
  const status = (error as { response?: { status?: number } } | null)?.response
    ?.status
  return !status || status < 400 || status >= 500 || status === 408
}

/** 省略限制即沿用旧值，只有明确解除限制才发送 null。 */
export function couponPlanPatch(
  original: number[] | null | undefined,
  selected: string[],
  candidates: { id: number }[],
  ready: boolean,
  confirmClear: boolean
) {
  const allowed = new Set(candidates.map((plan) => String(plan.id)))
  const unavailable = selected.filter((id) => !allowed.has(id))
  const needsConfirmation = !!original?.length && selected.length === 0
  const changed =
    (original?.length ?? 0) !== selected.length ||
    selected.some((id) => !original?.map(String).includes(id))
  return {
    unavailable,
    needsConfirmation,
    payload:
      !ready || unavailable.length || (needsConfirmation && !confirmClear)
        ? null
        : changed
          ? { limit_plan_ids: selected.length ? selected.map(Number) : null }
          : {},
  }
}

/** 保留 CSV 的引号和内嵌换行。仅接受本批完整数据，避免误下载返回的错误页。 */
export function couponCsv(data: unknown, count: number): string | null {
  if (typeof data !== 'string' || count < 1) return null
  const csv = data.replace(/^\uFEFF/, '')
  if (
    !/^名称,类型,金额或比例,开始时间,结束时间,可用次数,可用于订阅,券码,生成时间\r?\n/.test(
      csv
    )
  )
    return null
  let quoted = false
  let rows = 0
  let columns = 1
  for (const char of csv) {
    if (char === '"') quoted = !quoted
    else if (!quoted && char === ',') columns++
    else if (!quoted && char === '\n') {
      if (columns !== 9) return null
      rows++
      columns = 1
    }
  }
  return !quoted && csv.endsWith('\n') && rows === count + 1
    ? '\uFEFF' + csv
    : null
}

export function downloadCouponCsv(csv: string) {
  const url = URL.createObjectURL(
    new Blob([csv], { type: 'text/csv;charset=utf-8' })
  )
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'coupons.csv'
  document.body.appendChild(anchor)
  try {
    anchor.click()
  } finally {
    anchor.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  }
}
