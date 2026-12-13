"""Owner-requested Goals flow, in two synthetic browser contexts."""
from pathlib import Path
import tempfile, os, shutil, subprocess
from playwright.sync_api import sync_playwright, expect
from assistant import login_page
from verify import web, ARCHIVE, OUT


def run():
    with tempfile.TemporaryDirectory(prefix='weave-goals-') as tmp, sync_playwright() as pw:
        home=Path(tmp)
        env={'PATH':os.environ['PATH'],'HOME':tmp,'DSH_HOME':str(home/'profile')}
        archive=home/ARCHIVE.name
        shutil.copyfile(ARCHIVE,archive)
        subprocess.run(['dsh','web','--help'],cwd=home,env=env,check=True,stdout=subprocess.DEVNULL)
        subprocess.run(['dsh','plugin','--profile','web','add',str(archive),'--ignore-scripts'],
                       cwd=home,env=env,check=True,timeout=120)
        browser=pw.chromium.launch(channel='chrome',headless=True)
        with web(home,env) as (login,base):
            page=login_page(browser,login,base)
            other=login_page(browser,login,base)
            other.set_viewport_size({'width':390,'height':844})
            page.on('dialog',lambda d:d.accept())
            errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            def state():
                return page.request.get(base+'/api/v1/weave/home').json()
            try:
                assert page.locator('nav a').all_inner_texts()==['主会话','目标','收件箱','记忆']
                page.fill('#prompt','比较 A1 交期和价格。上期：A1：交期 6 周，报价 50 元。 本期：A1：交期 7 周，报价 55 元。')
                page.click('#send')
                page.get_by_text('只比较一次',exact=True).click()
                expect(page.locator('.chat-card')).to_contain_text('上涨 5 元',timeout=12000)
                expect(page.locator('.chat-card')).to_contain_text('上期原文')
                page.get_by_text('以后照这次做',exact=True).click()
                page.get_by_text('只保存做法',exact=True).click()
                page.locator('dialog[open] button.solid').click()
                expect(page.locator('#notice')).to_contain_text('已保存')
                assert not state()['goals'] and not state()['routines']
                files=Path(env['DSH_HOME'])/'weave/sources'
                (files/'previous.txt').write_text('A1：交期 6 周，报价 50 元。')
                (files/'current.txt').write_text('A1：交期 7 周，报价 55 元。')
                page.fill('#prompt','帮我跟踪 A1 的价格和交期，每周五 20:00 北京时间使用更新的文件。')
                page.click('#send')
                expect(page.locator('#modal-title')).to_have_text('安排持续跟踪')
                expect(page.locator('#modal-body input[type=time]')).to_have_value('20:00')
                page.click('#modal-body .solid')
                expect(page.locator('#modal-body [role=alert]')).to_be_visible()
                assert not state()['goals']
                page.check('#modal-body input[type=checkbox]')
                page.click('#modal-body .solid')
                expect(page.locator('#goal-detail')).to_contain_text('每周五 20:00')
                url=page.url
                goal=state()['goals'][0]['id']
                assert url.endswith(goal)
                page.locator('#goal-detail').get_by_text('置顶',exact=True).click()
                expect(page.locator('#goal-detail')).to_contain_text('取消置顶')
                page.locator('#goal-detail').get_by_text('立即运行一次',exact=True).click()
                expect(page.locator('#reports')).to_contain_text('已送达',timeout=12000)
                page.click('#primary-link')
                page.locator('#messages').get_by_text('调整要求',exact=True).last.click()
                page.locator('#modal-body select').first.select_option('price')
                page.check('#modal-body input[type=checkbox]')
                page.click('#modal-body .solid')
                expect(page.locator('#goal-detail')).to_contain_text('只看报价')
                page.reload()
                expect(page.locator('#goal-detail')).to_contain_text('只看报价')
                assert page.url==url
                page.locator('#goal-detail').get_by_text('立即运行一次',exact=True).click()
                expect(page.locator('#reports button')).to_have_count(2,timeout=12000)
                fresh=state()['activity'][0]
                updated=page.request.get(base+'/api/v1/weave/tasks/'+fresh['task_id']).json()
                assert [c['field'] for c in updated['artifact']['changes']]==['报价']
                page.goto(url)
                other.goto(url)
                expect(other.locator('#goal-detail')).to_contain_text('只看报价')
                expect(other.locator('#goal-detail')).to_contain_text('上涨 5 元')
                assert other.evaluate('document.body.scrollWidth <= innerWidth')
                other.screenshot(path=str(OUT/'goals-phone.png'),full_page=True)
                page.screenshot(path=str(OUT/'goal.png'),full_page=True)
                page.locator('#goal-detail').get_by_text('跳过一次',exact=True).click()
                expect(page.locator('#goal-detail')).to_contain_text('跳过一次')
                page.wait_for_function("document.querySelector('#goal-detail').innerText.includes('已跳过一次')")
                page.locator('#goal-detail').get_by_text('暂停',exact=True).click()
                expect(page.locator('#goal-detail')).to_contain_text('已暂停')
                page.locator('#goal-detail').get_by_text('← 全部目标').click()
                page.locator('#filters').get_by_text('待我决定').click()
                expect(page.locator('#goals-list')).to_contain_text('已暂停')
                page.locator('#goals-list a').first.click()
                page.locator('#goal-detail').get_by_text('恢复',exact=True).click()
                expect(page.locator('#goal-detail')).to_contain_text('下次执行')
                page.locator('#goal-detail').get_by_text('更多操作',exact=True).click()
                page.locator('#goal-detail').get_by_text('结束跟踪',exact=True).click()
                expect(page.locator('#goal-detail')).to_contain_text('跟踪已结束')
                assert not state()['routines'][0]['enabled']
                page.goto(base+'/weave/#routines/'+goal)
                expect(page.locator('#goal-detail')).to_contain_text('上涨 5 元')
                page.click('nav a[href="#inbox"]')
                page.get_by_text('活动',exact=True).click()
                expect(page.locator('#work-items')).to_contain_text('仅发送到本机收件箱')
                page.get_by_text('建议',exact=True).click()
                expect(page.locator('#work-items')).to_contain_text('没有开始执行')
                page.click('nav a[href="#goals"]')
                page.locator('#filters').get_by_text('已完成').click()
                expect(page.locator('#goals-list')).to_contain_text('已完成')
                assert len(state()['goals'])==1
                assert not errors, errors
                print('PASS single comparison, optional method, explicit consent, stable cross-client goal, skip/pause/resume/end, history and old URL')
            except Exception:
                print('Errors',errors[:2],page.locator('body').inner_text()[:650])
                page.screenshot(path=str(OUT/'goal-error.png'))
                raise
            finally:
                browser.close()

if __name__=='__main__':
    run()
