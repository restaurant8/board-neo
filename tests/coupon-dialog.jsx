import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AxiosError } from 'axios'
import { adminApi } from '@/lib/api-client'
import { useAuthStore } from '@/stores/auth-store'
import { CouponMutateDialog } from '@/features/coupon/components/coupon-mutate-dialog'

async function waitFor(read, message) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const value = read()
    if (value) return value
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error(message)
}

async function run() {
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  })
  client.setQueryData(['plans'], [])
  client.setQueryData(['reseller-sites'], [])
  useAuthStore.setState(({ auth }) => ({
    auth: { ...auth, accessToken: 'Bearer fixture' },
  }))
  let calls = 0
  let closed = false
  adminApi.defaults.adapter = async (config) => {
    if (config.url !== '/coupon/generate') throw new Error('Unexpected route')
    calls++
    const status = calls === 1 ? 422 : 503
    throw new AxiosError('Rejected', 'ERR_BAD_RESPONSE', config, null, {
      config, status, data: { message: 'Rejected' }, headers: {},
    })
  }
  createRoot(document.getElementById('root')).render(
    <QueryClientProvider client={client}>
      <CouponMutateDialog open onOpenChange={() => { closed = true }} />
    </QueryClientProvider>
  )
  const fields = [
    ['请输入优惠券名称', 'fixture'],
    ['如 9.90', '9.90'],
    ['批量生成优惠码数量，留空则生成单个', '2'],
  ]
  const input = (hint) => document.querySelector('input[placeholder="' + hint + '"]')
  const submit = () => [...document.querySelectorAll('button')].find(
    (button) => button.textContent === '保存' && !button.disabled
  )
  for (const [hint, value] of fields) {
    const field = await waitFor(() => input(hint), 'Missing input ' + hint)
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  const save = await waitFor(submit, 'Form disabled')
  save.click()
  await waitFor(() => calls === 1 && !client.isMutating() && submit(), '422 result')
  if (closed || fields.some(([hint, value]) => input(hint)?.value !== value))
    throw new Error('Form lost after 422')
  submit().click()
  await waitFor(() => document.body.innerText.includes('本批可能已经创建'), '503 reconciliation')
  if (closed || calls !== 2 || submit()) throw new Error('Duplicate submission after 503')
}

run().then(
  () => { document.documentElement.dataset.result = 'passed' },
  (error) => { document.documentElement.dataset.result = String(error) }
)
