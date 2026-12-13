import { liveInput } from './live.js'
// Decode locally before upload. DSH accepts one clean, mono PCM16 WAV.
async function wave(blob) {
  if (!blob.size || blob.size > 12 * 1024 * 1024) throw new Error('请选择小于 12 MB 的音频。')
  const decoder = new OfflineAudioContext(1, 1, 16000)
  const audio = await decoder.decodeAudioData(await blob.arrayBuffer())
  if (audio.duration < 0.1 || audio.duration > 60) throw new Error('音频长度应在 0.1 到 60 秒之间。')
  const samples = new Float32Array(audio.length)
  for (let i = 0; i < audio.numberOfChannels; i++) {
    const channel = audio.getChannelData(i)
    for (let j = 0; j < samples.length; j++) samples[j] += channel[j] / audio.numberOfChannels
  }
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)
  for (const [index, text] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']]) {
    for (let i = 0; i < text.length; i++) view.setUint8(index + i, text.charCodeAt(i))
  }
  for (const [i, n] of [[4,buffer.byteLength-8],[16,16],[24,16000],[28,32000],[40,buffer.byteLength-44]]) {
    view.setUint32(i,n,true)
  }
  for (const [i, n] of [[20,1],[22,1],[32,2],[34,16]]) view.setUint16(i,n,true)
  samples.forEach((value, i) => view.setInt16(44 + i * 2, Math.max(-32768,Math.min(32767,Math.round(value * 32768))),true))
  return new Blob([buffer], { type:'audio/wav' })
}

const draftOnly = '只拟稿，不对外发送。'

// Hints are recomputed from the editable draft. They never schedule an action.
function review(text) {
  // Normalize common Traditional Chinese characters for hints only.
  text = text.replaceAll('點','点').replaceAll('擬','拟')
    .replaceAll('給','给').replaceAll('發','发').replaceAll('別','别').replaceAll('時','时')
    .replaceAll('僅','仅').replaceAll('兩','两').replaceAll('轉','转').replaceAll('郵','邮')
  const hints=[]
  const times=[...text.matchAll(/(早上?|上午|下午|晚上?|凌晨)([0-9]{1,2}|十[一二]?|[一二三四五六七八九两])点(?:(半)|([0-5]?\d)分)?/g)]
  for (const [,period,number,half,minutes] of times) {
    let hour=Number(number.replace('两','二'))
    if (Number.isNaN(hour)) hour=['零','一','二','三','四','五','六','七','八','九','十','十一','十二'].indexOf(number.replace('两','二'))
    if (hour<0 || hour>12 || hour===12 && /晚/.test(period)) continue
    if (/下午|晚/.test(period) && hour<12) hour+=12
    if (period==='凌晨' && hour===12) hour=0
    hints.push(String(hour).padStart(2,'0')+':'+(half?'30':(minutes||'0').padStart(2,'0')))
  }
  const output=[]
  if (hints.length) {
    const correction=times.length>1 && /不|改成|更正|改为/.test(text.slice(times.at(-2).index,times.at(-1).index))
    output.push(correction?'改口后时间候选：'+hints.at(-1)+'（请核实）':'时间候选：'+hints.join('、'))
  }
  const compact = text.replace(/[，、。,.…\s]/g,'')
  const draft = /(?:只|仅)(?:拟稿|起草|写草稿|拟草稿|草稿)/
  const negated = /(?:不|别|不要|不是|不能|并非)(?:只|仅)(?:拟稿|起草|写草稿|拟草稿|草稿)/.test(compact)
  const sending = /发给|发送|转发|寄给|投递/.test(compact.replace(/(?:不要|不|别|勿|禁止)(?:对外)?(?:发给|发送|转发|寄给|投递)/g,''))
  const uncertain = /[只知织治指止支制致][拟你尼][稿搞]/.test(compact)
  // A dropped final clause has no reliable phonetic signature. Ask explicitly
  // on time or delivery requests instead of inferring a restriction from silence.
  const explicit = text.trimEnd().endsWith('\n'+draftOnly) || (draft.test(compact) && !negated && !sending)
  const ask = !explicit && (uncertain || negated || times.length>0 ||
    /[0-9]{1,2}[:：][0-9]{2}|发给|发送|转发|寄给|投递|拟稿|草稿|起草|代写|邮件/.test(compact))
  if (explicit) output.push('仅草稿，不执行发送')
  else if (ask) output.push((uncertain?'疑似“只拟稿”。':'')+'请核对是否仅草稿、不对外发送？')
  return { hints:output.join(' · '), ask }
}

