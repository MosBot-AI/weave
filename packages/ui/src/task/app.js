import { authorized, pairedOrigin } from '../session.js'
const $ = id => document.getElementById(id)
const api = '/api/v1/weave'
const states = {
  queued: '排队中', running: '对比中', waiting_user: '等待补充', waiting_approval: '等待审批',
  retry_wait: '等待重试', paused: '已暂停', completed: '已完成', cancelled: '已停止', failed: '失败',
}
const finalStates = new Set(['completed', 'cancelled', 'failed'])
const descriptions = {
  queued: '任务已提交，正在等待处理。', running: '正在核对两期原文…',
  waiting_user: '需要补充信息，请检查交办内容。', waiting_approval: '请在主机端查看审批详情。',
  retry_wait: '稍后将自动重试。', paused: '处理已暂停。', cancelled: '已停止本次对比。',
  failed: '对比未完成，请检查资料并重试。', completed: '任务已完成，暂无对比结果。',
}
const fieldLabels = { price: '价格', weeks: '交期（周）', lead_time: '交期', leadTime: '交期' }
const dateFormat = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' })
const format = date => date && Number.isFinite(Date.parse(date)) ? dateFormat.format(new Date(date)) : ''

function element(tag, text, className) {
  const node = document.createElement(tag)
  if (text != null) node.textContent = text
  if (className) node.className = className
  return node
}

function session(key, value) {
  try {
    if (value === undefined) return JSON.parse(sessionStorage.getItem('weave.' + key))
    if (value === null) sessionStorage.removeItem('weave.' + key)
    else sessionStorage.setItem('weave.' + key, JSON.stringify(value))
  } catch { /* The page also works without session storage. */ }
}

const tasks = new Map()
let allowSubmit = !pairedOrigin
let allowManage = !pairedOrigin
let selected = session('selected')
let pending = session('pending')
let busy = false
let stopping = false
let stream
let reconnect
let syncedAt
let requestNumber = 0

function notice(message = '', refresh = false) {
  $('notice').hidden = !message
  $('message').textContent = message
  $('refresh').hidden = !refresh
}

async function request(path, body, key) {
  const response = await authorized(api + path, {
    credentials: 'same-origin', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(12000),
    ...(body && {
      method: 'POST', body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    }),
  })
  if (!response.ok) {
    const error = new Error('request failed')
    error.status = response.status
    throw error
  }
  return response.json()
}

function failure(error) {
  switch (error.status) {
    case 400: return '内容格式有误，请核对输入。'
    case 401:
    case 403: return '当前没有访问权限，请在主机端确认。'
    case 404: return '找不到任务或草稿，请刷新记录。'
    case 409: return '内容或状态已变化，请查看最新记录再操作。'
    case 413: return '资料过长，请缩短内容再试。'
    case 429: return '请求过于频繁，请稍后重试。'
    default: return '暂时无法确认操作结果，请重试。'
  }
}

function renderArtifact(artifact) {
  const region = $('result')
  region.append(element('h2', artifact.summary))
  if (artifact.changes.length) {
    const table = element('table')
    const headers = table.createTHead().insertRow()
    for (const name of ['对比项', '上期', '本期']) headers.append(element('th', name))
    const body = table.createTBody()
    for (const item of artifact.changes) {
      const row = body.insertRow()
      const label = Object.hasOwn(fieldLabels, item.field) ? fieldLabels[item.field] : item.field
      for (const value of [label, item.previous, item.current]) row.append(element('td', value))
    }
    region.append(table)
  }
  if (allowManage && artifact.changes.length) {
    const teach = element('a', '以后照这次做 →', 'teach')
    teach.href = '../#routines/save/' + encodeURIComponent(selected)
    region.append(teach)
  }
  for (const gap of artifact.gaps) region.append(element('p', gap, 'gap'))
  if (!artifact.citations.length) return
  const quotes = element('div', null, 'columns')
  region.append(element('h3', '原文依据'), quotes)
  for (const citation of artifact.citations) {
    const current = citation.period === 'current'
    const ref = element('article', null, current ? 'citation current' : 'citation')
    // Locators are labels, never executable URLs or HTML.
    ref.append(element('div', current ? '本期' : '上期', 'period'),
      element('strong', citation.locator), element('blockquote', citation.quote))
    quotes.append(ref)
  }
}

