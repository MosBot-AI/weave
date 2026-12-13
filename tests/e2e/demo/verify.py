"""Exercise a packed Weave archive with real DSH and synthetic inputs only."""
from contextlib import contextmanager
from hashlib import sha256
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile
import time

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / 'out'
VERSION = json.loads((ROOT / 'packages/weave/package.json').read_text())['version']
ARCHIVE = OUT / f'dsh-plugin-weave-{VERSION}.tgz'

# Reviewers can pin an older artifact without editing imports or checking out its source.
# Keep the verified bytes in a private directory across all tests in this process.
if 'WEAVE_TEST_ARCHIVE' in os.environ or 'WEAVE_TEST_SHA256' in os.environ:
    source = os.environ.get('WEAVE_TEST_ARCHIVE')
    expected = os.environ.get('WEAVE_TEST_SHA256', '').lower()
    if not source or not re.fullmatch('[a-f0-9]{64}', expected):
        raise ValueError('Set both WEAVE_TEST_ARCHIVE and WEAVE_TEST_SHA256')
    _frozen = tempfile.TemporaryDirectory(prefix='weave-pinned-')
    ARCHIVE = Path(_frozen.name)/'dsh-plugin-weave.tgz'
    shutil.copyfile(source, ARCHIVE)
    if sha256(ARCHIVE.read_bytes()).hexdigest() != expected:
        raise ValueError('Weave archive checksum mismatch')
    with tarfile.open(ARCHIVE, 'r:gz') as bundle:
        manifest = json.load(bundle.extractfile('package/package.json'))
    if manifest.get('name') != 'dsh-plugin-weave' or not isinstance(manifest.get('version'), str):
        raise ValueError('Invalid Weave archive')
    VERSION = manifest['version']
    print('Pinned Weave', VERSION, 'SHA-256', expected)


def profile_env(home, profile):
    env = {'HOME': str(home), 'DSH_HOME': str(profile), 'PATH': os.environ['PATH'], 'DSH_TELEMETRY_DISABLED': '1'}
    # Optional offline setup for disposable macOS profiles. Copy public registry
    # metadata only. Never inherit .npmrc, credentials or an existing DSH profile.
    if os.environ.get('WEAVE_TEST_OFFLINE_DEPS') == '1':
        cache = Path.home()/'Library/Caches/pnpm'
        store = Path.home()/'Library/pnpm/store'
        if not store.is_dir():
            raise RuntimeError('Prepare the pnpm store or unset WEAVE_TEST_OFFLINE_DEPS')
        registry = 'registry.npmjs.org'
        for group in ('metadata-v1.3','metadata-full-v1.3'):
            source = cache/group/registry
            target = home/'Library/Caches/pnpm'/group/registry
            for pattern in ['zod.json', 'ws.json', 'transcribe-cpp.json', 'koffi.json',
                            '@transcribe-cpp/*.json', '@koromix/koffi-*.json']:
                for path in source.glob(pattern):
                    dest = target/path.relative_to(source)
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(path, dest)
        env.update(npm_config_offline='true', npm_config_store_dir=str(store))
    return env


@contextmanager
def web(home, env, extra_args=(), *, expose_server=False):
    # The start URL is a credential. Keep it out of output and screenshots.
    log = home / 'startup.log'
    with log.open('w') as output:
        server = subprocess.Popen(
            ['dsh', 'web', *extra_args, '--host', '127.0.0.1', '--port', '0', '--no-open'],
            cwd=home, env=env, stdout=output, stderr=subprocess.STDOUT)
        try:
            for _ in range(300):
                match = re.search(r'(http://127\.0\.0\.1:\d+)/\?\S+', log.read_text())
                if match:
                    yield (match[0], match[1], server) if expose_server else (match[0], match[1])
                    return
                if server.poll() is not None:
                    break
                time.sleep(0.1)
            raise RuntimeError('No Web URL. Verify the DSH version, profile and loopback access.')
        finally:
            server.terminate()
            try:
                server.wait(6)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()


