"""W12 test. Two Chromium contexts on an isolated host. No personal DSH state."""
import base64
import hashlib
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile

from playwright.sync_api import expect, sync_playwright
from verify import ARCHIVE, OUT, web


def certificate(home):
    key, cert = home/'test.key', home/'test.pem'
    subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=127.0.0.1',
                    '-addext','subjectAltName=IP:127.0.0.1','-keyout',str(key),'-out',str(cert)],
                   check=True, stderr=subprocess.DEVNULL)
    der = subprocess.check_output(['openssl','pkey','-in',str(key),'-pubout','-outform','der'])
    spki = base64.b64encode(hashlib.sha256(der).digest()).decode()
    with socket.socket() as s:
        s.bind(('127.0.0.1',0))
        port = s.getsockname()[1]
    return dict(bind='127.0.0.1',port=port,origin=f'https://127.0.0.1:{port}',certFile=str(cert),keyFile=str(key)), spki


def check(browser, home, login, base, origin):
    desktop=browser.new_page(viewport={'width':1200,'height':850})
    phone=browser.new_page(viewport={'width':390,'height':844})
    errors=[]
    for p in [desktop,phone]:
        p.set_default_timeout(10000)
        p.on('pageerror', lambda error: errors.append(type(error).__name__))
    try:
        desktop.goto(login,wait_until='domcontentloaded')
    except Exception:
        raise RuntimeError('DSH login failed') from None
    desktop.goto(base+'/weave/#settings')
    expect(desktop.locator('#devices')).to_contain_text('配对设备')
    desktop.get_by_text('配对设备',exact=True).click()
    desktop.fill('#modal-body input:not([type=checkbox])','测试手机')
    desktop.get_by_text('创建、编辑和停止对比任务',exact=True).click()
    desktop.get_by_text('生成配对码',exact=True).click()
    code=desktop.locator('.pair-code').inner_text()
    desktop.click('#close')
    phone.goto(origin+'/weave/')
    phone.fill('input[name=code]',code)
    phone.click('#join button')
    expect(phone.locator('#online')).to_have_text('已连接')
    expect(phone.locator('#limited')).to_be_visible()
    expect(phone.locator('#compose')).not_to_be_visible()
    assert phone.evaluate("async()=> (await fetch('/api/v1/weave/auth/devices')).status")==403
    assert phone.evaluate("async()=> (await fetch('/')).url").startswith(origin+'/weave')
    phone.locator('#device-links a[href$="compare/"]').click()
    expect(phone.locator('#connection')).to_have_text('已连接')
    phone.click('#submit')
    expect(phone.locator('#status')).to_have_text('已完成')
    desktop.goto(base+'/weave/compare/')
    desktop.click('#history')
    desktop.locator('.entry').first.click()
    expect(desktop.locator('#result')).to_contain_text('延长 1 周')
    desktop.click('#back')
    desktop.click('#submit')
    desktop.click('#stop')
    expect(desktop.locator('#status')).to_have_text('已停止')
    phone.click('#history')
    expect(phone.locator('#list .entry')).to_have_count(2)
    expect(phone.locator('#list')).to_contain_text('已停止')
    phone.click('#close')
    expect(phone.locator('#status')).to_have_text('已完成')
    desktop.goto(base+'/weave/#settings')
    desktop.on('dialog',lambda dialog:dialog.accept())
    desktop.get_by_text('撤销访问',exact=True).click()
    phone.wait_for_url('**/pair/',timeout=15000)
    assert phone.evaluate("async()=> (await fetch('/api/v1/weave/snapshot')).status")==401
    assert not errors,errors
    print('PASS device pairing, restricted navigation, cross-context task isolation, SSE and online revocation')


def run():
    with tempfile.TemporaryDirectory(prefix='weave-devices-') as tmp,sync_playwright() as pw:
        home=Path(tmp)
        env={'HOME':tmp,'DSH_HOME':str(home/'profile'),'PATH':os.environ['PATH']}
        config,spki=certificate(home)
        patch=home/'gateway.yml'
        patch.write_text(json.dumps([{'id':'weave','config':{'mobile':{'gateway':config}}}]))
        archive=home/ARCHIVE.name
        shutil.copyfile(ARCHIVE,archive)
        subprocess.run(['dsh','web','--help'],env=env,cwd=home,check=True,stdout=subprocess.DEVNULL)
        subprocess.run(['dsh','plugin','--profile','web','add',str(archive),'--ignore-scripts'],
                       cwd=home,env=env,check=True,timeout=120)
        # Trust exactly this temporary fixture public key in the throwaway test browser.
        browser=pw.chromium.launch(channel='chrome',headless=True,args=['--ignore-certificate-errors-spki-list='+spki])
        try:
            with web(home,env,('--patch',str(patch))) as (login,base):
                check(browser,home,login,base,config['origin'])
        finally:
            browser.close()


if __name__=='__main__':
    run()
