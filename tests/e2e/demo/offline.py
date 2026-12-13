"""T22. Observe browser and Node socket attempts with all model assets preloaded."""
import argparse
import os
import shutil
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright, expect
from verify import ARCHIVE, ROOT, web


def open_comparison(page,base,slow):
    submit=page.locator('#submit')
    connection=page.locator('#connection')
    link=page.locator('#ideas a[href="compare/"]')
    if slow:
        # Hold real responses until the user has had a chance to interact. Never
        # weaken the host policy or replace the bundled module with a stub.
        module=base+'/weave/compare/app.js'
        snapshot=base+'/api/v1/weave/snapshot'
        held=[]
        page.route(module,lambda route:held.append(route),times=1)
        page.route(snapshot,lambda route:held.append(route),times=1)
        with page.expect_request(module):
            link.evaluate('a => a.click()')
        page.wait_for_url(base+'/weave/compare/',wait_until='commit')
        expect(connection).to_have_text('连接中')
        expect(submit).to_be_disabled()
        submit.scroll_into_view_if_needed()
        box=submit.bounding_box()
        page.mouse.click(box['x']+box['width']/2,box['y']+box['height']/2)
        source=page.locator('#prev-label')
        source.fill('slow-profile-source')
        page.keyboard.press('Enter')
        assert len(held)==1
        held.pop().abort()
        expect(page.locator('#startup-message')).to_contain_text('加载失败')
        expect(submit).to_be_disabled()
        with page.expect_request(snapshot):
            page.click('#retry-load')
        expect(source).to_have_value('slow-profile-source')
        expect(submit).to_be_disabled()
        assert len(held)==1
        page.locator('#form').evaluate('form => form.requestSubmit()')
        held.pop().continue_()
    else:
        link.click()
    page.wait_for_url(base+'/weave/compare/',wait_until='domcontentloaded')
    expect(connection).to_have_text('已连接',timeout=15000)
    expect(submit).to_be_enabled()
    return submit


def run(slow=False):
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
            if page.locator('#intent-keep').is_visible():
                expect(page.locator('#confirm')).to_be_disabled()
                page.click('#intent-keep')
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
            writes=[]
            page.on('request',lambda req:writes.append(req.method) if req.method=='POST' else None)
            submit=open_comparison(page,base,slow)
            assert not writes
            with page.expect_response('**/commit') as receipt:
                submit.click()
            assert receipt.value.ok and len(writes)==2
            task_id=receipt.value.json()['task_id']
            expect(page.locator('#status')).to_have_text('已完成',timeout=15000)
            page.reload()
            expect(page.locator('#connection')).to_have_text('已连接',timeout=15000)
            expect(page.locator('.citation')).to_have_count(2)
            tasks=page.request.get(base+'/api/v1/weave/snapshot').json()['tasks']
            assert len(tasks)==1 and tasks[0]['task_id']==task_id
            print('PASS T22 comparison ready, one submission and two restored citations, delayed load',slow)
            page.close()
        browser.close()
        blocked=sentinel.read_text().count('blocked')
        print('Offline: non-loopback attempts from browser',len(attempts),'and guarded Node sockets',blocked)
        assert not attempts and not blocked


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--slow',action='store_true',help='Delay the module and initial snapshot and test early input')
    run(parser.parse_args().slow)
