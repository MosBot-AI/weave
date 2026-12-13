"""Local Whisper and SenseVoice on the same synthetic input. Never use owner state for requests."""
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import statistics
import subprocess
import tempfile
import time
from urllib.parse import urlparse
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright
from assistant import login_page
from verify import profile_env, ARCHIVE, ROOT, web

WHISPER = 'whisper-large-v3-turbo'
SENSE = 'sensevoice-local'


def run():
    model = Path(os.environ['WEAVE_WHISPER_FILE']).expanduser().resolve(strict=True)
    expected = os.environ['WEAVE_WHISPER_SHA256']
    with tempfile.TemporaryDirectory(prefix='weave-whisper-') as tmp, sync_playwright() as pw:
        home = Path(tmp)
        profile = home/'profile'
        models = profile/'speech-to-text/sensevoice/models'
        models.parent.mkdir(parents=True)
        models.symlink_to(Path.home()/'.dsh/speech-to-text/sensevoice/models', target_is_directory=True)
        env = profile_env(home, profile)
        archive = home/ARCHIVE.name
        shutil.copyfile(ARCHIVE, archive)
        print('Archive SHA-256', sha256(archive.read_bytes()).hexdigest())
        subprocess.run(['dsh','web','--help'], cwd=home, env=env, check=True, stdout=subprocess.DEVNULL)
        subprocess.run(['dsh','plugin','--profile','web','add',str(archive),'--ignore-scripts'],
                       cwd=home,env=env,check=True,timeout=180)
        config = {'profiles': {'private': {'providers':[WHISPER,SENSE]}},
                  'whisper': {'modelFile': str(model), 'sha256': expected, 'language':'zh'}}
        patch = home/'speech.yml'
        patch.write_text(json.dumps([{'id':'weave','config':{'speech':config,'models':{'assistant':'disabled'}}}]))
        guard = home/'guard.cjs'
        shutil.copyfile(Path(__file__).with_name('guard.cjs'), guard)
        sentinel = home/'attempts'
        sentinel.write_text('')
        env.update({'WEAVE_SENTINEL':str(sentinel), 'NODE_OPTIONS':'--require='+str(guard)})
        audio = ROOT/'.weave/audio'
        args = ['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
                '--use-file-for-fake-audio-capture='+str(audio/'0.wav')]
        browser=pw.chromium.launch(channel='chrome',headless=True,args=args)
        with web(home,env,('--patch',str(patch))) as (login,base):
            page=login_page(browser,login,base)
            api=base+'/api/v1/weave'
            attempts=[]
            def local(route):
                if urlparse(route.request.url).hostname not in (None,'127.0.0.1'):
                    attempts.append(1)
                    route.abort()
                else:
                    route.continue_()
            page.route('**/*',local)
            def status():
                data=page.request.get(api+'/home').json()
                assert str(model) not in str(data) and expected not in str(data)
                return data
            for _ in range(300):
                info=status()
                if info['speech']=='ready' and all(p['status'] in ('ready','standby') for p in info['speechModels']):
                    break
                time.sleep(.2)
            assert [p['id'] for p in info['speechModels']]==[WHISPER,SENSE], info['speechModels']
            assert info['speech']=='ready',info['speechModels']
            page.click('a[href="#settings"]')
            expect(page.locator('#voice-model')).to_have_value(WHISPER)
            expect(page.locator('#voice-health')).to_contain_text('Whisper Large v3 Turbo · 本机识别可用')
            page.click('#primary-link')
            def clip(provider):
                expect(page.locator('#section-name')).to_have_text('主会话')
                expect(page.locator('#online')).to_have_text('本机已连接')
                expect(page.locator('#voice-model')).to_have_value(provider)
                expect(page.locator('#voice-health')).to_contain_text('本机识别可用',timeout=20000)
                print('Ready for batch test',provider)
                with page.expect_response('**/asr/transcribe',timeout=60000) as rx:
                    page.set_input_files('#file',str(audio/'0.wav'))
                    expect(page.locator('#send')).to_be_disabled(timeout=5000)
                assert rx.value.ok,rx.value.status
                data=rx.value.json()
                assert data['provider']==provider and data['requiresConfirmation']
                expect(page.locator('#voice-preview')).to_be_visible()
                expect(page.locator('#raw')).to_contain_text(data['original'])
                expect(page.locator('#fields')).to_contain_text('20:00')
                expect(page.locator('#fields')).to_contain_text('仅草稿')
                expect(page.locator('#send')).to_be_disabled()
                if page.locator('#intent-review').is_visible():
                    expect(page.locator('#confirm')).to_be_disabled()
                page.click('#discard')
                print('PASS batch',provider,'time, original and draft check')
            clip(WHISPER)
            for selection in [SENSE, WHISPER]:
                page.click('a[href="#settings"]')
                page.select_option('#voice-model',selection)
                page.reload()
                expect(page.locator('#voice-model')).to_have_value(selection)
                page.click('#primary-link')
                clip(selection)
            def post(headers,n):
                return page.request.post(api+'/asr/transcribe',data=(audio/f'{n}.wav').read_bytes(),
                    headers={'Origin':base,'Content-Type':'audio/wav','Idempotency-Key':str(uuid4()),**headers},timeout=60000)
            denied=post({'X-Weave-Speech-Model':'not-enabled'},0)
            assert denied.status==503 and denied.json()['error']['code']=='local_speech_unavailable'
            for strategy in ['fallback','router','cascade','parallel_ensemble']:
                result=post({'X-Weave-Strategy':strategy},0)
                assert result.ok,(strategy,result.status)
                data=result.json()
                assert data['provider']==WHISPER and data['requiresConfirmation']
                assert all(c['provider'].startswith(WHISPER+'-') for c in data['alternatives'])
                assert len(data['alternatives'])==(2 if strategy in ('cascade','parallel_ensemble') else 1)
            print('PASS all four strategies, selected local model only')
            for provider in (WHISPER,SENSE):
                times=intents=0
                elapsed=[]
                for n in range(20):
                    start=time.monotonic()
                    response=post({'X-Weave-Speech-Model':provider},n)
                    elapsed.append(round(1000*(time.monotonic()-start)))
                    assert response.ok,(n,response.status)
                    data=response.json()
                    assert data['provider']==provider and data['requiresConfirmation']
                    assert data['original']==data['text']
                    text=data['text']
                    hour=[8,9,6,7,5][n//4]
                    times+=any('晚上'+h+'点' in text for h in (str(hour),'八九六七五'[n//4]))
                    intents+=['只拟稿','别发给项目组','提醒我看周报','只给我看'][n%4] in text
                print(provider,'time',times,'intent',intents,'P50/P95 HTTP ms',statistics.median(elapsed),sorted(elapsed)[18])
            page.click('a[href="#settings"]')
            page.select_option('#voice-mode','stream')
            page.click('#primary-link')
            page.click('#mic')
            expect(page.locator('#voice-status')).to_contain_text('临时字幕',timeout=30000)
            page.click('#mic')
            expect(page.locator('#voice-preview')).to_be_visible(timeout=60000)
            expect(page.locator('#send')).to_be_disabled()
            page.click('#discard')
            assert not status()['turns'] and not attempts and not sentinel.read_text()
            print('PASS live captions, final draft and discard, zero chat submissions or monitored outbound attempts')
            page.close()
        browser.close()


if __name__=='__main__':
    run()
