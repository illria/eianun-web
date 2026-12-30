import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

const catalog = JSON.parse(await readFile(new URL('../content/catalog.json', import.meta.url), 'utf8'));
const port = 17000 + Math.floor(Math.random() * 10000);
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['v2/serve.mjs'], {
  env: { ...process.env, HOST: '127.0.0.1', PORT: String(port) }, stdio: 'inherit'
});
let browser;
const artifacts = resolve('test-results');
const pageErrors = [];
const ok = text => console.log(`PASS ${text}`);
async function ready() {
  for (let i=0; i<80; i++) {
    try { const r = await fetch(origin); if (r.ok) return; } catch {}
    await new Promise(r => setTimeout(r,125));
  }
  throw new Error('preview server failed to respond');
}
async function noOverflow(page, width, path) {
  await page.setViewportSize({ width, height: 850 });
  await page.goto(origin+path, {waitUntil:'domcontentloaded'});
  await page.locator('h1').first().waitFor();
  const dimensions = await page.evaluate(() => ({ viewport:document.documentElement.clientWidth, document:document.documentElement.scrollWidth }));
  assert.ok(dimensions.document <= dimensions.viewport + 2, `Overflow ${width}px ${path}: ${JSON.stringify(dimensions)}`);
}
try {
  await ready();
  await mkdir(artifacts,{recursive:true});
  browser = await chromium.launch({
    headless:true, ...(process.env.EIANUN_BROWSER_EXECUTABLE?{executablePath:process.env.EIANUN_BROWSER_EXECUTABLE}:{}),
    args:['--no-sandbox']
  });
  const context = await browser.newContext({ viewport:{width:1440,height:900},colorScheme:'light' });
  const page = await context.newPage();
  page.on('pageerror', error=>pageErrors.push(error.message));
  await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
  assert.match(await page.locator('h1').textContent(),/跨境|实用|科技/);
  assert.ok(await page.locator('.topic-card').count() >= 6);
  assert.ok(await page.locator('.hero-thumbnail').count() > 0);
  await page.screenshot({path:resolve(artifacts,'homepage-desktop.png'),animations:'disabled'});
  await page.locator('#home-search').fill('Bitget');
  await page.locator('.hero-search button[type=submit]').click();
  await page.waitForURL(url=>url.pathname==='/search/'&&url.searchParams.get('q')==='Bitget');
  await page.locator('[data-search-count]').waitFor();
  assert.ok((await page.locator('[data-search-item]:not([hidden])').count())>0);
  await page.locator('[data-topic-filter]').selectOption('web3');
  assert.equal(new URL(page.url()).searchParams.get('topic'),'web3');
  const filtered = await page.locator('[data-search-item]:not([hidden])').all();
  assert.ok(filtered.length>0); for(const el of filtered) assert.equal(await el.getAttribute('data-topic'),'web3');
  await page.locator('[data-source-filter]').selectOption('youtube');
  assert.equal(new URL(page.url()).searchParams.get('source'),'youtube');
  const bySource=await page.locator('[data-search-item]:not([hidden])').all();
  assert.ok(bySource.length>0); for(const el of bySource) assert.ok((await el.getAttribute('data-source')).split(/\s+/).includes('youtube'));
  await page.reload({waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('#site-search').inputValue(),'Bitget');
  assert.equal(await page.locator('[data-topic-filter]').inputValue(),'web3');
  assert.equal(await page.locator('[data-source-filter]').inputValue(),'youtube');
  await page.locator('#site-search').fill('no-result-eianun-123456');
  await page.locator('[data-empty-state]').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-search-item]:not([hidden])').count(),0);
  await page.locator('[data-filter-reset]').click();
  assert.equal(new URL(page.url()).search,'');
  assert.equal(await page.locator('[data-search-item]:not([hidden])').count(),catalog.contents.length+catalog.tools.length+catalog.routes.length);
  await page.locator('[data-kind-filter]').selectOption('tool');
  await page.locator('[data-status-filter]').selectOption('review');
  const pendingTools=await page.locator('[data-search-item]:not([hidden])').all();
  assert.ok(pendingTools.length>0); for(const el of pendingTools) {assert.equal(await el.getAttribute('data-status'),'review');assert.equal(await el.getAttribute('data-kind'),'tool');}
  await page.locator('[data-filter-reset]').click();
  ok('global search, topic/source/status filters, shared URL, empty results and reset');

  await page.goto(origin+'/learn/',{waitUntil:'domcontentloaded'});
  const detail = page.locator('.content-card h3 a').first();
  const detailHref=await detail.getAttribute('href'); await detail.click();
  await page.waitForURL(url=>url.pathname===detailHref);
  assert.ok(await page.locator('.source-list a[href^="https://"]').count() > 0);
  ok('real tutorial detail and original source');

  await page.goto(origin+'/notes/',{waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('.content-card').count(),catalog.contents.filter(c=>c.kind==='note'&&c.sources.some(s=>s.kind==='x')).length);
  const favorite=page.locator('.content-card [data-save-item]').first();
  const favoritePath=await favorite.getAttribute('data-item-url');
  await favorite.click(); assert.equal(await favorite.getAttribute('aria-pressed'),'true');
  await page.goto(origin+'/favorites/',{waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('[data-bookmark-list] .bookmark-card').count(),1);
  assert.equal(await page.locator('[data-bookmark-list] .bookmark-card h3 a').getAttribute('href'),favoritePath);
  await page.reload({waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('[data-bookmark-list] .bookmark-card').count(),1);
  await page.locator('[data-bookmark-clear]').click();
  assert.equal(await page.locator('[data-bookmark-list] .bookmark-card').count(),0);
  await page.locator('[data-bookmark-empty]').waitFor({state:'visible'});
  await page.goto(origin+'/sources/x/',{waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('.content-card').count(),catalog.contents.filter(c=>c.sources.some(s=>s.kind==='x')).length);
  ok('dedicated X notes, source archive, local favorites persistence and clear');

  await page.goto(origin+'/tools/',{waitUntil:'domcontentloaded'});
  const bitget=page.locator('[data-compare-tool][value="bitget"]');
  const kraken=page.locator('[data-compare-tool][value="kraken"]');
  const different=page.locator('[data-compare-tool][value="ifast"]');
  await bitget.check();
  assert.equal(await different.isDisabled(),true);
  assert.equal(await kraken.isDisabled(),false);
  await kraken.check();
  assert.equal(await page.locator('[data-compare-panel]').isVisible(),true);
  assert.equal(await page.locator('.compare-table thead th').count(),3);
  assert.ok(await page.locator('.compare-evidence a[href^="https://"]').count()>0);
  await page.screenshot({path:resolve(artifacts,'tool-comparison-desktop.png'),animations:'disabled'});
  await page.locator('[data-compare-clear]').click();
  assert.equal(await page.locator('[data-compare-panel]').isVisible(),false);
  assert.equal(await page.locator('[data-compare-tool]:checked').count(),0);
  assert.equal(await different.isDisabled(),false);
  await page.goto(origin+'/tools/ifast/',{waitUntil:'domcontentloaded'});
  assert.match(await page.locator('main').innerText(),/官网|来源|证据/);
  assert.ok(await page.locator('main a[href^="https://"]').count()>1);
  ok('actual same-product comparison, incompatible category disabled, primary-source evidence and clear');

  const route = catalog.routes[0].slug;
  await page.goto(origin+`/routes/${route}/`,{waitUntil:'domcontentloaded'});
  const step=page.locator('[data-route-check]').first(); await step.check();
  assert.equal(await page.locator('[data-route-progress]').evaluate(el=>el.value),1);
  await page.reload({waitUntil:'domcontentloaded'});
  assert.equal(await step.isChecked(),true);
  await page.locator('[data-route-reset]').click();
  assert.equal(await step.isChecked(),false);
  await page.reload({waitUntil:'domcontentloaded'});
  assert.equal(await step.isChecked(),false);
  ok('route progress persistence and reset');

  await page.goto(origin+'/nifulei-bank/',{waitUntil:'domcontentloaded'});
  assert.match(await page.locator('h1').textContent(),/迁移/);
  assert.equal((await fetch(origin+'/this-path-does-not-exist/')).status,404);
  ok('legacy compatibility and actual HTTP 404');

  for (const width of [320,390,768,1440]) {
    for (const path of ['/','/learn/','/tools/','/notes/','/favorites/',`/routes/${route}/`]) await noOverflow(page,width,path);
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
  const menu=page.locator('[data-menu-toggle]'); const theme=page.locator('[data-theme-toggle]');
  assert.equal(await menu.isVisible(),true);
  await menu.click(); assert.equal(await menu.getAttribute('aria-expanded'),'true');
  await page.keyboard.press('Escape'); assert.equal(await menu.getAttribute('aria-expanded'),'false');
  await theme.click(); const dark=await page.locator('html').getAttribute('data-theme'); assert.equal(dark,'dark');
  await page.reload({waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  await theme.click();
  await page.screenshot({path:resolve(artifacts,'homepage-mobile.png'),animations:'disabled'});
  ok('mobile menu, Escape, theme persistence and 24 width/route checks');
  assert.deepEqual(pageErrors,[]);
  await context.close();

  const noJs = await browser.newContext({javaScriptEnabled:false});
  const plain = await noJs.newPage();
  await plain.goto(origin+detailHref,{waitUntil:'domcontentloaded'});
  assert.ok(await plain.locator('h1').isVisible());
  assert.ok(await plain.locator('.source-list a[href^="https://"]').count()>0);
  await noJs.close();
  ok('no-JavaScript content is still readable');
  console.log('Browser smoke: all verified.');
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
