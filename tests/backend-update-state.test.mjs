import assert from 'node:assert/strict'
import test from 'node:test'
import { AxiosError, AxiosHeaders } from 'axios'
import {
  backendUpdateRetryInterval,
  completedBackendUpdate,
  isAuthOrNotFoundError,
  isMaintenanceOrRestartError,
  resolveBackendUpdateCompletion,
} from '../src/features/update/backend-state.ts'

const responseError = (retryAfter, status = 503, data = null, headers) =>
  new AxiosError('Review', undefined, undefined, undefined, {
    status,
    headers: headers ?? { 'retry-after': retryAfter },
    data,
  })

test('503 检查按 Retry-After 重试，包括超过一分钟、HTTP 日期、大小写头、AxiosHeaders 及 5 分钟上限', () => {
  const now = Date.parse('2026-11-29T00:00:00Z')
  assert.equal(backendUpdateRetryInterval(responseError('60'), now), 60000)
  assert.equal(backendUpdateRetryInterval(responseError('120'), now), 120000)
  assert.equal(
    backendUpdateRetryInterval(
      responseError('Sun, 29 Nov 2026 00:02:00 GMT'),
      now
    ),
    120000
  )
  assert.equal(backendUpdateRetryInterval(responseError('1'), now), 5000)
  // 上限收紧为 5 分钟（300000ms），避免时钟偏差导致长期停摆
  assert.equal(backendUpdateRetryInterval(responseError('3600'), now), 300000)
  assert.equal(
    backendUpdateRetryInterval(
      responseError('Mon, 30 Nov 2026 00:00:00 GMT'),
      now
    ),
    300000
  )
  // 兼容 AxiosHeaders 与大写键
  const axiosHeaders = new AxiosHeaders({ 'Retry-After': '45' })
  assert.equal(
    backendUpdateRetryInterval(
      responseError(undefined, 503, null, axiosHeaders),
      now
    ),
    45000
  )
  assert.equal(
    backendUpdateRetryInterval(
      responseError(undefined, 503, null, { 'Retry-After': '30' }),
      now
    ),
    30000
  )
})

test('缺失或无效退避使用固定间隔，401/403/404 与业务 fail 信封停止自动重试', () => {
  for (const value of [undefined, '', '   ', 'invalid', '0', '-1']) {
    assert.equal(backendUpdateRetryInterval(responseError(value)), 15000)
  }
  assert.equal(backendUpdateRetryInterval(new Error('Network failure')), 15000)
  assert.equal(backendUpdateRetryInterval(responseError('60', 401)), false)
  assert.equal(backendUpdateRetryInterval(responseError('60', 403)), false)
  assert.equal(backendUpdateRetryInterval(responseError('60', 404)), false)
  assert.equal(backendUpdateRetryInterval(null), false)

  // 后端明确返回 { status: 'fail' } 业务信封的 502 / 503 必须停止自动重试
  const fail502 = responseError('15', 502, {
    status: 'fail',
    message: '检查发布失败，请检查服务器更新配置及 GitHub 访问权限',
    data: null,
  })
  const fail503 = responseError('15', 503, {
    status: 'fail',
    message: '配置错误',
    data: null,
  })
  assert.equal(backendUpdateRetryInterval(fail502), false)
  assert.equal(backendUpdateRetryInterval(fail503), false)
})

test('准确区分维护/重启错误、业务 fail 信封错误与 401/403/404 错误', () => {
  const maintenance503Empty = responseError('15', 503, null)
  const maintenance503Laravel = responseError('15', 503, {
    message: 'Service Unavailable',
  })
  const gateway502Html = responseError(undefined, 502, '<html>502 Bad Gateway</html>')
  const gateway504Empty = responseError(undefined, 504, '')
  const networkDisconnected = new AxiosError('Network Error', 'ERR_NETWORK')
  const timeoutError = new AxiosError('timeout exceeded', 'ECONNABORTED')
  const canceledError = new AxiosError('canceled', AxiosError.ERR_CANCELED)

  assert.equal(isMaintenanceOrRestartError(maintenance503Empty), true)
  assert.equal(isMaintenanceOrRestartError(maintenance503Laravel), true)
  assert.equal(isMaintenanceOrRestartError(gateway502Html), true)
  assert.equal(isMaintenanceOrRestartError(gateway504Empty), true)
  assert.equal(isMaintenanceOrRestartError(networkDisconnected), true)
  assert.equal(isMaintenanceOrRestartError(timeoutError), true)
  assert.equal(isMaintenanceOrRestartError(canceledError), false)

  // 业务 fail 信封（502/503）绝不误判为维护模式
  const fail502 = responseError('15', 502, {
    status: 'fail',
    message: '检查发布失败，请检查服务器更新配置及 GitHub 访问权限',
    data: null,
  })
  const fail503 = responseError('15', 503, {
    status: 'fail',
    message: '服务配置不可用',
    data: null,
  })
  assert.equal(isMaintenanceOrRestartError(fail502), false)
  assert.equal(isMaintenanceOrRestartError(fail503), false)

  // 401 / 403 / 404 识别准确且非维护错误
  for (const status of [401, 403, 404]) {
    const err = responseError(undefined, status, { message: 'err' })
    assert.equal(isAuthOrNotFoundError(err), true)
    assert.equal(isMaintenanceOrRestartError(err), false)
  }
  assert.equal(isAuthOrNotFoundError(maintenance503Empty), false)
  assert.equal(isAuthOrNotFoundError(new Error('plain')), false)
})

