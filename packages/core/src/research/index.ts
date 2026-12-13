import type { ComparisonArtifact, DraftInput } from '../contracts/index.js'

type Field = '交期' | '报价'
type Reading = { amount: number, unit: string }
const lead = /交期|交货期|交付周期|交货周期|\blead[ -]?times?\b/i
const price = /报价|价格|单价|\bprices?\b|\bpricing\b/i
const units: Record<string, string> = {
  '周': '周', '星期': '周', week: '周', weeks: '周',
  '天': '天', '日': '天', day: '天', days: '天',
  '元': '元', '人民币': '元', '¥': '元', cny: '元', rmb: '元',
  '美元': '美元', usd: '美元', '欧元': '欧元', eur: '欧元', '€': '欧元',
  '$': '$',
}

// Accept a single exact measurement per clause. Reject ranges, missing units
// and approximations instead of silently extracting the first number.
function parseValue(field: Field, raw: string): Reading | undefined {
  const text = raw.trim().replace(/^(?:[:=]|为|是|is\b)\s*/i, '').toLowerCase()
  const match = field === '交期'
    ? /^(\d{1,12}(?:\.\d{1,2})?)\s*(周|星期|天|日|weeks?|days?)$/.exec(text)
    : /^(\d{1,12}(?:\.\d{1,2})?)\s*(元|人民币|美元|欧元|cny|rmb|usd|eur)$/.exec(text)
  if (match) return { amount: Math.round(Number(match[1]) * 100), unit: units[match[2]] }
  const prefix = field === '报价' && /^(¥|\$|€|cny|rmb|usd|eur)\s*(\d{1,12}(?:\.\d{1,2})?)$/.exec(text)
  if (prefix) return { amount: Math.round(Number(prefix[2]) * 100), unit: units[prefix[1]] }
}

function extract(quote: string) {
  const products = new Set<string>()
  const readings = { 交期: new Map<string, Reading>(), 报价: new Map<string, Reading>() }
  const ambiguous = new Set<Field>()
  // Keep digit separators inside the value so an unsupported grouped amount
  // cannot silently turn into its first digit (for example, $1,500.99).
  const clauses = quote.normalize('NFKC').split(/[;。\n、]|[.,](?!\s*\d)|(?<!\d)[.,]|\s+and\s+|和|以及/i)
  for (const clause of clauses) {
    // A label must begin a clause, optionally after a product identifier.
    const segment = clause.trim()
    const part = /^(?:(?:型号|part\b|sku\b)\s*:?\s*)?([a-z][a-z0-9_-]*\d[a-z0-9_-]*)\s*:?\s*/i.exec(segment)
    const row = part ? segment.slice(part[0].length) : segment
    if (part && !row) products.add(part[1].toUpperCase())
    const key = row.match(lead) ?? row.match(price)
    if (!key || key.index !== 0) continue
    if (part) products.add(part[1].toUpperCase())
    const field = lead.test(key[0]) ? '交期' : '报价'
    const value = parseValue(field, row.slice(key[0].length))
    if (value) readings[field].set(format(value), value)
    else ambiguous.add(field)
  }
  return { products, readings, ambiguous }
}

function format(value: Reading) {
  return value.amount / 100 + ' ' + value.unit
}

function describe(field: Field, a: Reading, b: Reading) {
  const delta = b.amount - a.amount
  if (!delta) return field + '不变'
  const direction = field === '交期' ? (delta > 0 ? '延长' : '缩短') : (delta > 0 ? '上涨' : '下降')
  return field + direction + ' ' + format({ amount: Math.abs(delta), unit: a.unit })
}

function requested(text: string): Field[] {
  const fields: Field[] = []
  const clauses = text.split(/[,，;；。\n]/)
  const excluded = /忽略|不要|不用|不看|不比|不对比|不含|别|跳过|无需|排除|\b(ignore|skip|exclude|omit|except|without|not|no)\b/i
  const allowed = (label: RegExp) => label.test(text) &&
    !clauses.some(clause => label.test(clause) && excluded.test(clause))
  if (allowed(lead)) fields.push('交期')
  if (allowed(price)) fields.push('报价')
  if (lead.test(text) || price.test(text)) return fields
  if (/库存|销量|产能|\b(inventory|stock|sales)\b/i.test(text)) return []
  return /比较|对比|变化|差异|\b(compare|comparison|changes?|differences?)\b/i.test(text) ? ['交期', '报价'] : []
}

/** Pure comparison of two supplied excerpts. Neither text nor citations are executable. */
export function compare(input: DraftInput): ComparisonArtifact {
  const result: ComparisonArtifact = { summary: '资料不足，暂时无法比较。', changes: [], citations: [], gaps: [] }
  const { previous, current } = input
  for (const period of ['previous', 'current'] as const) {
    const source = input[period]
    if (!source) result.gaps.push(period === 'previous' ? '缺少上期原文。' : '缺少本期原文。')
    else if (!result.citations.some(c => c.locator === source.locator && c.quote === source.quote)) {
      result.citations.push({ period, locator: source.locator, quote: source.quote })
    }
  }
  if (!previous || !current) return result
  if (previous.locator === current.locator) {
    result.gaps.push('两期来源标识重复，请提供可区分的版本。')
    return result
  }

  const fields = requested(input.text)
  if (!fields.length) {
    result.summary = '暂不支持此请求。'
    result.gaps.push('目前可比较交期和报价。')
    return result
  }
  const before = extract(previous.quote)
  const after = extract(current.quote)
  const [product] = before.products
  const targets = input.text.normalize('NFKC').match(/\b[a-z][a-z0-9_-]*\d[a-z0-9_-]*\b/gi) ?? []
  if (before.products.size > 1 || after.products.size > 1 ||
      product !== [...after.products][0] || targets.some(target => target.toUpperCase() !== product)) {
    result.gaps.push('两期型号或指定型号不一致，无法确认是同一产品。')
    return result
  }

  const notes: string[] = []
  for (const field of fields) {
    const a = before.readings[field]
    const b = after.readings[field]
    if (a.size > 1 || b.size > 1) result.gaps.push(field + '存在相互矛盾的数值。')
    else if (before.ambiguous.has(field) || after.ambiguous.has(field)) result.gaps.push(field + '数值或单位不明确。')
    else if (!a.size || !b.size) result.gaps.push(field + '缺少可比较的两期数据。')
    else {
      const [left] = a.values()
      const [right] = b.values()
      if (left.unit !== right.unit) result.gaps.push(field + '单位或币种不一致。')
      else {
        result.changes.push({ field, previous: format(left), current: format(right) })
        notes.push(describe(field, left, right))
      }
    }
  }
  if (notes.length) result.summary = (product ? product + ' ' : '') + notes.join('，') + '。'
  return result
}
