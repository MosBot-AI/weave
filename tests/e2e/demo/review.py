"""W14 regressions on one archive. Use only disposable DSH state and synthetic audio."""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
import os
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import time
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright
from assistant import login_page
from verify import ARCHIVE, ROOT, web


def exercise(home, env, browser):
    problems = []

    def check(ok, label):
        print('PASS' if ok else 'FAIL', label)
        if not ok:
            problems.append(label)

    with web(home, env) as (login, base):
        page = login_page(browser, login, base)
        api = base+'/api/v1/weave'

        def post(route, payload):
            headers = {'Origin': base, 'Idempotency-Key': str(uuid4())}
            assert page.request.post(api+route, data=payload, headers=headers).ok

        def state():
            return page.request.get(api+'/home').json()

        for _ in range(100):
            if state()['speech'] in ('ready', 'standby'):
                break
            time.sleep(.2)
        page.reload()
        expect(page.locator('#online')).to_have_text('本机已连接')
        prompt = page.locator('#prompt')
        send = page.locator('#send')
        preview = page.locator('#voice-preview')

        def dictate():
            page.set_input_files('#file', str(ROOT/'.weave/audio/0.wav'))
            expect(preview).to_be_visible(timeout=60000)
            expect(send).to_be_disabled()

        prompt.fill('MAIN_ONLY')
        page.click('#new-chat')
        expect(page.locator('#section-name')).to_have_text('旁聊')
        prompt.fill('SIDE_ONLY')
        dictate()
        page.click('#primary-link')
        expect(page.locator('#section-name')).to_have_text('主会话')
        expect(preview).to_be_hidden()
        check(prompt.input_value() == 'MAIN_ONLY', 'T24 sidebar restores main')
        prompt.fill('MAIN_ONLY')
        dictate()
        page.go_back()
        expect(page.locator('#section-name')).to_have_text('旁聊')
        expect(preview).to_be_hidden()
        check(prompt.input_value() == 'SIDE_ONLY', 'T24 Back restores side')
        page.go_back()
        expect(page.locator('#section-name')).to_have_text('主会话')
        check(prompt.input_value() == 'MAIN_ONLY', 'T24 Back restores main')
        prompt.fill('')
        dictate()
        # A queued fragment event for the current chat must not cancel a new preview.
        page.evaluate("window.dispatchEvent(new HashChangeEvent('hashchange'))")
        expect(preview).to_be_visible()
        raw = page.inner_text('#raw')
        hints = page.inner_text('#fields')
        print('Synthetic preview', raw, hints)
        check('20:00' in hints and '仅草稿' in hints, 'T02 hints before typing')
        if page.locator('#intent-keep').is_visible():
            expect(page.locator('#confirm')).to_be_disabled()
            page.click('#intent-keep')
            expect(page.locator('#confirm')).to_be_enabled()
        prompt.fill('晚上八点，只拟稿，不发给项目组。')
        page.click('#confirm')
        expect(send).to_be_enabled()
        page.go_forward()
        expect(page.locator('#section-name')).to_have_text('旁聊')
        prompt.fill('ordinary text')
        expect(send).to_be_enabled()
        page.go_back()
        expect(page.locator('#section-name')).to_have_text('主会话')
        for field, value in [('time', '晚上九点，只拟稿，不发给项目组。'),
                             ('negation', '晚上九点，发给项目组。'),
                             ('recipient', '晚上九点，发给小林。')]:
            prompt.fill(value)
            check(send.is_disabled() and preview.is_visible(), 'T02 reconfirm '+field)
            if preview.is_visible():
                expect(page.locator('#raw')).to_have_text(raw)
                expect(page.locator('#fields')).to_contain_text('21:00')
                prompt.press('Enter')
                expect(preview).to_be_visible()
                if field in ('negation','recipient'):
                    expect(page.locator('#confirm')).to_be_disabled()
                    expect(page.locator('#intent-keep')).to_have_attribute('aria-pressed','false')
                    page.click('#intent-keep')
                    expect(prompt).to_have_value(value)
                page.click('#confirm')
                expect(send).to_be_enabled()
        if not problems:
            prompt.fill('晚上十点，发给小林。')
            page.go_forward()
            expect(page.locator('#section-name')).to_have_text('旁聊')
            expect(prompt).to_have_value('ordinary text')
            expect(preview).to_be_hidden()
            page.go_back()
            expect(page.locator('#section-name')).to_have_text('主会话')
            expect(prompt).to_have_value('晚上十点，发给小林。')
            expect(send).to_be_disabled()
            expect(page.locator('#fields')).to_contain_text('22:00')
            page.click('#discard')
            expect(prompt).to_have_value('晚上九点，发给小林。')
            expect(send).to_be_enabled()
            # Guard submission even if a programmatic edit skipped the input event.
            prompt.evaluate("node => { node.value = '晚上八点，只拟稿。' }")
            page.locator('#compose').evaluate('form => form.requestSubmit()')
            expect(send).to_be_disabled()
            expect(preview).to_be_visible()
            print('PASS T02 pending edits survive navigation, undo and submit guard')
        # Separately exercise the UI when the recognizer omits or mishears the
        # last clause. These fixtures are never counted as microphone evidence.
        page.reload()
        expect(page.locator('#online')).to_have_text('本机已连接')
        for suffix in ['，只拟稿', '，治你稿', '', '，不要只拟稿，发给项目组', '，只拟稿，发给小林']:
            transcript = '早八点……不，晚上八点'+suffix
            def fixture(route):
                route.fulfill(json={'text': transcript, 'original': transcript,
                                    'changes': [], 'sensitive': [], 'requiresConfirmation': True})
            page.route('**/asr/transcribe', fixture, times=1)
            dictate()
            expect(prompt).to_have_value(transcript)
            expect(page.locator('#raw')).to_contain_text(transcript)
            expect(page.locator('#fields')).to_contain_text('20:00')
            expect(page.locator('#fields')).to_contain_text('仅草稿')
            if suffix == '，只拟稿':
                expect(page.locator('#intent-review')).to_be_hidden()
                expect(page.locator('#confirm')).to_be_enabled()
            else:
                expect(page.locator('#intent-review')).to_be_visible()
                expect(page.locator('#confirm')).to_be_disabled()
                page.click('#intent-keep')
                expect(prompt).to_have_value(transcript)
                expect(page.locator('#confirm')).to_be_enabled()
                prompt.fill(transcript+'。')
                expect(page.locator('#confirm')).to_be_disabled()
                page.click('#intent-draft')
                expect(prompt).to_have_value(transcript+'。\n只拟稿，不对外发送。')
                expect(page.locator('#raw')).to_contain_text(transcript)
                expect(page.locator('#confirm')).to_be_enabled()
                expect(send).to_be_disabled()
                page.click('#original')
                expect(prompt).to_have_value(transcript)
                expect(page.locator('#confirm')).to_be_disabled()
            page.click('#discard')
            expect(prompt).to_have_value('')
        print('PASS T02 simulated transcripts: exact, homophone, missing clause, negation and conflict')
        check(state()['turns'] == [], 'no message submitted')
        root = Path(env['DSH_HOME'])/'weave'
        (root/'sources/previous.txt').write_text('A1: lead time 6 weeks, price 50 CNY.')
        (root/'sources/current.txt').write_text('A1: lead time 7 weeks, price 50 CNY.')
        post('/skills', dict(name='Review', method='both'))
        skill = state()['skills'][0]
        for policy in ['skip', 'latest']:
            post('/routines', dict(skill_id=skill['id'], skill_version=1, title=policy,
                                   weekday=5, time='20:00', input='directory', missed=policy))
        page.close()

    # Backdate only the stopped test profile. Simulate four elapsed Fridays.
    now = datetime.now(timezone(timedelta(hours=8)))
    friday = now.replace(hour=20, minute=0, second=0, microsecond=0) - timedelta(days=(now.weekday()-4) % 7)
    if friday > now - timedelta(minutes=1):
        friday -= timedelta(weeks=1)
    dates = [int((friday-timedelta(weeks=i)).timestamp()*1000) for i in range(4)]
    with sqlite3.connect(root/'tasks.sqlite') as db:
        assert db.execute('UPDATE routines SET slot=?, next_due=?', (dates[-1], dates[-1])).rowcount == 2
    db.close()
    with web(home, env) as (login, base):
        page = login_page(browser, login, base)
        for _ in range(100):
            rows = page.request.get(base+'/api/v1/weave/home').json()['activity']
            if any(a['status'] == 'delivered' for a in rows):
                break
            time.sleep(.1)
        for policy in ['skip', 'latest']:
            actual = [(a['due'], a['status']) for a in rows if a['title'] == policy]
            expected = [(date, 'delivered' if policy == 'latest' and i == 0 else 'missed')
                        for i, date in enumerate(dates)]
            check(actual == expected, 'T19 four Fridays, '+policy+' recovery')
        page.close()
    assert not problems, problems


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='weave-review-') as tmp, sync_playwright() as pw:
        home = Path(tmp)
        profile = home/'profile'
        models = profile/'speech-to-text/sensevoice/models'
        models.parent.mkdir(parents=True)
        models.symlink_to(Path.home()/'.dsh/speech-to-text/sensevoice/models', target_is_directory=True)
        env = {'HOME': tmp, 'DSH_HOME': str(profile), 'PATH': os.environ['PATH']}
        archive = home/ARCHIVE.name
        archive.write_bytes(ARCHIVE.read_bytes())
        print('SHA-256', sha256(archive.read_bytes()).hexdigest())
        subprocess.run(['dsh', 'web', '--help'], env=env, cwd=home, check=True, stdout=subprocess.DEVNULL)
        subprocess.run(['dsh', 'plugin', '--profile', 'web', 'add', str(archive), '--ignore-scripts'], cwd=home, env=env, check=True, timeout=120)
        browser = pw.chromium.launch(channel='chrome', headless=True)
        try:
            exercise(home, env, browser)
        finally:
            browser.close()