function renderDetail() {
  const task = tasks.get(selected)
  $('editor').hidden = Boolean(selected)
  $('detail').hidden = !selected
  if (!selected) return
  $('stop').hidden = !allowSubmit || !task || finalStates.has(task.state)
  $('stop').disabled = stopping
  $('stop').textContent = stopping ? '停止中…' : '停止任务'
  $('task-title').textContent = task?.text || '正在读取任务…'
  $('updated').textContent = format(task?.updated_at)
  $('status').textContent = task ? states[task.state] : '读取中'
  $('status').className = task?.state === 'completed' ? 'good' : task?.state === 'failed' ? 'bad' : ''
  $('result').replaceChildren()
  if (!task) return
  if (task.artifact) renderArtifact(task.artifact)
  else $('result').append(element('h2', descriptions[task.state]))
  if (['queued', 'running', 'retry_wait'].includes(task.state)) {
    const progress = element('progress')
    progress.setAttribute('aria-label', states[task.state])
    $('result').append(progress, element('p', '可以离开本页，稍后从任务记录继续查看。'))
  }
}

function renderHistory() {
  $('count').textContent = tasks.size || ''
  $('sync').textContent = syncedAt ? '上次同步 ' + format(syncedAt) : '尚未同步'
  if (!$('drawer').open) return
  const list = $('list')
  const focus = document.activeElement?.dataset.id
  list.replaceChildren()
  if (tasks.size === 0) list.append(element('p', syncedAt ? '还没有任务。提交对比后，结果会保存在这里。' : '暂时没有可显示的记录。'))
  for (const task of [...tasks.values()].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))) {
    const button = element('button', null, 'entry')
    button.dataset.id = task.task_id
    if (selected === task.task_id) button.setAttribute('aria-current', 'true')
    button.append(element('span', task.text), element('small', states[task.state] + ' · ' + format(task.updated_at)))
    button.onclick = () => {
      $('drawer').close()
      show(task.task_id)
      loadTask(task.task_id)
    }
    list.append(button)
    if (task.task_id === focus) button.focus({ preventScroll: true })
  }
}

function show(id) {
  selected = id
  session('selected', id)
  notice()
  renderDetail()
  renderHistory()
  $(id ? 'task-title' : 'headline').focus({ preventScroll: true })
  window.scrollTo(0, 0)
}

function accept(task) {
  if (tasks.get(task.task_id)?.revision >= task.revision) return
  tasks.set(task.task_id, task)
  syncedAt = new Date()
  if (task.task_id === selected) renderDetail()
  renderHistory()
}

const taskPath = id => '/tasks/' + encodeURIComponent(id)

async function loadTask(id) {
  try {
    accept(await request(taskPath(id)))
  } catch (error) {
    if ([401, 403, 404].includes(error.status)) tasks.delete(id)
    if (selected === id) {
      if (!tasks.has(id) && error.status) show(null)
      notice(failure(error), true)
    }
    renderHistory()
  }
}

function reconnectLater() {
  $('connection').dataset.online = 'false'
  $('connection').textContent = '重连中'
  clearTimeout(reconnect)
  reconnect = setTimeout(sync, 3500)
}

async function sync() {
  const number = ++requestNumber
  clearTimeout(reconnect)
  stream?.close()
  try {
    if (pairedOrigin) {
      const sessionInfo = await request('/auth/session')
      allowSubmit = sessionInfo.grants.includes('submit')
      allowManage = sessionInfo.grants.includes('manage')
      $('form').hidden = !allowSubmit
      if (!allowSubmit) {
        $('headline').textContent = '对比记录'
        document.querySelector('.intro p').textContent = '这台设备拥有只读权限，点击任务记录查看原文。'
      }
    }
    const snapshot = await request('/snapshot')
    if (number !== requestNumber) return
    syncedAt = new Date()
    controls()
    for (const task of snapshot.tasks) {
      if (!tasks.has(task.task_id) || tasks.get(task.task_id).revision < task.revision) {
        tasks.set(task.task_id, task)
      }
    }
    renderHistory()
    renderDetail()
    if (selected && !tasks.has(selected)) loadTask(selected)
    if (!$('refresh').hidden) notice()
    const events = new EventSource(api + '/events?cursor=' + encodeURIComponent(snapshot.cursor))
    stream = events
    events.onopen = () => {
      if (number !== requestNumber) return
      $('connection').dataset.online = 'true'
      $('connection').textContent = '已连接'
    }
    events.onmessage = event => {
      if (number !== requestNumber) return
      try {
        const { task_id, revision } = JSON.parse(event.data)
        if ((tasks.get(task_id)?.revision ?? 0) < revision) loadTask(task_id)
      } catch { sync() }
    }
    events.addEventListener('reset', () => { if (number === requestNumber) sync() })
    events.onerror = () => {
      events.close()
      if (number === requestNumber) reconnectLater()
    }
  } catch (error) {
    if (number !== requestNumber) return
    if (error.status === 401 || error.status === 403) {
      tasks.clear()
      syncedAt = null
      controls()
      show(null)
    }
    notice(error.status ? failure(error) : '连接中断，当前显示的记录可能不是最新。', true)
    reconnectLater()
  }
}

