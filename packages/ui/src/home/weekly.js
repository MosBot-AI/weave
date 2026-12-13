const weekdays = ['一','二','三','四','五','六','日']
const methods = { both:'交期和报价', price:'仅报价', lead:'仅交期' }
const status = {
  delivered:'已送达', failed:'执行失败', skipped:'已跳过', cancelled:'已取消', source_unavailable:'来源不可用，已暂停',
  muted:'本次不投递', missed:'停机错过', held:'已保留，未投递', queued:'处理中',
  pause:'已暂停', resume:'已恢复', skip:'已跳过一次', suppress:'仅保留本次结果', scheduled:'已安排',
}
export function weeklyControls({ $, el, button, modal, request, refresh, time, notice }) {
  let state
  const select = (options, value) => {
    const node = el('select')
    for (const [key, name] of options) node.add(new Option(name,key))
    if (value != null) node.value = value
    return node
  }
  const input = (value, type='text') => {
    const node = el('input')
    node.value = value
    node.type = type
    node.maxLength = 80
    return node
  }
  const label = (name, field) => {
    const node = el('label',name)
    node.append(field)
    return node
  }
  const form = (...nodes) => {
    const form = el('form')
    form.append(...nodes)
    form.onsubmit = e => { e.preventDefault(); form.querySelector('button')?.click() }
    return form
  }
  function fresh() {
    const skills = new Map()
    for (const s of state.skills) if (!skills.has(s.id)) skills.set(s.id,s)
    return skills
  }
  function saveSkill(old, defaults = {}) {
    const name = input(old?.name ?? defaults.name ?? '每周报价对比')
    const method = select(Object.entries(methods),old?.method ?? defaults.method)
    const save = button('保存技能',async () => {
      if (!name.value.trim()) throw new Error('请填写技能名称。')
      const result = await request('/skills',{ name:name.value.trim(),method:method.value,
        prior:old ? {id:old.id,version:old.version} : undefined })
      $('modal').close()
      await refresh()
      const saved = state.skills.find(s => s.id === result.id)
      if (!old && defaults.task && saved) await editRoutine(saved, null, defaults.task)
      else notice('技能已保存。现有例程仍使用原版本，需在编辑中切换。')
    },'solid')
    modal(old ? '修改比较方法' : '保存比较方法',
      el('p','技能只保存名称和比较字段，不包含原文、收件人或权限。'),
      form(label('技能名称',name),label('比较字段',method),save))
  }

  function sources(tasks) {
    return tasks.filter(t => t.state === 'completed' && t.artifact?.changes.length)
  }

  async function editRoutine(skill, r, selectedTask) {
    const tasks = sources((await request('/tasks')).tasks)
    const title = input(r?.title ?? skill.name)
    const version = select(state.skills.filter(s => s.id === skill.id).map(s =>
      [String(s.version),'v'+s.version+' · '+methods[s.method]]),String(r?.skill_version ?? skill.version))
    const source = select([['directory','每次重新读取本机目录'],...tasks.map(t =>
      [t.task_id,time(new Date(t.created_at))+' · '+t.artifact.summary])],r?.input ?? selectedTask)
    const weekday = select(weekdays.map((w,i) => [String(i+1),'每周'+w]),String(r?.weekday ?? 5))
    const at = input(r?.time ?? '20:00','time')
    const missed = select([['skip','跳过错过的报告'],['latest','只补最近一次']],r?.missed)
    const note = el('p')
    source.onchange = () => {
      note.textContent = source.value === 'directory'
        ? '只读 $DSH_HOME/weave/sources/ 内的 previous.txt 和 current.txt。请先放好两份 UTF-8 资料。'
        : '使用本次保存的两份原文，每周仍会比较同一份快照。想跟踪新数据，请改用本机目录。'
    }
    source.onchange()
    const when = el('div','','fields')
    when.append(label('星期',weekday),label('时间（北京时间）',at))
    const save = button(r ? '保存修改' : '启用每周例程', async () => {
      if (!title.value.trim() || !at.value || !source.value) throw new Error('请填写完整的名称、资料和时间。')
      await request('/routines',{
        title:title.value.trim(),skill_id:skill.id,skill_version:Number(version.value),weekday:Number(weekday.value),
        input:source.value,time:at.value,missed:missed.value,prior:r ? {id:r.id,revision:r.revision}:undefined,
      })
      $('modal').close()
      await refresh()
      notice('已保存。结果只在本人收件箱查看。')
    },'solid')
    modal(r ? '编辑周例程' : '安排周例程',
      form(label('名称',title),label('技能版本',version),label('授权资料',source),note,when,
        label('主机停机后',missed),el('p','需要 DSH Web 在主机上持续运行。默认不补发过期报告。'),save))
  }

  async function control(r, action) {
    if (action==='pause' && !confirm('暂停后将不再自动运行，也不投递尚未送达的报告。')) return
    if (action==='skip' && !confirm('只跳过 '+time(r.next_due)+' 这一次？')) return
    if (action==='suppress' && !confirm('下次照常生成结果，但不投递到收件箱？')) return
    const result = await request('/routines/control',{id:r.id,revision:r.revision,action})
    await refresh()
    if (action === 'run') {
      notice('已安排本次手动执行，每周计划不变。')
      location.hash = 'inbox'
    }
    return result
  }

  async function report(row) {
    const task = await request('/tasks/'+encodeURIComponent(row.task_id))
    if (!row.seen && row.status==='delivered') {
      await request('/inbox/read',{id:row.occurrence_id})
      await refresh()
    }
    const a = task.artifact
    if (!a) throw new Error('暂无结果。')
    const content = [el('p',time(row.due)+' · '+row.title),el('h3',a.summary)]
    for (const c of a.changes) content.push(el('p',c.field+'：'+c.previous+' → '+c.current))
    for (const gap of a.gaps) content.push(el('p',gap))
    for (const c of a.citations) content.push(el('div',(c.period==='previous'?'上期':'本期')+' · '+c.locator+'\n'+c.quote,'strip'))
    modal('周报详情',...content)
  }

  $('add-skill').onclick = () => saveSkill()
  return {
    render(data) {
      state = data
      const current = fresh()
      const skills = $('skills')
      skills.replaceChildren()
      if (!current.size) skills.append(el('p','还没有技能。可以保存交期或报价的比较方法。','panel paper'))
      for (const s of current.values()) {
        const item = el('article','','panel paper')
        const actions = el('div','','actions')
        actions.append(button('编辑',()=>saveSkill(s)),button('安排每周执行',()=>editRoutine(s),'solid'))
        item.append(el('h3',s.name),el('p',methods[s.method]+' · v'+s.version),actions)
        skills.append(item)
      }
      $('routine-list').replaceChildren()
      if (!state.routines.length) $('routine-list').append(el('p','尚未安排。先保存一种做法，再绑定来源与每周时间。','panel paper'))
      if (!state.timerAvailable) $('routine-list').append(el('p','DSH 定时器不可用，不能自动唤醒。','strip'))
      for (const r of state.routines) {
        const item = el('article','','panel paper')
        const actions = el('div','','actions')
        const last = state.activity.find(a => a.routine_id===r.id)
        const source = r.input==='directory' ? '本机目录' : '固定快照'
        item.append(el('h3',r.title),el('p','每周'+weekdays[r.weekday-1]+' '+r.time+' · 北京时间 · '+source+' · v'+r.skill_version),
          el('p',r.enabled ? '下次执行：'+time(r.next_due) : '已暂停'),
          el('p',last ? '最近记录：'+time(last.due)+' · '+status[last.status] : '还没有执行记录'))
        actions.append(button('立即运行一次',()=>control(r,'run')),button('编辑',()=>editRoutine(current.get(r.skill_id),r)))
        if (r.enabled) actions.append(button('跳过一次',()=>control(r,'skip')),button('下次不投递',()=>control(r,'suppress')))
        actions.append(button(r.enabled?'暂停':'恢复',()=>control(r,r.enabled?'pause':'resume')))
        item.append(actions)
        $('routine-list').append(item)
      }
      const unread = state.activity.filter(a=>a.status==='delivered'&&!a.seen).length
      $('unread').hidden = !unread
      $('unread').textContent = unread
      $('reports').replaceChildren()
      if (!state.activity.length) $('reports').append(el('p','暂时没有报告。到“技能与例程”安排每周执行，或手动运行一次。','panel paper'))
      for (const row of state.activity) {
        const done = row.status === 'delivered'
        const item = done ? button('',()=>report(row),'entry') : el('div','','entry')
        const text = el('div')
        text.append(el('strong',row.title),el('p',time(row.due)+' · '+(status[row.status] ?? row.status)))
        item.append(text,el('span',done ? row.seen ? '查看 →' : '未读 →' : ''))
        $('reports').append(item)
      }
      if (location.hash.startsWith('#routines/save/') && !$('modal').open) {
        const task = location.hash.split('/')[2]
        history.replaceState(null,'','#routines')
        request('/tasks/'+encodeURIComponent(task)).then(t => {
          const fields = t.artifact?.changes ?? []
          if (!fields.length) return notice('请先完成有效对比。')
          const method = fields.length===2 ? 'both' : fields[0].field==='交期'?'lead':'price'
          saveSkill(null,{task,method})
        }).catch(e=>notice(e.message))
      }
    },
  }
}
