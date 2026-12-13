import { rotate } from './session.js'
const form=document.getElementById('join')
const message=document.getElementById('message')
const button=form.querySelector('button')
button.disabled=true
const enter=()=>location.replace('/weave/')
form.onsubmit=async event=>{
  event.preventDefault()
  button.disabled=true
  try {
    const code=form.elements.code.value.trim()
    form.reset()
    const res=await fetch('/api/v1/weave/auth/pair',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({code}),credentials:'same-origin',signal:AbortSignal.timeout(12000),redirect:'error'})
    if (res.ok) return enter()
    message.textContent='配对码无效、过期或已使用。请重新生成。'
  } catch { message.textContent='连接中断，请检查网络。' }
  finally { button.disabled=false }
}
rotate().then(valid=>{if (valid) enter()}).catch(()=>{message.textContent='无法连接主机。'}).finally(()=>{button.disabled=false})
