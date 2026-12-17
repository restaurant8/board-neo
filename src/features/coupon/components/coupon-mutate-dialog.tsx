import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { handleServerError } from '@/lib/handle-server-error'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { MultiCheck } from '@/components/multi-check'
import {
  PLAN_PERIODS,
  PLAN_PERIOD_NAMES,
  type PlanPeriod,
  fetchPlans,
} from '@/features/plan/api'
import {
  type PromotionScope,
  filterPromotionPlansByScope,
  promotionScopeFrom,
  promotionScopePayload,
} from '@/features/plan/plan-site'
import { fetchResellerSites } from '@/features/reseller/api'
import { PromotionScopeSelect } from '@/features/reseller/components/promotion-scope-select'
import {
  type Coupon,
  COUPON_TYPE_AMOUNT,
  COUPON_TYPE_PERCENT,
  generateCoupon,
} from '../api'
import {
  couponPlanPatch,
  couponCsv,
  downloadCouponCsv,
  uncertainCouponBatch,
} from '../submission'

/** CouponResource 输出的旧周期键 → 新键（保存与下单比较用新键）。 */
const LEGACY_TO_PERIOD: Record<string, PlanPeriod> = {
  month_price: 'monthly',
  quarter_price: 'quarterly',
  half_year_price: 'half_yearly',
  year_price: 'yearly',
  two_year_price: 'two_yearly',
  three_year_price: 'three_yearly',
  onetime_price: 'onetime',
  reset_price: 'reset_traffic',
}
function normalizePeriod(p: string): string {
  return LEGACY_TO_PERIOD[p] ?? p
}

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  current?: Coupon | null
}

