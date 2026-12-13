export interface Decoder {
  id:string
  location:'host-local'|'cloud'
  languages:readonly string[]
  ready:()=>boolean
  // Integer micro-units per clip, unknown metering is ineligible.
  cost?:number
  decode(audio:Uint8Array,signal:AbortSignal):Promise<{text:string,confidence?:number}>
}
export type Strategy = 'fallback'|'router'|'cascade'|'parallel_ensemble'
export type Policy = { strategy:Strategy, sources:Array<Policy|string> }
export interface SpeechRequest {
  language:string
  online:boolean
  granted:(provider:Decoder)=>boolean
  current:()=>boolean
  signal:AbortSignal
  deadlineMs:number
  maxCost:number
  maxCalls:number
  concurrency:number
  provisional?:(text:string)=>void
}
export class PolicyError extends Error {
  constructor(readonly code:'invalid_policy'|'unavailable'|'cancelled'|'over_budget'|'timeout'|'stale'|'denied') {
    super(code)
  }
}
type Candidate={text:string,provider:string,confidence?:number}
type Outcome={selected:Candidate,choices:Candidate[]}

function validate(policy:Policy,providers:Map<string,Decoder>,stack=new Set<Policy>()) {
  if (!policy || stack.has(policy) || stack.size>=4 || !['fallback','router','cascade','parallel_ensemble'].includes(policy.strategy)
    || !Array.isArray(policy.sources) || policy.sources.length<1 || policy.sources.length>8
    || (policy.strategy==='cascade' && policy.sources.length!==2)) throw new PolicyError('invalid_policy')
  stack.add(policy)
  for (const source of policy.sources) {
    if (typeof source==='string') {
      if (!providers.has(source)) throw new PolicyError('invalid_policy')
    } else validate(source,providers,stack)
  }
  stack.delete(policy)
}

function critical(text:string) {
  return {
    negation:text.match(/别|不|仅|只|禁止|取消|\b(no|not|only|never)\b/gi)?.join('')??'',
    numbers:text.match(/[零〇一二三四五六七八九十百千万两\d.:]+/g)?.join('|')??'',
    actions:text.match(/(?:发给|发送|转给|付款|拟稿|提醒|购买|删除)\s*[^，。！,!?\n]{0,16}/g)?.join('|')??'',
  }
}

export async function recognize(policy:Policy,decoders:Decoder[],audio:Uint8Array,request:SpeechRequest) {
  const registry=new Map(decoders.map(d=>[d.id,d]))
  if (registry.size!==decoders.length || !Number.isSafeInteger(request.maxCost) || request.maxCost<0 ||
      !Number.isInteger(request.maxCalls) || request.maxCalls<1 || request.maxCalls>16 ||
      !Number.isInteger(request.concurrency) || request.concurrency<1 || request.concurrency>8 ||
      !Number.isSafeInteger(request.deadlineMs) || request.deadlineMs<1 || request.deadlineMs>120000) {
    throw new PolicyError('invalid_policy')
  }
  validate(policy,registry)
  const started=performance.now()
  const deadline=new AbortController()
  const timer=setTimeout(()=>deadline.abort(),request.deadlineMs)
  const signal=AbortSignal.any([deadline.signal,request.signal])
  let calls=0,spent=0,active=0
  const pending:Array<()=>void>=[]
  const ensure=()=>{
    if(request.signal.aborted)throw new PolicyError('cancelled')
    if(deadline.signal.aborted)throw new PolicyError('timeout')
    if(!request.current())throw new PolicyError('stale')
  }
  const allowed=(d:Decoder)=>{
    try { return (d.location==='host-local'||d.location==='cloud' && request.online) && request.granted(d) }
    catch { return false }
  }
  const eligible=(d:Decoder)=>{
    try {
      return allowed(d) && d.ready() && (d.languages.includes(request.language) || d.languages.includes('auto'))
        && Number.isSafeInteger(d.cost) && d.cost!>=0
    } catch { return false }
  }
  async function call(d:Decoder):Promise<Outcome> {
    ensure()
    if (!eligible(d)) throw new PolicyError('unavailable')
    if (active>=request.concurrency) await new Promise<void>(resolve=>pending.push(resolve))
    active++
    try {
      ensure()
      if (!eligible(d)) throw new PolicyError('denied')
      if (calls>=request.maxCalls || spent+d.cost!>request.maxCost) throw new PolicyError('over_budget')
      spent+=d.cost!
      calls++
      // Provider errors and metadata can contain private, nested diagnostics.
      // Only explicitly selected fields may leave this boundary.
      let selected:Candidate
      try {
        const {text,confidence}=await d.decode(audio,signal)
        selected={provider:d.id,text:typeof text==='string'?text.trim():'',
          confidence:Number.isFinite(confidence)?confidence:undefined}
      } catch {
        ensure()
        throw new PolicyError('unavailable')
      }
      ensure()
      if(!allowed(d))throw new PolicyError('denied')
      if (!selected.text)throw new PolicyError('unavailable')
      return {selected,choices:[selected]}
    } finally {
      active--
      pending.shift()?.()
    }
  }

  async function run(node:Policy|string):Promise<Outcome> {
    ensure()
    if(typeof node==='string')return call(registry.get(node)!)
    const sources=[...node.sources]
    if(node.strategy==='parallel_ensemble') {
      const results=await Promise.allSettled(sources.map(run))
      ensure()
      const choices=results.flatMap(result=>result.status==='fulfilled'?result.value.choices:[])
      if(!choices.length)throw new PolicyError('unavailable')
      return {selected:choices[0],choices}
    }
    if(node.strategy==='cascade') {
      const rough=await run(sources[0])
      ensure()
      if(!allowed(registry.get(rough.selected.provider)!))throw new PolicyError('denied')
      request.provisional?.(rough.selected.text)
      ensure()
      try {
        const final=await run(sources[1])
        return {selected:final.selected,choices:[...rough.choices,...final.choices]}
      } catch {
        ensure()
        return rough
      }
    }
    if(node.strategy==='router') {
      const rank=(s:Policy|string)=>{
        if (typeof s!=='string')return 2
        const d=registry.get(s)!
        return Number(!d.languages.includes(request.language))*4+Number(d.location==='cloud')*2
      }
      sources.sort((a,b)=>rank(a)-rank(b) ||
        (typeof a==='string' && typeof b==='string' ? (registry.get(a)!.cost??Infinity)-(registry.get(b)!.cost??Infinity) : 0))
    }
    let failure=new PolicyError('unavailable')
    for(const source of sources) {
      ensure()
      try {return await run(source)} catch(error) {
        ensure()
        if (error instanceof PolicyError) failure=error
      }
    }
    throw failure
  }

  let aborted:()=>void
  const interrupt=new Promise<never>((_,reject)=>{
    aborted=()=>reject(new PolicyError(request.signal.aborted?'cancelled':'timeout'))
    signal.addEventListener('abort',aborted,{once:true})
  })
  try {
    const result=await Promise.race([run(policy),interrupt])
    ensure()
    if(result.choices.some(c=>!allowed(registry.get(c.provider)!)))throw new PolicyError('denied')
    const fields=result.choices.map(c=>critical(c.text))
    const disputed=(['negation','numbers','actions'] as const).filter(k=>new Set(fields.map(f=>f[k])).size>1)
    return {...result,disputed,requiresConfirmation:true,calls,spent,elapsedMs:performance.now()-started}
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort',aborted!)
  }
}
