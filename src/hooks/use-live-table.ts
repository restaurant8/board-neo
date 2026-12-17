import { useState } from 'react'
import {
  type OnChangeFn,
  type PaginationState,
  type RowData,
  functionalUpdate,
  type TableOptions,
  useReactTable,
} from '@tanstack/react-table'

/**
 * TanStack Table v8 原地更新表实例，React Compiler 无法安全地缓存其方法结果。
 * 入口和四个读取组件均使用 "use no memo"，避免列筛选、分页、排序保留旧值。
 * 待上游提供兼容接口后移除此适配层。
 */
export function useLiveTable<T extends RowData>(options: TableOptions<T>) {
  'use no memo'
  // eslint-disable-next-line react-hooks/incompatible-library -- v8 的可变接口仅在此处调用。
  return useReactTable(options)
}

/** 先切换到新筛选条件的首页，避免发出“新筛选 + 旧页码”的请求。 */
export function useFilteredPagination(filters: unknown[], pageSize = 20) {
  const key = JSON.stringify(filters)
  const [state, setState] = useState({
    key,
    pagination: { pageIndex: 0, pageSize },
  })
  let pagination = state.pagination
  if (state.key !== key) {
    pagination = { ...pagination, pageIndex: 0 }
    setState({ key, pagination })
  }
  const onChange: OnChangeFn<PaginationState> = (update) => {
    setState((previous) =>
      previous.key === key
        ? { key, pagination: functionalUpdate(update, previous.pagination) }
        : previous
    )
  }
  return [pagination, onChange] as const
}
