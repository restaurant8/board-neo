import { distributionError } from '@/features/order/commission'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  FileCode,
  FileText,
  Globe,
  Mail,
  Plus,
  Save,
  Send,
  Server,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  Users,
  Webhook,
} from 'lucide-react'
import { toast } from 'sonner'
import { handleServerError } from '@/lib/handle-server-error'
import { ConfigDrawer } from '@/components/config-drawer'
import { Header } from '@/components/layout/header'
import { Main } from '@/components/layout/main'
import { ProfileDropdown } from '@/components/profile-dropdown'
import { ThemeSwitch } from '@/components/theme-switch'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { MultiCheck } from '@/components/multi-check'
import { fetchPlans } from '@/features/plan/api'
import { fetchServerGroups } from '@/features/server-group/api'
import { previewWinback } from '@/features/winback/api'
import {
  type ConfigData,
  type WinbackTier,
  fetchConfig,
  saveConfig,
  setTelegramWebhook,
  testSendMail,
} from './api'
import { Input } from '@/components/ui/input'
import {
  FieldRow,
  SelectField,
  SwitchField,
  TextareaField,
  TextField,
} from './components/config-field'
import { SectionNav, type SectionNavItem } from './components/section-nav'
import { SubscribeInfoItems } from './components/subscribe-info-items'
import { SUBSCRIBE_INFO_ITEMS } from './subscribe-info-options'
import { SubscribeTemplateEditor } from './components/subscribe-template-editor'

/** Flatten the grouped config into a single key→value map for editing. */
function flatten(data: ConfigData): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  Object.values(data).forEach((group) => {
    if (group && typeof group === 'object') Object.assign(out, group)
  })
  return out
}

const sectionItems: SectionNavItem[] = [
  { key: 'site', title: '站点设置', icon: <Globe size={18} /> },
  { key: 'safe', title: '安全设置', icon: <ShieldCheck size={18} /> },
  { key: 'subscribe', title: '订阅设置', icon: <FileText size={18} /> },
  {
    key: 'subscribe_template',
    title: '订阅模板',
    icon: <FileCode size={18} />,
  },
  { key: 'invite', title: '邀请&佣金设置', icon: <Users size={18} /> },
  { key: 'server', title: '节点配置', icon: <Server size={18} /> },
  { key: 'email', title: '邮件设置', icon: <Mail size={18} /> },
  { key: 'winback', title: '流失召回', icon: <UserCheck size={18} /> },
  { key: 'telegram', title: 'Telegram设置', icon: <Send size={18} /> },
  { key: 'app', title: 'APP设置', icon: <Smartphone size={18} /> },
]

const sectionMeta: Record<string, { title: string; description: string }> = {
  site: {
    title: '站点设置',
    description: '配置站点基本信息，包括站点名称、描述、货币单位等核心设置。',
  },
  safe: {
    title: '安全设置',
    description:
      '配置系统安全相关选项，包括登录验证、密码策略、API访问等安全设置。',
  },
  subscribe: {
    title: '订阅设置',
    description: '管理用户订阅相关配置，包括订阅链接格式、更新频率、流量统计等设置。',
  },
  subscribe_template: {
    title: '订阅模板',
    description: '配置各个客户端的订阅模板',
  },
  invite: {
    title: '邀请&佣金设置',
    description: '邀请注册、佣金相关设置。',
  },
  server: {
    title: '节点配置',
    description:
      '配置节点通信和同步设置，包括通信密钥、轮询间隔、负载均衡等高级选项。',
  },
  email: {
    title: '邮件设置',
    description:
      '配置系统邮件服务，用于发送验证码、密码重置、通知等邮件，支持多种SMTP服务商。',
  },
  winback: {
    title: '流失召回',
    description:
      '自动给过期流失用户发送带专属优惠券的召回邮件。窗口触发只对「新鲜跨过过期天数边界」的用户生效，存量老用户需单独开启存量清洗按天限量处理。',
  },
  telegram: {
    title: 'Telegram设置',
    description:
      '配置Telegram机器人功能，实现用户通知、账户绑定、指令交互等自动化服务。',
  },
  app: {
    title: 'APP设置',
    description:
      '管理移动应用程序相关配置，包括API接口、版本控制、推送通知等功能设置。',
  },
}

/** Section header matching the original: title (text-lg) + muted description + Separator. */
function SectionHeader({ section }: { section: string }) {
  const meta = sectionMeta[section]
  if (!meta) return null
  return (
    <div>
      <div>
        <h3 className='text-lg font-medium'>{meta.title}</h3>
        <p className='text-muted-foreground text-sm'>{meta.description}</p>
      </div>
      <Separator className='my-4' />
    </div>
  )
}

