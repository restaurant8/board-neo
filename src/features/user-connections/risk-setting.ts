import { AxiosError } from 'axios'
import type { QueryClient } from '@tanstack/react-query'
import type { OnlineConnectionsResult } from './api'

const connectionQueries = { queryKey: ['user-online-connections'] }

export type RiskSettingSyncStatus = 'synced' | 'failed' | 'unauthorized'

/**
 * 严格解析可选布尔开关：
 * - boolean 直接返回；
 * - 0 / 1 与字符串 '0' / '1' / 'true' / 'false'（忽略首尾空白与大小写）精确映射；
 * - null 回退 false；
 * - undefined 或未识别值回退 fallback（旧接口兼容传入 true）。
 */
export function parseOptionalBool(value: unknown, fallback: boolean): boolean {
  if (value === undefined) return fallback
  if (value === null) return false
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') {
    if (value === 1) return true
    if (value === 0) return false
    return fallback
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (normalized === '1' || normalized === 'true') return true
    if (normalized === '0' || normalized === 'false') return false
    return fallback
  }
  return fallback
}

/** 记录生成时的统计口径随数据保存，旧接口则从同一响应的 summary 补齐。 */
export function withRiskRegionMode(
  data: OnlineConnectionsResult
): OnlineConnectionsResult {
  const safeData =
    data && typeof data === 'object' ? data : ({} as OnlineConnectionsResult)
  const summary =
    safeData.summary && typeof safeData.summary === 'object'
      ? safeData.summary
      : ({} as OnlineConnectionsResult['summary'])
  // 尚无省级开关的旧接口按城市统计；显式 null / 0 / '0' / 'false' 视为关闭。
  const sameProvinceRisk = parseOptionalBool(summary.risk_same_province, true)
  const list = Array.isArray(safeData.list) ? safeData.list : []
  return {
    ...safeData,
    summary: {
      ...summary,
      risk_same_province: sameProvinceRisk,
    },
    list: list.map((row) => ({
      ...row,
      risk_same_province: parseOptionalBool(
        row?.risk_same_province,
        sameProvinceRisk
      ),
    })),
  }
}

/** 保存已确认的开关值，并等待列表刷新；区分成功、刷新失败与 401 登录失效。 */
export async function syncSameProvinceRiskSettingWithStatus(
  queryClient: QueryClient,
  enabled: boolean
): Promise<RiskSettingSyncStatus> {
  // 配置已经保存；即使连接接口刷新失败，配置页也必须重新读取服务端值。
  void queryClient.invalidateQueries({ queryKey: ['config'] })
  // 保存期间开始的旧请求不能在后续返回时覆盖已确认值。
  await queryClient.cancelQueries(connectionQueries)
  for (const query of queryClient.getQueryCache().findAll(connectionQueries)) {
    const cached = queryClient.getQueryData<OnlineConnectionsResult>(
      query.queryKey
    )
    if (!cached) continue
    const snapshot = withRiskRegionMode(cached)
    queryClient.setQueryData<OnlineConnectionsResult>(
      query.queryKey,
      {
        ...snapshot,
        summary: { ...snapshot.summary, risk_same_province: enabled },
      },
      // 配置更新不代表旧的连接与风控数据刚刚刷新。
      { updatedAt: query.state.dataUpdatedAt }
    )
  }

  try {
    await queryClient.invalidateQueries(connectionQueries, {
      throwOnError: true,
    })
    return 'synced'
  } catch (error) {
    if (error instanceof AxiosError && error.response?.status === 401) {
      return 'unauthorized'
    }
    return 'failed'
  }
}

/** 保存已确认的开关值，并等待列表刷新；刷新失败不撤回已成功保存的配置。 */
export async function syncSameProvinceRiskSetting(
  queryClient: QueryClient,
  enabled: boolean
): Promise<boolean> {
  return (
    (await syncSameProvinceRiskSettingWithStatus(queryClient, enabled)) ===
    'synced'
  )
}
