import {chromium} from 'playwright';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import assert from 'node:assert/strict';

const browser=await chromium.launch({headless:true});
await fs.mkdir('review',{recursive:true});
try {

  const projects=[{"key":"tramitamas","name":"TramitaMás","desc":"Servicios financieros y legales · Portal de trámites","url":"https://tramitamas.vercel.app/","domain":"tramitamas.vercel.app","matcher":"tramita|préstamo|trámite"},{"key":"esteticaslim","name":"Estética Slim","desc":"Estética integral · Sitio de servicios y reservas","url":"https://www.esteticaslim.co/","domain":"esteticaslim.co","matcher":"estética|slim"},{"key":"cevenpro","name":"Cevenpro","desc":"Bienes raíces · Catálogo y búsqueda de propiedades","url":"https://cevenpro.com/","domain":"cevenpro.com","matcher":"cevenpro|propiedades|inmobiliaria"},{"key":"isspanama","name":"ISS Panamá","desc":"Sector marítimo · Sitio web corporativo","url":"https://gymsport.vercel.app/","domain":"gymsport.vercel.app","matcher":"iss|interoceanic|combustible|bunkering"},{"key":"figurarostro","name":"Figura Rostro","url":"https://figurarostro.life/","domain":"figurarostro.life","matcher":"figura|rostro|estética|bienestar"}];
  const captures=await Promise.all(projects.map(async p=>{
    const page=await browser.newPage({viewport:{width:1348,height:926},deviceScaleFactor:1});
    try {
      const response=await page.goto(p.url,{waitUntil:'domcontentloaded',timeout:25000});
      if(!response?.ok()) throw Error('HTTP '+response?.status());
      if(p.key==='isspanama') {
        const enter=page.getByText('Entrar',{exact:false}).first();
        if(await enter.isVisible({timeout:3000}).catch(()=>false)) await enter.click({timeout:6000});
      }
      await page.waitForTimeout(2500);
      const title=await page.title(), body=(await page.locator('body').innerText()).slice(0,4500);
      const host=new URL(page.url()).hostname.replace(/^www\./,'');
      if(host!==p.domain.replace(/^www\./,'')||!new RegExp(p.matcher,'i').test(title+' '+body)||/just a moment|access denied|dns_probe|not found/i.test(title)) throw Error('Portada no verificable: '+title);
      await Promise.race([page.evaluate(()=>document.fonts.ready),page.waitForTimeout(2000)]);
      await page.screenshot({path:'assets/'+p.key+'.jpg',type:'jpeg',quality:76,animations:'disabled'});
      console.log('CAPTURE '+p.name+' — '+title);
      return p;
    }catch(e){console.log('UNAVAILABLE '+p.name+': '+e.message);return null;}
    finally{await page.close()}
  }));
  let html=await fs.readFile('index.html','utf8');
  for(const p of captures.filter(Boolean)){
    const marker='data-project="'+p.key+'"';
    const begin=html.indexOf(marker),end=html.indexOf('</a>',begin);
    assert(begin>=0&&end>begin,'Card not found '+p.key);
    const card=html.slice(begin,end);
    const target=/<div class="cover placeholder"[^>]*>[\s\S]*?<\/div>/;
    assert(target.test(card),'Placeholder not found '+p.key);
    html=html.slice(0,begin)+card.replace(target,'<img class="cover" src="assets/'+p.key+'.jpg" alt="Captura de portada de '+p.name+'" width="1348" height="926" loading="lazy">')+html.slice(end);
  }
  await fs.writeFile('index.html',html);
  console.log('Captured '+captures.filter(Boolean).length+' of '+projects.length+' new or pending screenshots.');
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
      assert.equal(await page.locator('.project').count(),10);
      assert.equal(await page.locator('.project').evaluateAll(cards=>new Set(cards.map(c=>c.href)).size),10);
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
      if([390,1440].includes(width)) {await page.locator('#portafolio').scrollIntoViewIfNeeded(); await page.locator('#portafolio').screenshot({path:'review/portafolio-'+width+'.png',animations:'disabled'});}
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
      const params=new URLSearchParams(data);assert(params.get('Servicio')==='Sitio web profesional');assert(params.get('email')==='test@example.com');assert(params.get('_honey')==='');
      received=true;await route.fulfill({status:200,contentType:'text/html',body:'<p>Mock test only</p>'});
    });
    await p.goto('http://127.0.0.1:8765/');
    await p.locator('.plan.featured [data-service]').click();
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
