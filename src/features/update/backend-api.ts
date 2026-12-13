import { get, post } from '@/lib/api-client'

export type BackendRelease = {
  version: string
  sha256: string
  commit: string
  admin_commit: string | null
  published_at?: string
  notes: string
}

type UpdateMode = 'release' | 'octane_git'

export type BackendUpdateJob = {
  mode?: UpdateMode
  id: string
  version: string
  state: 'queued' | 'running' | 'succeeded' | 'failed' | 'recovery_required'
  phase: string
  message: string
  created_at: string
  updated_at: string
  events: { time: string; message: string }[]
}

export type BackendUpdateStatus = {
  manage_ws?: boolean
  mode?: UpdateMode
  job: BackendUpdateJob | null
  worker_online: boolean
  ready: boolean
  reasons: string[]
}

export type BackendUpdateCheck = BackendUpdateStatus & {
  enabled: boolean
  channel: string
  current_version: string
  latest: BackendRelease | null
  has_update: boolean
}

export const checkBackendUpdate = () => get<BackendUpdateCheck>('/update/check')
export const getBackendUpdateStatus = () =>
  get<BackendUpdateStatus>('/update/status')
export const queueBackendUpdate = (release: BackendRelease) =>
  post<BackendUpdateStatus>('/update/execute', {
    version: release.version,
    sha256: release.sha256,
  })
