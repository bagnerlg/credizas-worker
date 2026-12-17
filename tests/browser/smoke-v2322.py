"""Smoke test real Chromium, local in-memory Worker and bridged requests."""
import pathlib, subprocess, urllib.request, urllib.error, json, tempfile
from playwright.sync_api import sync_playwright, expect
root=pathlib.Path(__file__).resolve().parent
proc=subprocess.Popen(['node',str(root/'fixture-v2322.mjs')],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
try:
    port=int(proc.stdout.readline().strip()); backend=f'http://127.0.0.1:{port}'; cookies={}; calls=[]
    def request(path,method='GET',body=None,headers=None):
        h=dict(headers or {});h['Cookie']='; '.join(k+'='+v for k,v in cookies.items());calls.append(path)
        req=urllib.request.Request(backend+path,data=body.encode() if body is not None else None,headers=h,method=method)
        try: response=urllib.request.urlopen(req,timeout=10)
        except urllib.error.HTTPError as e:response=e
        for cookie in response.headers.get_all('Set-Cookie',[]):
            k,v=cookie.split(';',1)[0].split('=',1);cookies[k]=v
        return {'status':response.status,'body':response.read().decode()}
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
        pg=browser.new_page(accept_downloads=True);pg.set_default_timeout(8000);errors=[];pg.on('pageerror',lambda e:errors.append(str(e)))
        pg.expose_function('workerFetch',lambda path,opts:request(path,opts.get('method','GET'),opts.get('body'),opts.get('headers')))
        markup=request('/admin')['body'].replace('location.origin',json.dumps('https://credizas.test'))
        pg.set_content(markup.replace('<script>','<script>window.fetch=async (u,o={})=>{const url=new URL(String(u),"https://credizas.test");const r=await window.workerFetch(url.pathname+url.search,o);return new Response(r.body,{status:r.status,headers:{"content-type":"application/json"}})};</script><script>',1))
        pg.locator('#adminUser').fill('admin');pg.locator('#adminPass').fill('dummy');pg.locator('#loginBtn').click();expect(pg.locator('#adminApp')).to_be_visible();expect(pg.get_by_text('V23.22',exact=True)).to_be_visible()
        pg.locator('#adminAnalysisTab').click();expect(pg.locator('#processTimingPanel')).to_be_visible();assert not any('/process-timing?' in x for x in calls)
        pg.locator('#timingLoad').click();expect(pg.locator('#timingExport')).to_be_enabled();expect(pg.locator('#timingHeadline')).to_contain_text('2 gestiones atrasadas');expect(pg.locator('#timingPriorityRows tr')).to_have_count(2);expect(pg.locator('#timingPriorityRows tr').first).to_contain_text('Cliente late-old');expect(pg.locator('#timingPriorityRows tr').last).to_contain_text('Cliente late-new');expect(pg.locator('#timingSummary')).not_to_be_visible();before=len(calls)
        pg.get_by_role('button',name='Respondidas tarde',exact=True).click();expect(pg.locator('#timingPriorityRows')).to_contain_text('Cliente done-late');expect(pg.locator('#timingPriorityRows tr')).to_have_count(1)
        pg.get_by_role('button',name='Banco / cuotas',exact=True).click();expect(pg.locator('#timingPriorityRows')).to_contain_text('Cliente done-late')
        pg.get_by_role('button',name='Sin fecha verificable',exact=True).click();expect(pg.locator('#timingPriorityRows')).to_contain_text('No se puede medir');expect(pg.locator('#timingPriorityRows')).to_contain_text('No medible')
        pg.get_by_role('button',name='Todos los pendientes',exact=True).click();expect(pg.locator('#timingPriorityPage')).to_contain_text('Página 1 de 2');pg.locator('#timingPriorityNext').click();expect(pg.locator('#timingPriorityPage')).to_contain_text('Página 2 de 2');assert len(calls)==before
        pg.locator('#timingTechnical summary').click();expect(pg.locator('#timingSummary')).to_be_visible();expect(pg.locator('#timingSummary tr')).to_have_count(10)
        with pg.expect_download() as info:pg.locator('#timingExport').click()
        file=info.value;data=pathlib.Path(file.path()).read_text();assert all('ss:Name="'+name+'"' in data for name in ['Prioridades','Resumen','Detalle','Criterios']);assert 'Cliente late-old' in data and 'Horas de atraso' in data;assert len(calls)==before
        pg.locator('#timingTarget').fill('12');pg.locator('#timingTarget').press('Tab');expect(pg.locator('#timingExport')).to_be_disabled();expect(pg.locator('#timingSimple')).not_to_be_visible();pg.locator('#timingLoad').click();expect(pg.locator('#timingExport')).to_be_enabled();assert not errors,errors
        print('OK Chromium: prioridades, filtros, orden de atrasos, detalle plegado, Excel de cuatro hojas, sin consultas adicionales.')
        browser.close()
finally:
    proc.terminate();proc.wait(timeout=5)
