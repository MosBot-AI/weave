"""T22. Observe browser and Node socket attempts with all model assets preloaded."""
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright, expect
from verify import ARCHIVE, ROOT, web


def run():
    with tempfile.TemporaryDirectory(prefix='weave-private-') as tmp, sync_playwright() as pw:
        home=Path(tmp)
        profile=home/'dsh'
        models=profile/'speech-to-text/sensevoice/models'
        models.parent.mkdir(parents=True)
        models.symlink_to(Path.home()/'.dsh/speech-to-text/sensevoice/models',target_is_directory=True)
        env={'HOME':tmp,'DSH_HOME':str(profile),'PATH':os.environ['PATH'],'DSH_TELEMETRY_DISABLED':'1'}
        path=home/ARCHIVE.name
        shutil.copyfile(ARCHIVE,path)
        subprocess.run(['dsh','web','--help'],cwd=home,env=env,check=True,stdout=subprocess.DEVNULL)
        subprocess.run(['dsh','plugin','--profile','web','add',str(path),'--ignore-scripts'],cwd=home,env=env,check=True,timeout=120)
        guard=home/'guard.cjs'
        shutil.copyfile(Path(__file__).with_name('guard.cjs'),guard)
        sentinel=home/'attempts'
        env.update({'WEAVE_SENTINEL':str(sentinel),'NODE_OPTIONS':'--require='+str(guard)})
        controlled=subprocess.run(['node','-e',"require('node:net').connect(443,'test.invalid')"],env=env,cwd=home,
                                  stderr=subprocess.DEVNULL,timeout=10)
        assert controlled.returncode!=0 and sentinel.read_text()=='blocked\n'
        sentinel.write_text('')
        browser=pw.chromium.launch(channel='chrome',headless=True)
        attempts=[]
        with web(home,env) as (login,base):
            page=browser.new_page(service_workers='block')
            def route(r):
                host=urlparse(r.request.url).hostname
                if host and host!='127.0.0.1':
                    attempts.append(1)
                    r.abort()
                else:
                    r.continue_()
            page.route('**/*',route)
            try:
                page.goto(login,wait_until='domcontentloaded')
            except Exception:
                raise RuntimeError('DSH sign-in failed') from None
            page.goto(base+'/weave/')
            expect(page.locator('#online')).to_have_text('本机已连接')
            for _ in range(50):
                if page.request.get(base+'/api/v1/weave/home').json()['speech'] in ['standby','ready']:
                    break
                time.sleep(.2)
            page.reload()
            expect(page.locator('#online')).to_have_text('本机已连接')
            page.set_input_files('#file',str(ROOT/'.weave/audio/1.wav'))
            expect(page.locator('#voice-preview')).to_be_visible(timeout=60000)
            page.click('#confirm')
            draft=page.locator('#prompt').input_value()
            assert draft
            # Disconnect this Chrome context only, leaving the owner's network untouched.
            page.context.set_offline(True)
            page.click('a[href="#settings"]')
            expect(page.locator('#online')).to_contain_text('离线')
            page.click('#primary-link')
            expect(page.locator('#prompt')).to_have_value(draft)
            page.context.set_offline(False)
            expect(page.locator('#online')).to_have_text('本机已连接',timeout=18000)
            expect(page.locator('#prompt')).to_have_value(draft)
            assert not page.request.get(base+'/api/v1/weave/home').json()['turns']
            print('PASS T22 disconnected browser retained the draft without submitting on reconnect')
            page.click('#ideas a[href="compare/"]')
            page.click('#submit')
            expect(page.locator('#status')).to_have_text('已完成',timeout=15000)
            page.reload()
            expect(page.locator('.citation')).to_have_count(2)
            page.close()
        browser.close()
        blocked=sentinel.read_text().count('blocked')
        print('Offline: non-loopback attempts from browser',len(attempts),'and guarded Node sockets',blocked)
        assert not attempts and not blocked


if __name__=='__main__':
    run()
