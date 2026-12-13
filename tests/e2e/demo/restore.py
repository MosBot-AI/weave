"""T04/T18/T21 on a packed DSH install with temporary, scoped browser sessions."""
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright
from assistant import login_page
from devices import certificate
from verify import ARCHIVE, web


def run():
    with tempfile.TemporaryDirectory(prefix='weave-restore-') as tmp, sync_playwright() as pw:
        home = Path(tmp)
        profile = home/'profile'
        env = {'HOME': tmp, 'DSH_HOME': str(profile), 'PATH': os.environ['PATH']}
        config, spki = certificate(home)
        patch = home/'gateway.yml'
        patch.write_text(json.dumps([{'id': 'weave', 'config': {'mobile': {'gateway': config}}}]))
        archive = home/ARCHIVE.name
        shutil.copyfile(ARCHIVE, archive)
        print('SHA-256', sha256(archive.read_bytes()).hexdigest())
        subprocess.run(['dsh', 'web', '--help'], env=env, cwd=home, check=True, stdout=subprocess.DEVNULL)
        subprocess.run(['dsh', 'plugin', '--profile', 'web', 'add', str(archive), '--ignore-scripts'],
                       env=env, cwd=home, check=True, timeout=120, stdout=subprocess.DEVNULL)
        browser = pw.chromium.launch(channel='chrome', headless=True,
                                     args=['--ignore-certificate-errors-spki-list='+spki])
        device = browser.new_page()
        store = profile/'weave/tasks.sqlite'
        old = home/'snapshot.sqlite'
        args = ('--patch', str(patch))

        def owner_post(path, data):
            result = page.request.post(api+path, data=data, headers={'Origin': base, 'Idempotency-Key': str(uuid4())})
            assert result.ok, (path, result.status)
            return result.json()

        def device_call(route, payload=None):
            return device.evaluate("""async ([route, data]) => {
                const response = await fetch('/api/v1/weave'+route, data == null ? {} :
                    {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
                return [response.status, await response.json()]
            }""", [route, payload])

        with web(home, env, args) as (login, base):
            page = login_page(browser, login, base)
            api = base+'/api/v1/weave'
            invite = owner_post('/auth/invitations', {'name': 'Reader', 'grants': ['tasks']})
            # In a blank context, let the initial session lookup and refresh finish
            # before issuing cookies. Otherwise pair.js may redirect mid-assertion.
            with device.expect_response(config['origin']+'/api/v1/weave/auth/refresh') as refresh:
                device.goto(config['origin']+'/weave/pair/')
            assert refresh.value.status == 401
            expect(device.locator('#join button')).to_be_enabled()
            expect(device.locator('#message')).to_be_empty()
            status, reader = device_call('/auth/pair', {'code': invite['code']})
            assert status == 200
            assert device_call('/auth/pair', {'code': invite['code']})[0] == 401
            assert device_call('/snapshot')[0] == 200
            assert device_call('/drafts', {'text': 'Read only'})[0] == 403
            assert device_call('/auth/refresh', {})[0] == 200
            pending = owner_post('/auth/invitations', {'name': 'Pending', 'grants': ['tasks']})
            item = owner_post('/memory', dict(kind='preference', text='Forget this synthetic note.', revision=0))
            assert not device_call('/home')[1]['memory']
            draft = owner_post('/drafts', {'text': 'Original'})
            draft_path = '/drafts/'+draft['draft_id']
            other = login_page(browser, login, base)
            updated = page.request.patch(api+draft_path, data={'text': 'Corrected', 'expected_revision': 1},
                                         headers={'Origin': base, 'Idempotency-Key': str(uuid4())})
            assert updated.ok and updated.json()['revision'] == 2
            stale = other.request.patch(api+draft_path, data={'text': 'Stale', 'expected_revision': 1},
                                        headers={'Origin': base, 'Idempotency-Key': str(uuid4())})
            assert stale.status == 409 and stale.json()['error']['revision'] == 2
            assert other.request.get(api+draft_path).json()['text'] == 'Corrected'
            stale_commit = other.request.post(api+draft_path+'/commit', data={'expected_revision': 1},
                                              headers={'Origin': base, 'Idempotency-Key': str(uuid4())})
            assert stale_commit.status == 409 and not page.request.get(api+'/tasks').json()['tasks']
            other.close()
            print('PASS T18 stale edit and stale submit refused, authorized revision available')
            # Queue a real task, take an online backup before stopping it, and retain the current ledger.
            task = owner_post(draft_path+'/commit', dict(expected_revision=2))['task_id']
            source = sqlite3.connect(store.as_uri()+'?mode=ro', uri=True)
            backup = sqlite3.connect(old)
            try:
                source.backup(backup)
                assert backup.execute('SELECT state FROM runs WHERE task_id=?', (task,)).fetchone() == ('queued',)
            finally:
                source.close()
                backup.close()
            assert owner_post('/tasks/'+task+'/stop', dict(expected_revision=1))['state'] == 'cancelled'
            owner_post('/memory/forget', {'id': item['id'], 'revision': 1})
            revoked = page.request.delete(api+'/auth/devices/'+reader['id'], headers={'Origin': base})
            assert revoked.ok and device_call('/snapshot')[0] == 401
            assert device_call('/auth/refresh', {})[0] == 401
            print('PASS T04 one-use pairing, scoped reader, rotation and immediate revocation')
            page.close()

        shutil.copyfile(old, store)
        with web(home, env, args) as (login, base):
            page = login_page(browser, login, base)
            api = base+'/api/v1/weave'
            assert device_call('/snapshot')[0] == 401
            assert device_call('/auth/refresh', {})[0] == 401
            assert device_call('/auth/pair', {'code': pending['code']})[0] == 401
            assert not page.request.get(api+'/home').json()['memory']
            page.wait_for_timeout(2300)
            snapshot = page.request.get(api+'/snapshot').json()
            assert len(snapshot['tasks']) == 1
            restored = snapshot['tasks'][0]
            assert restored['task_id'] == task and restored['state'] == 'cancelled' and 'artifact' not in restored
            events = page.evaluate('''async cursor => {
              const stream = new EventSource('/api/v1/weave/events?cursor=0')
              const records = []
              return await new Promise((resolve, reject) => {
                const timer = setTimeout(() => { stream.close(); reject(new Error('Stream timed out')) }, 5000)
                stream.onmessage = e => {
                  records.push(JSON.parse(e.data))
                  if (Number(e.lastEventId) === cursor) {
                    clearTimeout(timer)
                    stream.close()
                    resolve(records)
                  }
                }
              })
            }''', snapshot['cursor'])
            assert events[-1]['task_id'] == task
            page.close()
            print('PASS T21 old snapshot cannot restore device, invitation, memory or pending work')
        db = sqlite3.connect(store.as_uri()+'?mode=ro', uri=True)
        try:
            assert db.execute('PRAGMA integrity_check').fetchone() == ('ok',)
            assert db.execute('PRAGMA foreign_key_check').fetchall() == []
            assert db.execute('SELECT count(*) FROM delivery_outbox').fetchone() == (0,)
            assert (events[-1]['state'], events[-1]['revision']) == (restored['state'], restored['revision']), (
                'SSE and snapshot disagree', events[-1]['state'], restored['state'])
            assert restored['revision'] > 1
            print('PASS T21 restored progress and snapshot agree on the final revision')
        finally:
            db.close()
        device.close()
        browser.close()


if __name__ == '__main__':
    run()
