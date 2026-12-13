// Corrections are editable suggestions. A transcript never submits a task.
export interface Term { heard: string, intended: string }

export function suggest(original: string, glossary: readonly Term[]) {
  const changes: Term[] = []
  const dictionary = new Map<string, string>()
  for (const { heard, intended } of glossary) {
    if (!heard.trim() || !intended.trim() || heard === intended) continue
    dictionary.set(heard, intended)
  }
  const terms = [...dictionary.keys()].sort((a, b) => b.length - a.length)
  let text = ''
  for (let offset = 0; offset < original.length;) {
    const heard = terms.find(term => original.startsWith(term, offset))
    if (heard) {
      const intended = dictionary.get(heard)!
      changes.push({ heard, intended })
      text += intended
      offset += heard.length
    } else text += original[offset++]
  }
  const patterns = {
    negation: /不要|不|别|禁止|取消|仅|只|草稿|拟稿|草拟|\b(?:no|not|only|draft)\b/gi,
    numbers: /[零〇一二两三四五六七八九十百千万亿\d]+(?:[.:：点]\d+)?/g,
    time: /今天|明天|上午|下午|晚上|早|晚|小时|点|分钟|星期|周|月|日|号/g,
    amount: /元|块|美元|[¥$€%]|公斤|千克|吨|件/g,
    action: /发给|发送|转发|购买|付款|删除|提醒|修改|支付|提交/g,
  }
  const sensitive = Object.entries(patterns).filter(([, pattern]) =>
    JSON.stringify(original.match(pattern)) !== JSON.stringify(text.match(pattern))).map(([key]) => key)
  return { original, text, changes, sensitive, requiresConfirmation: true }
}
