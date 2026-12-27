// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

export async function checkArticle(browser,base) {
  const page=await browser.newPage({viewport:{width:1440,height:960},colorScheme:'dark',reducedMotion:'reduce'});
  page.setDefaultTimeout(4500);
  await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{
    value:{writeText:async text=>{window.articleClipboard=text;}}
  }));
  const visit=async name=>{
    await page.goto(base+'components/'+name+'/');
    await page.waitForSelector('html[data-ready=true]');
    const frame=page.frameLocator('iframe[title^="'+name+' ·"]');
    await frame.locator('#app[data-status=ready]').waitFor();
    return frame;
  };
  try {
    const button=await visit('Button');
    assert.equal(await button.locator('html').getAttribute('data-color-scheme'),'dark');
    await page.getByRole('textbox',{name:'Label',exact:true}).fill('Export now');
    await page.getByRole('button',{name:/Variant/}).press('Enter');
    await page.getByRole('option',{name:'Negative',exact:true}).click();
    const specimen=button.getByRole('button',{name:'Export now',exact:true});
    await specimen.waitFor();
    await page.getByRole('switch',{name:'Disabled',exact:true}).press('Space');
    await specimen.and(button.locator('button[disabled]')).waitFor({state:'attached'});
    await page.locator('.web-example-code .copy').press('Enter');
    assert.match(await page.evaluate(()=>window.articleClipboard),/variant=\{"negative"\}[\s\S]*isDisabled[\s\S]*Export now/);
    await page.getByRole('status').filter({hasText:'Copied to clipboard'}).waitFor({state:'attached'});
    await page.getByRole('button',{name:'Reset demo'}).press('Enter');
    await button.getByRole('button',{name:'Save changes',exact:true}).waitFor();
    assert.equal(await page.getByRole('textbox',{name:'Label',exact:true}).inputValue(),'Save changes');
    assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'Reset demo');
    const properties=page.getByRole('table',{name:'Button reference'});
    assert(await properties.getByRole('rowheader',{name:'text',exact:true}).isVisible());
    assert.equal(await properties.getByRole('columnheader').count(),3);

    await page.setViewportSize({width:320,height:800});
    const divider=await visit('Divider');
    await page.getByRole('button',{name:/Orientation/}).press('Enter');
    await page.getByRole('option',{name:'Vertical',exact:true}).click();
    await divider.locator('.divider-specimen.vertical [role=separator]').waitFor();
    const layout=await page.locator('.example-layout').evaluate(el=>({
      frameBottom:el.querySelector('iframe').getBoundingClientRect().bottom,
      controlsTop:el.querySelector('.example-controls').getBoundingClientRect().top,
      overflow:document.documentElement.scrollWidth>innerWidth
    }));
    assert(layout.controlsTop>=layout.frameBottom && !layout.overflow);

    const toggle=await visit('Switch');
    await page.getByRole('textbox',{name:'Description',exact:true}).fill('Install fixes overnight');
    await toggle.getByText('Install fixes overnight',{exact:true}).waitFor();
    await toggle.getByRole('switch',{name:'Auto-update',exact:true}).press('Space');
    assert(await toggle.getByRole('switch',{name:'Auto-update',exact:true}).isChecked());
  } finally {
    await page.close();
  }

  const staticPage=await browser.newPage({javaScriptEnabled:false,viewport:{width:360,height:800}});
  try {
    await staticPage.goto(base+'components/Button/');
    assert(await staticPage.getByRole('table',{name:'Button reference'}).getByRole('rowheader',{name:'text',exact:true}).isVisible());
    assert(await staticPage.getByRole('link',{name:'React Spectrum 2 web reference'}).isVisible());
    assert(!await staticPage.locator('iframe').isVisible());
  } finally {
    await staticPage.close();
  }
  console.log('Checked component parameters, code copy, reset focus and static API tables in Chromium.');
}
