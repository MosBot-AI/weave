import { workbench } from './work.js'
import { devicesPanel } from './devices.js'
import { pairedOrigin, authorized } from './session.js'
import { voiceControls } from './voice.js'
import { weeklyControls } from './weekly.js'

const paths = {
  plus:'M12 5v14 M5 12h14', x:'M6 6l12 12M6 18 18 6', menu:'M3 6h18M3 12h18M3 18h18',
  chat:'M21 11a9 9 0 0 1-9 9H3l1.7-4.2A9 9 0 1 1 21 11ZM8 10h8M8 14h5',
  inbox:'M3 13l4-9h10l4 9v7H3zM3 13h5l2 3h4l2-3h5',
  routine:'M20 8a9 9 0 0 0-16-1M4 3v5h5M4 16a9 9 0 0 0 16 1M20 21v-5h-5M12 8v4l2 2',
  columns:'M3 4h18v16H3zM12 4v16M3 9h18',book:'M12 5Q7 2 2 5v15q5-3 10 0 5-3 10 0V5q-5-3-10 0v15',
  settings:'M3 8h3m4 0h11M3 16h11m4 0h3M10 8a2 2 0 1 0-4 0 2 2 0 0 0 4 0m8 8a2 2 0 1 0-4 0 2 2 0 0 0 4 0',
  back:'M20 12H4m7 7-7-7 7-7', arrow:'M4 12h16m-7 7 7-7-7-7', send:'M12 20V4M5 11l7-7 7 7',
  mic:'M9 5a3 3 0 0 1 6 0v6a3 3 0 1 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6',
  audio:'M3 11v3M7 7v10M12 3v18M17 7v10M21 11v3', stop:'M5 5h14v14H5z',
  mail:'M2 5h20v14H2zM2 5l10 8L22 5', plan:'M3 6l2 2 4-5m3 3h9M3 16l2 2 4-5m3 3h9',
  note:'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',trash:'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7m4-7v7',
}
const $ = id => document.getElementById(id)
const el = (tag, text = '', className = '') => {
  const node = document.createElement(tag)
  node.textContent = text
  node.className = className
  return node
}
const button = (label, action, cls) => {
  const b = el('button', label, cls)
  b.type = 'button'
  b.onclick = () => execute(b, action)
  return b
}
for (const item of document.querySelectorAll('[data-icon]')) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('d', paths[item.dataset.icon])
  svg.setAttribute('viewBox','0 0 24 24')
  svg.setAttribute('class','icon')
  svg.setAttribute('aria-hidden','true')
  svg.append(path)
  item.prepend(svg)
}
const labels = {chat:'主会话', memory:'记忆', goals:'目标', inbox:'收件箱', settings:'设置'}
const errors = {
  unknown_price:'缺少每次调用的费用上限，已停止调用。', cost_limit:'当天费用预留不足，请明天再试。',
  invalid_request:'请检查输入是否完整。', invalid_memory:'记忆内容或到期时间有误。', revision_conflict:'内容已被修改，请刷新后核对。',
  change_trigger_first:'请先切回每周计划，再修改资料范围。', goal_ended:'此目标已经结束。',
  memory_conflict:'记忆版本存在冲突，请重新导出最新内容。',invalid_memory_file:'文件格式有误，请使用导出的文件编辑。',
  source_unavailable:'未读取到两份资料。请检查目录中的 previous.txt 和 current.txt。',
  invalid_source:'请先完成一次有效对比。', timer_unavailable:'宿主定时器不可用。', budget_exceeded:'已达到当天模型额度，请明天再试。',
  invalid_glossary:'每行请填写一组“识别词=正确写法”。', model_unavailable:'当前 DSH 未提供指定模型，请检查模型设置。',
  speech_busy:'语音识别正在忙，请稍后重试。', no_speech:'没有听清语音，请重新录制。',
  invalid_audio:'录音格式无效，请使用 60 秒以内的音频。', local_speech_unavailable:'本机识别服务不可用，音频未转发，请用文字输入。',
  turn_not_found:'原消息已删除或无权访问，请移除引用。',quote_unavailable:'无法引用这条消息。',
  thread_busy:'请先等待回答或停止当前请求。', inactive_session:'登录已失效，请返回 DSH 重新登录。',
  memory_too_large:'附带的记忆内容过长，请精简或取消勾选。', already_muted:'本次已设为不投递。',
}
let state, current, thread, pending, ping, voice
let serial = 0
let lastSync = 0
const time = n => new Intl.DateTimeFormat('zh-CN', { month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Shanghai' }).format(n)
$('date').textContent = new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long'}).format(new Date())

function notice(text = '') {
  $('notice').hidden = !text
  $('notice').textContent = text
}
function modal(title, ...items) {
  $('modal-title').textContent = title
  $('modal-body').replaceChildren(...items)
  if (!$('modal').open) $('modal').showModal()
}
$('close').onclick = () => $('modal').close()
function menu(show) {
  $('sidebar').classList.toggle('open', show)
  $('shade').hidden = !show
}
$('menu').onclick = () => menu(true)
$('hide-menu').onclick = $('shade').onclick = () => menu(false)
$('sidebar').addEventListener('click', e => { if (e.target.closest('a')) menu(false) })
window.addEventListener('keydown',e => {if (e.key === 'Escape') menu(false)})

async function request(path, body, key = crypto.randomUUID(), signal, speechModel) {
  const wav = body instanceof Blob
  const response = await authorized('/api/v1/weave' + path, {
    cache:'no-store', redirect:'error', credentials:'same-origin',
    signal:signal ?? AbortSignal.timeout(12000),
    ...(body && {method:'POST',body:wav ? body : JSON.stringify(body),
      headers:{'Idempotency-Key':key,'Content-Type':wav ? 'audio/wav' : 'application/json',
        ...(wav && speechModel ? {'X-Weave-Speech-Model':speechModel} : {}),
        ...(wav && $('strategy').value ? {'X-Weave-Strategy':$('strategy').value} : {})}}),
  })
  if (!response.ok) {
    const code = (await response.json().catch(() => null))?.error?.code
    const message = response.status === 401 || response.status === 403 ? errors.inactive_session : errors[code]
    throw Object.assign(new Error(message || '操作未完成，请刷新核对。'), {status:response.status})
  }
  return response.json()
}

async function execute(control, action) {
  control.disabled = true
  try {
    notice()
    await action()
  } catch (error) {
    if ($('modal').open) {
      $('modal-body').querySelector('[role=alert]')?.remove()
      const p = el('p', error.message, 'strip')
      p.setAttribute('role','alert')
      $('modal-body').append(p)
    } else notice(error.message)
  } finally { control.disabled = false }
}

function showView() {
  menu(false)
  if (/^#routines(\/|$)/.test(location.hash)) history.replaceState(null,'',location.hash.replace('#routines','#goals'))
  const [page] = location.hash.slice(1).split('/')
  current = Object.hasOwn(labels, page) ? page : 'chat'
  if (current!=='chat') {
    voice.cancelPreview()
    thread=undefined
  }
  $('section-name').textContent = labels[current]
  for (const key in labels) $(key).hidden = key !== current
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash === '#' + current) a.setAttribute('aria-current','page')
    else a.removeAttribute('aria-current')
  }
  if (state) render()
  if (current==='settings' && !pairedOrigin) devices.load().catch(error=>notice(error.message))
  scrollTo(0,0)
}

// Drafts are scoped to a conversation in this tab. Only explicit references cross it.
const drafts = new Map()
const older = new Map()
let draftKey, reference
const keyFor = id => id ?? 'new'

function chooseThread() {
  if (!state?.mainThread || current!=='chat') return
  const route = location.hash.slice(1).split('/')
  const id = route[0]==='chat' ? route[1] : undefined
  thread = id==='new' ? undefined : state.threads.some(t=>t.id===id) ? id : state.mainThread
  const nextKey = keyFor(thread)
  if (draftKey!==nextKey) {
    const confirmation=voice.leave()
    if (draftKey) drafts.set(draftKey,{confirmation,text:$('prompt').value,reference,pending,memory:$('include-memory').checked})
    const saved=drafts.get(nextKey)
    $('prompt').value=saved?.text ?? ''
    $('include-memory').checked=Boolean(saved?.memory)
    reference=saved?.reference
    pending=saved?.pending
    draftKey=nextKey
    voice.restore(saved?.confirmation)
  }
  const primary=thread===state.mainThread
  $('section-name').textContent=primary?'主会话':'旁聊'
  $('back-main').hidden=primary
  $('primary-link').setAttribute('aria-current',primary?'page':'false')
  $('heading').textContent=primary?'今天想做点什么？':'单独聊一件事'
  $('date').textContent=primary?'你的主会话 · 持续保留':'旁聊 · 不自动带入主会话'
  $('erase').lastChild.textContent=primary?'清空记录':'删除旁聊'
  $('prompt').placeholder=primary?'继续和 Weave 聊，或交办一件事…':'只在这段旁聊里讨论…'
  drawReference()
}

function jump(path) {
  if (voice.busy()) return notice('请先确认或撤销语音草稿。')
  history.pushState(null,'',path)
  notice()
  showView()
  refresh()
  $('prompt').focus()
}

function newChat() {
  if (voice.busy()) return notice('请先处理语音草稿。')
  if (draftKey==='new' && ($('prompt').value || reference)) {
    if (!confirm('丢弃这段未发送的旁聊草稿？')) return
    clearPrompt()
    reference=pending=null
  }
  jump('#chat/new')
}

function drawReference() {
  const card=$('reference')
  card.hidden=!reference
  card.replaceChildren()
  if (!reference) return
  card.append(el('span',(reference.role==='user'?'引用你的消息':'引用 Weave')+' · '+reference.text.slice(0,180)),
    button('查看',()=>inspect(reference.id,reference.role),'plain'),
    button('移除',()=>{reference=null;drawReference()},'plain'))
}

async function inspect(turnId,role) {
  const turn=await request('/assistant/locate',{turn:turnId})
  const source=turn.thread===state.mainThread?'主会话':'旁聊'
  modal(source+' · '+(role==='user'?'你的消息':'Weave 的回答'),
    el('p',time(new Date(turn.created))),el('div',role==='user'?turn.prompt:turn.reply,'strip'))
}

function cite(turn,role,target) {
  if (voice.busy()) return notice('请先处理语音草稿。')
  const text=role==='user'?turn.prompt:turn.reply
  if (text.length>8000) return notice('这条消息超过 8000 字，请复制需要的部分。')
  if (target) jump(target)
  if (reference && reference.id!==turn.id && !confirm('替换当前草稿中的引用？')) return
  reference={id:turn.id,role,text}
  drawReference()
  $('prompt').focus()
}

function messageActions(turn,role) {
  const actions=el('div','','message-actions')
  actions.append(button('引用',()=>cite(turn,role)))
  if (thread===state.mainThread) actions.append(button('从这里旁聊',()=>cite(turn,role,'#chat/new')))
  else actions.append(button('带回主会话',()=>cite(turn,role,'#chat')))
  return actions
}

$('mobile-new').onclick = $('new-chat').onclick = newChat
window.addEventListener('hashchange', () => { notice(); showView(); refresh() })
for (const b of document.querySelectorAll('[data-template]')) b.onclick = () => {
  if (voice.busy()) return notice('请先处理语音草稿。')
  clearPrompt()
  $('prompt').value = b.dataset.template
  $('prompt').focus()
}

function renderChat() {
  if (current!=='chat' || !state.mainThread) return
  const recent=state.turns.filter(t=>t.thread===thread)
  const cached=older.get(thread) ?? []
  const byId=new Map([...cached,...recent].map(t=>[t.id,t]))
  const active=[...byId.values()]
  const info=state.threads.find(t=>t.id===thread)
  $('welcome').hidden = $('ideas').hidden = Boolean(active.length || info)
  $('conversation').hidden = !active.length && !info
  const running = active.find(t => t.status === 'running')
  $('send').hidden = !!running
  $('stop-chat').hidden = !running
  $('stop-chat').onclick = () => execute($('stop-chat'),async () => {
    if (!running) return
    await request('/assistant/stop',{id:running.id})
    await refresh()
  })
  if (!active.length && !info) {
    $('messages').replaceChildren()
    $('messages').dataset.thread=''
    return
  }
  $('subject').textContent = thread===state.mainThread?'我和 Weave':info?.title ?? active[0].prompt
  const messages = $('messages')
  const nearEnd = document.documentElement.scrollHeight - scrollY - innerHeight < 130
  const changedThread = messages.dataset.thread !== thread
  messages.dataset.thread = thread
  messages.replaceChildren()
  if (info?.count > active.length) {
    const target=thread
    const more=button('加载之前的消息',async()=>{
      const page=await request('/assistant/history',{thread:target,before:active[0]?.id})
      older.set(target,[...page.turns,...active])
      if (thread===target) renderChat()
    },'plain earlier')
    messages.append(more)
    if (!active.length) more.click()
  }
  for (const turn of active) {
    const user=el('div','','message user')
    if (turn.quote) {
      if (turn.quote.excerpt) {
        user.append(button('↳ '+turn.quote.excerpt,()=>inspect(turn.quote.id,turn.quote.role),'quoted'))
      } else user.append(el('small','引用的原消息已删除','quoted'))
    }
    user.append(el('div',turn.prompt),messageActions(turn,'user'))
    messages.append(user)
    const text = {running: turn.reply || '正在思考…',completed:turn.reply,cancelled:'已停止。',interrupted:'服务重启，本次回答已中断。',failed:'本次回答未完成。请检查 DSH 的 OpenCode Go 模型配置后重试。'}[turn.status]
    const response = el('div',text,'message reply')
    if (turn.status === 'completed') {
      const row = messageActions(turn,'assistant')
      row.append(button('复制',async () => { await navigator.clipboard.writeText(turn.reply); notice('已复制') }),
        button('记住这段',() => {
          editNote({ text:turn.reply.slice(0,2000),kind:'fact' })
          location.hash = 'memory'
        }))
      if (!state.device || state.device.grants.includes('manage')) row.append(button('设为目标',()=>weekly.fromTurn(turn,thread)))
      if (!state.device) row.append(button('审阅草稿',()=>work.draft(turn.reply)))
      const linked=weekly.chatCard(turn,thread)
      if (linked)response.append(linked)
      response.append(row)
    } else if (turn.status !== 'running') {
      response.append(button('重新编辑',() => {
        if (voice.busy()) return notice('请先处理语音草稿。')
        clearPrompt()
        $('prompt').value = turn.prompt
        $('prompt').focus()
      }))
    }
    messages.append(response)
  }
  if ((nearEnd || changedThread) && current === 'chat') requestAnimationFrame(() => scrollTo(0, document.body.scrollHeight))
}

$('disclose').onclick = () => {
  const notes = state?.memory.filter(m => m.kind !== 'hypothesis').map(m => m.text) ?? []
  const preferences = [state?.persona?.text, ...notes].filter(Boolean)
  modal('发送哪些内容？',
    el('p','点击发送时，DSH 会将本条文字和本对话最近最多 24 轮上下文（按长度截断）以及本次明确选择的一条原消息发送到 OpenCode Go 的 DeepSeek V4.1 Flash。不会自动读取其他对话、文件或资料对比。'),
    el('p','录音只在本机识别。回复仅生成文字，不会替你执行外部操作。'),
    el('div',$('include-memory').checked && preferences.length ? '本次附带的偏好和记忆：\n'+preferences.join('\n') : '本次不附带偏好或记忆。','strip'))
}
$('erase').onclick = () => execute($('erase'),async () => {
  if (thread && confirm(thread===state.mainThread?'清空主会话消息？主会话本身会保留。已发送到模型的内容不受影响。':'删除这段旁聊？对它的引用将失效。')) {
    await request('/assistant/clear',{id:thread})
    older.clear()
    drafts.delete(thread)
    reference=pending=null
    clearPrompt()
    await refresh()
    jump('#chat')
  }
})

function clearPrompt() {
  voice.leave()
  $('prompt').value=''
}

$('prompt').onkeydown = event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !matchMedia('(pointer:coarse)').matches) {
    event.preventDefault()
    $('compose').requestSubmit()
  }
}
$('compose').onsubmit = event => {
  event.preventDefault()
  if (!state || $('send').disabled || $('send').hidden || voice.busy()) return
  const text = $('prompt').value.trim()
  if (!text) return
  if (current!=='chat' || !state.mainThread) return
  if (!reference && weekly.intake(text,thread,clearPrompt)) return
  const body = {text, thread, side:!thread, route:state.model.route, useMemory:$('include-memory').checked,
    quote:reference ? {id:reference.id,role:reference.role} : undefined}
  if (pending?.body !== JSON.stringify(body)) pending = { body:JSON.stringify(body), key:crypto.randomUUID() }
  execute($('send'), async () => {
    const target = thread
    $('prompt').readOnly = true
    try {
      const result = await request('/assistant',body,pending.key)
      drafts.delete(keyFor(target))
      if (draftKey===keyFor(target)) {
        pending=reference=null
        clearPrompt()
        drawReference()
      }
      await refresh()
      if (!target && current==='chat' && !thread) jump('#chat/'+result.id)
    } finally { $('prompt').readOnly = false }
  })
}

