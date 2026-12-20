"""Independent acceptance checks for the Atlas trial, run only inside the temporary MERN image."""
from concurrent.futures import ThreadPoolExecutor
import runpy
import secrets
import sys
from playwright.sync_api import sync_playwright, expect

sys.path.insert(0, "/input/checks")
import relayCheck as api
services = runpy.run_path('/input/checks/mongo-web.py')['services']
api.base = 'http://127.0.0.1:8187'
trips = '/api/trips'
alice, bob = [{'username':name, 'password':secrets.token_hex(10)} for name in ('Mira','Ari')]

with services() as (restart, _):
    api.call('GET',trips,expect=(401,))
    for user in [alice,bob]:
        api.call('POST','/api/register',body=user,expect=(201,))
    api.call('POST','/api/register',body=alice,expect=(409,))
    owner, other = api.login(alice), api.login(bob)
    api.call('POST',trips,owner,{'title':' ','region':'Alps'},(400,))
    record = {'title':'Kestrel Ridge', 'region':'Western Ghats'}
    _, trip, _ = api.call('POST',trips,owner,record,(201,))
    assert trip['version']==1 and trip['stage']=='Planned'
    item = trips+'/'+trip['id']
    assert api.call('GET',trips,other)[1]==[]
    api.call('GET',item,other,expect=(404,))
    api.call('POST',item+'/notes',other,{'version':1,'text':'Blocked'},(404,))
    api.call('POST',item+'/advance',other,{'version':1},(404,))
    api.call('POST',item+'/notes',owner,{'version':1,'text':'  '},(400,))
    with ThreadPoolExecutor(2) as pool:
        replies = list(pool.map(lambda _: api.call('POST',item+'/advance',owner,{'version':1},(200,409))[0],range(2)))
        assert sorted(replies)==[200,409]
    note = 'North transect complete'
    api.call('POST',item+'/notes',owner,{'version':1,'text':note},(409,))
    api.call('POST',item+'/notes',owner,{'version':2,'text':note})
    restart(record['title'])
    saved = api.call('GET',item,owner)[1]
    assert saved['stage']=='Active' and saved['version']==3 and saved['notes']==[note]
    assert saved['history']==['Planned','Active']
    api.call('POST',item+'/advance',owner,{'version':3})
    api.call('POST',item+'/advance',owner,{'version':4},(409,))
    api.call('POST','/api/logout',owner)
    api.call('GET',item,owner,expect=(401,))
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path='/usr/bin/chromium-headless-shell',args=['--disable-dev-shm-usage'])
        page = browser.new_page(viewport={'width':1440,'height':900})
        page.set_default_timeout(6000)
        assert page.request.post(api.base+'/api/login',data=alice).ok
        for name, region in [('Moraine Survey','Ladakh'),('Cloud Forest','Nilgiris'),('Snowline Traverse','Himachal Pradesh')]:
            assert page.request.post(api.base+trips,data={'title':name,'region':region}).status==201
        page.goto(api.base+'/trips')
        def hook(name):
            return page.locator('[data-cs="'+name+'"]')
        expect(hook('open')).to_have_count(4)
        page.get_by_role('tab', name='Complete', exact=True).press('Enter')
        expect(hook('open')).to_have_count(1)
        expect(hook('open')).to_contain_text('Kestrel Ridge')
        page.get_by_role('tab', name='All', exact=True).click()
        hook('open').filter(has_text='Snowline Traverse').click()
        expect(hook('detail')).to_contain_text('Snowline Traverse')
        expect(page.locator('[data-cs-kit="field-panorama"]')).to_contain_text('Snowline Traverse')
        hook('advance').click()
        expect(page.locator('[aria-current="step"]')).to_have_text('Active')
        hook('note').fill('Mark the east trail before dawn.')
        hook('save-note').click()
        expect(hook('detail')).to_contain_text('Mark the east trail before dawn.')
        page.reload()
        expect(hook('detail')).to_contain_text('Mark the east trail before dawn.')
        expect(page.locator('[aria-current="step"]')).to_have_text('Active')
        for view in ['detail','list']:
            if view=='list':
                hook('back').click()
                expect(hook('open')).to_have_count(4)
            for width in (390,768,1440):
                page.set_viewport_size({'width':width,'height':900})
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
                page.screenshot(path=f'/tmp/atlas-{view}-{width}.jpg', full_page=True,quality=83)
        browser.close()
