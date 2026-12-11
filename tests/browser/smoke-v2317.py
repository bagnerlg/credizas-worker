"""Actual Chromium clicks with synthetic Worker/KV, routed through Python (no public network)."""
import subprocess, pathlib, urllib.request, urllib.error, json
from playwright.sync_api import sync_playwright, expect
root=pathlib.Path(__file__).resolve().parent
proc=subprocess.Popen(['node',str(root/'fixture-v2317.mjs')],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
try:
    port=int(proc.stdout.readline().strip()); backend=f'http://127.0.0.1:{port}'; origin='https://credizas.test'; patches=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
        page=browser.new_page();page.set_default_timeout(8000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        # Chromium navigation is restricted in some test environments. Load the actual HTML
        # from the local Worker, then bridge fetch requests without browser network navigation.
        cookies={}
        def request(path,method='GET',body=None,headers=None):
            h=dict(headers or {});h['Cookie']='; '.join(k+'='+v for k,v in cookies.items())
            if method=='PATCH':patches.append(json.loads(body))
            req=urllib.request.Request(backend+path,data=body.encode() if body is not None else None,headers=h,method=method)
            try: response=urllib.request.urlopen(req,timeout=10)
            except urllib.error.HTTPError as e:response=e
            for cookie in response.headers.get_all('Set-Cookie',[]):
                k,v=cookie.split(';',1)[0].split('=',1);cookies[k]=v
            return {'status':response.status,'body':response.read().decode()}
        def bridge(path,opts):
            return request(path,opts.get('method','GET'),opts.get('body'),opts.get('headers'))
        def mount():
            markup=request('/admin')['body'].replace('location.origin',json.dumps(origin))
            # Recreate page to clear JS state; keep fixture cookies as a normal reload would.
            pg=browser.new_page();pg.set_default_timeout(8000);pg.on('pageerror',lambda e:errors.append(str(e)));pg.expose_function('workerFetch',bridge)
            pg.set_content(markup.replace('<script>', '<script>window.fetch=async (u,o={})=>{const url=new URL(String(u),"https://credizas.test");const r=await window.workerFetch(url.pathname+url.search,o);return new Response(r.body,{status:r.status,headers:{"content-type":"application/json"}})};</script><script>',1))
            return pg
        page.close();page=mount();page.locator('#adminUser').fill('admin');page.locator('#adminPass').fill('dummy');page.locator('#loginBtn').click();expect(page.locator('#adminApp')).to_be_visible();expect(page.get_by_text('V23.18',exact=True)).to_be_visible()
        page.locator('#fQ').fill('return-p1');page.locator('#searchBtn').click();row=page.locator('#rows tr').filter(has_text='Cliente return-p1');expect(row).to_have_count(1)
        # Click original Configuración route, not just backend. Blank reason must be visible, no request.
        row.locator('.config-menu summary').first.click();row.locator('[data-edit-steps]').click();editor=row.locator('.stage-control-row').filter(has=page.locator('[data-state-p1-all]'));editor.locator('select').select_option('REQUIERE DATOS');editor.locator('[data-save-stage-all]').click();expect(editor.locator('[data-stage-error]')).to_contain_text('Escribe el detalle');assert not patches
        editor.locator('[data-stage-detail]').fill('Corregir parámetro de domicilio');editor.locator('[data-save-stage-all]').click();expect(page.locator('#adminActionMsg')).to_contain_text('Estado guardado: Precalificación');expect(row).to_contain_text('REQUIERE INFORMACIÓN');expect(row).to_contain_text('Formalización en pausa');assert patches[-1]['etapa']=='PRECALIFICACION';assert patches[-1]['estado']=='REQUIERE DATOS'
        # Fresh document navigation verifies persistence instead of relying on the current DOM.
        page.close();page=mount();expect(page.locator('#adminApp')).to_be_visible();page.locator('#fQ').fill('return-p1');page.locator('#searchBtn').click();row=page.locator('#rows tr').filter(has_text='Cliente return-p1');expect(row).to_contain_text('REQUIERE INFORMACIÓN');expect(row).to_contain_text('Corregir parámetro de domicilio');assert not errors,errors
        # Verify direct action and unchanged active editor as well.
        row.locator('[data-toggle-state-edit]').click();active=row.locator('[data-active-editor]');active.locator('select').select_option('APROBADA');active.locator('[data-save-stage]').click();expect(page.locator('#adminActionMsg')).to_contain_text('APROBADA');expect(row.locator('[data-return-p1]')).to_be_visible()
        row.locator('[data-return-p1]').click();editor=row.locator('.stage-control-row').filter(has=page.locator('[data-state-p1-all]'));expect(editor.locator('select')).to_have_value('REQUIERE DATOS');editor.locator('[data-stage-detail]').fill('Fallo KV de prueba');editor.locator('[data-save-stage-all]').click();expect(editor.locator('[data-stage-error]')).to_contain_text('HTTP 503');expect(editor.locator('[data-stage-detail]')).to_have_value('Fallo KV de prueba');expect(row.locator('[data-return-p1]')).to_be_visible()
        editor.locator('[data-stage-detail]').fill('Corregir ingreso mensual');editor.locator('[data-save-stage-all]').click();expect(row).to_contain_text('Corregir ingreso mensual');expect(row).to_contain_text('REQUIERE INFORMACIÓN');assert not errors,errors
        print('OK Chromium: edición histórica, detalle obligatorio, PATCH, persistencia, botón directo, editor activo y fallo KV visible sin perder el texto.')
        browser.close()
finally:
    proc.terminate();proc.wait(timeout=5)
