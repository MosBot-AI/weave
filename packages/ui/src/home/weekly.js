const days=['一','二','三','四','五','六','日']
const methods={both:'交期和报价',price:'只看报价',lead:'只看交期'}
const filters={active:'进行中',ongoing:'持续跟踪',decision:'待我决定',done:'已完成'}
const statuses={delivered:'已送达',failed:'执行失败',skipped:'已跳过一次',cancelled:'已取消',source_unavailable:'资料不可用，已暂停',
  muted:'本次只生成，不投递',missed:'主机离线，错过本次',held:'已保留，没有投递',queued:'处理中',pause:'已暂停',resume:'已恢复',
  skip:'跳过一次',suppress:'取消下次投递',created:'创建目标',adjusted:'修改要求',tracking:'开始跟踪',pin:'更新置顶',
  step:'更新任务',end:'结束跟踪',weekly:'改为每周执行',event:'改为资料更新时执行',run:'手动运行一次'}

export function weeklyControls({$,el,button,modal,request,refresh,time,notice}) {
  let data, filter='all'
  const can=key=>!data.device || data.device.grants.includes(key)
  const row=(...children)=>{ const r=el('div','','actions');r.append(...children);return r }
  const field=(label,node)=>{const l=el('label',label);l.append(node);return l}
  const input=(value,type='text')=>{
    const n=el('input')
    n.type=type
    n.value=value??''
    n.maxLength=80
    return n
  }
  const area=(value,rows=3)=>{
    const n=el('textarea')
    n.value=value??''
    n.rows=rows
    n.maxLength=2000
    return n
  }
  const select=(items,value)=>{
    const n=el('select')
    for (const [id,name] of items) n.add(new Option(name,id))
    if(value!=null)n.value=value
    return n
  }
  const plan=id=>data.routines.find(r=>r.id===id)
  const goal=id=>data.goals.find(g=>g.id===id)
  const methodFor=r=>data.skills.find(s=>s.id===r.skill_id && s.version===r.skill_version)?.method
  const recent=id=>data.activity.filter(a=>a.routine_id===id)
  const route=id=>'#goals/'+id
  const actionsAllowed=()=>can('manage')
  const move=async (path,body,go)=>{
    const result=await request(path,body)
    $('modal').close()
    await refresh()
    if(go)location.hash=route(result.id)
    return result.id
  }
  const validate=(...inputs)=>{
    for(const input of inputs) if(!input.value.trim()){
      input.focus()
      throw new Error('请补充必要的信息后再确认。')
    }
  }
  function saveSkill(old,method,name) {
    const title=input(old?.name??name??'交期与报价对比')
    const choice=select(Object.entries(methods),old?.method??method)
    const save=button('保存做法',async()=>{
      validate(title,choice)
      await move('/skills',{name:title.value,method:choice.value,
        prior:old?{id:old.id,version:old.version}:undefined})
      notice('做法已保存到设置，不会新建或修改任何计划。')
    },'solid')
    modal(old?'新建技能版本':'保存这次做法',el('p','只保存比较方法，不复制原文、收件人、时间或授权。'),
      field('名称',title),field('比较范围',choice),row(save))
  }

  function createManual(existing,starter='',thread) {
    const title=input(existing?.title??starter.slice(0,60))
    const instruction=area(existing?.instructions??starter)
    const steps=area('明确范围和完成标准\n收集需要的资料\n核对结果并确认完成')
    const save=button(existing?'保存调整':'创建目标',async()=>{
      validate(title,instruction)
      const body={title:title.value,instructions:instruction.value}
      if(existing)await move('/goals/change',{...body,id:existing.id,revision:existing.revision,action:'adjust'},true)
      else await move('/goals/manual',{...body,thread,steps:steps.value.split('\n').map(s=>s.trim()).filter(Boolean)},true)
    },'solid')
    modal(existing?'调整要求':'新建目标',field('希望达成什么？',title),field('要求和完成标准',instruction),
      ...(existing?[]:[field('建议步骤 · 可编辑，每行一项',steps)]),el('p','以清单跟进，不会定时执行或操作外部系统。'),row(save))
  }

  const describe=r=>r.event_mode?'资料更新时':'每周'+days[r.weekday-1]+' '+r.time+'（北京时间）'
  function parseIntent(text) {
    const title=text.trim().slice(0,72)
    const product=text.normalize('NFKC').match(/\b[a-z][a-z0-9_-]*\d[a-z0-9_-]*\b/i)?.[0]
    const day=text.match(/(?:每周|每星期|周|星期)([一二三四五六日天])/)
    const clock=text.normalize('NFKC').match(/(下午|晚上|上午|早上)?\s*(\d{1,2}|[一二三四五六七八九十两]+)\s*(?:[:](\d{2})|点(半)?)/)
    let at
    if(clock){
      let hour=Number(clock[2])
      if(!Number.isFinite(hour))hour=['零','一','二','三','四','五','六','七','八','九','十','十一','十二'].indexOf(clock[2].replace('两','二'))
      if (['下午','晚上'].includes(clock[1]) && hour<12)hour+=12
      if (hour>=0 && hour<24)at=String(hour).padStart(2,'0')+':'+(clock[3]??(clock[4]?'30':'00'))
    }
    const price=/报价|价格|单价|price/i.test(text),lead=/交期|交货|lead time/i.test(text)
    const method=price && lead?'both':price?'price':lead?'lead':'both'
    return {title,product,method,day:day?String(days.indexOf(day[1].replace('天','日'))+1):undefined,at}
  }

  async function track({existing,thread,task,text='',useSkill}={}) {
    if (!actionsAllowed())throw new Error('当前设备无权安排跟踪。')
    const r=existing&&plan(existing.id)
    const fields=parseIntent(text)
    const tasks=(await request('/tasks')).tasks.filter(t=>t.artifact?.changes.length)
    const basis=tasks.find(t=>t.task_id===task)
    const sku=input(existing?.product??fields.product??'')
    sku.placeholder='可选，例如 A1'
    const title=input(r?.title??(fields.product?'跟踪 '+fields.product+' 的变化':fields.title||'每周资料对比'))
    const chosen=r?methodFor(r):useSkill?.method??fields.method
    const method=select(Object.entries(methods),chosen)
    const source=select([['','选择资料来源'],['directory','每次读取更新的本机文件'],...tasks.map(t=>[t.task_id,
      '固定快照 · '+time(new Date(t.created_at))+' · '+t.artifact.summary])],r?.input??basis?.task_id??
      (/目录|文件|更新的资料|资料更新/.test(text)?'directory':''))
    const day=select([['','选择星期'],...days.map((d,i)=>[String(i+1),'每周'+d])],r?String(r.weekday):fields.day)
    const at=input(r?.time??fields.at??'','time')
    const missed=select([['skip','跳过错过的时间'],['latest','仅补最近一次']],r?.missed)
    const note=el('p')
    source.onchange=()=>{note.textContent=source.value==='directory'?
      '只读 $DSH_HOME/weave/sources/ 下的 previous.txt 与 current.txt。请先放入两份 UTF-8 文本，之后可替换。':
      source.value?'每次都会使用同一份快照。跟踪新变化请改用本机文件。':'请指定有权使用的资料。'}
    source.onchange()
    const when=el('div','','fields')
    when.append(field('每周时间',day),field('北京时间',at))
    const approved=input('','checkbox')
    const permission=field('授权读取上述资料，结果只送到我的收件箱',approved)
    permission.className='option'
    permission.prepend(approved)
    const versions=r?data.skills.filter(s=>s.id===r.skill_id):[]
    const version=versions.length>1?select(versions.map(s=>[String(s.version),'v'+s.version+' · '+methods[s.method]]),String(r.skill_version)):null
    if(version)version.onchange=()=>{method.value=versions.find(s=>s.version===Number(version.value)).method}
    const detail=el('details')
    if(version)detail.append(el('summary','更新已保存的做法'),field('选择版本',version))
    const confirm=button(existing?'保存调整':'确认开始跟踪',async()=>{
      validate(title,method,source,day,at)
      if (!approved.checked) throw new Error('请先确认来源与投递范围。')
      if (sku.value && !/^[a-z][a-z0-9_-]*\d[a-z0-9_-]*$/i.test(sku.value.trim()))throw new Error('型号需包含字母和数字，例如 A1。')
      const selected=version?versions.find(s=>s.version===Number(version.value)):useSkill
      const binding=selected?.method===method.value?{id:selected.id,version:selected.version}:undefined
      await move('/goals/track',{
        title:title.value, instructions:(sku.value.trim()+' '+methods[method.value]).trim(),
        product:sku.value.trim()||undefined, method:method.value, time:at.value,weekday:Number(day.value),
        input:source.value,missed:missed.value, destination:'private_inbox',confirmed:true,
        prior:r?{id:r.id,revision:existing.revision,schedule_revision:r.revision}:undefined,thread,skill:binding,
      },true)
    },'solid')
    const fieldsRow=el('div','','fields')
    fieldsRow.append(field('产品型号',sku),field('比较范围',method))
    modal(existing?'调整跟踪要求':'安排持续跟踪',field('目标名称',title),fieldsRow,field('授权资料',source),note,
      ...(r?.event_mode?[el('p','当前按文件更新触发。切回按周后才会使用预定时间。')]:[when,field('主机离线时',missed)]),
      ...(version?[detail]:[]),permission,row(confirm))
  }

  async function adjust(g,thread) {
    if(g.scheduled)return track({existing:g,thread})
    createManual(g)
  }

  async function control(r, action) {
    if(action==='pause'&&!confirm('暂停此目标的自动跟踪和未投递结果？已开始的任务需单独停止。'))return
    if(action==='skip'&&!confirm('只跳过 '+time(r.next_due)+' 这一次？'))return
    if(action==='suppress'&&!confirm('下次仍生成结果，但不投递到收件箱？'))return
    if(r.event_mode && action==='resume')return trigger(r,'event')
    const result=await move('/routines/control',{id:r.id,revision:r.revision,action})
    if(action==='run'){location.hash='inbox';notice('已开始手动执行，不改变下次时间。')}
    return result
  }
  async function trigger(r,mode) {
    const text=mode==='event'?'将只在两份文件内容改变时跟踪。启用前的资料不触发任务，原每周安排停止。确认启用？':
      '将停止监听资料更新，恢复每周安排。确认启用？'
    if(!confirm(text))return
    await move('/routines/trigger',{id:r.id,revision:r.revision,mode,confirmed:true})
  }
  async function change(g,action,step) {
    if(action==='end'&&!confirm('结束这个目标？这会永久停止跟踪并保留以往结果，不能恢复。'))return
    await move('/goals/change',{id:g.id,revision:g.revision,schedule_revision:plan(g.id)?.revision,action,step})
  }

  async function report(rowInfo) {
    const task=await request('/tasks/'+encodeURIComponent(rowInfo.task_id))
    if (!rowInfo.seen && rowInfo.status==='delivered') {
      await request('/inbox/read',{id:rowInfo.occurrence_id})
      await refresh()
    }
    const a=task.artifact
    if (!a) throw new Error('暂无结果。')
    const content=[el('p',time(rowInfo.due)+' · '+rowInfo.title),el('h3',a.summary)]
    for(const c of a.changes)content.push(el('p',c.field+'：'+c.previous+' → '+c.current))
    for(const gap of a.gaps)content.push(el('p',gap))
    for(const c of a.citations)content.push(el('div',(c.period==='previous'?'上期':'本期')+' · '+c.locator+'\n'+c.quote,'strip'))
    if (!data.device) content.push(controlsForReview(rowInfo.task_id))
    modal('报告详情',...content)
  }

  function controlsForReview(task) {
    return row(button('分步复核',async()=>{
      await move('/handoffs',{task_id:task})
      location.hash='inbox'
      notice('已加入收件箱的待我决定列表。')
    }))
  }

  function phase(g) {
    if(g.ended)return 'done'
    const r=plan(g.id)
    if(r){
      if(data.handoffs?.some(h=>h.state==='open' && recent(g.id).some(a=>a.task_id===h.task_id))) return 'decision'
      if(!r.enabled || recent(g.id)[0]?.status==='failed')return 'decision'
      if(recent(g.id)[0]?.status==='queued')return 'active'
      return 'ongoing'
    }
    if(g.paused)return 'decision'
    return g.steps.every(s=>s.done)?'done':'active'
  }

  function next(g) {
    if(g.ended)return '跟踪已结束，保留历史结果。'
    const r=plan(g.id)
    if (r) {
      if(data.handoffs?.some(h=>h.state==='open' && recent(g.id).some(a=>a.task_id===h.task_id)))return '请在收件箱核对出处和结论。'
      if(!r.enabled)return r.last==='source_unavailable'?'请检查资料来源，确认后恢复。':'已暂停，等待你恢复。'
      if(recent(g.id)[0]?.status==='queued')return '正在处理最新资料。'
      if(recent(g.id)[0]?.status==='failed')return '本次执行失败，请检查来源或修改要求。'
      return r.event_mode?'等待本机文件更新。':'下次执行 · '+time(r.next_due)+' 北京时间'
    }
    return g.paused?'已暂停，等待你恢复。':g.steps.find(s=>!s.done)?.label??'所有步骤已完成。'
  }

  function goalButtons(g,thread) {
    const r=plan(g.id)
    const actions=row()
    if(!actionsAllowed())return actions
    actions.append(button(g.pinned?'取消置顶':'置顶',()=>change(g,'pin')))
    if(!g.ended) {
      actions.append(button('调整要求',()=>adjust(g,thread)))
      if (thread) {
        const open=el('a','查看进度 →','plain')
        open.href=route(g.id)
        actions.append(open)
        return actions
      }
      if(r) {
        if(r.enabled&&!r.event_mode)actions.append(button('跳过一次',()=>control(r,'skip')))
        actions.append(button(r.enabled?'暂停':'恢复',()=>control(r,r.enabled?'pause':'resume')))
        actions.append(button('立即运行一次',()=>control(r,'run'),'solid'))
      }else actions.append(button(g.paused?'恢复':'暂停',()=>change(g,g.paused?'resume':'pause')))
      if (!r) actions.append(button('结束跟踪',()=>change(g,'end'),'danger'))
    }
    return actions
  }

  function historyItem(a) {
    const done=a.status==='delivered'
    const item=done?button('',()=>report(a),'entry'):el('div','','entry')
    const text=el('div')
    text.append(el('strong',a.title),el('p',time(a.due)+' · '+(statuses[a.status]??a.status)))
    item.append(text,el('span',done?a.seen?'查看 →':'未读 →':''))
    return item
  }

  function detail(g) {
    const pane=$('goal-detail')
    const back=el('a','← 全部目标','plain')
    back.href='#goals'
    const r=plan(g.id),activity=recent(g.id)
    const latest=activity.find(a=>a.status==='delivered')
    const overview=el('article','','panel paper')
    overview.append(el('div',(g.pinned?'已置顶 · ':'')+filters[phase(g)],'eyebrow'),el('h1',g.title),
      el('p',g.instructions || (r?methods[methodFor(r)]:'手动跟进')),el('div',next(g),'next-step'))
    if(r) {
      overview.append(el('p',describe(r)+' · 仅本人可见'))
      const info=el('details','','more-options')
      info.append(el('summary',r.input==='directory'?'来源 · 每次读取更新的文件':'来源 · 固定资料快照'),el('p',r.input==='directory'?'previous.txt 和 current.txt · 每次重新读取':'只读已选择的两期原文，不会自动添加新文件'))
      if(r.last==='source_unavailable')overview.append(el('p','最近读取失败。请先检查授权目录。'))
      overview.append(info)
    }
    overview.append(goalButtons(g))
    if(r&&actionsAllowed()&&!g.ended){
      const advanced=row(button('预演',async()=>{
        const result=await request('/routines/preview',{id:r.id})
        modal('预演安排',el('p',result.method),el('p',describe(r)+' · 结果仅送达本人。'),
          el('p','只读取已保存的规则，未访问资料或执行任务。'))
      }),button('另存为做法',()=>saveSkill(null,methodFor(r),g.title)))
      if(r.input==='directory')advanced.append(button(r.event_mode?'改为每周执行':'改为文件更新时执行',
        ()=>trigger(r,r.event_mode?'weekly':'event')))
      if(r.enabled&&!r.event_mode)advanced.append(button('下次不投递',()=>control(r,'suppress')))
      advanced.append(button('结束跟踪',()=>change(g,'end'),'danger'))
      const more=el('details','','more-options')
      more.append(el('summary','更多操作'),advanced)
      overview.append(more)
    }
    pane.replaceChildren(back,overview)
    const progress=el('article','','panel paper')
    if (r) {
      progress.append(el('h2','任务与进度'),el('p','读取两期原文 → '+methods[methodFor(r)]+' → 复核并送达收件箱'),
        el('p','已送达 '+activity.filter(a=>a.status==='delivered').length+' 份'))
      if(latest) {
        progress.append(el('h3','最近结果 · '+time(latest.due)))
        const summary=el('div','','strip')
        progress.append(summary)
        request('/tasks/'+latest.task_id).then(task=>{
          if(!summary.isConnected)return
          summary.append(el('strong',task.artifact.summary))
          for(const gap of task.artifact.gaps)summary.append(el('p',gap))
          for(const c of task.artifact.citations)summary.append(el('p',(c.period==='previous'?'上期':'本期')+' · '+c.quote.slice(0,160)))
          summary.append(row(button('查看完整出处',()=>report(latest))))
        }).catch(()=>{summary.textContent='暂时无法读取结果，请检查连接。'})
      }
    }else{
      progress.append(el('h2','任务 · '+g.steps.filter(s=>s.done).length+'/'+g.steps.length))
      for(const step of g.steps) {
        const check=button((step.done?'✓ ':'○ ')+step.label,()=>change(g,'step',step.id),'entry')
        check.disabled=Boolean(g.paused||g.ended||!actionsAllowed())
        progress.append(check)
      }
    }
    const history=el('article','','panel paper')
    history.append(el('h2','活动记录'))
    for (const entry of [...activity,...g.log].sort((a,b)=>(b.ts??b.due)-(a.ts??a.due))) {
      if (entry.ts)history.append(el('p',time(entry.ts)+' · '+(statuses[entry.action]??entry.action)))
      else history.append(historyItem(entry))
    }
    if(!activity.length&&!g.log.length)history.append(el('p','尚无执行记录。'))
    pane.append(progress,history)
    const linked=data.handoffs?.filter(h=>activity.some(a=>a.task_id===h.task_id))??[]
    if(linked.length) pane.append(el('a','待我决定 · 查看复核步骤','plain'))
    if(linked.length)pane.lastChild.href='#inbox'
  }

  function showGoals() {
    const [,id,token]=location.hash.split('/')
    const target=location.hash.startsWith('#goals/') && goal(id)
    $('goal-index').hidden=!!target
    $('goal-detail').hidden=!target
    if(target)detail(target)
    const list=$('goals-list'),tabs=$('filters')
    list.replaceChildren()
    tabs.replaceChildren()
    for (const [key,label] of Object.entries({all:'全部',...filters})){
      const count=data.goals.filter(g=>key==='all'||phase(g)===key).length
      const tab=button(label+' '+count,()=>{filter=key;showGoals()},'plain')
      tab.setAttribute('aria-pressed',String(key===filter))
      tabs.append(tab)
    }
    for (const g of data.goals.filter(g=>filter==='all'||phase(g)===filter)) {
      const item=el('a','','panel paper goal')
      item.href=route(g.id)
      const text=el('div')
      text.append(el('h3',(g.pinned?'◆ ':'')+g.title),el('p',next(g)))
      item.append(text,el('span',filters[phase(g)]+' →'))
      list.append(item)
    }
    if(!list.children.length)list.append(el('p',filter==='all'?'还没有目标。可以从主会话交办，或在这里写下想达成的结果。':'此分类下没有目标。','strip'))
    if (id==='save' && token && actionsAllowed() && !$('modal').open) {
      history.replaceState(null,'','#goals')
      request('/tasks/'+encodeURIComponent(token)).then(t=>{
        if (!t.artifact?.changes.length)throw new Error('请先完成一次有效对比。')
        choices(t)
      }).catch(e=>notice(e.message))
    }
  }

  function choices(task) {
    const fields=task.artifact.changes
    const method=fields.length===2?'both':fields[0].field==='交期'?'lead':'price'
    modal('以后怎样处理？',el('p',task.artifact.summary),el('p','单次任务已完成。保存做法不会自动安排执行。'),
      row(button('仅这一次',()=>$('modal').close()),button('只保存做法',()=>saveSkill(null,method,'资料对比')),
        button('安排跟踪',()=>track({task:task.task_id,text:task.text}),'solid')))
  }

  function create(thread) {
    modal('你希望做什么？',el('p','只做一次无需创建目标。持续工作需要确认来源、时间和范围。'),
      button('比较两份资料 · 只做一次',()=>{location.href='compare/'},'entry'),
      button('持续跟踪交期或报价',()=>track({thread}),'entry'),
      button('记录目标和步骤',()=>createManual(null,'',thread),'entry'))
  }

  function oneOff(text,thread,complete) {
    const parts=text.split(/本期[:：]?|这期[:：]?/)
    const prev=area(parts[0].split(/上期[:：]?/)[1]??'',2)
    const curr=area(parts[1]??'',2)
    const method=select(Object.entries(methods),parseIntent(text).method)
    const requestId=crypto.randomUUID()
    modal('比较两期资料',el('p','本机处理，不发给模型。两份资料请注明相同型号、数值和单位。'),
      field('比较项目',method),field('上期原文',prev),field('本期原文',curr),
      row(button('只比较一次',async()=>{
        validate(prev,curr)
        const result=await request('/goals/once',{thread,text:'比较'+methods[method.value],
          previous:{locator:'上期原文',quote:prev.value},current:{locator:'本期原文',quote:curr.value}},requestId)
        $('modal').close()
        complete(result.id)
        await refresh()
      },'solid')))
  }

  function chatCard(turn,thread) {
    const link=data.links?.find(x=>x.turn_id===turn.id)
    if(!link)return
    const card=el('article','','panel paper chat-card')
    if(link.kind==='goal') {
      const g=goal(link.target)
      if(!g)return
      const open=el('a',g.title+' →','goal-title')
      open.href=route(g.id)
      card.append(open,el('p',next(g)),goalButtons(g,thread))
    }else{
      card.textContent='正在读取本机对比…'
      async function load() {
        try {
          const t=await request('/tasks/'+link.target)
          if(!card.isConnected)return
          if(['queued','running'].includes(t.state)) {
            card.textContent='正在比较两期原文…'
            setTimeout(load,800)
            return
          }
          if(!t.artifact) {card.textContent='本次对比已停止或失败。';return}
          card.replaceChildren(el('h3',t.artifact.summary))
          for(const c of t.artifact.citations)card.append(el('p',c.locator+' · '+c.quote))
          for(const g of t.artifact.gaps)card.append(el('p',g))
          if(actionsAllowed()&&t.artifact.changes.length)card.append(row(button('以后照这次做',()=>choices(t))))
        } catch { card.textContent='暂时无法读取对比。' }
      }
      load()
    }
    return card
  }

  function intake(text,thread,done) {
    if (!thread || !can('tasks'))return false
    const tracking=/每周|每星期|持续跟踪|持续关注|定期跟踪|每逢|every friday|weekly/i.test(text)
    if (tracking && /交期|报价|价格|lead time|price/i.test(text) && actionsAllowed()) {
      track({thread,text}).catch(e=>notice(e.message))
      return true
    }
    if (/对比|比较|compare/i.test(text) && /上期|本期/.test(text) && can('submit')) {
      oneOff(text,thread,done)
      return true
    }
    return false
  }

  $('add-skill').onclick=()=>saveSkill()
  $('add-goal').onclick=()=>create()
  $('chat-goal').onclick=()=>create(data.mainThread)
  return {
    intake, chatCard, choices,
    fromTurn(turn,thread) { createManual(null,turn.prompt,thread) },
    render(state) {
      data=state
      $('add-goal').hidden=$('add-skill').hidden=!actionsAllowed()
      $('chat-goal').hidden=!actionsAllowed()
      $('skills').replaceChildren()
      const seen=new Set()
      for (const s of data.skills) {
        if(seen.has(s.id)||state.hidden.includes(s.id))continue
        seen.add(s.id)
        const item=el('article','','panel paper')
        item.append(el('h3',s.name),el('p',methods[s.method]+' · v'+s.version))
        if (actionsAllowed()) {
          const previous=data.skills.find(old=>old.id===s.id&&old.version===s.version-1)
          const actions=row(button('编辑',()=>saveSkill(s)),button('用于跟踪',()=>track({useSkill:s})))
          if (previous)actions.append(button('恢复 v'+previous.version,async ()=>{
            await move('/skills',{name:previous.name,method:previous.method,prior:{id:s.id,version:s.version}})
          }))
          item.append(actions)
        }
        $('skills').append(item)
      }
      if(!seen.size)$('skills').append(el('p','只保存常用做法。建立目标不需要先添加技能。'))
      showGoals()
      const unread=state.activity.filter(a=>a.status==='delivered'&&!a.seen).length
      $('unread').hidden=!unread
      $('unread').textContent=unread
      const reports=$('reports')
      reports.replaceChildren()
      if(!state.activity.length)reports.append(el('p','暂无报告。在目标里安排跟踪，或手动运行一次。','panel paper'))
      for (const a of state.activity)reports.append(historyItem(a))
    },
  }
}
