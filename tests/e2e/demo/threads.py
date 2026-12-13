"""T24. Requires explicit authorization to use the configured OpenCode Go route."""
from pathlib import Path
import tempfile, os, json, subprocess, shutil
from playwright.sync_api import sync_playwright, expect
from assistant import login_page
from verify import web, OUT, ARCHIVE


def send(page, text, count):
    page.fill('#prompt', text)
    page.click('#send')
    expect(page.locator('.message.user').last).to_contain_text(text)
    expect(page.locator('#conversation:visible .reply .message-actions')).to_have_count(count,timeout=90000)


def run():
    with tempfile.TemporaryDirectory(prefix='weave-main-') as tmp, sync_playwright() as pw:
        home=Path(tmp)
        env={'PATH':os.environ['PATH'],'HOME':tmp,'DSH_HOME':str(home/'profile')}
        archive=home/ARCHIVE.name
        shutil.copyfile(ARCHIVE,archive)
        patch=home/'test.yml'
        patch.write_text(json.dumps([
            {'id':'credentials','config':{'path':str(Path.home()/'.dsh/.credentials.yaml')}},
            {'id':'llm-pi-ai','config':{'providers':{'opencode-go':{'apiKeyEnv':'OPENCODE_GO_API_KEY'}}}},
        ]))
        subprocess.run(['dsh','web','--help'],cwd=home,env=env,check=True,stdout=subprocess.DEVNULL)
        subprocess.run(['dsh','plugin','--profile','web','add',str(archive),'--ignore-scripts'],
                       cwd=home,env=env,check=True,timeout=120)
        browser=pw.chromium.launch(channel='chrome',headless=True)
        with web(home,env,('--patch',str(patch))) as (login,base):
            page=login_page(browser,login,base)
            expect(page.locator('#section-name')).to_have_text('主会话')
            endpoint=base+'/api/v1/weave/home'
            identity=page.request.get(endpoint).json()['mainThread']
            send(page,'请记下此对话的测试代号是青松，只回答收到。',1)
            assert page.request.get(endpoint).json()['turns'][0]['thread']==identity
            page.fill('#prompt','保留这条主线草稿')
            page.locator('.user').first.get_by_text('从这里旁聊').click()
            expect(page.locator('#reference')).to_contain_text('青松')
            page.get_by_text('移除',exact=True).click()
            send(page,'旁聊里只回答 7 加 8 的结果。',1)
            expect(page.locator('#section-name')).to_have_text('旁聊')
            page.screenshot(path=str(OUT/'side.png'),full_page=True)
            page.locator('.reply').first.get_by_text('带回主会话').click()
            expect(page.locator('#reference')).to_be_visible()
            expect(page.locator('#prompt')).to_have_value('保留这条主线草稿')
            assert len(page.request.get(endpoint).json()['turns'])==2
            send(page,'请回答主会话的测试代号，再列出引用里的结果。',2)
            expect(page.locator('.reply').last).to_contain_text('青松')
            expect(page.locator('.reply').last).to_contain_text('15')
            page.locator('.quoted').first.click()
            expect(page.locator('#modal-title')).to_contain_text('旁聊')
            page.click('#close')
            page.reload()
            expect(page.locator('#messages .user')).to_have_count(2)
            page.screenshot(path=str(OUT/'main.png'),full_page=True)
            second=login_page(browser,login,base)
            second.set_viewport_size({'width':390,'height':844})
            expect(second.locator('#section-name')).to_have_text('主会话')
            expect(second.locator('.quoted')).to_have_count(1)
            assert second.request.get(endpoint).json()['mainThread']==identity
            assert second.evaluate('document.body.scrollWidth<=innerWidth')
            second.screenshot(path=str(OUT/'main-phone.png'),full_page=True)
            second.close()
            page.close()
        with web(home,env,('--patch',str(patch))) as (login,base):
            page=login_page(browser,login,base)
            expect(page.locator('.reply')).to_have_count(2)
            assert page.request.get(base+'/api/v1/weave/home').json()['mainThread']==identity
            page.locator('#recent a').first.click()
            expect(page.locator('#section-name')).to_have_text('旁聊')
            page.on('dialog',lambda d:d.accept())
            page.click('#erase')
            expect(page.locator('#section-name')).to_have_text('主会话')
            expect(page.locator('.quoted')).to_have_text('引用的原消息已删除')
            page.close()
        browser.close()
        print('PASS T24: stable main, side isolation, explicit quote return, source, drafts, reload, two contexts, restart, deletion')


if __name__=='__main__':
    run()