$('history').onclick = () => {
  $('drawer').showModal()
  renderHistory()
}
$('close').onclick = () => $('drawer').close()
$('refresh').onclick = sync
$('back').onclick = () => show(null)

$('stop').onclick = async () => {
  const task = tasks.get(selected)
  if (stopping || !task || finalStates.has(task.state)) return
  if (!window.isSecureContext) {
    notice('请使用本机回环地址或可信的 HTTPS 连接后再操作。')
    return
  }
  stopping = true
  renderDetail()
  notice()
  const id = task.task_id
  const slot = 'stop.' + id + '.' + task.revision
  const key = session(slot) || crypto.randomUUID()
  session(slot, key)
  try {
    accept(await request(taskPath(id) + '/stop', { expected_revision: task.revision }, key))
    session(slot, null)
  } catch (error) {
    if (selected === id) notice(failure(error))
    await loadTask(id)
  } finally {
    stopping = false
    renderDetail()
  }
}

const fields = [...$('form').querySelectorAll('input, textarea')]
function controls() {
  const frozen = busy || Boolean(pending?.draft_id)
  for (const field of fields) field.disabled = frozen
  $('restore').disabled = frozen
  $('clear').disabled = frozen
  const sample = fields.slice(1).every(field => field.value === field.defaultValue)
  $('sample').hidden = !sample || frozen
  $('restore').hidden = sample || frozen
  $('clear').hidden = frozen || fields.every(field => !field.value)
  $('submit').disabled = !syncedAt || !allowSubmit || busy
  $('submit-label').textContent = !syncedAt ? '连接中…' : busy ? '提交中…' :
    pending?.draft_id ? '确认上次提交' : '开始对比'
}
$('form').oninput = () => {
  for (const field of fields) field.setCustomValidity('')
  controls()
}
function reset(example) {
  for (const field of fields) {
    field.value = example ? field.defaultValue : ''
    field.setCustomValidity('')
  }
  controls()
  notice()
  $('instruction').focus()
}
$('clear').onclick = () => reset(false)
$('restore').onclick = () => reset(true)

function input() {
  const body = { text: $('instruction').value.trim() }
  if (!body.text) $('instruction').setCustomValidity('请填写对比要求。')
  for (const [prefix, period] of [['prev', 'previous'], ['curr', 'current']]) {
    const source = $(prefix + '-label')
    const text = $(prefix + '-text')
    const locator = source.value.trim()
    const quote = text.value.trim()
    if (!locator && !quote) continue
    if (!locator) source.setCustomValidity('请填写来源标记。')
    if (!quote) text.setCustomValidity('请补充原文，或清空这一期的来源标记。')
    body[period] = { locator, quote }
  }
  return body
}

function remember(operation) {
  pending = operation
  session('pending', pending)
}

$('form').onsubmit = async event => {
  event.preventDefault()
  if (!syncedAt || busy || !allowSubmit) return
  if (!window.isSecureContext) {
    notice('请使用本机回环地址或可信的 HTTPS 连接后再提交。')
    return
  }
  const body = input()
  if (!$('form').reportValidity()) return
  busy = true
  controls()
  notice()
  try {
    if (!pending?.draft_id) {
      const bytes = new TextEncoder().encode(JSON.stringify(body))
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).join('.')
      if (pending?.digest !== digest) {
        remember({ digest, create: crypto.randomUUID(), commit: crypto.randomUUID() })
      }
      const draft = await request('/drafts', body, pending.create)
      remember({ ...pending, draft_id: draft.draft_id, revision: draft.revision })
    }
    const receipt = await request('/drafts/' + encodeURIComponent(pending.draft_id) + '/commit',
      { expected_revision: pending.revision }, pending.commit)
    remember(null)
    show(receipt.task_id)
    await loadTask(receipt.task_id)
  } catch (error) {
    if ([400, 401, 403, 404, 409, 413, 422].includes(error.status)) remember(null)
    notice(failure(error))
  } finally {
    busy = false
    controls()
  }
}

window.addEventListener('pagehide', () => {
  requestNumber++
  stream?.close()
  clearTimeout(reconnect)
})
window.addEventListener('pageshow', event => { if (event.persisted) sync() })
window.addEventListener('online', sync)
if (pending?.draft_id) {
  for (const field of fields) field.value = ''
  notice('上次提交的结果未确认。请查看任务记录，或点击“确认上次提交”安全重试原草稿。')
}
controls()
renderDetail()
sync()
