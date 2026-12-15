import { createFileRoute } from '@tanstack/react-router'
import { UserConnectionsPage } from '@/features/user-connections'
import { connectionSearch } from '@/features/user-connections/search'

export const Route = createFileRoute('/_authenticated/user/connections')({
  component: UserConnectionsPage,
  validateSearch: connectionSearch,
})
