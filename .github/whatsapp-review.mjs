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
      assert.equal(await page.locator('#servicio option:not([disabled])').count(),4);
      assert.equal(await page.locator('input[type=tel]').count(),0);
      assert.equal(await page.locator('#correo').evaluate(e=>e.required),false);
      assert.equal(await page.locator('#modalidad').inputValue(),'cotizacion');
      for(const card of await page.locator('.plan [data-service]').all()){
        const selected=await card.getAttribute('data-service');
        await card.click();
        assert.equal(await page.locator('#servicio').inputValue(),selected);
      }
      await page.locator('#nombre').fill('Prueba automatizada');
      await page.locator('#correo').fill('correo-falso');
      assert(!(await page.locator('#correo').evaluate(e=>e.checkValidity())));
      await page.locator('#correo').fill('');
      assert(await page.locator('form').evaluate(el=>el.checkValidity()));
      await page.locator('#modalidad').selectOption('canje');
      assert(page.url().endsWith('#planes'));
      assert.equal(await page.locator('#servicio').inputValue(),'');
      assert(await page.locator('#plan-mode-hint').isVisible());
      await page.locator('.plan [data-service="Sitio web profesional"]').click();
      assert(page.url().endsWith('#contacto'));
      assert.equal(await page.locator('#servicio').inputValue(),'Sitio web profesional');
      assert.equal(await page.locator('#modalidad').inputValue(),'canje');
      assert.equal(await page.locator('#nombre').inputValue(),'Prueba automatizada');
      assert(await page.locator('#propuesta-canje').evaluate(e=>e.required&&!e.disabled));
      assert(await page.locator('#observaciones').evaluate(e=>e.required));
      await page.locator('#observaciones').fill('Página para cafetería');
      await page.locator('#propuesta-canje').fill('Cupones de café');
      assert(await page.locator('form').evaluate(el=>el.checkValidity()));
      await page.locator('#modalidad').selectOption('oferta');
      assert(page.url().endsWith('#planes'));
      await page.locator('.plan [data-service="Paquete estrella"]').click();
      assert.equal(await page.locator('#servicio').inputValue(),'Paquete estrella');
      assert(await page.locator('#cupon').evaluate(e=>e.required));
      assert(!(await page.locator('form').evaluate(el=>el.checkValidity())));
      await page.locator('#cupon').fill('PRUEBA-OFERTA');
      assert(await page.locator('form').evaluate(el=>el.checkValidity()));
      await page.locator('#modalidad').selectOption('cotizacion');
      await page.locator('#servicio').selectOption('Servicio personalizado');
      await page.locator('#observaciones').fill('');
      assert(await page.locator('#observaciones').evaluate(e=>e.required));
      assert(!(await page.locator('form').evaluate(el=>el.checkValidity())));
      await page.locator('#observaciones').fill('Proyecto a medida');
      assert(await page.locator('form').evaluate(el=>el.checkValidity()));
      assert.equal(errors.length,0,errors.join('; '));
      console.log('PASS '+width+'px: layout, all package buttons, mode routing, preserved data, optional email, custom description, coupon validation');
      await page.close();
    }
    const p=await browser.newPage({viewport:{width:390,height:844}});
    let received=false;
    await p.route('https://wa.me/50760876684?**',async route=>{
      const dest=new URL(route.request().url());
      const message=dest.searchParams.get('text');
      assert.equal(route.request().method(),'GET');
      assert(message.includes('Modalidad: Solicitar en canje'));
      assert(message.includes('Paquete: Plan 2'));
      assert(message.includes('Nombre: Prueba automatizada'));
      assert(message.includes('Proyecto: Página para cafetería'));
      assert(message.includes('Propuesta de canje: Cupones de café'));
      assert(message.includes('Cupón: PRUEBA-CANJE'));
      assert(!message.includes('Correo:'));
      received=true;
      await route.fulfill({status:200,contentType:'text/html',body:'<p>Mock WhatsApp; no message sent</p>'});
    });
    await p.goto('http://127.0.0.1:8765/?modalidad=canje&cupon=PRUEBA-CANJE#contacto');
    await p.waitForURL('**#planes');
    assert.equal(await p.locator('#modalidad').inputValue(),'canje');
    assert.equal(await p.locator('#servicio').inputValue(),'');
    assert.equal(await p.locator('#cupon').inputValue(),'PRUEBA-CANJE');
    await p.locator('.plan [data-service="Sitio web profesional"]').click();
    await p.locator('#nombre').fill('Prueba automatizada');
    await p.locator('#observaciones').fill('Página para cafetería');
    await p.locator('#propuesta-canje').fill('Cupones de café');
    await p.locator('button[type=submit]').click();
    await p.waitForURL('https://wa.me/50760876684?**');
    assert(received,'WhatsApp message was not prepared');
    console.log('PASS direct coupon link and WhatsApp message (intercepted, no real message sent)');
    await p.close();
  }finally{server.close()}
}finally{await browser.close()}
