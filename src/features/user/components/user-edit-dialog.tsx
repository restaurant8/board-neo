import { useEffect } from 'react'
import { AxiosError } from 'axios'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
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
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { filterPlanCandidatesBySite } from '@/features/plan/plan-site'
import { fetchResellerSites } from '@/features/reseller/api'
import { type User, fetchPlans, updateUser } from '../api'
import {
  userEditSchema,
  type FormValues,
  userFormValues,
  userPatch,
} from '../edit-user'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  current: User | null
}

export function UserEditDialog({ open, onOpenChange, current }: Props) {
  const queryClient = useQueryClient()

  const { data: plans } = useQuery({
    queryKey: ['plans-brief'],
    queryFn: fetchPlans,
    enabled: open,
  })
  const { data: sites } = useQuery({
    queryKey: ['reseller-sites'],
    queryFn: fetchResellerSites,
    enabled: open,
  })

  const form = useForm<FormValues>({
    resolver: zodResolver(userEditSchema(current)) as never,
    defaultValues: {
      email: '',
      password: '',
      plan_id: '',
      expired_at: '',
      transfer_enable_gb: 0,
      u_gb: 0,
      d_gb: 0,
      balance: 0,
      commission_balance: 0,
      commission_type: '0',
      commission_rate: '',
      discount: '',
      speed_limit: '',
      device_limit: '',
      invite_user_email: '',
      remarks: '',
      banned: false,
      is_admin: false,
      is_staff: false,
      traffic_audit_enabled: false,
    },
  })
  const availablePlans = filterPlanCandidatesBySite(
    plans ?? [],
    current?.site_id,
    sites ?? []
  )

  useEffect(() => {
    if (open && current) {
      form.reset(userFormValues(current))
    }
  }, [open, current, form])

  const mutation = useMutation({
    gcTime: 0,
    mutationFn: updateUser,
    onSuccess: () => {
      toast.success('已保存')
      queryClient.invalidateQueries({ queryKey: ['users'] })
      onOpenChange(false)
    },
    onError: (error) => {
      if (
        error instanceof AxiosError &&
        (error.response?.status === 409 ||
          (error.response?.status === 422 &&
            error.message.includes('刷新后重新编辑')))
      ) {
        toast.error('用户资料已变化，请刷新后重新编辑')
        void queryClient.invalidateQueries({ queryKey: ['users'] })
        return
      }
      handleServerError(error)
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className='max-h-[90dvh] overflow-y-auto sm:max-w-2xl'>
        <DialogHeader>
          <DialogTitle>编辑用户</DialogTitle>
          <DialogDescription>
            修改用户的套餐、流量、余额与权限等信息。
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form
            id='user-edit-form'
            onSubmit={form.handleSubmit((v) => {
              if (!current) return
              const patch = userPatch(current, v)
              if (patch) mutation.mutate(patch)
              else onOpenChange(false)
            })}
            className='grid grid-cols-1 gap-4 sm:grid-cols-2'
          >
            <FormField
              control={form.control}
              name='email'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>邮箱</FormLabel>
                  <FormControl>
                    <Input placeholder='如 user@example.com' {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='password'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>密码</FormLabel>
                  <FormControl>
                    <Input
                      type='password'
                      placeholder='留空不修改'
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='plan_id'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>套餐</FormLabel>
                  <Select
                    value={field.value || 'none'}
                    onValueChange={(v) => field.onChange(v === 'none' ? '' : v)}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue placeholder='无套餐' />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value='none'>无套餐</SelectItem>
                      {availablePlans.map((p) => (
                        <SelectItem key={p.id} value={String(p.id)}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='expired_at'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>到期时间</FormLabel>
                  <FormControl>
                    <Input type='datetime-local' step='1' {...field} />
                  </FormControl>
                  <FormDescription>留空为长期有效</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='transfer_enable_gb'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>流量 (GB)</FormLabel>
                  <FormControl>
                    <Input
                      type='number'
                      step='0.01'
                      placeholder='请输入流量'
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='u_gb'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>已用上行 (GB)</FormLabel>
                  <FormControl>
                    <Input
                      type='number'
                      step='0.01'
                      placeholder='已用上行'
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='d_gb'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>已用下行 (GB)</FormLabel>
                  <FormControl>
                    <Input
                      type='number'
                      step='0.01'
                      placeholder='已用下行'
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='balance'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>余额 (元)</FormLabel>
                  <FormControl>
                    <Input
                      type='number'
                      step='0.01'
                      placeholder='如 9.90'
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='commission_balance'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>佣金余额 (元)</FormLabel>
                  <FormControl>
                    <Input
                      type='number'
                      step='0.01'
                      placeholder='如 9.90'
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='commission_type'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>佣金类型</FormLabel>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value='0'>跟随系统设置</SelectItem>
                      <SelectItem value='1'>循环返利</SelectItem>
                      <SelectItem value='2'>首次返利</SelectItem>
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='commission_rate'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>推荐返利比例 (%)</FormLabel>
                  <FormControl>
                    <Input
                      type='number'
                      placeholder='为空则跟随站点设置返利比例'
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='discount'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>专享折扣比例 (%)</FormLabel>
                  <FormControl>
                    <Input
                      type='number'
                      placeholder='为空则不享受专享折扣'
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='speed_limit'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>限速 (Mbps)</FormLabel>
                  <FormControl>
                    <Input
                      type='number'
                      placeholder='留空则不限速'
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='device_limit'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>设备限制</FormLabel>
                  <FormControl>
                    <Input
                      type='number'
                      placeholder='留空则不限制'
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='invite_user_email'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>邀请人邮箱</FormLabel>
                  <FormControl>
                    <Input placeholder='请输入邮箱，留空清除' {...field} />
                  </FormControl>
                  <FormDescription>
                    仅能绑定当前用户同站点内的邀请人。
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='remarks'
              render={({ field }) => (
                <FormItem className='col-span-2'>
                  <FormLabel>备注</FormLabel>
                  <FormControl>
                    <Textarea
                      rows={2}
                      placeholder='仅管理员可见，如 VIP 客户'
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className='col-span-2 flex flex-wrap gap-8'>
              <FormField
                control={form.control}
                name='banned'
                render={({ field }) => (
                  <FormItem className='flex items-center gap-2'>
                    <FormLabel>账户状态（封禁）</FormLabel>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='is_admin'
                render={({ field }) => (
                  <FormItem className='flex items-center gap-2'>
                    <FormLabel>是否管理员</FormLabel>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='is_staff'
                render={({ field }) => (
                  <FormItem className='flex items-center gap-2'>
                    <FormLabel>是否员工</FormLabel>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name='traffic_audit_enabled'
                render={({ field }) => (
                  <FormItem className='flex items-center gap-2'>
                    <FormLabel>记录流量明细</FormLabel>
                    <FormControl>
                      <Switch
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
            </div>
          </form>
        </Form>
        <DialogFooter>
          <Button
            variant='outline'
            onClick={() => onOpenChange(false)}
            disabled={mutation.isPending}
          >
            取消
          </Button>
          <Button
            type='submit'
            form='user-edit-form'
            disabled={mutation.isPending}
          >
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
