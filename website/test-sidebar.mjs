// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

export async function checkSidebar(browser,base,timeout=6000) {
  const page=await browser.newPage({viewport:{width:1366,height:820},colorScheme:'dark'});
  page.setDefaultTimeout(timeout);
  const errors=[];
  await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{
    value:{writeText:async text=>{window.markdown=text;}}
  }));
  page.on('pageerror',error=>errors.push(error.message));
  try {
    const api=base+'components/Button/#api-reference';
    await page.goto(api);
    const current=page.locator('.toc a[aria-current]');
    await page.waitForSelector('html[data-ready=true]');
    const checkAnchor=async ()=>{
      await page.waitForFunction(()=>{
        const heading=document.getElementById('api-reference');
        const panel=document.querySelector('.doc-panel');
        const offset=heading.getBoundingClientRect().top-panel.getBoundingClientRect().top;
        return scrollY===0 && panel.scrollTop>0 && offset>=20 && offset<=48;
      });
      await page.waitForSelector('.toc [href="#api-reference"][aria-current]');
      assert.equal(await current.textContent(),'API reference');
    };
    await checkAnchor();
    const anchor=page.getByRole('link',{name:'Link to API reference'});
    await anchor.focus();
    await page.waitForFunction(()=>getComputedStyle(document.activeElement).opacity==='1');
    await page.getByRole('button',{name:'Copy for LLM'}).click();
    await page.waitForFunction(()=>window.markdown?.includes('import { Button } from "@chrovelleaf";'));
    assert(!await page.evaluate(()=>window.markdown.includes('from \'@react-spectrum/s2')));
    await page.getByRole('button',{name:'Markdown options'}).click();
    await page.getByRole('menuitem',{name:'View as Markdown'}).waitFor();
    await page.keyboard.press('Escape');
    await page.evaluate(()=>{window.savedTree=document.querySelector('.sidebar [role=treegrid]');});
    const tree=page.locator('.sidebar [role=treegrid]');
    const family=tree.getByText('Checkboxes, switches and radios',{exact:true});
    await family.click();
    const toggle=tree.locator('a[href$="/Switch/"]');
    await toggle.waitFor();
    await page.waitForFunction(()=>!document.documentElement.classList.contains('nav-motion'));
    await toggle.press('Enter');
    await page.waitForURL(base+'components/Switch/');
    await tree.locator('a[aria-current=page][href$="/Switch/"]').waitFor();
    assert(await page.evaluate(()=>window.savedTree===document.querySelector('.sidebar [role=treegrid]')));
    assert.equal(await page.locator('.doc-panel').evaluate(el=>el.scrollTop),0);
    await page.locator('.toc a[href="#api-reference"]').press('Enter');
    await checkAnchor();
    await page.goBack();
    await page.waitForFunction(()=>document.querySelector('.doc-panel').scrollTop===0);
    await page.goBack();
    await page.waitForURL(api);
    await checkAnchor();
    assert(await toggle.isVisible(),'Keep the previously opened section expanded.');
    await page.emulateMedia({reducedMotion:'reduce'});
    await family.click();
    await toggle.waitFor({state:'hidden'});
    assert(await page.evaluate(()=>!document.documentElement.classList.contains('nav-motion')));
    await page.setViewportSize({width:375,height:812});
    await page.goto(base+'components/Button/');
    await page.waitForSelector('html[data-ready=true]');
    await page.evaluate(()=>scrollTo(0,260));
    const picker=page.locator('.mobile-contents button');
    await picker.click();
    await page.getByRole('option',{name:'API reference',exact:true}).click();
    await page.waitForURL(api);
    await page.waitForFunction(()=>document.querySelector('.mobile-contents button').innerText.includes('API reference'));
    assert(await page.evaluate(()=>document.getElementById('api-reference').getBoundingClientRect().top>=60));
    assert.deepEqual(errors,[]);
    console.log('Checked deep links, independent article scrolling, retained sidebar, history and mobile section picker.');
  } finally {
    await page.close();
  }
}
