import { authorized } from './session.js'

const labels = {
  tasks:'查看全部对比任务、草稿和原文',submit:'创建、编辑和停止对比任务',
  reports:'查看技能、例程和收件箱',manage:'修改技能、安排和执行例程',speech:'在主机转写录音',
  chat:'查看、删除对话并使用模型额度',memory:'读写全部记忆、偏好和词典',
}
const requires={submit:'tasks',reports:'tasks',manage:'reports',speech:'chat'}
export function devicesPanel({ $,el,button,request,modal,notice }) {
  let loading=false
  const target=$('devices')
  async function load() {
    if (loading) return
    loading=true
    try {
      const data=await request('/auth/devices')
      const title=el('h2','设备连接')
      const row=el('div','','between')
      row.append(title)
      target.replaceChildren(row)
      if (data.origin) {
        row.append(button('配对设备',()=>invite(data.origin)))
        target.append(el('p','手机入口 · '+data.origin+'/weave/pair/'))
      } else {
        target.append(el('p','当前仅限本机。配置受信任的 HTTPS 设备入口后即可配对。不会把 DSH 主人权限授予手机。'))
      }
      for (const device of data.devices) {
        const card=el('div','','device')
        const title=el('div','','between')
        title.append(el('strong',device.name), button('撤销访问', async()=>{
          if (!confirm('撤销这台设备的访问并断开当前连接？')) return
          const res=await authorized('/api/v1/weave/auth/devices/'+encodeURIComponent(device.id),{method:'DELETE',redirect:'error'})
          if (!res.ok) throw new Error('撤权失败，请刷新重试。')
          await load()
          notice('访问已撤销。')
        },'plain danger'))
        card.append(title,el('p',device.grants.map(key=>labels[key]).join('、')))
        target.append(card)
      }
    } finally { loading=false }
  }
  function invite(origin) {
    const form=el('form')
    const name=el('input')
    name.placeholder='例如，我的手机'
    name.maxLength=60
    const label=el('label','设备名称')
    label.append(name)
    form.append(label,el('p','请只选择这台设备需要的权限。撤权后已复制到设备的内容无法远程擦除。'))
    const boxes={}
    for (const [key,label] of Object.entries(labels)) {
      const box=boxes[key]=el('input')
      box.type='checkbox'
      box.checked=key==='tasks'
      box.onchange=()=>{
        if (box.checked) {
          for (let dep=requires[key];dep;dep=requires[dep]) boxes[dep].checked=true
        } else {
          for (const other of Object.keys(boxes)) {
            for (let dep=requires[other];dep;dep=requires[dep]) if (dep===key) boxes[other].checked=false
          }
        }
      }
      const row=el('label',label,'option')
      row.prepend(box)
      form.append(row)
    }
    const make=button('生成配对码',async ()=>{
      const grants=Object.keys(boxes).filter(key=>boxes[key].checked)
      if (!name.value.trim() || !grants.length) throw new Error('请填写设备名称并选择权限。')
      const result=await request('/auth/invitations',{name:name.value.trim(),grants})
      const code=el('div',result.code,'pair-code')
      const copy=button('复制配对码',async()=>{ await navigator.clipboard.writeText(result.code);copy.textContent='已复制' })
      modal('一次性配对码',el('p','在目标设备打开 '+origin+'/weave/pair/ 并输入下方配对码。'),code,
        el('p','有效期至 '+new Date(result.expires).toLocaleTimeString()+'，请勿转发。'),copy)
      $('modal').addEventListener('close',()=>{ $('modal-body').replaceChildren();load().catch(()=>{}) },{once:true})
    },'solid')
    form.onsubmit=e=>{e.preventDefault();make.click()}
    form.append(make)
    modal('配对设备',form)
  }
  return {load}
}
