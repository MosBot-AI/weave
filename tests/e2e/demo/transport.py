"""Run a native Swift client and local ASR with temporary DSH device credentials."""
import base64
import json
import os
import shutil
import subprocess
import tempfile
import wave
from pathlib import Path

from playwright.sync_api import expect, sync_playwright
from verify import ARCHIVE, OUT, ROOT, web
from devices import certificate
from assistant import login_page


def run():
    with tempfile.TemporaryDirectory(prefix='weave-wire-') as tmp,sync_playwright() as pw:
        home=Path(tmp)
        env={'HOME':tmp,'DSH_HOME':str(home/'profile'),'PATH':os.environ['PATH']}
        config,spki=certificate(home)
        # Issue a short-lived leaf with the serverAuth usage required by Apple platforms.
        ca=home/'ca.pem'
        private=home/'ca.key'
        csr=home/'test.csr'
        ext=home/'test.ext'
        ext.write_text('subjectAltName=IP:127.0.0.1\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\nkeyUsage=digitalSignature,keyEncipherment\n')
        subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','2','-subj','/CN=Weave test CA',
                        '-addext','basicConstraints=critical,CA:TRUE','-keyout',str(private),'-out',str(ca)],
                       check=True,stderr=subprocess.DEVNULL)
        subprocess.run(['openssl','req','-new','-key',config['keyFile'],'-subj','/CN=127.0.0.1','-out',str(csr)],check=True)
        subprocess.run(['openssl','x509','-req','-in',str(csr),'-days','1','-CA',str(ca),'-CAkey',str(private),
                        '-CAcreateserial','-extfile',str(ext),'-out',config['certFile']],check=True,stderr=subprocess.DEVNULL)
        der=home/'test.der'
        subprocess.run(['openssl','x509','-in',str(ca),'-outform','DER','-out',str(der)],check=True)
        patch=home/'gateway.yml'
        patch.write_text(json.dumps([{'id':'weave','config':{'mobile':{'gateway':config}}}]))
        models=home/'profile/speech-to-text/sensevoice/models'
        models.parent.mkdir(parents=True)
        models.symlink_to(Path.home()/'.dsh/speech-to-text/sensevoice/models',target_is_directory=True)
        archive=home/ARCHIVE.name
        shutil.copyfile(ARCHIVE,archive)
        subprocess.run(['dsh','web','--help'],env=env,cwd=home,check=True,stdout=subprocess.DEVNULL)
        subprocess.run(['dsh','plugin','--profile','web','add',str(archive),'--ignore-scripts'],
                       cwd=home,env=env,check=True,timeout=120)
        browser=pw.chromium.launch(channel='chrome',headless=True,args=['--ignore-certificate-errors-spki-list='+spki])
        try:
            with web(home,env,('--patch',str(patch))) as (login,base):
                owner=login_page(browser,login,base)
                def invitation(grants):
                    result=owner.request.post(base+'/api/v1/weave/auth/invitations',headers={'Origin':base},
                        data={'name':'fixture','grants':grants})
                    assert result.ok,result.status
                    return result.json()['code']
                cli=subprocess.run([str(OUT/'weave-client'),config['origin'],str(der)],
                    input=invitation(['tasks','submit'])+'\n',text=True,capture_output=True,timeout=40,cwd=home)
                if cli.returncode:
                    print('Swift failed',cli.stdout[:100],cli.returncode,cli.stderr.splitlines()[0][:120] if cli.stderr else '')
                    raise RuntimeError('Swift client verification failed')
                print(cli.stdout.strip())
                page=browser.new_page()
                page.goto(config['origin']+'/weave/pair/')
                page.fill('input[name=code]',invitation(['chat','speech']))
                page.click('#join button')
                expect(page.locator('#online')).to_have_text('已连接')
                with wave.open(str(ROOT/'.weave/audio/1.wav')) as wav:
                    pcm=wav.readframes(wav.getnframes())
                for client in [page,owner]:
                    events=client.evaluate("""source=>new Promise((resolve,reject)=>{
                      const audio=Uint8Array.from(atob(source),c=>c.charCodeAt(0))
                      const ws=new WebSocket(location.origin.replace(/^http/,'ws')+'/api/v1/weave/voice/stream')
                      const timeout=setTimeout(()=>reject(new Error('recognition timeout')),30000)
                      const log=[]
                      let i=0
                      ws.onopen=()=>ws.send(JSON.stringify({type:'start',location:'host-local',version:1,
                        format:{codec:'pcm16le',channels:1,sampleRate:16000}}))
                      ws.onerror=()=>reject(new Error('upgrade failed'))
                      ws.onmessage=e=>{
                        const msg=JSON.parse(e.data)
                        if(msg.type==='error')return reject(new Error(msg.code))
                        if(msg.type==='started' || msg.type==='ack'){
                          const offset=i*3200
                          if(offset+3200>audio.length){ws.send(JSON.stringify({type:'finish',last:i}));return}
                          const buf=new Uint8Array(3204)
                          new DataView(buf.buffer).setUint32(0,++i)
                          buf.set(audio.slice(offset,offset+3200),4)
                          return setTimeout(()=>ws.send(buf),100)
                        }
                        if(msg.text)log.push(msg.type)
                        if(msg.type==='asr_final')ws.send(JSON.stringify({type:'confirm',revision:msg.revision}))
                        if(msg.type==='confirmed'){clearTimeout(timeout);resolve(log);ws.close()}
                      }
                    })""",base64.b64encode(pcm).decode())
                    assert 'asr_partial' in events and events[-2:]==['asr_final','confirmed'],events
                    print('PASS synthetic PCM frames through a real local recognizer',events)
        finally:
            browser.close()


if __name__=='__main__':
    run()