const kind = { preference:'偏好', fact:'事实', hypothesis:'待确认' }
let editing
function editNote(note) {
  editing = note?.id ? note : undefined
  $('note').value = note?.text ?? ''
  $('kind').value = note?.kind ?? 'preference'
  $('expire').value = note?.expires_at ? new Date(Date.parse(note.expires_at) - new Date(note.expires_at).getTimezoneOffset() * 60000).toISOString().slice(0,16) : ''
  $('note-reset').hidden = !editing
  $('save-note').textContent = editing ? '保存修改' : '保存记忆'
  $('note').focus()
}
$('note-form').onreset = () => editNote()
$('note-form').onsubmit = event => {
  event.preventDefault()
  execute($('save-note'), async () => {
    await request('/memory',{id:editing?.id,revision:editing?.revision ?? 0,kind:$('kind').value,
      text:$('note').value,expires_at:$('expire').value ? new Date($('expire').value).toISOString() : undefined})
    editNote()
    await refresh()
  })
}
for (const [field,key] of [['terms','glossary'],['persona','persona']]) {
  const node = $(field)
  node.oninput = () => node.dataset.dirty = 'yes'
  node.form.onsubmit = event => {
    event.preventDefault()
    execute(node.form.querySelector('button'),async () => {
      await request('/'+key, {text:node.value, revision:Number(node.dataset.revision || 0)})
      node.dataset.dirty = ''
      notice('保存成功')
      await refresh()
    })
  }
}