/** datetime-local 字符串 <-> unix 秒 */
function toLocalInput(ts?: number) {
  if (!ts) return ''
  const d = new Date(ts * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`
}
function fromLocalInput(v: string) {
  return v ? Math.floor(new Date(v).getTime() / 1000) : 0
}

export function CouponMutateDialog({ open, onOpenChange, current }: Props) {
  const isEdit = !!current
  const queryClient = useQueryClient()

  const [name, setName] = useState('')
  const [type, setType] = useState<number>(COUPON_TYPE_AMOUNT)
  const [value, setValue] = useState('') // 金额(元) 或 比例(%)
  const [code, setCode] = useState('')
  const [startedAt, setStartedAt] = useState('')
  const [endedAt, setEndedAt] = useState('')
  const [limitUse, setLimitUse] = useState('')
  const [limitUseWithUser, setLimitUseWithUser] = useState('')
  const [generateCount, setGenerateCount] = useState('')
  const [limitPlanIds, setLimitPlanIds] = useState<string[]>([])
  const [limitPeriod, setLimitPeriod] = useState<string[]>([])
  const [scope, setScope] = useState<PromotionScope>('main')

  const [confirmClear, setConfirmClear] = useState(false)
  const [batch, setBatch] = useState<string | null>(null)
  const plansQuery = useQuery({
    queryKey: ['plans'],
    queryFn: fetchPlans,
    enabled: open,
  })
  const sitesQuery = useQuery({
    queryKey: ['reseller-sites'],
    queryFn: fetchResellerSites,
    enabled: open,
  })
  const plans = plansQuery.data
  const sites = sitesQuery.data
  const ready =
    plansQuery.isSuccess &&
    sitesQuery.isSuccess &&
    !plansQuery.isFetching &&
    !sitesQuery.isFetching
  const failed = plansQuery.isError || sitesQuery.isError
  const planCandidates = filterPromotionPlansByScope(plans ?? [], scope)
  const siteNames = new Map((sites ?? []).map((site) => [site.id, site.name]))
  const planOptions = planCandidates.map((plan) => ({
    value: String(plan.id),
    label: `${plan.name}（${plan.site_id ? (siteNames.get(plan.site_id) ?? `站点 #${plan.site_id}`) : '主站'}）`,
  }))

  const siteId = promotionScopePayload(scope).site_id
  const siteMissing = ready && siteId != null && !siteNames.has(siteId)
  const limits = couponPlanPatch(
    current?.limit_plan_ids,
    limitPlanIds,
    planCandidates,
    ready && !siteMissing,
    confirmClear
  )
  if (ready)
    for (const value of limits.unavailable)
      planOptions.push({ value, label: '范围外或已下架的套餐 #' + value })
  const count = !isEdit && generateCount ? Number(generateCount) : undefined
  const invalidCount =
    count != null && (!Number.isInteger(count) || count < 1 || count > 500)

  // 打开时装载：渲染期间派生重置（React 官方模式），避免 effect 里同步 setState
  const [loaded, setLoaded] = useState<{
    open: boolean
    current?: Coupon | null
  } | null>(null)

  if (loaded?.open !== open || loaded?.current !== current) {
    setLoaded({ open, current })
    setBatch(null)
    setConfirmClear(false)
    if (open) {
      setName(current?.name ?? '')
      setType(current?.type ?? COUPON_TYPE_AMOUNT)
      // 金额型展示为元
      setValue(
        current
          ? current.type === COUPON_TYPE_AMOUNT
            ? String(current.value / 100)
            : String(current.value)
          : ''
      )
      setCode(current?.code ?? '')
      setStartedAt(toLocalInput(current?.started_at))
      setEndedAt(toLocalInput(current?.ended_at))
      setLimitUse(current?.limit_use != null ? String(current.limit_use) : '')
      setLimitUseWithUser(
        current?.limit_use_with_user != null
          ? String(current.limit_use_with_user)
          : ''
      )
      setGenerateCount('')
      setScope(
        promotionScopeFrom(current?.site_id, current?.is_global ?? false)
      )
      setLimitPlanIds((current?.limit_plan_ids ?? []).map((x) => String(x)))
      setLimitPeriod((current?.limit_period ?? []).map(normalizePeriod))
    }
  }

  const mutation = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async () => {
      if (!limits.payload || invalidCount || batch != null)
        throw new Error('请先确认优惠券设置')
      const numValue =
        type === COUPON_TYPE_AMOUNT
          ? Math.round(Number(value) * 100) // 元 → 分
          : Math.round(Number(value)) // 百分比整数
      const result = await generateCoupon({
        id: current?.id,
        ...promotionScopePayload(scope),
        name,
        type,
        value: numValue,
        started_at: fromLocalInput(startedAt),
        ended_at: fromLocalInput(endedAt),
        limit_use: limitUse ? Number(limitUse) : null,
        limit_use_with_user: limitUseWithUser ? Number(limitUseWithUser) : null,
        ...limits.payload,
        limit_period: limitPeriod.length ? limitPeriod : null,
        code: !isEdit && !count && code ? code : undefined,
        generate_count: count,
      })
      if (count) return couponCsv(result, count) ?? ''
      if (result !== true) throw new Error('未收到保存确认')
      return null
    },
    onSuccess: (csv) => {
      queryClient.invalidateQueries({ queryKey: ['coupons'] })
      if (csv !== null) {
        setBatch(csv)
        if (csv) {
          try {
            downloadCouponCsv(csv)
          } catch {
            toast.error('下载未完成，请重新下载本批券码')
          }
        }
        return
      }
      toast.success(isEdit ? '已更新' : '已创建')
      onOpenChange(false)
    },
    onError: (error) => {
      if (count && uncertainCouponBatch(error)) {
        setBatch('')
        queryClient.invalidateQueries({ queryKey: ['coupons'] })
      }
      handleServerError(error)
    },
  })

  if (batch != null)
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {batch ? '批量优惠券已创建' : '未收到完整券码'}
            </DialogTitle>
            <DialogDescription>
              {batch
                ? '已请求下载 CSV。关闭前可再次下载同一批券码。'
                : '本批可能已经创建，请先核对优惠券列表，避免重复生成。'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant='outline' onClick={() => onOpenChange(false)}>
              关闭
            </Button>
            {batch && (
              <Button onClick={() => downloadCouponCsv(batch)}>
                重新下载本批券码
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!mutation.isPending) onOpenChange(next)
      }}
    >
      <DialogContent className='sm:max-w-xl'>
        <DialogHeader>
          <DialogTitle>{isEdit ? '编辑优惠券' : '添加优惠券'}</DialogTitle>
          <DialogDescription>
            金额型单位为「元」，比例型为百分比。
          </DialogDescription>
        </DialogHeader>
        <div className='grid max-h-[65dvh] gap-4 overflow-y-auto pr-2'>
          <div className='grid gap-2'>
            <Label>优惠券名称</Label>
            <Input
              placeholder='请输入优惠券名称'
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className='grid gap-2'>
            <Label>作用范围</Label>
            <PromotionScopeSelect
              value={scope}
              sites={sites ?? []}
              onChange={(next) => {
                setScope(next)
                setConfirmClear(false)
              }}
              disabled={!ready}
            />
            {failed && (
              <div role='alert' className='text-sm text-destructive'>
                套餐或站点加载失败，暂不能保存。
                <Button
                  variant='link'
                  onClick={() => {
                    void plansQuery.refetch()
                    void sitesQuery.refetch()
                  }}
                >
                  重试
                </Button>
              </div>
            )}
            {siteMissing && (
              <p role='alert'>所属站点不可用，请重新选择作用范围。</p>
            )}
            <p className='text-xs text-muted-foreground'>
              全站通用可用于任意站点；主站或指定站点只能绑定同归属套餐。
            </p>
          </div>
          <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
            <div className='grid gap-2'>
              <Label>类型</Label>
              <Select
                value={String(type)}
                onValueChange={(v) => setType(Number(v))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={String(COUPON_TYPE_AMOUNT)}>
                    金额
                  </SelectItem>
                  <SelectItem value={String(COUPON_TYPE_PERCENT)}>
                    比例
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className='grid gap-2'>
              <Label>
                {type === COUPON_TYPE_AMOUNT ? '金额（元）' : '比例（%）'}
              </Label>
              <Input
                type='number'
                step={type === COUPON_TYPE_AMOUNT ? '0.01' : '1'}
                placeholder={type === COUPON_TYPE_AMOUNT ? '如 9.90' : '如 80'}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
          </div>
          <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
            <div className='grid gap-2'>
              <Label>开始时间</Label>
              <Input
                type='datetime-local'
                value={startedAt}
                onChange={(e) => setStartedAt(e.target.value)}
              />
            </div>
            <div className='grid gap-2'>
              <Label>结束时间</Label>
              <Input
                type='datetime-local'
                value={endedAt}
                onChange={(e) => setEndedAt(e.target.value)}
              />
            </div>
          </div>
          <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
            <div className='grid gap-2'>
              <Label>最大使用次数</Label>
              <Input
                type='number'
                placeholder='限制最大使用次数，留空则不限制'
                value={limitUse}
                onChange={(e) => setLimitUse(e.target.value)}
              />
            </div>
            <div className='grid gap-2'>
              <Label>每个用户可使用次数</Label>
              <Input
                type='number'
                placeholder='限制每个用户可使用次数，留空则不限制'
                value={limitUseWithUser}
                onChange={(e) => setLimitUseWithUser(e.target.value)}
              />
            </div>
          </div>
          <div className='grid gap-2'>
            <Label>指定订阅</Label>
            <MultiCheck
              options={ready ? planOptions : []}
              selected={limitPlanIds}
              onChange={(ids) => {
                setConfirmClear(false)
                setLimitPlanIds(ids)
              }}
              empty={
                failed
                  ? '套餐不可用'
                  : !ready
                    ? '加载套餐中...'
                    : '该范围暂无套餐'
              }
            />
            {ready && limits.unavailable.length > 0 && (
              <p role='alert'>原套餐不可用，请修改范围或手动取消对应勾选。</p>
            )}
            {limits.needsConfirmation && (
              <Label>
                <input
                  type='checkbox'
                  checked={confirmClear}
                  onChange={(e) => setConfirmClear(e.target.checked)}
                />
                确认解除全部套餐限制
              </Label>
            )}
            <p className='text-xs text-muted-foreground'>
              选择可以使用优惠券的订阅计划，留空表示不限制计划。
            </p>
          </div>
          <div className='grid gap-2'>
            <Label>指定周期</Label>
            <MultiCheck
              options={PLAN_PERIODS.map((p) => ({
                value: p,
                label: PLAN_PERIOD_NAMES[p],
              }))}
              selected={limitPeriod}
              onChange={setLimitPeriod}
            />
            <p className='text-xs text-muted-foreground'>
              选择可以使用优惠券的订阅周期，留空表示不限制使用周期。
            </p>
          </div>
          {!isEdit && (
            <div className='grid grid-cols-1 gap-4 sm:grid-cols-2'>
              <div className='grid gap-2'>
                <Label>自定义优惠码</Label>
                <Input
                  placeholder='自定义优惠码，留空则自动生成'
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  disabled={!!generateCount}
                />
              </div>
              <div className='grid gap-2'>
                <Label>批量生成数量</Label>
                <Input
                  type='number'
                  placeholder='批量生成优惠码数量，留空则生成单个'
                  min={1}
                  max={500}
                  value={generateCount}
                  onChange={(e) => setGenerateCount(e.target.value)}
                />
                {invalidCount && <p role='alert'>数量必须为 1 到 500 的整数</p>}
              </div>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button
            variant='outline'
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            取消
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            disabled={
              mutation.isPending ||
              !limits.payload ||
              invalidCount ||
              !name ||
              !value
            }
          >
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
