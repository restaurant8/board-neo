import { useState } from 'react'
import { toast } from 'sonner'
import { endAdminSession } from '@/stores/auth-store'
import { post } from '@/lib/api-client'
import { ConfirmDialog } from '@/components/confirm-dialog'

interface SignOutDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function SignOutDialog({ open, onOpenChange }: SignOutDialogProps) {
  const [pending, setPending] = useState(false)
  const handleSignOut = async () => {
    if (pending) return
    setPending(true)
    const { cleared, revoked } = await endAdminSession(() =>
      post<boolean>('/auth/logout', {}, { timeout: 5000 })
    )
    if (cleared && !revoked) {
      toast.warning(
        '已退出本机，未能确认服务器会话已撤销。请检查网络或联系管理员。'
      )
    }
    setPending(false)
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      isLoading={pending}
      title='Sign out'
      desc='Are you sure you want to sign out? You will need to sign in again to access your account.'
      confirmText='Sign out'
      destructive
      handleConfirm={handleSignOut}
      className='sm:max-w-sm'
    />
  )
}
