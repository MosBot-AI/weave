"""T11. Upgrade a real M1 profile, inject a future schema and rehearse recovery."""
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path
from uuid import uuid4
from playwright.sync_api import sync_playwright, expect

from verify import ARCHIVE, web
from assistant import login_page


def run(previous):
    with tempfile.TemporaryDirectory(prefix='weave-upgrade-') as tmp, sync_playwright() as pw:
        home=Path(tmp)
        profile=home/'profile'
        env={'PATH':os.environ['PATH'],'HOME':tmp,'DSH_HOME':str(profile)}
        browser=pw.chromium.launch(channel='chrome',headless=True)
        subprocess.run(['dsh','web','--help'],env=env,cwd=home,check=True,stdout=subprocess.DEVNULL)
        def install(file):
            archive=home/file.name
            shutil.copyfile(file,archive)
            subprocess.run(['dsh','plugin','--profile','web','add',str(archive),'--ignore-scripts'],
                           cwd=home,env=env,check=True,timeout=120)
        def command(path,payload):
            res=page.request.post(base+'/api/v1/weave'+path,data=payload,headers={
              'Origin':base,'Idempotency-Key':str(uuid4())})
            assert res.ok,(path,res.status)
            return res.json()
        def state():return page.request.get(base+'/api/v1/weave/home').json()

        install(previous)
        with web(home,env) as (login,base):
            page=browser.new_page()
            try:page.goto(login,wait_until='domcontentloaded')
            except Exception:raise RuntimeError('Login failed') from None
            page.goto(base+'/weave/')
            scope=profile/'weave/sources'
            (scope/'previous.txt').write_text('A1: lead time 6 weeks, price 40 CNY.')
            (scope/'current.txt').write_text('A1: lead time 7 weeks, price 50 CNY.')
            s=command('/skills',{'name':'Existing method','method':'both'})['id']
            r=command('/routines',dict(skill_id=s,skill_version=1,title='Legacy reports',weekday=5,time='20:00',
                                      input='directory',missed='skip'))['id']
            command('/skills',dict(name='New version',method='price',prior={'id':s,'version':1}))
            thread=state()['mainThread']
            page.close()
        install(ARCHIVE)
        with web(home,env) as (login,base):
            page=login_page(browser,login,base)
            page.goto(base+'/weave/#routines/'+r)
            expect(page.locator('#goal-detail')).to_contain_text('Legacy reports')
            assert page.url.endswith('#goals/'+r)
            assert state()['mainThread']==thread and state()['routines'][0]['skill_version']==1
            d=command('/approvals',dict(target='Internal only',body='Controlled test'))['id']
            approval=state()['approvals'][0]
            command('/approvals/resolve',dict(id=d,revision=1,digest=approval['digest'],approve=True))
            page.close()
        store=profile/'weave/tasks.sqlite'
        snapshot=home/'old.sqlite'
        shutil.copyfile(store,snapshot)
        with web(home,env) as (login,base):
            page=login_page(browser,login,base)
            command('/routines/control',dict(id=r,revision=1,action='pause'))
            page.close()
        with sqlite3.connect(store) as db:
            db.execute('PRAGMA user_version=999')
        # Refuse to run the application over data newer than the binary understands.
        with web(home,env) as (login,base):
            page=browser.new_page()
            try:page.goto(login,wait_until='domcontentloaded')
            except Exception:raise RuntimeError('Login failed') from None
            res=page.request.get(base+'/api/v1/weave/home')
            assert res.status!=200 or 'application/json' not in res.headers.get('content-type','')
            page.close()
        with sqlite3.connect(store) as db:
            assert db.execute('PRAGMA user_version').fetchone()[0]==999
        shutil.copyfile(snapshot,store)
        with web(home,env) as (login,base):
            page=login_page(browser,login,base)
            page.goto(base+'/weave/#goals/'+r)
            expect(page.locator('#goal-detail')).to_contain_text('已暂停')
            data=state()
            assert not data['routines'][0]['enabled']
            assert data['approvals'][0]['state']=='revoked'
            assert not data['activity']
            page.close()
        browser.close()
        print('PASS T11: M1 upgrade, skill version, links, rollback, prior approval revoked and goal held')


if __name__=='__main__':
    run(Path(sys.argv[1]).resolve())
