"""Opt-in desktop speech review. Report UI flags only. Never invoke the chat model."""
import argparse
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile
import time
from urllib.parse import urlparse

from playwright.sync_api import Error, expect, sync_playwright
from assistant import login_page
from verify import ARCHIVE, ROOT, VERSION, profile_env, web


# Compute observations inside the browser. Never print a recording or its transcript.
OBSERVE = """() => {
    const el = id => document.getElementById(id)
    if (!el('mic')) return {away:true}
    const canStop = el('mic').dataset.recording === 'true' && !el('mic').disabled
    if (el('voice-preview').hidden) return {canStop, preview:false}
    const text = el('prompt').value
    const hint = el('fields').textContent
    return {
      preview:true, at20:hint.includes('20:00'), at21:hint.includes('21:00'),
      rawDraft:el('raw').textContent.includes('只拟稿'), draftHint:hint.includes('仅草稿'),
      requiresChoice:!el('intent-review').hidden,
      added:text.endsWith('只拟稿，不对外发送。'),
      keep:el('intent-keep').getAttribute('aria-pressed')==='true',
      negation:/(不|别|勿)(要)?发给/.test(text),
      team:text.includes('项目组'), individual:text.includes('小林'),
      confirmDisabled:el('confirm').disabled, sendDisabled:el('send').disabled
    }
}"""


def observe(page, simulate):
    if simulate:
        page.click('#mic')
        expect(page.locator('#mic')).to_have_attribute('data-recording','true')
        page.wait_for_timeout(4200)
        page.click('#mic')
        expect(page.locator('#voice-preview')).to_be_visible(timeout=60000)
        flags = page.evaluate(OBSERVE)
        print('SIMULATED', flags)
        assert flags['at20'] and flags['draftHint'] and flags['sendDisabled']
        assert not flags['requiresChoice'] or flags['confirmDisabled']
        return
    # Real recording starts and stops only through the owner's own controls.
    page.bring_to_front()
    print('MANUAL. Click Speak and stop it yourself. Review the prompts. Close the window to finish.')
    last = None
    deadline = time.monotonic()+900
    while not page.is_closed() and time.monotonic()<deadline:
        try:
            flags = page.evaluate(OBSERVE)
            if flags!=last:
                print('MANUAL', flags, flush=True)
                last = flags
            page.wait_for_timeout(250)
        except Error:
            if page.is_closed() or not page.context.browser.is_connected():
                break
            raise


def run(simulate, whisper):
    if whisper and VERSION.startswith('0.1.'):
        raise ValueError('Choose the M2 package with local Whisper support')
    with tempfile.TemporaryDirectory(prefix='weave-mic-review-') as tmp, sync_playwright() as pw:
        home = Path(tmp)
        profile = home/'profile'
        env = profile_env(home,profile)
        config = {'models':{'assistant':'disabled'}}
        if whisper:
            config['speech'] = {
                'profiles':{'private':{'providers':['whisper-large-v3-turbo']}},
                'whisper':{'modelFile':str(Path(os.environ['WEAVE_WHISPER_FILE']).expanduser().resolve(strict=True)),
                           'sha256':os.environ['WEAVE_WHISPER_SHA256'], 'language':'zh'},
            }
        else:
            source = Path.home()/'.dsh/speech-to-text/sensevoice/models'
            assert source.is_dir()
            models = profile/'speech-to-text/sensevoice/models'
            models.parent.mkdir(parents=True)
            models.symlink_to(source,target_is_directory=True)
        patch = home/'review.yml'
        patch.write_text(json.dumps([{'id':'weave','config':config}]))
        archive = home/ARCHIVE.name
        shutil.copyfile(ARCHIVE, archive)
        print('Weave', VERSION, 'Whisper' if whisper else 'SenseVoice', sha256(archive.read_bytes()).hexdigest())
        for op in (['web','--help'], ['plugin','--profile','web','add',str(archive),'--ignore-scripts']):
            subprocess.run(['dsh',*op],env=env,cwd=home,check=True,timeout=180,stdout=subprocess.DEVNULL)
        sentinel = home/'attempts'
        sentinel.write_text('')
        guard = home/'guard.cjs'
        shutil.copyfile(Path(__file__).with_name('guard.cjs'),guard)
        env.update(WEAVE_SENTINEL=str(sentinel),NODE_OPTIONS='--require='+str(guard))
        with web(home,env,('--patch',str(patch))) as (login,base):
            flags = []
            if simulate:
                audio = ROOT/'.weave/audio/0.wav'
                assert audio.is_file()
                flags = ['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
                         '--use-file-for-fake-audio-capture='+str(audio)]
            browser = pw.chromium.launch(channel='chrome',headless=simulate,args=flags)
            try:
                page = login_page(browser,login,base)
                def local(route):
                    req = route.request
                    if (not req.url.startswith(base+'/') or
                            (req.method!='GET' and (req.method!='POST' or
                             urlparse(req.url).path!='/api/v1/weave/asr/transcribe'))):
                        route.abort()
                    else:
                        route.continue_()
                page.context.route('**/*',local)
                for _ in range(400):
                    state = page.request.get(base+'/api/v1/weave/home').json()
                    assert not state['model']['available']
                    if state['speech'] in ('ready','standby','waking'):
                        break
                    time.sleep(.15)
                else:
                    raise RuntimeError('Local engine unavailable')
                page.reload()
                expect(page.locator('#online')).to_have_text('本机已连接')
                if whisper:
                    expect(page.locator('#voice-model')).to_have_value('whisper-large-v3-turbo')
                page.evaluate("v => document.title='Weave '+v+' · 本机麦克风复测'",VERSION)
                observe(page,simulate)
            finally:
                browser.close()
        db = sqlite3.connect((profile/'weave/tasks.sqlite').as_uri()+'?mode=ro',uri=True)
        try:
            assert db.execute('SELECT count(*) FROM turns').fetchone()[0]==0
        finally:
            db.close()
        assert not sentinel.read_text()
        print('Zero chat turns and zero guarded non-loopback socket attempts. No automatic sign-off.')


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--interactive',action='store_true',help='Open a visible window for manual microphone use')
    mode.add_argument('--simulate',action='store_true',help='Use the synthetic 0.wav fixture in headless Chrome')
    parser.add_argument('--whisper',action='store_true',help='M2 only. Use the explicitly configured GGUF file')
    options = parser.parse_args()
    run(options.simulate,options.whisper)
