export function workbench({$,el,button,modal,request,refresh,notice,weekly}) {
  let current,tab='reports'
  const controls=(...nodes)=>{const n=el('div','','actions');n.append(...nodes);return n}
  const label=(text,node)=>{const l=el('label',text);l.append(node);return l}
  const can=key=>!current.device || current.device.grants.includes(key)
  async function write(path,body) {
    await request(path,body)
    $('modal').close()
    await refresh()
  }
  function draft(body,old) {
    const name=el('input')
    name.placeholder='例如，项目进度邮件'
    name.value=old?.payload.target??''
    const text=el('textarea')
    text.rows=8
    text.maxLength=8000
    text.value=body
    modal('审阅草稿',label('用途或对象',name),label('草稿正文',text),
      el('p','只保存到本机待决定列表。确认有效期 1 小时，不会向外发送。'),
      controls(button('加入待决定',async()=>{
        if (!text.value.trim()||!name.value.trim())throw new Error('请填好草稿和用途。')
        await write('/approvals',{body:text.value,target:name.value,prior:old?{id:old.id,revision:old.revision}:undefined})
        tab='decisions'
        location.hash='inbox'
        showTabs()
      },'solid')))
  }
  function approval(ticket) {
    const a=ticket.payload
    const nodes=[el('p','用途 · '+a.target),el('div',a.body,'strip'),
      el('p','本机草稿 · 第 '+ticket.revision+' 版 · '+new Date(ticket.expires).toLocaleString()+' 到期。确认不代表授权外发。')]
    if(ticket.state==='pending'){
      const resolve=approve=>write('/approvals/resolve',{id:ticket.id,revision:ticket.revision,digest:ticket.digest,approve})
      nodes.push(controls(button('修改并重新核对',()=>draft(a.body,ticket)),button('拒绝',()=>resolve(false)),button('确认',()=>resolve(true),'solid')))
    }
    if(ticket.state==='unknown')nodes.push(el('p','尚未核实回执，已阻止重复提交。'))
    modal('草稿详情',...nodes)
  }
  function handoff(flow) {
    const items=[el('p','仅当两项复核都完成，才会生成一份汇总。每个步骤都由你决定。')]
    for(const step of flow.steps) {
      const item=el('div','','strip')
      item.append(el('strong',step.expected),el('p','负责人 · '+(step.assignee==='local-owner'?'我':step.assignee)+' · 截止 '+new Date(step.deadline).toLocaleString()))
      if(step.output)item.append(el('p',step.output))
      if(step.status!=='done') {
        const result=el('textarea')
        result.placeholder='填写复核结论或待补内容'
        const submit=action=>write('/handoffs/settle',{id:step.step,revision:step.revision,action,output:result.value})
        const actions=controls(button('确认完成',()=>submit('complete'),'solid'))
        if(step.status==='pending')actions.prepend(button('退回补充',()=>submit('return')))
        item.append(result,actions)
      }
      items.push(item)
    }
    if(flow.result)items.push(el('div',flow.result,'strip'))
    modal('复核任务',...items)
    request('/tasks/'+flow.task_id).then(task=>{
      const a=task.artifact
      items[0].textContent=a.summary+'\n'+a.citations.map(c=>c.quote).join('\n')
    }).catch(()=>items[0].textContent='当前无法回看原文。')
  }

  function showTabs() {
    if(!current)return
    const ids={reports:'收件箱',activity:'活动',decisions:'待我决定',suggestions:'建议'}
    if(current.device)delete ids.decisions
    if(!can('manage'))delete ids.suggestions
    if(!Object.hasOwn(ids,tab))tab='reports'
    const nav=$('work-tabs')
    nav.replaceChildren()
    for (const [key,name] of Object.entries(ids)) {
      const control=button(name,()=>{tab=key;showTabs()},'plain')
      control.setAttribute('aria-pressed',String(tab===key))
      nav.append(control)
    }
    const list=$('work-items')
    list.replaceChildren()
    $('reports').hidden=tab!=='reports'
    if(tab==='reports')return
    if(tab==='activity') {
      for (const a of current.activity) {
        const item=el('a','','entry')
        item.href='#goals/'+a.routine_id
        const body=el('div')
        const explanation={
          queued:'已领取，正在对比',delivered:'仅发送到本机收件箱',failed:'任务失败，请检查来源',
          missed:'主机未及时运行，按离线设置跳过',cancelled:'用户停止了任务',muted:'这一次只保留结果',
          held:'按暂停或取消投递的要求保留',skipped:'只跳过这一次',source_unavailable:'资料暂时不可用，已暂停',
        }
        body.append(el('strong',a.title),el('p',new Date(a.due).toLocaleString()+' · '+(explanation[a.status]??a.status)))
        item.append(body)
        list.append(item)
      }
    }
    if(tab==='decisions') {
      const phases={pending:'待确认',approved:'已确认',denied:'已拒绝',expired:'已过期',revoked:'已撤销',
        submitting:'正在提交',unknown:'待核对回执',delivered:'已收到回执'}
      for(const ticket of current.approvals??[]) {
        list.append(button(ticket.payload.target+' · '+(phases[ticket.state]??ticket.state),()=>approval(ticket),'entry'))
      }
      for(const flow of current.handoffs??[]) {
        list.append(button('资料复核 · '+flow.steps.filter(s=>s.status==='done').length+' / '+flow.steps.length+' 已完成',()=>handoff(flow),'entry'))
      }
    }
    if(tab==='suggestions') {
      list.append(el('p','这些建议没有开始执行。确认来源和时间后才会跟踪。','strip'))
      let cancelled=[]
      try {cancelled=JSON.parse(localStorage.getItem('weave.dismissed')||'[]')} catch {}
      request('/tasks').then(({tasks})=>{
        if(tab!=='suggestions')return
        const available=tasks.filter(t=>t.artifact?.changes.length &&
          !cancelled.includes(t.task_id) && !current.routines.some(r=>r.input===t.task_id) &&
          !current.activity.some(a=>a.task_id===t.task_id)).slice(0,3)
        for(const t of available) {
          const item=el('article','','panel paper')
          item.append(el('h3','要继续关注这次变化吗？'),el('p',t.artifact.summary),controls(
            button('忽略',()=>{
              cancelled.push(t.task_id)
              try { localStorage.setItem('weave.dismissed',JSON.stringify(cancelled.slice(-200))) } catch {}
              item.remove()
            }),button('查看建议',()=>weekly.choices(t))))
          list.append(item)
        }
        if(!available.length)list.append(el('p','没有待处理建议。','panel'))
      }).catch(()=>{if(tab==='suggestions')notice('无法读取最近结果。')})
      return
    }
    if (!list.children.length)list.append(el('p',tab==='decisions'?'暂时没有待决定的内容。':'尚无活动。','panel paper'))
  }

  const search=$('find-note')
  let seq=0
  async function filterNotes() {
    const n=++seq
    const query=search.value.trim()
    const notes=query?(await request('/memory/search',{query})).notes:current.memory
    if (n!==seq)return
    const ids=new Set(notes.map(x=>x.id))
    for(const node of $('notes').querySelectorAll('[data-note]')) node.hidden=!ids.has(node.dataset.note)
    $('no-matches').hidden=!query||notes.length>0
  }
  search.oninput=()=>filterNotes().catch(()=>notice('检索失败，请重新输入。'))
  function exchange() {
    const format=el('select')
    format.add(new Option('Markdown','markdown'))
    format.add(new Option('JSONL','jsonl'))
    const file=el('input')
    file.type='file'
    file.accept='.jsonl,.md'
    const download=button('导出记忆', async()=>{
      const {content}=await request('/memory/export',{format:format.value})
      const link=el('a')
      link.href=URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'}))
      link.download='weave-memory.'+(format.value==='markdown'?'md':'jsonl')
      link.click()
      setTimeout(()=>URL.revokeObjectURL(link.href),1000)
    })
    const apply=button('导入修改',async()=>{
      const selected=file.files[0]
      if(!selected||selected.size>200000)throw new Error('请选择不超过 200 KB 的已导出文件。')
      if(!confirm('只更新相同修订的记忆正文，遇到冲突将取消整批导入。确定继续？'))return
      const result=await request('/memory/import',{content:await selected.text(),format:format.value})
      $('modal').close()
      await refresh()
      notice('已更新 '+result.id+' 条记忆。')
    },'solid')
    modal('导出或更新记忆',el('p','仅导出当前有效的记忆。文件含私人内容，请妥善保存。编辑正文时保留原标识和修订。'),
      label('格式',format),controls(download),label('更新已导出的文件',file),controls(apply))
  }
  $('exchange').onclick=exchange
  return {draft, render(state) {
    current=state
    if(location.hash==='#inbox')showTabs()
    if(search.value && location.hash==='#memory')filterNotes().catch(()=>notice('检索失败。'))
  }}
}
