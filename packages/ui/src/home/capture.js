// 100ms PCM16 frames. A stop command flushes the last complete 10ms block.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.pcm=new Int16Array(1600)
    this.pos=0
    this.live=true
    this.port.onmessage=()=>{
      this.live=false
      if(this.pos>=160)this.flush()
      this.port.postMessage(null)
    }
  }
  flush() {
    const frame=this.pcm.slice(0,this.pos)
    this.port.postMessage(frame.buffer,[frame.buffer])
    this.pos=0
  }
  process(inputs) {
    if(!this.live)return false
    for(const sample of inputs[0]?.[0]??[]) {
      this.pcm[this.pos++]=Math.round(Math.max(-1,Math.min(1,sample))*32767)
      if(this.pos===this.pcm.length)this.flush()
    }
    return true
  }
}
registerProcessor('weave-capture',Capture)
