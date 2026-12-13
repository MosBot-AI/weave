"""Packed acceptance for W06, W09 and W10. Never write to the owner's profile."""
import argparse
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time
import statistics
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright
from verify import ARCHIVE, OUT, ROOT, VERSION, web


def login_page(browser, token_url, origin):
    page = browser.new_page(viewport={'width': 1366, 'height': 860})
    page.set_default_timeout(10000)
    assert page.request.get(origin+'/api/v1/weave/home').status == 401
    try:
        page.goto(token_url, wait_until='domcontentloaded')
    except Exception:
        raise RuntimeError('DSH sign-in failed') from None
    page.goto(origin+'/weave/')
    expect(page.locator('#online')).to_have_text('本机已连接')
    expect(page.locator('#settings')).to_contain_text(VERSION)
    return page


def accept(home, env, browser, opts):
    patch = []
    if opts.model:
        # Reference the existing DSH provider, never read or copy an API key.
        patch = [{'id':'credentials','config':{'path':str(Path.home()/'.dsh/.credentials.yaml')}},
                 {'id':'llm-pi-ai','config':{'providers':{'opencode-go':{'apiKeyEnv':'OPENCODE_GO_API_KEY'}}}}]
    overlay = home/'test.yml'
    overlay.write_text(json.dumps(patch))
    with web(home, env, ('--patch',str(overlay))) as (login, base):
        page = login_page(browser,login,base)
        api = base+'/api/v1/weave'
        def state():
            return page.request.get(api+'/home').json()
        def post(route, payload):
            headers = {'Origin':base, 'Idempotency-Key':str(uuid4())}
            response = page.request.post(api+route,data=payload,headers=headers)
            assert response.ok, (route,response.status)
            return response.json()
        page.screenshot(path=str(OUT/'home.png'))
        for width in [320,390,768,1024,1280]:
            page.set_viewport_size({'width':width,'height':855})
            assert page.evaluate('document.body.scrollWidth <= innerWidth')
            if width==390:
                page.screenshot(path=str(OUT/'home-mobile.png'),full_page=True)
        page.click('nav a[href="#memory"]')
        page.fill('#note','回答使用短句')
        page.click('#save-note')
        expect(page.locator('#notes')).to_contain_text('回答使用短句')
        page.click('#new-chat')
        page.wait_for_url('**/#chat/new')
        if opts.audio:
            for _ in range(50):
                if state()['speech'] in ('ready','standby'):
                    break
                time.sleep(.2)
            page.reload()
            expect(page.locator('#online')).to_have_text('本机已连接')
            folder = ROOT/'.weave/audio'
            page.click('#mic')
            expect(page.locator('#mic')).to_have_attribute('data-recording','true')
            page.wait_for_timeout(4200)
            page.click('#mic')
            expect(page.locator('#voice-preview')).to_be_visible(timeout=60000)
            page.click('#discard')
            page.set_input_files('#file',str(folder/'0.wav'))
            expect(page.locator('#voice-preview')).to_be_visible(timeout=60000)
            assert page.locator('#prompt').input_value().strip()
            expect(page.locator('#send')).to_be_disabled()
            expect(page.locator('#fields')).to_contain_text('20:00')
            expect(page.locator('#fields')).to_contain_text('仅草稿')
            page.fill('#prompt','早八点，不，晚上八点，只拟稿。')
            expect(page.locator('#fields')).to_contain_text('20:00')
            expect(page.locator('#fields')).to_contain_text('仅草稿')
            expect(page.locator('#send')).to_be_disabled()
            page.click('#confirm')
            assert page.locator('#prompt').input_value()=='早八点，不，晚上八点，只拟稿。'
            assert state()['turns']==[]
            for n in range(20):
                result = page.request.post(api+'/asr/transcribe',data=(folder/f'{n}.wav').read_bytes(),
                    headers={'Origin':base,'Idempotency-Key':str(uuid4()),'Content-Type':'audio/wav'})
                assert result.ok and result.json()['original'].strip() and result.json()['requiresConfirmation']
            if opts.policies:
                for strategy in ['fallback','router','cascade','parallel_ensemble']:
                    observations=[]
                    for n in range(20):
                        result=page.request.post(api+'/asr/transcribe',data=(folder/f'{n}.wav').read_bytes(),
                          headers={'Origin':base,'Idempotency-Key':str(uuid4()),'Content-Type':'audio/wav',
                                   'X-Weave-Strategy':strategy})
                        assert result.ok, (strategy,n,result.status)
                        r=result.json()
                        assert len(r['alternatives'])==(2 if strategy in ('cascade','parallel_ensemble') else 1)
                        assert all(a['provider'] in ('sensevoice-local-auto','sensevoice-local-zh')
                                   for a in r['alternatives'])
                        # The fixture profile has no glossary. Preserve uncertain words for human review.
                        assert r['requiresConfirmation'] and r['text']==r['original'] and not r['changes']
                        hour=[8,9,6,7,5][n//4]
                        intent=['只拟稿','别发给项目组','提醒我看周报','只给我看'][n%4]
                        observations.append((r['elapsedMs'],'晚上'+str(hour)+'点' in r['text'],intent in r['text']))
                    ms=sorted(row[0] for row in observations)
                    print(strategy,'P50/P95 ms',round(statistics.median(ms)),round(ms[18]),
                          'time hits',sum(row[1] for row in observations),'intent hits',sum(row[2] for row in observations))
            page.click('a[href="#settings"]')
            page.select_option('#voice-mode','stream')
            page.select_option('#strategy','cascade')
            page.click('#primary-link')
            page.click('#mic')
            expect(page.locator('#voice-status')).to_contain_text('临时字幕',timeout=18000)
            page.click('#mic')
            expect(page.locator('#voice-preview')).to_be_visible(timeout=60000)
            expect(page.locator('#send')).to_be_disabled()
            page.click('#discard')
            assert not state()['turns']
            page.click('a[href="#settings"]')
            page.select_option('#voice-mode','batch')
            page.click('#primary-link')
            page.set_input_files('#file',str(folder/'1.wav'))
            expect(page.locator('#alternatives button')).to_have_count(2,timeout=20000)
            page.click('#discard')
            print('PASS live captions, interruption, batch strategies and candidate review')
            print('PASS local ASR: 20 non-empty transcripts, editable confirmation. No accuracy claim.')
        if opts.model:
            page.fill('#prompt','请用中文简短回答：一周有多少天？')
            if page.locator('#voice-preview').is_visible():
                page.click('#confirm')
            page.click('#send')
            expect(page.locator('.reply button').first).to_be_visible(timeout=90000)
            text = page.locator('.reply').first.inner_text()
            assert '7' in text or '七' in text
            assert not state()['turns'][0]['sharedMemory']
            page.screenshot(path=str(OUT/'chat.png'))
            print('PASS explicit DSH OpenCode Go call with synthetic text only')
        page.goto(base+'/weave/compare/')
        page.click('#submit')
        page.click('a.teach')
        expect(page.locator('dialog[open]')).to_be_visible()
        page.click('#modal-body button.solid')
        expect(page.locator('#modal-title')).to_have_text('安排持续跟踪')
        page.locator('#modal-body select').nth(2).select_option('5')
        page.fill('#modal-body input[type=time]','20:00')
        page.check('#modal-body input[type=checkbox]')
        page.click('#modal-body button.solid')
        expect(page.locator('#goal-detail')).to_contain_text('每周五')
        page.screenshot(path=str(OUT/'routines.png'),full_page=True)
        page.locator('#goal-detail').get_by_text('立即运行一次',exact=True).click()
        expect(page.locator('#reports')).to_contain_text('已送达')
        with page.expect_response('**/inbox/read') as receipt:
            page.locator('#reports button').first.click()
        assert receipt.value.ok
        expect(page.locator('dialog[open] #modal-title')).to_have_text('报告详情')
        expect(page.locator('#modal-body')).to_contain_text('延长 1 周')
        assert state()['activity'][0]['seen']==1
        if opts.wake:
            directory=Path(env['DSH_HOME'])/'weave/sources'
            (directory/'previous.txt').write_text('A1：交期 7 周，报价 50 元。')
            (directory/'current.txt').write_text('A1：交期 8 周，报价 50 元。')
            skill=state()['skills'][0]
            now=datetime.now(timezone(timedelta(hours=8)))
            due=(now+timedelta(minutes=1 if now.second<48 else 2)).replace(second=0,microsecond=0)
            post('/routines',dict(skill_id=skill['id'],skill_version=1,title='wake test',weekday=due.isoweekday(),
                                  time=due.strftime('%H:%M'),input='directory',missed='skip'))
            (directory/'current.txt').write_text('A1：交期 9 周，报价 52 元。')
            page.close()
            print('Waiting for real host timer with UI closed:',due.isoformat(),flush=True)
            time.sleep(max(0,due.timestamp()-time.time()+6))
            page = login_page(browser,login,base)
            rows=[a for a in state()['activity'] if a['title']=='wake test']
            assert len(rows)==1 and rows[0]['status']=='delivered'
            summary=page.request.get(api+'/tasks/'+rows[0]['task_id']).json()['artifact']['summary']
            assert '延长 2 周' in summary and '上涨 2 元' in summary
            print('PASS real weekly wake, changed files, one receipt')
        page.close()
    with web(home,env) as (login,base):
        page=login_page(browser,login,base)
        restored=page.request.get(base+'/api/v1/weave/home').json()
        assert len(restored['activity'])==(2 if opts.wake else 1)
        assert restored['memory'][0]['text']=='回答使用短句'
        page.close()
    print('PASS memory, skill, weekly run, inbox, restart and five responsive widths')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--model',action='store_true',help='Send one synthetic question using configured OpenCode Go')
    parser.add_argument('--audio',action='store_true',help='Use existing local SenseVoice assets and synthetic WAV fixtures')
    parser.add_argument('--wake',action='store_true',help='Wait for the next wall-clock minute and check delivery')
    parser.add_argument('--policies',action='store_true',help='Compare four strategies using both local language hints')
    opts=parser.parse_args()
    if opts.policies: opts.audio=True
    with tempfile.TemporaryDirectory(prefix='weave-accept-') as tmp,sync_playwright() as pw:
        home=Path(tmp)
        profile=home/'profile'
        profile.mkdir()
        if opts.audio:
            src=Path.home()/'.dsh/speech-to-text/sensevoice/models'
            assert src.is_dir(), 'Prepare DSH local SenseVoice assets first'
            models=profile/'speech-to-text/sensevoice/models'
            models.parent.mkdir(parents=True)
            models.symlink_to(src,target_is_directory=True)
        env={'HOME':tmp,'DSH_HOME':str(profile),'PATH':os.environ['PATH']}
        archive=home/ARCHIVE.name
        shutil.copyfile(ARCHIVE,archive)
        subprocess.run(['dsh','web','--help'],env=env,cwd=home,check=True,stdout=subprocess.DEVNULL)
        subprocess.run(['dsh','plugin','--profile','web','add',str(archive),'--ignore-scripts'],
                       cwd=home,env=env,check=True,timeout=120)
        args = ['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
                '--use-file-for-fake-audio-capture='+str(ROOT/'.weave/audio/1.wav')] if opts.audio else []
        browser=pw.chromium.launch(channel='chrome',headless=True,args=args)
        try:
            accept(home,env,browser,opts)
        finally:
            browser.close()


if __name__=='__main__':
    main()