test('历史成功任务和同一任务的重复轮询不再次触发 GitHub 检查', () => {
  const success = { id: 'old', state: 'succeeded' }
  assert.equal(completedBackendUpdate(undefined, success), false)
  assert.equal(completedBackendUpdate(success, { ...success }), false)
})

test('当前更新成功或另一管理员完成新任务时刷新版本，失败不刷新', () => {
  assert.equal(
    completedBackendUpdate(
      { id: 'new', state: 'running' },
      { id: 'new', state: 'succeeded' }
    ),
    true
  )
  assert.equal(
    completedBackendUpdate(
      { id: 'old', state: 'succeeded' },
      { id: 'new', state: 'succeeded' }
    ),
    true
  )
  assert.equal(
    completedBackendUpdate(
      { id: 'new', state: 'running' },
      { id: 'new', state: 'recovery_required' }
    ),
    false
  )
})

test('恢复后的检查已包含成功任务时，迟到的状态响应不重复检查', () => {
  const running = { id: 'new', state: 'running' }
  const completed = { id: 'new', state: 'succeeded' }
  assert.equal(completedBackendUpdate(running, completed, completed), false)
  assert.equal(completedBackendUpdate(running, completed, running), true)
  assert.equal(
    completedBackendUpdate(running, completed, {
      id: 'old',
      state: 'succeeded',
    }),
    true
  )
})

test('首帧无快照不污染 previousJob，维护期 check 报错时不丢失完成后的版本刷新', () => {
  // 第 1 帧：latestSnapshot === undefined，保持 previous 为 undefined，绝不写入 null
  const firstFrame = resolveBackendUpdateCompletion({
    hasSnapshot: false,
    previous: undefined,
    current: null,
    checked: undefined,
    checkError: null,
  })
  assert.equal(firstFrame.shouldInvalidateCheck, false)
  assert.equal(firstFrame.nextPrevious, undefined)

  // 第 2 帧：首次拿到历史已完成任务，因 previous 仍为 undefined，不误刷 GitHub check
  const oldDone = { id: 'old', state: 'succeeded' }
  const hydratedFrame = resolveBackendUpdateCompletion({
    hasSnapshot: true,
    previous: firstFrame.nextPrevious,
    current: oldDone,
    checked: undefined,
    checkError: null,
  })
  assert.equal(hydratedFrame.shouldInvalidateCheck, false)
  assert.deepEqual(hydratedFrame.nextPrevious, oldDone)

  // 第 3 帧：新任务进入 running
  const running = { id: 'new', state: 'running' }
  const runningFrame = resolveBackendUpdateCompletion({
    hasSnapshot: true,
    previous: hydratedFrame.nextPrevious,
    current: running,
    checked: oldDone,
    checkError: responseError('15', 503, null),
  })
  assert.equal(runningFrame.shouldInvalidateCheck, false)
  assert.deepEqual(runningFrame.nextPrevious, running)

  // 第 4 帧：维护期间 check 仍处于 503 报错状态，但 status 已恢复且任务 succeeded -> 必须立即刷新 check
  const succeeded = { id: 'new', state: 'succeeded' }
  const completedDuringCheckError = resolveBackendUpdateCompletion({
    hasSnapshot: true,
    previous: runningFrame.nextPrevious,
    current: succeeded,
    checked: oldDone,
    checkError: responseError('15', 503, null),
  })
  assert.equal(completedDuringCheckError.shouldInvalidateCheck, true)
  assert.deepEqual(completedDuringCheckError.nextPrevious, succeeded)

  // 仅当 checkError 为 401 / 403 / 404 时才跳过刷新
  for (const status of [401, 403, 404]) {
    const skipped = resolveBackendUpdateCompletion({
      hasSnapshot: true,
      previous: running,
      current: succeeded,
      checked: oldDone,
      checkError: responseError(undefined, status, null),
    })
    assert.equal(skipped.shouldInvalidateCheck, false)
  }
})