function renderNotes() {
  for (const [field,key] of [['terms','glossary'],['persona','persona']]) {
    const node = $(field)
    if (!node.dataset.dirty) {
      node.value = state[key]?.text ?? ''
      node.dataset.revision = state[key]?.revision ?? 0
    }
  }
  const notes = $('notes')
  notes.replaceChildren()
  for (const n of state.memory) {
    const card = el('article','','panel paper')
    card.dataset.note=n.id
    const meta = el('div',kind[n.kind] + (n.expires_at ? ' · 到期 '+time(new Date(n.expires_at)) : ''),'meta')
    const row = el('div','','actions')
    row.append(button('编辑',() => editNote(n)),button('遗忘',async () => {
      if (!confirm('确认遗忘？以后不再附带此条，已有对话、备份和外部副本不会自动清除。')) return
      await request('/memory/forget',{id:n.id, revision:n.revision})
      if (editing?.id === n.id) editNote()
      await refresh()
    },'danger'))
    const text = el('div',n.text)
    card.append(text,meta,row)
    notes.append(card)
  }
  if (!state.memory.length) notes.append(el('p','还没有记忆。只有你主动保存的内容才会出现在这里。','panel'))
}

const devices=devicesPanel({$,el,button,request,modal,notice})
const weekly = weeklyControls({ $, el, button, modal, request, refresh, time, notice })
const work=workbench({$,el,button,modal,request,refresh,notice,weekly})
function permissions() {
  $('devices').hidden = pairedOrigin
  if (!pairedOrigin || !state.device) return
  const has = key => state.device.grants.includes(key)
  for (const [selector, scope] of [['a[href="#chat"]','chat'],['a[href="#memory"]','memory'],
      ['a[href="#inbox"]','reports'],['a[href="#goals"]','reports'],['a[href="compare/"]','tasks']]) {
    for (const a of document.querySelectorAll(selector)) a.hidden=!has(scope)
  }
  document.querySelectorAll('a[href="/"]').forEach(a=>a.hidden=true)
  $('new-chat').hidden=$('mobile-new').hidden=!has('chat')
  $('memory-label').hidden=$('terms-form').hidden=!has('memory')
  $('mic').hidden=$('upload').hidden=!has('speech')
  $('add-skill').hidden=!has('manage')
  if (!has('chat')) $('back-main').hidden=true
  $('voice-settings').hidden=!has('speech')
  $('skill-settings').hidden=!has('reports')
  const blocked = { chat:'chat',memory:'memory',goals:'reports',inbox:'reports' }[current]
  $('limited').hidden=!blocked || has(blocked)
  if (!$('limited').hidden) {
    $(current).hidden=true
    $('device-links').replaceChildren()
    if (has('tasks')) {
      const compare=el('a','资料对比','entry')
      compare.href='compare/'
      $('device-links').append(compare)
    }
    for (const a of document.querySelectorAll('nav a:not([hidden]),a[href="#settings"]')) {
      const link=el('a',a.textContent,'entry')
      link.href=a.href
      $('device-links').append(link)
    }
  }
}

