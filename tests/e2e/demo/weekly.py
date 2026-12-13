"""T14/T15/T17. Correct a comparison, schedule a method and interrupt a queued private report."""
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
import shutil
import signal
import sqlite3
import subprocess
import tempfile
import time
from uuid import uuid4

from playwright.sync_api import sync_playwright
from assistant import login_page
from verify import ARCHIVE, web


def run():
    with tempfile.TemporaryDirectory(prefix='weave-weekly-') as tmp, sync_playwright() as pw:
        home = Path(tmp)
        profile = home/'profile'
        env = {'HOME': tmp, 'DSH_HOME': str(profile), 'PATH': os.environ['PATH']}
        archive = home/ARCHIVE.name
        shutil.copyfile(ARCHIVE, archive)
        subprocess.run(['dsh', 'web', '--help'], cwd=home, env=env, check=True, stdout=subprocess.DEVNULL)
        subprocess.run(['dsh', 'plugin', '--profile', 'web', 'add', str(archive), '--ignore-scripts'],
                       cwd=home, env=env, check=True, timeout=120, stdout=subprocess.DEVNULL)
        browser = pw.chromium.launch(channel='chrome', headless=True)

        def submit(client, path, body, method='POST'):
            response = client.request.fetch(api+path, method=method, data=body,
                headers={'Origin': base, 'Idempotency-Key': str(uuid4())})
            assert response.ok, (path, response.status)
            return response.json()

        def read(client, path):
            response = client.request.get(api+path)
            assert response.ok, (path, response.status)
            return response.json()

        def completed(task):
            for _ in range(120):
                row = read(primary, '/tasks/'+task)
                if row['state'] == 'completed':
                    return row['artifact']
                assert row['state'] in ('queued', 'running')
                time.sleep(.1)
            raise AssertionError('Report did not complete')

        def interrupt(server, task, expected):
            # Only the throwaway DSH child owned by this test is interrupted.
            assert server.poll() is None
            server.kill()
            assert server.wait(timeout=10) == -signal.SIGKILL
            path = profile/'weave/tasks.sqlite'
            db = sqlite3.connect(path.as_uri()+'?mode=ro', uri=True)
            try:
                row = db.execute('SELECT state FROM runs WHERE task_id=?', (task,)).fetchone()
                assert row == (expected,), row
            finally:
                db.close()

        with web(home, env, expose_server=True) as (login, base, server):
            primary = login_page(browser, login, base)
            second = login_page(browser, login, base)
            api = base+'/api/v1/weave'
            old = 'A1: lead time 6 weeks, price 50 CNY.'
            new = 'A1: lead time 7 weeks, price 52 CNY.'
            first = submit(primary, '/drafts', {'text': '只比较交期',
                           'previous': {'locator': 'a', 'quote': old}, 'current': {'locator': 'b', 'quote': new}})
            path = '/drafts/'+first['draft_id']
            amended = submit(primary, path, {'text': '比较交期和报价', 'expected_revision': 1,
                             'previous': first['previous'], 'current': first['current']}, 'PATCH')
            initial = submit(primary, path+'/commit', {'expected_revision': amended['revision']})['task_id']
            assert len(completed(initial)['changes']) == 2
            skill = submit(primary, '/skills', {'name': 'Both', 'method': 'both'})['id']
            assert not read(primary, '/home')['routines']
            folder = profile/'weave/sources'
            (folder/'previous.txt').write_text(new)
            (folder/'current.txt').write_text('A1: lead time 8 weeks, price 52 CNY.')
            plan = submit(primary, '/routines', dict(title='Friday', skill_id=skill, skill_version=1,
                          weekday=5, time='20:00', input='directory', missed='skip'))['id']
            schedule = read(primary, '/home')['routines'][0]
            due = datetime.fromtimestamp(schedule['next_due']/1000, tz=timezone(timedelta(hours=8)))
            assert (due.isoweekday(), due.hour, due.minute) == (5, 20, 0)
            (folder/'current.txt').write_text('A1: lead time 9 weeks, price 57 CNY.')
            # Use the manual run on the same schedule. The real timer is checked by assistant.py --wake.
            report = submit(primary, '/routines/control', {'id': plan, 'revision': schedule['revision'], 'action': 'run'})['id']
            other = submit(second, '/drafts', {'text': 'B2 单独任务'})
            interrupted = submit(second, '/drafts/'+other['draft_id']+'/commit', {'expected_revision': 1})['task_id']
            entries = {row['task_id']: row for row in read(second, '/snapshot')['tasks']}
            assert len({report, initial, interrupted}) == 3
            assert entries[report]['state'] == entries[interrupted]['state'] == 'queued'
            assert entries[report]['run_id'] != entries[interrupted]['run_id']
            stopped = submit(second, '/tasks/'+interrupted+'/stop', {'expected_revision': entries[interrupted]['revision']})
            assert stopped['state'] == 'cancelled'
            interrupt(server, report, 'queued')
            primary.close()
            second.close()
        with web(home, env, expose_server=True) as (login, base, server):
            primary = login_page(browser, login, base)
            api = base+'/api/v1/weave'
            result = completed(report)
            assert '延长 2 周' in result['summary'] and '上涨 5 元' in result['summary']
            assert {c['quote'].strip() for c in result['citations']} == {new, (folder/'current.txt').read_text()}
            assert 'B2' not in str(result)
            receipts = read(primary, '/home')['activity']
            assert len(receipts) == 1 and receipts[0]['seen'] == 0
            occurrence = receipts[0]['occurrence_id']
            interrupt(server, report, 'completed')
            primary.close()
        with web(home, env) as (login, base):
            primary = login_page(browser, login, base)
            api = base+'/api/v1/weave'
            other = read(primary, '/tasks/'+interrupted)
            assert other['state'] == 'cancelled' and 'artifact' not in other
            assert completed(report) == result
            receipts = read(primary, '/home')['activity']
            assert len(receipts) == 1 and receipts[0]['task_id'] == report and receipts[0]['status'] == 'delivered'
            assert receipts[0]['occurrence_id'] == occurrence and receipts[0]['seen'] == 0
            assert len(read(primary, '/snapshot')['tasks']) == 3
            primary.close()
        browser.close()
        print('PASS T15 temporary DSH killed after queueing and before read acknowledgement, same receipt after restart')
        print('PASS T14/T17 corrected draft, Friday 20:00, updated evidence, overlapping queues, isolated stop and restart')


if __name__ == '__main__':
    run()
