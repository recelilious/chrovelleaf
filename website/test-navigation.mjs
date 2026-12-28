// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

// Run the same checks on loopback and GitHub Pages. Use a light OS with a
// saved dark preference to expose accidental fallback to either default.
export async function checkNavigation(browser,base,timeout=5000,preview=false) {
  const page=await browser.newPage({colorScheme:'light',viewport:{width:1340,height:870}});
  page.setDefaultTimeout(timeout);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  try {
    await page.addInitScript(()=>{
      if (window!==window.top) return;
      localStorage.setItem('chrovelleaf.theme','dark');
      const samples=window.samples={count:0,failures:[]};
      const check=()=>{
        const header=document.querySelector('header');
        if (header) {
          samples.count++;
          const surfaces=[document.documentElement,document.querySelector('.site-provider'),header];
          const backgrounds=surfaces.map(el=>getComputedStyle(el).backgroundColor);
          const panel=document.querySelector('.doc-panel');
          if (backgrounds.join('/')!=='rgb(17, 17, 17)/rgb(17, 17, 17)/rgb(27, 27, 27)' ||
              (panel && getComputedStyle(panel).backgroundColor!=='rgb(17, 17, 17)'))
            samples.failures.push(backgrounds);
        }
        requestAnimationFrame(check);
      };
      requestAnimationFrame(check);
    });

    // Stop before React can repair an incorrect static theme.
    let resume;
    const paused=new Promise(resolve=>{resume=resolve;});
    const script='**/web/site-*.js';
    await page.route(script,async route=>{await paused;await route.continue();});
    await page.goto(base+'guides/first-window/',{waitUntil:'commit'});
    await page.waitForFunction(()=>window.samples.count>=3);
    assert.deepEqual(await page.evaluate(()=>[document.documentElement.dataset.ready??null,window.samples.failures]),[null,[]]);
    resume();
    await page.waitForSelector('html[data-ready=true]');
    await page.unroute(script);
    await page.evaluate(()=>{window.originalHeader=document.querySelector('header');});
    const components=page.locator('#nav a[href$="components/"]');
    assert.equal(await components.evaluate(el=>getComputedStyle(el).textDecorationLine),'none');
    assert.equal(await components.evaluate(el=>getComputedStyle(el).transitionDuration.split(',')[0]),'0.15s');
    assert.equal(await page.locator('.ch-lighten').evaluate(el=>getComputedStyle(el).transitionDuration),'0.2s, 0.2s');
    await components.hover();
    await components.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    assert.equal(await components.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(50, 50, 50)');
    await page.mouse.down();
    assert.match(await components.evaluate(el=>el.style.transform),/translate3d\(0px, 0px, -2px\)/);
    await page.mouse.up();
    await page.waitForURL(base+'components/');
    await page.waitForSelector('.directory');
    await page.evaluate(()=>scrollTo(0,400));
    const previousY=await page.evaluate(()=>scrollY);
    assert(previousY>0);
    await page.locator('#nav a[href$="agents/"]').press('Enter');
    await page.waitForURL(base+'agents/');
    await page.waitForSelector('.agent-files');
    assert.equal(await page.evaluate(()=>scrollY),0);
    await page.goBack();
    await page.waitForSelector('.directory');
    await page.waitForFunction(y=>scrollY===y,previousY);
    await page.goForward();
    await page.waitForSelector('.agent-files');
    await page.locator('.ch-footer-links a').first().click();
    await page.waitForURL(base+'examples/#sources-and-credits');
    await page.waitForFunction(()=>document.getElementById('sources-and-credits')?.getBoundingClientRect().top>=64 &&
      document.querySelector('.doc-panel')?.scrollTop>0);
    // A slow response must never replace a more recent destination.
    let release;
    const hold=new Promise(resolve=>{release=resolve;});
    await page.route(base+'platforms/',async route=>{await hold;await route.continue();},{times:1});
    await Promise.all([page.waitForRequest(base+'platforms/'),page.locator('#nav a[href$="platforms/"]').click()]);
    await components.click();
    await page.waitForSelector('.directory');
    release();
    await page.locator('.names a[href$="components/Button/"]').click();
    await page.waitForURL(base+'components/Button/');
    await page.frameLocator('iframe').locator('html[data-color-scheme=dark] #app[data-status=ready]').waitFor();
    assert.equal(await page.title(),'Button · Chrovelleaf');
    const canonical=page.locator('link[rel=canonical]');
    if (preview) assert.equal(await canonical.count(),0);
    else assert.equal(await canonical.getAttribute('href'),'https://recelilious.github.io/chrovelleaf/components/Button/');
    assert.equal(await components.getAttribute('aria-current'),'location');
    assert(await page.evaluate(()=>window.originalHeader===document.querySelector('header')));
    const samples=await page.evaluate(()=>window.samples);
    assert.deepEqual(samples.failures,[]);
    await page.emulateMedia({reducedMotion:'reduce'});
    await components.hover();
    await page.mouse.down();
    assert.deepEqual(await components.evaluate(el=>[getComputedStyle(el).transitionDuration,getComputedStyle(el).transform]),['0s','none']);
    await page.mouse.up();
    await page.waitForSelector('.directory');
    assert.equal(await page.locator('.ch-lighten').evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
    // If HTML and script generations differ, follow the real link and allow
    // the destination to load its own bundle and static fallback.
    await page.route(base+'agents/',route=>route.fulfill({contentType:'text/html',body:'<title>Old shell</title>'}),{times:1});
    await page.locator('#nav a[href$="agents/"]').click();
    await page.waitForURL(base+'agents/');
    await page.waitForSelector('html[data-ready=true] .agent-files');
    assert(await page.evaluate(()=>!window.originalHeader && getComputedStyle(document.querySelector('.site-provider')).colorScheme==='dark'));
    assert.deepEqual(errors,[]);
    console.log('Dark navigation passed across '+samples.count+' sampled frames, including delayed startup, history, fragment and interrupted navigation. Reduced motion passed.');
  } finally {
    await page.close();
  }
}
