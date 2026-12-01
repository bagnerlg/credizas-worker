"""Optional browser regression. Requires Python Playwright + local Chromium; no external requests."""
import subprocess, pathlib, io, os
from playwright.sync_api import sync_playwright, expect
from PIL import Image
root=pathlib.Path(__file__).resolve().parent
proc=subprocess.Popen(['node',str(root/'fixture-v2313.mjs')],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
try:
    port=int(proc.stdout.readline().strip());url=f'http://127.0.0.1:{port}'
    image=io.BytesIO();Image.new('RGB',(180,120),'white').save(image,'PNG');file={'name':'prueba.png','mimeType':'image/png','buffer':image.getvalue()}
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
        page=browser.new_page();page.set_default_timeout(7000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.route('**/*',lambda route:route.continue_() if route.request.url.startswith(url) else route.abort())
        page.add_init_script("window.Tesseract={createWorker:async()=>({recognize:async()=>({data:{text:'DPI 1234 56789 0123'}}),setParameters:async()=>{},terminate:async()=>{}})};")
        page.goto(url);expect(page.locator('#sellerLoginSelect option')).to_have_count(2)
        page.locator('#sellerLoginSelect').select_option(index=1);page.locator('#sellerLoginPin').fill('1234');page.locator('#sellerLoginBtn').click()
        expect(page.locator('#sellerPageInfo')).to_contain_text('37 solicitudes');expect(page.locator('.case-row')).to_have_count(20);expect(page.locator('#sellerAutoRefresh')).not_to_be_checked()
        page.locator('#sellerNextPage').click();expect(page.locator('#sellerPageInfo')).to_contain_text('Página 2');expect(page.locator('.case-row')).to_have_count(17)
        page.locator('#caseSearchInput').fill('case-34');page.locator('#caseSearchBtn').click();expect(page.locator('.case-row')).to_have_count(1)
        page.locator('#newCaseBtn').click();page.locator('#dpiFront').set_input_files(file);page.locator('#dpiBack').set_input_files(file);expect(page.locator('#analyzeBtn')).to_be_enabled();page.locator('#analyzeBtn').click();expect(page.locator('#formCard')).to_be_visible();expect(page.locator('#extractMsg')).to_contain_text('Tesseract obtuvo texto');expect(page.locator('[name="datos_basicos.numero_dpi"]')).to_have_value('1234567890123')
        page.evaluate("window.Tesseract={createWorker:async()=>{throw Error('offline')}}")
        page.locator('#analyzeBtn').click();expect(page.locator('#extractMsg')).to_contain_text('Tesseract no pudo');expect(page.locator('#formCard')).to_be_visible()
        page.locator('#homeBtn').click();page.locator('#caseSearchInput').fill('Cliente ready');page.locator('#caseSearchBtn').click();expect(page.locator('.case-row')).to_have_count(1);page.locator('[data-open-case="ready"]').click();expect(page.locator('#screen2')).to_be_visible();page.locator('#stage2Selfie').set_input_files(file);page.locator('#stage2Utility').set_input_files(file);expect(page.locator('#stage2ManualBtn')).to_be_enabled();page.locator('#stage2ManualBtn').click();expect(page.locator('#stage2FormCard')).to_be_visible();expect(page.locator('#stage2ExtractMsg')).to_contain_text('documentos guardados')
        page.goto(url+'/admin');page.locator('#adminUser').fill('admin');page.locator('#adminPass').fill('dummy');page.locator('#loginBtn').click();expect(page.locator('#adminPageInfo')).to_contain_text('37 solicitudes');expect(page.locator('#rows tr')).to_have_count(20);page.locator('#adminNextPage').click();expect(page.locator('#adminPageInfo')).to_contain_text('Página 2');expect(page.locator('#rows tr')).to_have_count(17)
        page.goto(url+'/?admin=1&case_id=bank&stage=3');expect(page.locator('#bankManualBtn')).to_be_visible();page.evaluate("window.Tesseract={createWorker:async()=>{throw Error('offline')}}");page.locator('#bankApprovalImage').set_input_files(file);expect(page.locator('#bankOcrAmount')).to_be_visible();expect(page.locator('#ocrBankText')).to_contain_text('Completa los seis campos manualmente');expect(page.locator('#saveBankApprovalBtn')).to_be_enabled();
        for selector,value in [('#bankOcrAuth','123456789012'),('#bankOcrAmount','1000'),('#bankOcrDown','0'),('#bankOcrTerm','6'),('#bankOcrPayment','200'),('#bankOcrDate','2026-12-01')]:page.locator(selector).fill(value)
        page.locator('#saveBankApprovalBtn').click();expect(page.get_by_text('Respuesta final del banco guardada.',exact=True)).to_be_visible()
        assert not errors,errors
        browser.close();print('OK Chromium: paginación vendedor/admin, OCR alternativo simulado, fallo local, formalización manual y captura bancaria con imagen.')
finally:
    proc.terminate();proc.wait(timeout=5)
