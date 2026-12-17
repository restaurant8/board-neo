import { z } from 'zod'
import type { User, UserUpdatePayload } from './api'
import { bytesToGiB, giBToBytes } from './format.ts'

// 秒级时间戳 ↔ datetime-local 字符串（本地时区）
function tsToInput(ts: number | null | undefined): string {
  if (ts == null) return ''
  const d = new Date(ts * 1000)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
function inputToTs(value: string): number | null {
  if (!value) return null
  const ms = new Date(value).getTime()
  if (Number.isNaN(ms)) return null
  return Math.floor(ms / 1000)
}

const nonemptyNumber = z
  .union([z.number(), z.string().trim().min(1, '请输入数值')])
  .pipe(z.coerce.number())
const money = nonemptyNumber.pipe(
  z.number().multipleOf(0.01, '金额最多保留两位小数')
)

export const formSchema = z.object({
  email: z.string().email('邮箱格式不正确'),
  password: z
    .string()
    .optional()
    .refine((v) => !v || v.length >= 8, '密码长度最小8位'),
  plan_id: z.string().optional(), // '' = 无套餐
  expired_at: z.string().optional(), // datetime-local，空 = 长期有效
  transfer_enable_gb: nonemptyNumber.pipe(z.number().min(0, '流量不能为负')),
  u_gb: nonemptyNumber.pipe(z.number().min(0)),
  d_gb: nonemptyNumber.pipe(z.number().min(0)),
  balance: money,
  commission_balance: money,
  commission_type: z.string(), // '0' | '1' | '2'
  commission_rate: z.string().optional(),
  discount: z.string().optional(),
  speed_limit: z.string().optional(),
  device_limit: z.string().optional(),
  invite_user_email: z.string().optional(),
  remarks: z.string().optional(),
  banned: z.boolean(),
  is_admin: z.boolean(),
  is_staff: z.boolean(),
  traffic_audit_enabled: z.boolean(),
})
export type FormValues = z.infer<typeof formSchema>

// Historical negative balances can be displayed or corrected without blocking other edits.
export function userEditSchema(current: User | null) {
  return formSchema.superRefine((data, ctx) => {
    for (const key of ['balance', 'commission_balance'] as const) {
      if (data[key] < 0 && data[key] !== current?.[key])
        ctx.addIssue({ code: 'custom', path: [key], message: '金额不能为负' })
    }
  })
}

const numOrNull = (v?: string) => {
  if (v === undefined || v.trim() === '') return null
  const n = Number(v)
  return Number.isNaN(n) ? null : n
}

export function userFormValues(current: User): FormValues {
  return {
    email: current.email,
    password: '',
    plan_id: current.plan_id ? String(current.plan_id) : '',
    expired_at: tsToInput(current.expired_at),
    transfer_enable_gb: bytesToGiB(current.transfer_enable),
    u_gb: bytesToGiB(current.u),
    d_gb: bytesToGiB(current.d),
    balance: current.balance,
    commission_balance: current.commission_balance,
    commission_type: String(current.commission_type ?? 0),
    commission_rate:
      current.commission_rate != null ? String(current.commission_rate) : '',
    discount: current.discount != null ? String(current.discount) : '',
    speed_limit: current.speed_limit != null ? String(current.speed_limit) : '',
    device_limit:
      current.device_limit != null ? String(current.device_limit) : '',
    invite_user_email: current.invite_user?.email ?? '',
    remarks: current.remarks ?? '',
    banned: !!current.banned,
    is_admin: !!current.is_admin,
    is_staff: !!current.is_staff,
    traffic_audit_enabled: !!current.traffic_audit_enabled,
  }
}

function serialize(values: FormValues) {
  return {
    email: values.email,
    password: values.password || undefined,
    plan_id: values.plan_id ? Number(values.plan_id) : null,
    expired_at: inputToTs(values.expired_at ?? ''),
    transfer_enable: giBToBytes(values.transfer_enable_gb),
    u: giBToBytes(values.u_gb),
    d: giBToBytes(values.d_gb),
    balance: values.balance,
    commission_balance: values.commission_balance,
    commission_type: Number(values.commission_type),
    commission_rate: numOrNull(values.commission_rate),
    discount: numOrNull(values.discount),
    speed_limit: numOrNull(values.speed_limit),
    device_limit: numOrNull(values.device_limit),
    invite_user_email: values.invite_user_email?.trim() || '',
    remarks: values.remarks || null,
    banned: values.banned,
    is_admin: values.is_admin,
    is_staff: values.is_staff,
    traffic_audit_enabled: values.traffic_audit_enabled,
  }
}

/** 以初始显示值判断修改意图，使用原始字节与时间戳做并发校验。 */
export function userPatch(
  user: User,
  values: FormValues
): UserUpdatePayload | null {
  const initial = serialize(userFormValues(user))
  const next = serialize(values)
  const patch: UserUpdatePayload = { id: user.id }
  const original: NonNullable<UserUpdatePayload['original']> = {}
  for (const key of Object.keys(next) as (keyof typeof next)[]) {
    if (initial[key] === next[key]) continue
    Object.assign(patch, { [key]: next[key] })
    if (key === 'password') continue
    const before =
      key === 'invite_user_email'
        ? (user.invite_user?.email ?? null)
        : typeof next[key] === 'boolean'
          ? Boolean(user[key])
          : user[key]
    Object.assign(original, { [key]: before })
  }
  if (Object.keys(original).length) patch.original = original
  return Object.keys(patch).length === 1 ? null : patch
}
