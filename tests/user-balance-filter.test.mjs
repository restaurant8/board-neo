import assert from 'node:assert/strict'
import test from 'node:test'
import { balanceFilterCents } from '../src/features/user/format.ts'

test('余额按元输入，转换为精确的整数分', () => {
  for (const [input, cents] of [
    ['0', '0'], [' 14.01 ', '1401'], ['0.29', '29'], ['1.2', '120'],
    ['599.00', '59900'], ['-0.01', '-1'], ['000.50', '50'],
  ]) {
    assert.equal(balanceFilterCents(input), cents)
  }
})

test('余额为空、非法或精度不足时不允许提交', () => {
  for (const input of ['', ' ', '1e2', 'abc', '1.001', '10.', '1,000', '999999999999999.99']) {
    assert.equal(balanceFilterCents(input), null)
  }
})
