"""T05, T06, T22 and T23. Exercise one packed plugin in a fresh DSH Web profile."""
from hashlib import sha256
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import tarfile
import tempfile
import time
from uuid import uuid4

from playwright.sync_api import sync_playwright
from assistant import login_page
from verify import ARCHIVE, ROOT, VERSION, web


def audit(path):
    required = {'package.json', 'cordis.patch.yml', 'LICENSE', 'dist/plugin.js', 'dist/weave.schema.json',
                'dist/task/home.html', 'dist/task/home.js', 'dist/task/voice.js', 'dist/task/weekly.js',
                'dist/task/index.html', 'dist/task/app.js', 'dist/task/pair.html'}
    files = {}
    with tarfile.open(path, 'r:gz') as bundle:
        for item in bundle:
            name = PurePosixPath(item.name)
            assert item.isfile() and name.parts[0] == 'package' and '..' not in name.parts
            rel = str(name.relative_to('package'))
            assert rel not in files and (rel in required or rel.startswith('dist/')), rel
            assert all(not part.startswith('.') for part in name.parts)
            assert name.suffix in ('.js', '.ts', '.html', '.css', '.json', '.yml', '')
            data = bundle.extractfile(item).read()
            for marker in (b'workspace:', b'BEGIN PRIVATE KEY', b'_authToken=', b'/Users/', b'node_modules/@weave/'):
                assert marker not in data, rel
            files[rel] = sha256(data).digest()
        assert required <= set(files)
        package = json.load(bundle.extractfile('package/package.json'))
        assert package['name'] == 'dsh-plugin-weave' and package['version'] == VERSION
        assert not package.get('devDependencies')
        for spec in package['dependencies'].values():
            assert all(n.isdecimal() for n in spec.split('.')), 'Expected a public pinned dependency'
    print('PASS T23 standalone files', len(files), 'SHA-256', sha256(path.read_bytes()).hexdigest())
    return files


def run():
    with tempfile.TemporaryDirectory(prefix='weave-lifecycle-') as tmp, sync_playwright() as pw:
        home = Path(tmp)
        profile = home/'profile'
        env = {'HOME': tmp, 'DSH_HOME': str(profile), 'PATH': os.environ['PATH'], 'DSH_TELEMETRY_DISABLED': '1'}
        archive = home/ARCHIVE.name
        shutil.copyfile(ARCHIVE, archive)
        files = audit(archive)

        def dsh(*args):
            subprocess.run(['dsh', *args], env=env, cwd=home, check=True, timeout=120, stdout=subprocess.DEVNULL)

        def install():
            dsh('plugin', '--profile', 'web', 'add', str(archive), '--ignore-scripts')
            package = profile/'profiles/web/node_modules/dsh-plugin-weave'
            for rel, digest in files.items():
                path = (package/rel).resolve()
                assert profile.resolve() in path.parents and sha256(path.read_bytes()).digest() == digest, rel

        dsh('web', '--help')
        install()
        browser = pw.chromium.launch(channel='chrome', headless=True)
        disabled = home/'disabled.yml'
        disabled.write_text(json.dumps([{'id': 'weave', 'disabled': True}]))
        guard = home/'guard.cjs'
        shutil.copyfile(ROOT/'tests/e2e/demo/guard.cjs', guard)
        sentinel = home/'attempts'
        sentinel.write_text('')
        offline = dict(env, NODE_OPTIONS='--require='+str(guard), WEAVE_SENTINEL=str(sentinel))

        def unavailable(args):
            with web(home, offline, args) as (login, base):
                page = browser.new_page()
                try:
                    page.goto(login, wait_until='domcontentloaded')
                except Exception:
                    raise RuntimeError('DSH sign-in failed') from None
                for route in ['/api/v1/weave/health', '/api/v1/weave/home']:
                    response = page.request.get(base+route)
                    assert response.status == 404, (route, response.status)
                page.close()

        def check(state):
            assert state['mainThread'] == main
            assert [(n['text'], n['revision']) for n in state['memory']] == [('Use short replies.', 2)]
            assert not state['turns']

        with web(home, offline) as (login, base):
            page = login_page(browser, login, base)
            api = base+'/api/v1/weave'

            def data():
                return page.request.get(api+'/home').json()

            def post(route, body, headers=None):
                return page.request.post(api+route, data=body, headers={
                    'Origin': base, 'Idempotency-Key': str(uuid4()), **(headers or {})})

            main = data()['mainThread']
            assert not data()['memory']
            for _ in range(60):
                if data()['speech'] not in ('checking', 'loading'):
                    break
                time.sleep(.15)
            assert data()['speech'] not in ('standby', 'ready', 'waking')
            result = post('/asr/transcribe', (ROOT/'.weave/audio/0.wav').read_bytes(), {'Content-Type': 'audio/wav'})
            assert result.status == 503 and result.json()['error']['code'] == 'local_speech_unavailable'
            assert not sentinel.read_text()
            print('PASS T06/T22 no assets, local ASR unavailable, zero non-loopback Node socket attempts')
            saved = post('/memory', dict(kind='preference', text='Use long replies.', revision=0))
            assert saved.ok
            assert post('/memory', dict(id=saved.json()['id'], kind='preference',
                                        text='Use short replies.', revision=1)).ok
            forgotten = post('/memory', dict(kind='fact', text='Temporary note.', revision=0))
            assert forgotten.ok
            assert post('/memory/forget', dict(id=forgotten.json()['id'], revision=1)).ok
            check(data())
            page.close()
        unavailable(('--patch', str(disabled)))
        print('PASS T06 disabled host reports no Weave routes')
        with web(home, offline) as (login, base):
            page = login_page(browser, login, base)
            check(page.request.get(base+'/api/v1/weave/home').json())
            page.close()
        dsh('plugin', '--profile', 'web', 'remove', 'dsh-plugin-weave')
        unavailable(())
        install()
        with web(home, offline) as (login, base):
            page = login_page(browser, login, base)
            check(page.request.get(base+'/api/v1/weave/home').json())
            page.close()
        browser.close()
        assert not sentinel.read_text()
        print('PASS T05/T06/T23 reload, removal, reinstall, retained main and corrected preference, forgotten note absent')


if __name__ == '__main__':
    run()