export function voiceControls({ $, notice, request, changed }) {
  let job, original, confirmed
  const selector = $('voice-model')
  const label = id => id==='whisper-large-v3-turbo'?'Whisper Large v3 Turbo':'SenseVoice'
  let models = [], preference
  try { preference = localStorage.getItem('weave.voice-model') } catch {}
  const phase = () => models.find(m=>m.id===selector.value)?.status
  const ready = () => ['standby','ready','waking'].includes(phase())
  function description() {
    if (!selector.value) return '未配置'
    const state = ready()?'本机识别可用': ['checking','loading'].includes(phase())?'正在校验和加载':'暂不可用，请检查本地模型'
    return label(selector.value)+' · '+state
  }
  function updateModels(available) {
    if (JSON.stringify(available)!==JSON.stringify(models)) {
      models=available
      selector.replaceChildren(...models.map((m,i)=>new Option(label(m.id)+(i?'':'（主机默认）'),m.id)))
      if (preference && models.some(m=>m.id===preference)) selector.value=preference
    }
    $('voice-health').textContent=description()
    $('mic').title=description()
  }
  selector.onchange = () => {
    preference = selector.value
    try { localStorage.setItem('weave.voice-model',preference) } catch {}
    changed()
  }
  for (const id of ['voice-mode','strategy']) {
    const key='weave.'+id
    try {
      const saved=localStorage.getItem(key)
      if ([...$(id).options].some(o=>o.value===saved)) $(id).value=saved
    } catch {}
    $(id).onchange=()=>{try {localStorage.setItem(key,$(id).value)} catch {}}
  }
  const text = $('prompt')
  const status = message => $('voice-status').textContent = message
  const stopTracks = j => {
    clearTimeout(j.timeout)
    j.stream?.getTracks().forEach(t => t.stop())
  }
  function finish(restore) {
    if (!job) return
    const old = job
    job = null
    old.abort.abort()
    if (old.recording?.state === 'recording') old.recording.stop()
    stopTracks(old)
    if (restore) text.value = old.input
    $('voice-preview').hidden = $('discard').hidden = true
    $('mic').disabled = $('upload').disabled = $('send').disabled = false
    $('mic').dataset.recording = 'false'
    $('mic').lastChild.textContent = '说话'
    text.readOnly = false
    status('')
  }
  function updateHints() {
    const { hints, ask } = review(text.value)
    job.reviewed = text.value
    $('fields').textContent = hints
    $('intent-review').hidden = !ask
    $('intent-keep').setAttribute('aria-pressed','false')
    $('confirm').disabled = ask || !text.value.trim() || text.value.length > text.maxLength
  }
  $('intent-draft').onclick = () => {
    if (!job || $('intent-review').hidden) return
    const amended = text.value.trimEnd() + '\n' + draftOnly
    if (amended.length > text.maxLength) return notice('文字过长，请精简后再添加起草限制。')
    text.value = amended
    text.dispatchEvent(new Event('input'))
    text.focus()
  }
  $('intent-keep').onclick = () => {
    if (!job || $('intent-review').hidden) return
    if (job.reviewed !== text.value) return updateHints()
    $('intent-keep').setAttribute('aria-pressed','true')
    $('confirm').disabled = !text.value.trim() || text.value.length > text.maxLength
  }
  // Confirmation belongs to an exact draft. Keep only text, never audio or a live session.
  function needsReview() {
    if (job) return true
    if (!confirmed || confirmed.text === text.value) return false
    job = { input:confirmed.text, recheck:true, abort:new AbortController() }
    original = confirmed.original
    $('raw').textContent = confirmed.raw
    $('diff').textContent = '确认后文字已修改，请重新核对时间、否定词和对象。'
    $('alternatives').replaceChildren()
    updateHints()
    $('voice-preview').hidden = $('discard').hidden = false
    $('voice-preview').scrollTop = 0
    $('discard').textContent = '撤销修改'
    $('mic').disabled = $('upload').disabled = $('send').disabled = true
    $('mic').lastChild.textContent = '待确认'
    status('请重新确认修改后的草稿。')
    return true
  }
  text.addEventListener('input', () => {
    if (job && !$('voice-preview').hidden) updateHints()
    else needsReview()
  })
  function cancelPreview() {
    if (job && !job.recheck) finish(true)
  }
  function leave() {
    // Restore the outgoing input before the caller saves it and loads another thread.
    if (job) finish(!job.recheck)
    const snapshot = confirmed
    confirmed = original = undefined
    return snapshot
  }
  function restore(snapshot) {
    confirmed = snapshot
    needsReview()
  }
  function begin() {
    if (!ready()) {
      notice(description()+'。可在设置中选择其他本机模型或使用文字。')
      return
    }
    notice()
    text.readOnly = true
    $('discard').hidden = false
    $('send').disabled = $('mic').disabled = $('upload').disabled = true
    return job = { input:text.value, model:selector.value, abort:new AbortController() }
  }
  function fail(j, error) {
    if (j !== job) return
    finish(true)
    notice(error.name === 'NotAllowedError' ? '未允许麦克风，可继续输入文字。' :
      error.status || error.name === 'Error' ? error.message : '未能录音或识别，已保留原有文字。')
  }
  async function transcribe(j, blob) {
    if (j !== job) return
    stopTracks(j)
    $('mic').disabled = true
    $('mic').lastChild.textContent = '识别中'
    status(label(j.model)+' 正在本机识别，不会上传到云端。')
    try {
      const data = await wave(blob)
      if (job !== j) return
      const result = await request('/asr/transcribe',data,crypto.randomUUID(),
        AbortSignal.any([j.abort.signal,AbortSignal.timeout(95000)]),j.model)
      if (job !== j) return
      preview(j,result)
    } catch (error) { fail(j,error) }
  }
  function preview(j,result) {
      if (job!==j || j.shown) return
      j.shown=true
      stopTracks(j)
      $('mic').disabled=true
      $('alternatives').replaceChildren()
      const prefix = j.input ? j.input + '\n' : ''
      original = prefix + result.original
      text.readOnly = false
      text.value = prefix + result.text
      $('raw').textContent = '原文 · '+result.original
      $('diff').textContent = [result.changes.map(t => t.heard+' → '+t.intended).join('，'),
        result.sensitive.length ? '关键语义有改动，请检查。' : '请核对时间、否定词和对象。'].filter(Boolean).join('\n')
      if (result.alternatives?.length>1) {
        for(const entry of result.alternatives) {
          const candidate=document.createElement('button')
          candidate.type='button'
          candidate.textContent=(entry.provider.endsWith('-zh')?'中文提示':'自动语言')+' · '+entry.text
          candidate.onclick=()=>{ text.value=prefix+entry.text;updateHints() }
          $('alternatives').append(candidate)
        }
        if (result.disputed.length) $('diff').textContent+=' 候选在关键字段上有分歧，请选择。'
      }
      updateHints()
      $('voice-source').scrollTop = 0
      $('voice-preview').hidden = false
      $('voice-preview').scrollTop = 0
      $('mic').lastChild.textContent = '待确认'
      $('discard').textContent = '撤销'
      status('可直接修改文字。确认草稿后仍需手动发送。')
      text.focus()
  }
  $('discard').onclick = () => finish(true)
  $('confirm').onclick = () => {
    if (!job || $('voice-preview').hidden || $('confirm').disabled) return
    if (job.reviewed !== text.value) return updateHints()
    job.confirm?.()
    confirmed = { text:text.value, original, raw:$('raw').textContent }
    finish(false)
    text.focus()
  }
  $('original').onclick = () => { text.value = original;text.dispatchEvent(new Event('input'));text.focus() }
  $('upload').onclick = () => $('file').click()
  $('file').onchange = () => {
    const file = $('file').files[0]
    $('file').value = ''
    if (!file || job) return
    const j = begin()
    if (j) transcribe(j,file)
  }
  $('mic').onclick = async () => {
    if (job?.live) {
      $('mic').disabled=true
      status('正在核对整段录音…')
      job.live.stop()
      return
    }
    if (job?.recording?.state === 'recording') return job.recording.stop()
    if (job) return
    const j = begin()
    if (!j) return
    try {
      status('等待麦克风权限…')
      $('discard').textContent = '取消'
      j.stream = await navigator.mediaDevices.getUserMedia({audio:true})
      if (job !== j) return stopTracks(j)
      if ($('voice-mode').value==='stream') {
        j.live=await liveInput(j.stream,j.abort.signal,
          value=>{if (job===j)status('临时字幕 · '+value)},
          (value,confirm)=>{j.confirm=confirm;preview(j,{text:value,original:value,changes:[],sensitive:[]})},
          error=>fail(j,error),j.model)
        if(job!==j)return stopTracks(j)
        j.timeout=setTimeout(()=>j.live.stop(),58000)
        $('mic').disabled=false
        $('mic').dataset.recording='true'
        $('mic').lastChild.textContent='结束录音'
        status('正在本机识别，字幕可能更新。')
        return
      }
      const recorder = j.recording = new MediaRecorder(j.stream)
      const chunks = []
      recorder.ondataavailable = e => chunks.push(e.data)
      recorder.onerror = e => fail(j,e.error)
      recorder.onstop = () => transcribe(j,new Blob(chunks,{type:recorder.mimeType}))
      recorder.start()
      j.timeout = setTimeout(() => { if (recorder.state === 'recording') recorder.stop() },58000)
      $('mic').disabled = false
      $('mic').dataset.recording = 'true'
      $('mic').lastChild.textContent = '结束录音'
      status('正在录音，最长 58 秒。')
    } catch (error) { fail(j,error) }
  }
  window.addEventListener('pagehide',() => finish(true))
  return { updateModels, description, busy:needsReview, cancelPreview, leave, restore }
}
