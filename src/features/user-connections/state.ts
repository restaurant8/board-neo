import type { QueryClient } from '@tanstack/react-query'
import type {
  OnlineConnectionRow,
  OnlineConnectionsResult,
  OnlineUserIpItem,
  RiskLevel,
  WhitelistEntry,
} from './api'

/** 仅更新服务端已确认的入口配置，保留上一份风控快照、统计数字及采集时间。 */
export async function syncIpWhitelist(
  client: QueryClient,
  entries: WhitelistEntry[]
) {
  const scope = { queryKey: ['user-online-connections'] }
  await client.cancelQueries(scope)
  // 其他筛选范围的旧分数也已失效，返回时避免短暂展示过期告警。
  client.removeQueries({ ...scope, type: 'inactive' })
  for (const query of client.getQueryCache().findAll(scope)) {
    client.setQueryData<OnlineConnectionsResult>(
      query.queryKey,
      (prev) =>
        prev && {
          ...prev,
          summary: { ...prev.summary, ip_whitelist: entries },
        },
      { updatedAt: query.state.dataUpdatedAt }
    )
  }
  await client.invalidateQueries(scope, { throwOnError: true })
}

export function isSharedIp(
  item: Pick<OnlineUserIpItem, 'shared_users' | 'whitelisted'>
) {
  return !item.whitelisted && item.shared_users > 1
}

export function riskDevices(
  row: Pick<OnlineConnectionRow, 'risk_devices' | 'online_devices'>
) {
  return row.risk_devices ?? row.online_devices
}

export function riskLabel(level: RiskLevel) {
  return { critical: '高危', warning: '预警', low: '关注', normal: '正常' }[
    level
  ]
}

/**
 * 计算限速弹窗的会话标识：仅在弹窗打开且目标用户 ID 变化时切换会话，
 * 同一用户的轮询刷新保持相同会话标识，不覆盖正在编辑的输入值。
 */
export function resolveSpeedDialogSessionKey(
  open: boolean,
  row: { user_id: number } | null
): string | null {
  return open && row ? String(row.user_id) : null
}

/**
 * 计算限速弹窗打开时的默认输入值。
 */
export function resolveInitialSpeedInput(
  row: { speed_limit: number | null } | null
): string {
  return row?.speed_limit != null && row.speed_limit > 0
    ? String(row.speed_limit)
    : '10'
}

/**
 * 调和取证抽屉的实时行与保留快照：
 * - 当前分页存在该用户时，更新为最新实时行并标记在线可见；
 * - 用户离线或移出当前分页时，保留最后快照不关闭抽屉，并标记实时列表中已不可见。
 */
export function reconcileDetailSnapshot<T extends { user_id: number }>(
  snapshot: T | null,
  rows: readonly T[],
  hasLoadedData: boolean
): {
  activeRow: T | null
  nextSnapshot: T | null
  isRealtimePresent: boolean
} {
  if (!snapshot) {
    return {
      activeRow: null,
      nextSnapshot: null,
      isRealtimePresent: true,
    }
  }

  const liveRow = rows.find((r) => r.user_id === snapshot.user_id) ?? null
  if (liveRow) {
    return {
      activeRow: liveRow,
      nextSnapshot: liveRow,
      isRealtimePresent: true,
    }
  }

  return {
    activeRow: snapshot,
    nextSnapshot: snapshot,
    isRealtimePresent: !hasLoadedData,
  }
}
