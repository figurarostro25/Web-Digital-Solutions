import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import assert from 'node:assert/strict';

const browser=await chromium.launch({headless:true});
await fs.mkdir('review',{recursive:true});
try {

  const root=process.cwd();
  const server=http.createServer(async(req,res)=>{
    const pathname=new URL(req.url,'http://localhost').pathname;
    const rel=pathname==='/'?'index.html':pathname.substring(1);
    if(rel!=='index.html'&&!/^assets\/[\w.-]+$/.test(rel)){res.writeHead(404).end();return;}
    try{
      const data=await fs.readFile(path.join(root,rel));
      res.setHeader('Content-Type',rel.endsWith('.jpg')?'image/jpeg':rel.endsWith('.svg')?'image/svg+xml':'text/html; charset=utf-8');res.end(data);
    }catch{res.writeHead(404).end()}
  });
  await new Promise(resolve=>server.listen(8765,'127.0.0.1',resolve));
  try{
    for(const width of [320,390,768,1024,1440]){
      const page=await browser.newPage({viewport:{width,height:900},deviceScaleFactor:1,isMobile:width<651,hasTouch:width<651});
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.goto('http://127.0.0.1:8765/');
      await page.evaluate(()=>{for(const img of document.images)img.loading='eager'});
      await page.evaluate(()=>Promise.all([...document.images].map(img=>img.decode())));
      assert.equal(await page.locator('h1').count(),1);
      assert.equal(await page.locator('form').count(),1);
      assert.equal(await page.locator('.plan').count(),3);
      assert.equal(await page.locator('.project').count(),11);
      assert.equal(await page.locator('.project').evaluateAll(cards=>new Set(cards.map(c=>c.href)).size),11);
      assert.equal(await page.locator('.service').count(),6);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Horizontal overflow at '+width);
      const hidden=await page.evaluate(()=>[...document.querySelectorAll('.project h3')].some(el=>{let r=el.getBoundingClientRect();return r.width<=0||r.height<=0||getComputedStyle(el).visibility==='hidden'}));
      assert(!hidden,'Hidden project title at '+width);
      if(width<=880){
        await page.locator('.menu-toggle').click();
        assert.equal(await page.locator('.menu-toggle').getAttribute('aria-expanded'),'true');
        await page.locator('#nav-links a[href="#planes"]').click();
        assert.equal(await page.locator('.menu-toggle').getAttribute('aria-expanded'),'false');
      }
      for(const card of await page.locator('.plan [data-service]').all()){
        const service=await card.getAttribute('data-service');
        await card.click();
        assert.equal(await page.locator('#servicio').inputValue(),service);
      }
      assert.equal(await page.locator('#modalidad').inputValue(),'cotizacion');
      assert(!(await page.locator('#canje-details').isVisible()));
      await page.locator('[data-request-mode="canje"]').click();
      assert.equal(await page.locator('#modalidad').inputValue(),'canje');
      assert(await page.locator('#propuesta-canje').isVisible());
      assert(await page.locator('#propuesta-canje').evaluate(e=>e.required&&!e.disabled));
      assert(await page.locator('#observaciones').evaluate(e=>e.required));
      await page.locator('#modalidad').selectOption('cotizacion');
      assert(await page.locator('#propuesta-canje').evaluate(e=>!e.required&&e.disabled));
      await page.locator('#nombre').fill('Prueba automatizada');
      await page.locator('#correo').fill('test@example.com');
      await page.locator('#telefono').fill('abcdefg');
      assert(!(await page.locator('#telefono').evaluate(el=>el.checkValidity())),'Phone letters accepted');
      await page.locator('#telefono').fill('+507 6000-0000');
      assert(await page.locator('form').evaluate(el=>el.checkValidity()),'Valid form rejected');
      assert.equal(await page.locator('form').getAttribute('action'),'https://formsubmit.co/cevenpro@gmail.com');
      assert.equal(await page.locator('input[name="_captcha"][value="false"]').count(),0);
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.waitForTimeout(200);
      assert.equal(errors.length,0,errors.join('; '));
      console.log('PASS '+width+'px: no overflow, images, cards, navigation, plan CTA, phone and form validation');
      await page.close();
    }
    // Intercept POST locally: does not send email or contact FormSubmit.
    const p=await browser.newPage();
    let received=false;
    await p.route('https://formsubmit.co/cevenpro@gmail.com',async route=>{
      const data=route.request().postData()||'';
      assert(route.request().method()==='POST');
      const params=new URLSearchParams(data);assert(params.get('Servicio')==='Paquete estrella');assert(params.get('email')==='test@example.com');assert(params.get('_honey')==='');assert.equal(params.get('Modalidad'),'canje');assert.equal(params.get('Cupón'),'PRUEBA-CANJE');assert.equal(params.get('Propuesta de canje'),'Servicios de prueba');
      received=true;await route.fulfill({status:200,contentType:'text/html',body:'<p>Mock test only</p>'});
    });
    await p.goto('http://127.0.0.1:8765/?modalidad=canje&cupon=PRUEBA-CANJE#contacto');
    assert.equal(await p.locator('#modalidad').inputValue(),'canje');
    assert.equal(await p.locator('#servicio').inputValue(),'Paquete estrella');
    assert.equal(await p.locator('#cupon').inputValue(),'PRUEBA-CANJE');
    await p.locator('#propuesta-canje').fill('Servicios de prueba');
    await p.locator('#nombre').fill('Prueba automatizada');
    await p.locator('#correo').fill('test@example.com');
    await p.locator('#telefono').fill('60000000');
    await p.locator('#observaciones').fill('Prueba local');
    await p.locator('button[type=submit]').click();
    await p.waitForURL('https://formsubmit.co/cevenpro@gmail.com');
    assert(received,'POST not observed');
    console.log('PASS mock FormSubmit POST (real email not sent).');
    await p.close();
  }finally{server.close()}
}finally{await browser.close()}
