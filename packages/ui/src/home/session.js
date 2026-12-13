// The HTTPS device entry is a different origin. Tokens never enter JS storage.
export const pairedOrigin = document.documentElement.dataset.device === 'true'
let rotating
export function rotate() {
  if (!rotating) {
    const renew = async () => {
      const options = {credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000)}
      const current = await fetch('/api/v1/weave/auth/session',options)
      if (current.ok) return true
      const reply = await fetch('/api/v1/weave/auth/refresh',{...options,method:'POST',body:'{}',
        headers:{'Content-Type':'application/json'}})
      return reply.ok
    }
    const work=navigator.locks ? navigator.locks.request('weave.refresh',renew) : renew()
    rotating=work.finally(()=>{rotating=null})
  }
  return rotating
}

export async function authorized(path, options) {
  const response = await fetch(path,options)
  if (response.status !== 401 || !pairedOrigin) return response
  if (await rotate()) return fetch(path,options)
  location.replace('/weave/pair/')
  throw new Error('此设备需要重新配对。')
}