def visit(browser, login, base):
    page = browser.new_page(viewport={'width': 390, 'height': 844})
    page.set_default_timeout(10000)
    assert page.request.get(base + '/api/v1/weave/snapshot').status == 401
    try:
        page.goto(login, wait_until='domcontentloaded')
    except Exception:
        raise RuntimeError('DSH login failed') from None
    assert page.goto(base + '/weave/', wait_until='domcontentloaded').status == 200
    expect(page.locator('#online')).to_have_text('本机已连接')
    page.locator('#ideas a[href="compare/"]').evaluate('a => a.click()')
    expect(page.locator('#connection')).to_have_text('已连接')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    return page


def run():
    with tempfile.TemporaryDirectory(prefix='weave-demo-') as tmp, sync_playwright() as pw:
        home = Path(tmp)
        env = profile_env(home, home/'profile')
        archive = home / ARCHIVE.name
        shutil.copyfile(ARCHIVE, archive)
        print('SHA-256', sha256(archive.read_bytes()).hexdigest())
        version = subprocess.check_output(['dsh', '--version'], cwd=home, env=env, text=True).strip()
        assert version == json.loads((ROOT / 'package.json').read_text())['weave']['dshVersion']
        subprocess.run(['dsh', 'web', '--help'], cwd=home, env=env, check=True, stdout=subprocess.DEVNULL)
        subprocess.run(['dsh', 'plugin', '--profile', 'web', 'add', str(archive), '--ignore-scripts'],
                       cwd=home, env=env, check=True, timeout=120)
        browser = pw.chromium.launch(channel='chrome', headless=True)
        with web(home, env) as (login, base):
            page = visit(browser, login, base)
            page.screenshot(path=str(OUT / 'weave-mobile.png'), full_page=True)
            with page.expect_response('**/commit') as first:
                page.click('#submit')
            response = first.value
            first_id = response.json()['task_id']
            # Simulate losing the response and retrying the original commit.
            replay = page.request.post(response.url, data=response.request.post_data_json, headers={
                'Origin': base, 'Idempotency-Key': response.request.headers['idempotency-key']})
            assert replay.json() == response.json()
            expect(page.locator('#status')).to_have_text('已完成')
            expect(page.locator('#result')).to_contain_text('交期延长 1 周，报价不变')
            expect(page.locator('.citation')).to_have_count(2)
            page.screenshot(path=str(OUT / 'weave-result.png'), full_page=True)
            page.reload()
            expect(page.locator('#status')).to_have_text('已完成')
            page.click('#back')
            page.click('#submit')
            page.click('#stop')
            expect(page.locator('#status')).to_have_text('已停止')
            page.close()
        with web(home, env) as (login, base):
            page = visit(browser, login, base)
            snapshot = page.request.get(base + '/api/v1/weave/snapshot').json()
            assert len(snapshot['tasks']) == 2
            cancelled, report = snapshot['tasks']
            assert cancelled['state'] == 'cancelled' and 'artifact' not in cancelled
            assert report['task_id'] == first_id and report['state'] == 'completed'
            page.set_viewport_size({'width': 1280, 'height': 850})
            page.click('#history')
            page.locator(f'[data-id="{first_id}"]').click()
            expect(page.locator('.citation')).to_have_count(2)
            page.close()
        browser.close()
        subprocess.run(['dsh', 'plugin', '--profile', 'web', 'remove', 'dsh-plugin-weave'],
                       cwd=home, env=env, check=True, timeout=120)
        with web(home, env) as (_, base):
            request = pw.request.new_context()
            assert request.get(base + '/api/v1/weave/health').status != 200
            request.dispose()
        print('PASS: DSH', version, 'install, login, SSE, evidence, retry, refresh, cancel, restart, removal')


if __name__ == '__main__':
    run()
