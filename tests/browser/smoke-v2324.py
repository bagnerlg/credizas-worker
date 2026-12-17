"""Smoke test real Chromium, local in-memory Worker and bridged requests."""
import pathlib, subprocess, urllib.request, urllib.error, json, tempfile
from playwright.sync_api import sync_playwright, expect
root=pathlib.Path(__file__).resolve().parent
proc=subprocess.Popen(['node',str(root/'fixture-v2324.mjs')],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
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
        pg.locator('#adminUser').fill('admin');pg.locator('#adminPass').fill('dummy');pg.locator('#loginBtn').click();expect(pg.locator('#adminApp')).to_be_visible();expect(pg.get_by_text('V23.24',exact=True)).to_be_visible()
        pg.locator('#adminAnalysisTab').click();expect(pg.locator('#processTimingPanel')).to_be_visible();assert not any('/process-timing?' in x for x in calls)
        pg.locator('#timingLoad').click();expect(pg.locator('#timingExport')).to_be_enabled();expect(pg.locator('#timingSimpleSummary tr')).to_have_count(3);expect(pg.locator('#timingPriorityRows tr').first).to_contain_text('Cliente late-old');expect(pg.locator('#timingHeadline')).to_contain_text('vencidas al corte');before=len(calls)
        pg.get_by_role('button',name='Sin medición',exact=True).click();expect(pg.locator('#timingPriorityRows')).to_contain_text('Sin fechas suficientes')
        pg.get_by_role('button',name='Todos los pendientes',exact=True).click();expect(pg.locator('#timingPriorityPage')).to_contain_text('Página 1 de');pg.locator('#timingPriorityNext').click();expect(pg.locator('#timingPriorityPage')).to_contain_text('Página 2 de');assert len(calls)==before
        pg.locator('#timingOwner').select_option('seller');assert len(calls)==before
        with pg.expect_download() as info:pg.locator('#timingExport').click()
        file=info.value;data=pathlib.Path(file.path()).read_text();assert all('ss:Name="'+name+'"' in data for name in ['Control','Resumen','Detalle','Criterios']);assert 'Cliente late-old' in data and 'Vence (8 AM)' in data and 'ss:Type="DateTime"' in data;assert len(calls)==before
        import xml.etree.ElementTree as ET
        rootxml=ET.fromstring(data);ns={'s':'urn:schemas-microsoft-com:office:spreadsheet'};sheets=rootxml.findall('s:Worksheet',ns);assert len(sheets)==4;assert len(sheets[0].find('s:Table',ns).findall('s:Row',ns)[0].findall('s:Cell',ns))==20
        # Verify the downloaded workbook has one row per case, including an actual
        # multi-turn case from a distinct fixture and never merging equal names.
        def values(row): return [x.find('s:Data',ns).text or '' for x in row.findall('s:Cell',ns)]
        main=[values(row) for row in sheets[0].find('s:Table',ns).findall('s:Row',ns)[1:]]
        detail=[values(row) for row in sheets[2].find('s:Table',ns).findall('s:Row',ns)[1:]]
        assert len(main)==len({r[2] for r in main})
        assert {r[2] for r in main}=={r[0] for r in detail}
        assert len(detail)>len(main), (len(detail),len(main))
        pg.locator('#timingFrom').fill('2026-12-02');pg.locator('#timingFrom').press('Tab');expect(pg.locator('#timingExport')).to_be_disabled();expect(pg.locator('#timingSimple')).not_to_be_visible();pg.locator('#timingLoad').click();expect(pg.locator('#timingExport')).to_be_enabled();assert not errors,errors
        print('OK Chromium: Excel Control expediente único, Detalle íntegro, cuatro hojas XML, filtros y cambio de período.')
        browser.close()
finally:
    proc.terminate();proc.wait(timeout=5)
