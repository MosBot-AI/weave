export async function liveInput(stream, signal, caption, finished, fail, model) {
  const ctx=new AudioContext({sampleRate:16000})
  let source, node, socket, seq=0, through=0, sent=0, utterance, stopped=false, done=false
  let finishing=false, attempts=0, timeout
  const queue=new Map()
  const closeAudio=()=>{
    source?.disconnect()
    node?.disconnect()
    for(const t of stream.getTracks())t.stop()
    if(ctx.state!=='closed')ctx.close().catch(()=>{})
  }
  const end=()=>{
    if(done)return
    done=true
    clearTimeout(timeout)
    closeAudio()
    queue.clear()
    if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify({type:'cancel'}))
    socket?.close()
  }
  const reject=()=>{end();fail(new Error('实时输入已中止。原草稿保留，可切回整段识别。'))}
  signal.addEventListener('abort',end,{once:true})
  try {
    if(ctx.sampleRate!==16000||!ctx.audioWorklet)throw new Error('当前浏览器不支持实时输入。')
    await ctx.audioWorklet.addModule('./capture.js')
    if(signal.aborted) { end();return }
    node=new AudioWorkletNode(ctx,'weave-capture')
    source=ctx.createMediaStreamSource(stream)
    const mute=ctx.createGain()
    mute.gain.value=0
    source.connect(node).connect(mute).connect(ctx.destination)
    await ctx.resume()
  } catch (e) {end();throw e}
  const send=data=>socket.send(JSON.stringify(data))
  function drain() {
    if(done||socket.readyState!==WebSocket.OPEN||!utterance||!accepted)return
    while(sent<seq && sent-through<10)socket.send(queue.get(++sent))
    if(stopped && through===seq && !finishing){
      if(!seq)return reject()
      finishing=true
      send({type:'finish',last:seq})
    }
  }
  node.port.onmessage=({data})=>{
    if(done)return
    if(data===null){
      stopped=true
      closeAudio()
    }else{
      const bytes=new Uint8Array(4+data.byteLength)
      new DataView(bytes.buffer).setUint32(0,++seq)
      bytes.set(new Uint8Array(data),4)
      queue.set(seq,bytes)
      if(queue.size>100)return reject()
    }
    drain()
  }
  let accepted=false
  function connect() {
    if(signal.aborted||done)return
    accepted=false
    socket=new WebSocket(location.origin.replace(/^http/,'ws')+'/api/v1/weave/voice/stream')
    socket.onopen=()=>{
      if(utterance)send({type:'resume',utterance_id:utterance})
      else send({type:'start',version:1,location:'host-local',model,format:{codec:'pcm16le',sampleRate:16000,channels:1}})
    }
    socket.onmessage=event=>{
      if(done)return
      const m=JSON.parse(event.data)
      if(m.type==='error')return reject()
      if(m.type==='started'||m.type==='resumed') {
        utterance=m.utterance_id
        accepted=true
        sent=m.through
        finishing=m.phase!=='recording'
      }
      if(m.type==='started'||m.type==='resumed'||m.type==='ack') {
        while(through<m.through)queue.delete(++through)
        drain()
      }
      if(m.type==='asr_partial'&&!stopped)caption(m.text)
      if(m.type==='asr_final') {
        finished(m.text,()=>{
          if(socket.readyState===WebSocket.OPEN)send({type:'confirm',revision:m.revision})
          done=true
          queue.clear()
          socket.close()
        })
      }
    }
    socket.onclose=()=>{
      if(done||signal.aborted)return
      if(!utterance||++attempts>3)return reject()
      timeout=setTimeout(connect,400*attempts)
    }
  }
  connect()
  return {stop:()=>{ if(!stopped)node.port.postMessage('stop') }}
}
