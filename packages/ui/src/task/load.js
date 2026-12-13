// Keep the form and any pasted material in the same document on a failed import.
const retry = document.getElementById('retry-load')
const message = document.getElementById('startup-message')
const reload = document.getElementById('reload-page')
let attempt = 0

async function load() {
  retry.hidden = true
  message.textContent = '正在准备资料对比…'
  const url = new URL('./app.js', import.meta.url)
  if (attempt) url.searchParams.set('retry', String(attempt))
  attempt++
  try {
    await import(url.href)
    document.getElementById('startup').hidden = true
  } catch {
    message.textContent = '资料对比加载失败。已保留输入，请检查连接后重试。'
    retry.hidden = false
    reload.hidden = attempt < 2
  }
}

retry.onclick = load
load()