export function ConfigPage() {
  const queryClient = useQueryClient()
  const { data, isLoading } = useQuery({
    queryKey: ['config'],
    queryFn: fetchConfig,
  })
  // 注册试用：可选套餐列表（对齐原版下拉）
  const { data: plans } = useQuery({
    queryKey: ['plans-brief'],
    queryFn: fetchPlans,
  })
  // 流量统计审计范围：按权限组筛选用
  const { data: serverGroups } = useQuery({
    queryKey: ['server-groups'],
    queryFn: fetchServerGroups,
  })

  const [form, setForm] = useState<Record<string, unknown>>({})
  const [dirty, setDirty] = useState<Set<string>>(new Set())
  const [section, setSection] = useState('site')
  // 数据到达/更新时装载表单：渲染期间派生重置（React 官方模式），避免 effect 里同步 setState
  const [loadedData, setLoadedData] = useState<typeof data>(undefined)

  if (data && data !== loadedData) {
    setLoadedData(data)
    setForm(flatten(data))
    setDirty(new Set())
  }

  const set = (key: string, value: unknown) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    setDirty((prev) => new Set(prev).add(key))
  }

  const commissionError = distributionError(form, dirty)
  const saveMutation = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = {}
      dirty.forEach((k) => (payload[k] = form[k]))
      return saveConfig(payload)
    },
    onSuccess: () => {
      toast.success('配置已保存')
      queryClient.invalidateQueries({ queryKey: ['config'] })
    },
    onError: handleServerError,
  })

  const testMailMutation = useMutation({
    mutationFn: testSendMail,
    onSuccess: () => toast.success('测试邮件已发送，请检查收件箱'),
    onError: handleServerError,
  })

  const webhookMutation = useMutation({
    mutationFn: () => setTelegramWebhook(String(form.telegram_bot_token ?? '')),
    onSuccess: (r) => toast.success(`Webhook 已设置：${r.webhook_url}`),
    onError: handleServerError,
  })

  const winbackPreviewMutation = useMutation({
    mutationFn: previewWinback,
    onSuccess: (r) =>
      toast.success(
        `预演结果：窗口触发 ${r.window_sent} 封，存量清洗 ${r.backlog_sent} 封（按已保存的配置估算，未实际发送）`
      ),
    onError: handleServerError,
  })

  const v = (k: string) => form[k]
  const num = (k: string) =>
    form[k] === '' || form[k] == null ? undefined : Number(form[k])

  return (
    <>
      <Header fixed>
        <div className='ms-auto flex items-center gap-2'>
          <ThemeSwitch />
          <ConfigDrawer />
          <ProfileDropdown />
        </div>
      </Header>

      <Main fixed className='flex flex-col'>
        <div className='flex flex-wrap items-end justify-between gap-2'>
          <div className='space-y-0.5'>
            <h1 className='text-2xl font-bold tracking-tight md:text-3xl'>
              系统设置
            </h1>
            <p className='text-muted-foreground'>
              管理系统核心配置，包括站点、安全、订阅、邀请佣金、节点、邮件和通知等设置
            </p>
          </div>
          <Button
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending || dirty.size === 0 || !!commissionError}
          >
            <Save className='size-4' /> 保存
            {dirty.size > 0 ? `（${dirty.size}）` : ''}
          </Button>
        </div>
        {commissionError && <p role='alert' className='text-destructive'>{commissionError}</p>}
        <Separator className='my-4 lg:my-6' />

        {isLoading ? (
          <div className='text-muted-foreground py-12 text-center'>
            加载中...
          </div>
        ) : (
          <div className='flex flex-1 flex-col space-y-2 overflow-hidden md:space-y-2 lg:flex-row lg:space-y-0 lg:space-x-12'>
            <aside className='top-0 lg:sticky lg:w-1/5'>
              <SectionNav
                items={sectionItems}
                value={section}
                onChange={setSection}
              />
            </aside>
            <div className='flex w-full overflow-y-auto p-1'>
              <div className='w-full space-y-6 lg:max-w-2xl'>
                <SectionHeader section={section} />

                {/* 站点设置 */}
                {section === 'site' && (
                  <div className='space-y-4'>
                    <TextField label='站点名称' placeholder='请输入站点名称' description='用于显示需要站点名称的地方。' value={v('app_name') as string} onChange={(x) => set('app_name', x)} />
                    <TextField label='站点描述' placeholder='请输入站点描述' description='用于显示需要站点描述的地方。' value={v('app_description') as string} onChange={(x) => set('app_description', x)} />
                    <TextField label='站点网址' placeholder='请输入站点URL，末尾不要/' description='当前网站最新网址，将会在邮件等需要用于网址处体现。' value={v('app_url') as string} onChange={(x) => set('app_url', x)} />
                    <SwitchField label='强制HTTPS' description='当站点没有使用HTTPS，CDN或反代开启强制HTTPS时需要开启。' value={!!num('force_https')} onChange={(b) => set('force_https', b ? 1 : 0)} />
                    <TextField label='LOGO' placeholder='请输入LOGO URL，末尾不要/' description='用于显示需要LOGO的地方。' value={v('logo') as string} onChange={(x) => set('logo', x)} />
                    <TextField label='订阅URL' placeholder="用于订阅所使用，多个订阅地址用','隔开.留空则为站点URL。" description='用于订阅所使用，留空则为站点URL。' value={v('subscribe_url') as string} onChange={(x) => set('subscribe_url', x)} />
                    <TextField label='用户条款(TOS)URL' placeholder='请输入用户条款URL，末尾不要/' description='用于跳转到用户条款(TOS)' value={v('tos_url') as string} onChange={(x) => set('tos_url', x)} />
                    <TextField label='货币单位' placeholder='CNY' description='仅用于展示使用，更改后系统中所有的货币单位都将发生变更。' value={v('currency') as string} onChange={(x) => set('currency', x)} />
                    <TextField label='货币符号' placeholder='¥' description='仅用于展示使用，更改后系统中所有的货币单位都将发生变更。' value={v('currency_symbol') as string} onChange={(x) => set('currency_symbol', x)} />
                    <SelectField
                      label='注册试用'
                      placeholder='关闭'
                      description='选择需要试用的订阅，如果没有选项请先前往订阅管理添加。'
                      value={num('try_out_plan_id')}
                      onChange={(x) => set('try_out_plan_id', Number(x) || 0)}
                      options={[
                        { value: '0', label: '关闭' },
                        ...(plans ?? []).map((p) => ({
                          value: String(p.id),
                          label: p.name,
                        })),
                      ]}
                    />
                    <TextField label='注册试用时长' placeholder='0' description='注册试用时长，单位为小时。' type='number' value={v('try_out_hour') as number} onChange={(x) => set('try_out_hour', Number(x) || 0)} />
                    <SwitchField label='停止新用户注册' description='开启后任何人都将无法进行注册。' value={!!num('stop_register')} onChange={(b) => set('stop_register', b ? 1 : 0)} />
                    <SwitchField label='工单等待回复限制' description='开启后，用户在管理员回复前无法在同一工单内连续发送消息。' value={v('ticket_must_wait_reply') as boolean} onChange={(b) => set('ticket_must_wait_reply', b)} />
                  </div>
                )}

                {/* 安全设置 */}
                {section === 'safe' && (
                  <div className='space-y-4'>
                    <TextField label='后台路径' placeholder='admin' description='后台管理路径，修改后将会改变原有的admin路径' value={v('secure_path') as string} onChange={(x) => set('secure_path', x)} />
                    <SwitchField label='邮箱验证' description='开启后将会强制要求用户进行邮箱验证。' value={v('email_verify') as boolean} onChange={(b) => set('email_verify', b)} />
                    <SwitchField label='严格 Host 校验' description='开启后仅允许主站和已登记分站域名；关闭后，宝塔/Nginx 转发到本站的其他域名按主站访问。已登记分站仍保持数据隔离。' value={v('safe_mode_enable') as boolean} onChange={(b) => set('safe_mode_enable', b)} />
                    <SwitchField label='邮箱后缀白名单' description='开启后在名单中的邮箱后缀才允许进行注册。' value={v('email_whitelist_enable') as boolean} onChange={(b) => set('email_whitelist_enable', b)} />
                    {(v('email_whitelist_enable') as boolean) && (
                      <TextareaField
                        label='邮箱后缀'
                        description='输入允许的邮箱后缀，每行一个'
                        placeholder={'gmail.com\noutlook.com\nqq.com'}
                        value={(() => {
                          const s = v('email_whitelist_suffix') as
                            | string[]
                            | string
                            | null
                            | undefined
                          return Array.isArray(s) ? s.join('\n') : (s ?? '')
                        })()}
                        onChange={(x) =>
                          set(
                            'email_whitelist_suffix',
                            x
                              .split(/[\n,]/)
                              .map((t) => t.trim())
                              .filter(Boolean)
                          )
                        }
                      />
                    )}
                    <SwitchField label='禁止使用Gmail多别名' description='开启后Gmail多别名将无法注册。' value={v('email_gmail_limit_enable') as boolean} onChange={(b) => set('email_gmail_limit_enable', b)} />
                    <SwitchField label='启用验证码' description='开启后用户注册时需要通过验证码验证。' value={v('captcha_enable') as boolean} onChange={(b) => set('captcha_enable', b)} />
                    <SelectField
                      label='验证码类型'
                      description='选择要使用的验证码服务类型'
                      value={v('captcha_type') as string}
                      onChange={(x) => set('captcha_type', x)}
                      options={[
                        { value: 'recaptcha', label: 'Google reCAPTCHA v2' },
                        { value: 'recaptcha-v3', label: 'Google reCAPTCHA v3' },
                        { value: 'turnstile', label: 'Cloudflare Turnstile' },
                      ]}
                    />
                    <SwitchField label='IP注册限制' description='开启后将限制同一IP的注册次数。' value={v('register_limit_by_ip_enable') as boolean} onChange={(b) => set('register_limit_by_ip_enable', b)} />
                    <TextField label='注册次数' placeholder='输入最大注册次数' description='同一IP允许的最大注册次数' type='number' value={v('register_limit_count') as number} onChange={(x) => set('register_limit_count', Number(x) || 0)} />
                    <TextField label='限制时长' placeholder='输入限制时长（分钟）' description='注册限制的持续时间（分钟）' type='number' value={v('register_limit_expire') as number} onChange={(x) => set('register_limit_expire', Number(x) || 0)} />
                    <SwitchField label='密码尝试限制' description='开启后将限制密码尝试次数。' value={v('password_limit_enable') as boolean} onChange={(b) => set('password_limit_enable', b)} />
                    <TextField label='尝试次数' placeholder='输入最大尝试次数' description='允许的最大密码尝试次数' type='number' value={v('password_limit_count') as number} onChange={(x) => set('password_limit_count', Number(x) || 0)} />
                    <TextField label='锁定时长' placeholder='输入锁定时长（分钟）' description='账户锁定的持续时间（分钟）' type='number' value={v('password_limit_expire') as number} onChange={(x) => set('password_limit_expire', Number(x) || 0)} />
                  </div>
                )}

                {/* 订阅设置 */}
                {section === 'subscribe' && (
                  <div className='space-y-4'>
                    <TextField label='订阅路径' description='订阅路径，修改后将会改变原有的subscribe路径' value={v('subscribe_path') as string} onChange={(x) => set('subscribe_path', x)} />
                    <TextField
                      label='续费宽限期（天）'
                      description='套餐到期后，开启了“允许续费”的套餐还可以续费多少天。0 表示到期后立即停止续费。'
                      type='number'
                      value={num('renew_grace_days')}
                      onChange={(x) => {
                        const days = Number(x)
                        set(
                          'renew_grace_days',
                          Number.isFinite(days)
                            ? Math.max(0, Math.min(365, Math.floor(days)))
                            : 0
                        )
                      }}
                    />
                    <SwitchField label='固定老用户续费价' description='同套餐、同周期续费沿用最近一次已完成购买的套餐费用，不随当前售价涨跌，也不叠加优惠码或用户折扣。余额抵扣不影响固定套餐费用；到期超过续费宽限期后不再保价。' value={v('renewal_price_lock_enable') as boolean} onChange={(b) => set('renewal_price_lock_enable', b)} />
                    <SelectField
                      label='固定续费价适用范围'
                      description='默认仅主站生效。分销价差订单保持分销站现有计价与结算规则。'
                      value={(v('renewal_price_lock_scope') as string) || 'main'}
                      onChange={(x) => set('renewal_price_lock_scope', x)}
                      options={[
                        { value: 'main', label: '仅主站' },
                        { value: 'main_and_brand', label: '主站和品牌站' },
                      ]}
                    />
                    <SelectField
                      label='月流量重置方式'
                      description='全局流量重置方式，默认每月1号。可以在订阅管理为订阅单独设置。'
                      value={num('reset_traffic_method')}
                      onChange={(x) => set('reset_traffic_method', Number(x))}
                      options={[
                        { value: '0', label: '每月1号' },
                        { value: '1', label: '按月重置' },
                        { value: '2', label: '不重置' },
                        { value: '3', label: '每年1月1号' },
                        { value: '4', label: '按年重置' },
                      ]}
                    />
                    <SwitchField label='允许用户更改订阅' description='开启后用户将会可以对订阅计划进行变更。' value={v('plan_change_enable') as boolean} onChange={(b) => set('plan_change_enable', b)} />
                    <SwitchField label='开启折抵方案' description='开启后用户更换订阅将会由系统对原有订阅进行折抵，方案参考文档。' value={v('surplus_enable') as boolean} onChange={(b) => set('surplus_enable', b)} />
                    <SwitchField label='在订阅中展示订阅信息' description='开启后将会在用户订阅节点时输出订阅信息。此处只对主站用户生效；分站在「分站管理 → 编辑」里单独设置，未单独设置的分站跟随这里的开关和展示项，但不会展示主站官网。' value={v('show_info_to_server_enable') as boolean} onChange={(b) => set('show_info_to_server_enable', b)} />
                    {(v('show_info_to_server_enable') as boolean) && (
                      <>
                        <FieldRow
                          label='展示的订阅信息'
                          description='勾选需要下发的信息行，并用箭头调整先后顺序（列表自上而下即订阅中的顺序）；未勾选的行不会出现在订阅中。'
                        >
                          <SubscribeInfoItems
                            options={SUBSCRIBE_INFO_ITEMS}
                            selected={(v('show_info_to_server_items') as string[]) ?? []}
                            onChange={(next) => set('show_info_to_server_items', next)}
                          />
                        </FieldRow>
                        <TextField
                          label='官网'
                          placeholder='例如：example.com'
                          description='勾选「官网」后展示的内容，可填写网址或任意文案；留空则不展示该行。'
                          value={(v('show_info_to_server_website') as string) ?? ''}
                          onChange={(x) => set('show_info_to_server_website', x)}
                        />
                      </>
                    )}
                    <SwitchField label='在订阅中提示被过滤的线路数' description='开启后按协议订阅时，若有线路被过滤，将插入一条「过滤掉N条线路」的提示节点。' value={v('show_filtered_count_to_server_enable') as boolean} onChange={(b) => set('show_filtered_count_to_server_enable', b)} />
                    <SwitchField label='在订阅中线路名称中显示协议名称' description='开启后订阅线路会附带协议名称（例如: [Hy2]香港）' value={v('show_protocol_to_server_enable') as boolean} onChange={(b) => set('show_protocol_to_server_enable', b)} />
                    <SwitchField label='在订阅节点名称中显示倍率' description='开启后固定倍率节点显示如 [1.5x]；动态倍率节点显示如 [动态1-2x]，表示倍率按时段在此范围内变化。修改倍率规则后需更新订阅。' value={v('show_rate_to_server_enable') as boolean} onChange={(b) => set('show_rate_to_server_enable', b)} />
                    <SwitchField label='默认到期提醒' description='开启后默认向用户发送订阅到期提醒。' value={v('default_remind_expire') as boolean} onChange={(b) => set('default_remind_expire', b)} />
                    <SwitchField label='默认流量提醒' description='开启后默认向用户发送订阅流量不足提醒。' value={v('default_remind_traffic') as boolean} onChange={(b) => set('default_remind_traffic', b)} />
                    <SelectField
                      label='当订阅新购时触发事件'
                      description='新购订阅完成时将触发该任务。'
                      value={num('new_order_event_id')}
                      onChange={(x) => set('new_order_event_id', Number(x))}
                      options={[
                        { value: '0', label: '不执行任何动作' },
                        { value: '1', label: '重置用户流量' },
                      ]}
                    />
                    <SelectField
                      label='当订阅续费时触发事件'
                      description='续费订阅完成时将触发该任务。'
                      value={num('renew_order_event_id')}
                      onChange={(x) => set('renew_order_event_id', Number(x))}
                      options={[
                        { value: '0', label: '不执行任何动作' },
                        { value: '1', label: '重置用户流量' },
                      ]}
                    />
                    <SelectField
                      label='当订阅变更时触发事件'
                      description='变更订阅完成时将触发该任务。'
                      value={num('change_order_event_id')}
                      onChange={(x) => set('change_order_event_id', Number(x))}
                      options={[
                        { value: '0', label: '不执行任何动作' },
                        { value: '1', label: '重置用户流量' },
                      ]}
                    />
                  </div>
                )}

                {/* 订阅模板：客户端页签 + Monaco 代码编辑器（对齐原版） */}
                {section === 'subscribe_template' && (
                  <SubscribeTemplateEditor
                    get={(k) => (v(k) as string) ?? ''}
                    set={(k, x) => set(k, x)}
                  />
                )}

                {/* 邀请&佣金设置 */}
                {section === 'invite' && (
                  <div className='space-y-4'>
                    <SwitchField label='开启强制邀请' description='开启后只有被邀请的用户才可以进行注册。' value={v('invite_force') as boolean} onChange={(b) => set('invite_force', b)} />
                    <TextField label='邀请佣金百分比' placeholder='请输入佣金百分比' description='默认全局的佣金分配比例，你可以在用户管理单独配置单个比例。' type='number' value={v('invite_commission') as number} onChange={(x) => set('invite_commission', Number(x) || 0)} />
                    <TextField label='用户可创建邀请码上限' placeholder='请输入创建上限' description='用户可创建邀请码上限' type='number' value={v('invite_gen_limit') as number} onChange={(x) => set('invite_gen_limit', Number(x) || 0)} />
                    <SwitchField label='邀请码永不失效' description='开启后邀请码被使用后将不会失效，否则使用过后即失效。' value={v('invite_never_expire') as boolean} onChange={(b) => set('invite_never_expire', b)} />
                    <SwitchField label='佣金仅首次发放' description='开启后被邀请人首次支付时才会产生佣金，可以在用户管理对用户进行单独配置。' value={v('commission_first_time_enable') as boolean} onChange={(b) => set('commission_first_time_enable', b)} />
                    <SwitchField label='佣金自动确认' description='开启后佣金将会在订单完成3日后自动进行确认。' value={v('commission_auto_check_enable') as boolean} onChange={(b) => set('commission_auto_check_enable', b)} />
                    <TextField label='提现单申请门槛(元)' placeholder='请输入提现门槛' description='小于门槛金额的提现单将不会被提交。' type='number' value={v('commission_withdraw_limit') as number} onChange={(x) => set('commission_withdraw_limit', x === '' ? null : Number(x))} />
                    <SwitchField label='关闭提现' description='关闭后将禁止用户申请提现，且邀请佣金将会直接进入用户余额。' value={v('withdraw_close_enable') as boolean} onChange={(b) => set('withdraw_close_enable', b)} />
                    <SwitchField label='三级分销' description='按三级比例分佣，每级最多保留两位小数，合计不能超过 100%。' value={v('commission_distribution_enable') as boolean} onChange={(b) => set('commission_distribution_enable', b)} />
                    <TextField label='一级邀请人比例' placeholder='请输入比例，如：50' description='一级邀请人比例' type='number' value={v('commission_distribution_l1') as number} onChange={(x) => set('commission_distribution_l1', x === '' ? null : Number(x))} />
                    <TextField label='二级邀请人比例' placeholder='请输入比例，如：50' description='二级邀请人比例' type='number' value={v('commission_distribution_l2') as number} onChange={(x) => set('commission_distribution_l2', x === '' ? null : Number(x))} />
                    <TextField label='三级邀请人比例' placeholder='请输入比例，如：50' description='三级邀请人比例' type='number' value={v('commission_distribution_l3') as number} onChange={(x) => set('commission_distribution_l3', x === '' ? null : Number(x))} />
                  </div>
                )}

                {/* 节点配置 */}
                {section === 'server' && (
                  <div className='space-y-4'>
                    <TextField label='通讯密钥' placeholder='请输入通讯密钥' description='Xboard与节点通讯的密钥，以便数据不会被他人获取。' value={v('server_token') as string} onChange={(x) => set('server_token', x)} />
                    <TextField label='节点拉取动作轮询间隔' placeholder='请输入拉取间隔' description='节点从面板获取数据的间隔频率。' type='number' value={v('server_pull_interval') as number} onChange={(x) => set('server_pull_interval', Number(x) || 0)} />
                    <TextField label='节点推送动作轮询间隔' placeholder='请输入推送间隔' description='节点推送数据到面板的间隔频率。' type='number' value={v('server_push_interval') as number} onChange={(x) => set('server_push_interval', Number(x) || 0)} />
                    <SelectField
                      label='流量统计模式'
                      description='控制节点额外上报的流量聚合维度；暂未升级的旧节点会继续按原方式工作。'
                      placeholder='请选择统计模式'
                      value={(v('traffic_stats_mode') as string) || 'off'}
                      onChange={(x) => set('traffic_stats_mode', x)}
                      options={[
                        { value: 'off', label: '关闭' },
                        { value: 'privacy', label: '隐私统计模式' },
                        { value: 'diagnostic', label: '授权诊断模式' },
                      ]}
                    />
                    {(v('traffic_stats_mode') as string) === 'diagnostic' && (
                      <>
                        <SelectField
                          label='审计用户范围'
                          description='自定义条件时仅记录命中任一条件的用户明细，可显著减少数据库写入量；全部用户则记录所有人。'
                          placeholder='请选择范围'
                          value={(v('traffic_stats_audit_scope') as string) || 'all'}
                          onChange={(x) => set('traffic_stats_audit_scope', x)}
                          options={[
                            { value: 'all', label: '全部用户' },
                            { value: 'custom', label: '自定义条件' },
                          ]}
                        />
                        {(v('traffic_stats_audit_scope') as string) === 'custom' && (
                          <>
                            <TextareaField
                              label='指定用户'
                              description='每行一个邮箱或用户ID，也可用逗号分隔；留空则不按此条件筛选。'
                              placeholder={'user@example.com\n1024'}
                              rows={4}
                              value={(v('traffic_stats_audit_users') as string) ?? ''}
                              onChange={(x) => set('traffic_stats_audit_users', x)}
                            />
                            <FieldRow
                              label='按订阅套餐'
                              description='勾选后该套餐下的用户全部记录；留空则不按此条件筛选。'
                            >
                              <MultiCheck
                                options={(plans ?? []).map((p) => ({
                                  value: String(p.id),
                                  label: p.name,
                                }))}
                                selected={((v('traffic_stats_audit_plan_ids') as number[]) ?? []).map(String)}
                                onChange={(next) => set('traffic_stats_audit_plan_ids', next.map(Number))}
                                empty='暂无套餐，请先前往订阅管理添加'
                              />
                            </FieldRow>
                            <FieldRow
                              label='按权限组'
                              description='勾选后该权限组内的用户全部记录；留空则不按此条件筛选。'
                            >
                              <MultiCheck
                                options={(serverGroups ?? []).map((g) => ({
                                  value: String(g.id),
                                  label: g.name,
                                }))}
                                selected={((v('traffic_stats_audit_group_ids') as number[]) ?? []).map(String)}
                                onChange={(next) => set('traffic_stats_audit_group_ids', next.map(Number))}
                                empty='暂无权限组，请先前往权限组管理添加'
                              />
                            </FieldRow>
                            <p className='text-muted-foreground text-sm'>
                              以上条件取并集；此外在用户管理中单独开启"记录流量明细"的用户也会被记录。
                            </p>
                          </>
                        )}
                      </>
                    )}
                    <TextField label='流量统计周期' placeholder='请输入周期分钟数' description='用户审计明细的时间粒度（分钟），同时下发给节点作为统计周期；节点统计与用户汇总固定按自然日聚合。' type='number' value={v('traffic_stats_interval') as number} onChange={(x) => set('traffic_stats_interval', Number(x) || 0)} />
                    <TextField label='用户审计保留天数' placeholder='请输入保留天数' description='用户流量审计明细的保留天数，超期数据每天凌晨自动清理；0 为不自动清理。' type='number' value={v('traffic_stats_audit_retention_days') as number} onChange={(x) => set('traffic_stats_audit_retention_days', x === '' ? null : Number(x))} />
                    <TextField label='节点统计保留天数' placeholder='请输入保留天数' description='节点流量统计明细的保留天数，超期数据每天凌晨自动清理；0 为不自动清理。' type='number' value={v('traffic_stats_server_retention_days') as number} onChange={(x) => set('traffic_stats_server_retention_days', x === '' ? null : Number(x))} />
                    <SelectField
                      label='设备限制模式'
                      description='宽松模式下，同一IP地址使用多个节点只统计为一个设备。'
                      placeholder='请选择设备限制模式'
                      value={num('device_limit_mode') ?? 0}
                      onChange={(x) => set('device_limit_mode', Number(x))}
                      options={[
                        { value: '0', label: '宽松模式' },
                        { value: '1', label: '严格模式' },
                      ]}
                    />
                    <SwitchField label='启用 WebSocket 通信' description='开启后节点将通过 WebSocket 与面板进行实时通信，延迟更低、推送更及时。' value={v('server_ws_enable') as boolean} onChange={(b) => set('server_ws_enable', b)} />
                    <TextField label='WebSocket 地址' placeholder='留空则使用站点网址' description='节点连接面板的 WebSocket 地址，留空则自动使用站点网址。' value={v('server_ws_url') as string} onChange={(x) => set('server_ws_url', x)} />
                  </div>
                )}

                {/* 邮件设置 */}
                {section === 'email' && (
                  <div className='space-y-4'>
                    <TextField label='SMTP主机' placeholder='smtp.gmail.com' description='SMTP服务器地址，例如：smtp.gmail.com' value={v('email_host') as string} onChange={(x) => set('email_host', x)} />
                    <TextField label='SMTP端口' placeholder='465' description='SMTP服务器端口，常用端口：25, 465, 587' value={v('email_port') as string} onChange={(x) => set('email_port', x)} />
                    <TextField label='SMTP用户名' placeholder='请输入' description='SMTP认证用户名' value={v('email_username') as string} onChange={(x) => set('email_username', x)} />
                    <TextField label='SMTP密码' placeholder='请输入' description='SMTP认证密码或应用专用密码' type='password' value={v('email_password') as string} onChange={(x) => set('email_password', x)} />
                    <SelectField
                      label='加密方式'
                      description='邮件加密方式'
                      value={(v('email_encryption') as string) || 'none'}
                      onChange={(x) => set('email_encryption', x === 'none' ? '' : x)}
                      options={[
                        { value: 'none', label: '无' },
                        { value: 'ssl', label: 'SSL/TLS' },
                        { value: 'tls', label: 'STARTTLS' },
                      ]}
                    />
                    <TextField label='发件人地址' placeholder='请输入' description='发件人邮箱地址' value={v('email_from_address') as string} onChange={(x) => set('email_from_address', x)} />
                    <SwitchField label='邮件提醒' description='开启后用户订阅即将到期或流量不足时会收到邮件通知。' value={v('remind_mail_enable') as boolean} onChange={(b) => set('remind_mail_enable', b)} />
                    <TextField label='群发邮件每秒发送上限' placeholder='0' description='后台「用户管理 → 发送邮件」群发时，每秒最多发送的邮件封数（全局共享）。0 为不限速。SMTP 有频率限制时建议设置，避免触发限流或被判为垃圾邮件。' type='number' value={v('email_mass_send_limit_per_second') as number} onChange={(x) => set('email_mass_send_limit_per_second', x === '' ? 0 : Number(x))} />
                    <div className='space-y-2'>
                      <Button
                        variant='outline'
                        onClick={() => testMailMutation.mutate()}
                        disabled={testMailMutation.isPending}
                      >
                        <Send className='size-4' /> 发送测试邮件
                      </Button>
                      <p className='text-muted-foreground text-sm'>
                        发送测试邮件以验证配置（请先保存邮件配置）。
                      </p>
                    </div>
                  </div>
                )}

                {/* 流失召回 */}
                {section === 'winback' && (
                  <div className='space-y-4'>
                    <SwitchField
                      label='启用流失召回'
                      description='开启后每天自动给刚跨过下方层级天数边界的过期用户发送带专属优惠券的召回邮件。历史存量用户不会命中，需单独开启存量清洗。'
                      value={v('winback_enable') as boolean}
                      onChange={(b) => set('winback_enable', b)}
                    />
                    <FieldRow
                      label='召回层级'
                      description='用户过期满 N 天时发送对应折扣的一次性专属券。层级只发一次；同一用户续费后再次流失会重新计算。'
                    >
                      <div className='space-y-2'>
                        {((v('winback_tiers') as WinbackTier[]) ?? []).map(
                          (tier, i, tiers) => (
                            <div
                              key={i}
                              className='flex flex-wrap items-center gap-2'
                            >
                              <span className='text-muted-foreground text-sm'>
                                过期满
                              </span>
                              <Input
                                type='number'
                                className='h-9 w-20'
                                value={tier.days}
                                onChange={(e) => {
                                  const next = tiers.map((t, j) =>
                                    j === i
                                      ? { ...t, days: Number(e.target.value) || 0 }
                                      : t
                                  )
                                  set('winback_tiers', next)
                                }}
                              />
                              <span className='text-muted-foreground text-sm'>
                                天，发
                              </span>
                              <Input
                                type='number'
                                className='h-9 w-20'
                                value={tier.discount}
                                onChange={(e) => {
                                  const next = tiers.map((t, j) =>
                                    j === i
                                      ? {
                                          ...t,
                                          discount: Number(e.target.value) || 0,
                                        }
                                      : t
                                  )
                                  set('winback_tiers', next)
                                }}
                              />
                              <span className='text-muted-foreground text-sm'>
                                % 折扣券，
                              </span>
                              <Input
                                type='number'
                                className='h-9 w-20'
                                value={tier.valid_hours}
                                onChange={(e) => {
                                  const next = tiers.map((t, j) =>
                                    j === i
                                      ? {
                                          ...t,
                                          valid_hours:
                                            Number(e.target.value) || 0,
                                        }
                                      : t
                                  )
                                  set('winback_tiers', next)
                                }}
                              />
                              <span className='text-muted-foreground text-sm'>
                                小时内有效
                              </span>
                              <Button
                                variant='ghost'
                                size='icon'
                                className='text-muted-foreground'
                                onClick={() =>
                                  set(
                                    'winback_tiers',
                                    tiers.filter((_, j) => j !== i)
                                  )
                                }
                              >
                                <Trash2 className='size-4' />
                              </Button>
                            </div>
                          )
                        )}
                        <Button
                          variant='outline'
                          size='sm'
                          onClick={() => {
                            const tiers =
                              (v('winback_tiers') as WinbackTier[]) ?? []
                            const lastDays = tiers.length
                              ? tiers[tiers.length - 1].days
                              : 0
                            set('winback_tiers', [
                              ...tiers,
                              {
                                days: lastDays + 30 || 7,
                                discount: 15,
                                valid_hours: 72,
                              },
                            ])
                          }}
                        >
                          <Plus className='size-4' /> 添加层级
                        </Button>
                      </div>
                    </FieldRow>
                    <TextField
                      label='每日发送上限（窗口触发）'
                      placeholder='200'
                      description='每天窗口触发最多发送的召回邮件数，保护发信域名信誉。'
                      type='number'
                      value={v('winback_daily_limit') as number}
                      onChange={(x) => set('winback_daily_limit', Number(x) || 0)}
                    />
                    <SwitchField
                      label='仅召回曾付费用户'
                      description='只给有过有效订单的用户发送召回邮件。纯注册未付费用户召回价值低且易被举报垃圾邮件，建议保持开启。'
                      value={v('winback_paid_only') as boolean}
                      onChange={(b) => set('winback_paid_only', b)}
                    />
                    <SwitchField
                      label='存量清洗'
                      description='开启后每天限量处理「功能上线前就已过期超过最深层级天数」的历史用户，按过期时间从新到旧发送最深层级的券，发完自动停止。'
                      value={v('winback_backlog_enable') as boolean}
                      onChange={(b) => set('winback_backlog_enable', b)}
                    />
                    {(v('winback_backlog_enable') as boolean) && (
                      <TextField
                        label='存量清洗每日额度'
                        placeholder='100'
                        description='每天从存量池处理的用户数。请勿设置过大，突发大量营销邮件会被邮件服务商判为垃圾并连累到期提醒等系统邮件。'
                        type='number'
                        value={v('winback_backlog_daily_limit') as number}
                        onChange={(x) =>
                          set('winback_backlog_daily_limit', Number(x) || 0)
                        }
                      />
                    )}
                    <div className='space-y-2'>
                      <Button
                        variant='outline'
                        onClick={() => winbackPreviewMutation.mutate()}
                        disabled={winbackPreviewMutation.isPending}
                      >
                        <UserCheck className='size-4' /> 预演影响范围
                      </Button>
                      <p className='text-muted-foreground text-sm'>
                        按已保存的配置 dry-run 估算本轮将发送多少封邮件（不实际发送，请先保存配置）。
                      </p>
                    </div>
                  </div>
                )}

                {/* Telegram设置 */}
                {section === 'telegram' && (
                  <div className='space-y-4'>
                    <SwitchField label='启用Telegram绑定引导' description='开启后将在用户端显示Telegram绑定引导，帮助用户绑定Telegram账户以接收通知。' value={v('telegram_bot_enable') as boolean} onChange={(b) => set('telegram_bot_enable', b)} />
                    <TextField label='机器人令牌' placeholder='0000000000:xxxxxxxxx_xxxxxxxxxxxxxxx' description='请输入从Botfather获取的令牌。' value={v('telegram_bot_token') as string} onChange={(x) => set('telegram_bot_token', x)} />
                    <TextField label='Webhook Base URL' description='这里只填写基础地址，系统会自动拼接 Telegram 的完整 Webhook 回调路径。留空时默认使用站点网址。' placeholder='https://example.com' value={v('telegram_webhook_url') as string} onChange={(x) => set('telegram_webhook_url', x)} />
                    <TextField label='群组链接' placeholder='https://t.me/xxxxxx' description='填写后将在用户端显示或在需要的地方使用。' value={v('telegram_discuss_link') as string} onChange={(x) => set('telegram_discuss_link', x)} />
                    <div className='space-y-2'>
                      <Button
                        variant='outline'
                        onClick={() => webhookMutation.mutate()}
                        disabled={webhookMutation.isPending}
                      >
                        <Webhook className='size-4' /> 一键设置
                      </Button>
                      <p className='text-muted-foreground text-sm'>
                        设置机器人的webhook，不设置将无法收到Telegram通知。
                      </p>
                    </div>
                  </div>
                )}

                {/* APP设置 */}
                {section === 'app' && (
                  <div className='space-y-4'>
                    <TextField label='Windows版本' placeholder='请输入' description='Windows客户端当前版本号' value={v('windows_version') as string} onChange={(x) => set('windows_version', x)} />
                    <TextField label='Windows下载地址' placeholder='请输入' description='Windows客户端下载链接' value={v('windows_download_url') as string} onChange={(x) => set('windows_download_url', x)} />
                    <TextField label='macOS版本' placeholder='请输入' description='macOS客户端当前版本号' value={v('macos_version') as string} onChange={(x) => set('macos_version', x)} />
                    <TextField label='macOS下载地址' placeholder='请输入' description='macOS客户端下载链接' value={v('macos_download_url') as string} onChange={(x) => set('macos_download_url', x)} />
                    <TextField label='Android版本' placeholder='请输入' description='Android客户端当前版本号' value={v('android_version') as string} onChange={(x) => set('android_version', x)} />
                    <TextField label='Android下载地址' placeholder='请输入' description='Android客户端下载链接' value={v('android_download_url') as string} onChange={(x) => set('android_download_url', x)} />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </Main>
    </>
  )
}
