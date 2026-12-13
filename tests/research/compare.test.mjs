import assert from 'node:assert/strict'
import test from 'node:test'
import { compare } from '../../packages/core/dist/research/index.js'
import weekly from '../fixtures/weekly.json' with { type: 'json' }

const excerpt = ({ locator, quote }) => ({ locator, quote })
const request = { text: weekly.request, previous: excerpt(weekly.previous), current: excerpt(weekly.current) }
function compareQuotes(previous, current, text = '比较两期') {
  return compare({ text, previous: { locator: 'a', quote: previous }, current: { locator: 'b', quote: current } })
}

test('W02 editions produce the same cited difference in Chinese and English', () => {
  const report = compare(request)
  assert.equal(report.summary, 'A1 交期延长 1 周，报价不变。')
  assert.deepEqual(report.changes, [
    { field: '交期', previous: '6 周', current: '7 周' },
    { field: '报价', previous: '50 元', current: '50 元' },
  ])
  assert.deepEqual(report.citations, ['previous', 'current'].map(period => ({ period, ...request[period] })))
  assert.deepEqual(report.gaps, [])
  const chinese = compareQuotes('A1：交期 6 周，报价 50 元。', 'A1 交期为7周，单价：￥50.00。')
  assert.deepEqual(chinese.changes, report.changes)
  assert.equal(chinese.summary, report.summary)
})

test('only requested measurements are reported, with decimal amounts and exact units', () => {
  const a = 'A1: lead time 6 days, price USD 50.10.'
  const b = 'A1: lead time 5 days, price 50.25 USD.'
  for (const request of ['只看价格', 'Compare prices only', '只看报价，忽略交期']) {
    const result = compareQuotes(a, b, request)
    assert.equal(result.summary, 'A1 报价上涨 0.15 美元。')
    assert.deepEqual(result.gaps, [])
  }
  assert.equal(compareQuotes(a, b, 'lead time only').summary, 'A1 交期缩短 1 天。')
  assert.equal(compareQuotes(b, a, '报价').summary, 'A1 报价下降 0.15 美元。')
})

test('disagreement retains evidence but suppresses only the disputed field', () => {
  const current = { ...request.current, quote: request.current.quote + ' ' + weekly.conflict.quote }
  const report = compare({ ...request, current })
  assert.equal(report.summary, 'A1 报价不变。')
  assert.deepEqual(report.gaps, ['交期存在相互矛盾的数值。'])
  assert.equal(report.citations[1].quote, current.quote)
  assert.deepEqual(Object.keys(report).sort(), ['changes', 'citations', 'gaps', 'summary'])
  const repeated = compareQuotes('A1: 交期6周', 'A1: 交期7周，交期7周', '交期')
  assert.equal(repeated.summary, 'A1 交期延长 1 周。')
})

test('same evidence cannot prove two periods but distinct editions may be unchanged', () => {
  const one = compare({ ...request, current: request.previous })
  assert.deepEqual(one.changes, [])
  assert.equal(one.citations.length, 1)
  assert.ok(one.gaps.length)
  const two = compareQuotes('交期6周', '交期6周', '交期')
  assert.equal(two.citations.length, 2)
  assert.equal(two.summary, '交期不变。')
})

test('no fabricated results on missing inputs, mismatched products, units or unsupported requests', () => {
  for (const report of [
    compare({ text: request.text }),
    compare({ ...request, previous: undefined }),
    compare({ ...request, current: undefined }),
    compare({ ...request, text: '仅比较库存' }),
    compare({ ...request, text: '比较 B2 交期' }),
    compareQuotes('A1: 交期6周', 'B2: 交期7周'),
    compareQuotes('A1: 交期6周', 'A1: 交期7周，B2: 交期7周'),
    compareQuotes('A1: 交期6周', '交期7周'),
    compareQuotes('交期6周', '交期7天'),
    compareQuotes('交期6周', '交期7-8周'),
    compareQuotes('交期6周', '交期不少于7周'),
    compareQuotes('报价50元', '报价60美元'),
    compareQuotes('报价50元', '报价60'),
    compareQuotes('报价50元', '报价60元/千克'),
  ]) {
    assert.deepEqual(report.changes, [])
    assert.ok(report.gaps.length)
  }
})

test('grouped currencies never silently truncate at a numeric comma', () => {
  for (const price of ['$1,500.99', '¥1，500', '$1, 500']) {
    const report = compareQuotes('A1: price ' + price, 'A1: price $900.00', 'price')
    assert.deepEqual(report.changes, [])
    assert.ok(report.gaps.length)
  }
})

test('separate SKU labels and multi-product requests cannot cross product boundaries', () => {
  for (const prefix of ['SKU ', 'SKU: ', '型号：', '']) {
    const report = compareQuotes(prefix + 'A1，交期 6 周，报价 50 元', prefix + 'B2，交期 7 周，报价 55 元')
    assert.deepEqual(report.changes, [])
    assert.ok(report.gaps.length)
    assert.deepEqual(compareQuotes(prefix + 'A1: 交期6周', prefix + 'B2: 交期7周').changes, [])
  }
  assert.deepEqual(compare({ ...request, text: 'Compare lead time for A1 and B2' }).changes, [])
})

test('explicit exclusions suppress the unwanted field', () => {
  for (const text of ['只比较交期，不要比较价格', '比较交期，不要报价', 'Compare lead time, not price']) {
    const report = compare({ ...request, text })
    assert.equal(report.summary, 'A1 交期延长 1 周。')
    assert.deepEqual(report.changes.map(c => c.field), ['交期'])
  }
})