function render() {
  chooseThread()
  $('recent').replaceChildren()
  for (const branch of state.threads) {
    if (branch.id===state.mainThread) continue
    const a = el('a',branch.title)
    a.href = '#chat/'+branch.id
    if (thread === branch.id) a.setAttribute('aria-current','page')
    $('recent').append(a)
  }
  if (!$('recent').children.length) $('recent').append(el('p','还没有旁聊'))
  weekly.render(state)
  renderChat()
  renderNotes()
  work.render(state)
  permissions()
  voice.updateModels(state.speechModels ?? [])
  const model = state.model
  $('model-status').replaceChildren(
    el('p','对话模型 · ' + model.route + (model.available ? '' : '（不可用）')),
    el('p',model.billing==='subscription' ? '按现有订阅使用，不自动切换付费线路。' : '今日费用预留 · '+model.reservedCost+' / '+model.costLimit+' '+model.currency),
    el('p','今日用量（含预留） · '+model.used.toLocaleString()+' / '+model.limit.toLocaleString()+' Token'),
    el('p',state.speechModels?.length?'语音 · '+voice.description():'语音 · 未授权'),
    el('p','报告只投递到本机收件箱。对话、记忆和任务保存在本机。'))
}

async function refresh() {
  const seq = ++serial
  clearTimeout(ping)
  try {
    const data = await request('/home')
    if (seq !== serial) return
    const changed = JSON.stringify(state) !== JSON.stringify(data)
    if (state && (data.turns.length < state.turns.length || data.threads.length < state.threads.length)) older.clear()
    state = data
    const wasOffline = $('online').dataset.live === 'false'
    lastSync = Date.now()
    $('online').textContent = pairedOrigin ? '已连接' : '本机已连接'
    $('online').dataset.live = 'true'
    if (wasOffline) showView()
    else if (changed) render()
  } catch (error) {
    if (seq !== serial) return
    $('online').textContent = lastSync ? '离线 · 上次同步 '+new Date(lastSync).toLocaleTimeString() : '连接中断'
    $('online').dataset.live = 'false'
    if (error.status === 401 || error.status === 403) {
      state = null
      clearPrompt()
      drafts.clear(); older.clear(); reference=pending=null
      for (const key in labels) $(key).hidden = true
      $('recent').replaceChildren()
      $('modal').close()
      notice(errors.inactive_session)
    }
  } finally {
    if (seq === serial) {
      const active = state?.speechModels?.some(m=>['checking','loading','waking'].includes(m.status)) || state?.turns.some(t => t.status === 'running') || state?.activity.some(a => a.status === 'queued')
      ping = setTimeout(refresh, active ? 700 : 15000)
    }
  }
}

voice = voiceControls({ $, notice, request, changed: render })
showView()
refresh()
window.addEventListener('online',refresh)
document.addEventListener('visibilitychange',() => { if (!document.hidden) refresh() })
