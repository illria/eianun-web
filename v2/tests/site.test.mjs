import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir, stat, mkdtemp, mkdir, writeFile, chmod, cp, rm, symlink, readlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRenderer, escapeHtml, safeUrl } from '../lib/render.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = join(root, 'dist-static');
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const manifest = await json(join(out, 'manifest.json'));
const catalog = await json(join(root, 'v2/content/catalog.json'));
const oldRoutes = ['nifulei-bank','nifulei-broker','nifulei-crypto','nifulei-esim','nifulei-roadmap','nifulei-journey','nifulei-about','nifulei-partner'];
const hrefs = html => [...html.matchAll(/\b(?:href|src|action)="([^"]+)"/g)].map(m => m[1].replaceAll('&amp;', '&'));
const walk = async dir => (await Promise.all((await readdir(dir,{withFileTypes:true})).map(entry => entry.isDirectory()?walk(join(dir,entry.name)):[join(dir,entry.name)]))).flat();

test('all generated routes contain pre-rendered HTML and local assets/links resolve', async () => {
  const indexedTitles = new Set(), files = await walk(out);
  const paths = new Set(manifest.pages.map(p => p.path));
  assert.equal(paths.size, manifest.pages.length);
  assert.ok(paths.has('/404.html'));
  for (const page of manifest.pages) {
    const html = await readFile(join(out,page.file),'utf8');
    assert.match(html, /<!doctype html>/i);
    assert.match(html, /lang="zh-CN"/);
    assert.match(html, /<h1[ >][\s\S]+?<\/h1>/);
    assert.match(html, /<meta name="description" content="[^"]+"/);
    assert.match(html, /<main\b/);
    if (!page.noindex) {
      assert.ok(page.title.trim());
      assert.ok(!indexedTitles.has(page.title), `Duplicate indexable title: ${page.title}`);
      indexedTitles.add(page.title);
    }
    assert.doesNotMatch(html, /\b(?:href|src|action)="(?:http:|javascript:|data:)/i);
    for (const href of hrefs(html)) {
      if (href.startsWith('#')) continue;
      if (href.startsWith('https://')) { assert.ok(safeUrl(href)); continue; }
      assert.ok(href.startsWith(`${manifest.basePath}/`), `Unsafe link ${href} in ${page.file}`);
      const local = href.slice(manifest.basePath.length).split(/[?#]/)[0];
      assert.ok(local.startsWith('/'));
      const target = join(out,local,local.endsWith('/')?'index.html':'');
      assert.ok(existsSync(target), `Broken internal link ${href} in ${page.file}`);
    }
  }
  const total = (await Promise.all(files.map(file=>stat(file)))).reduce((s,info)=>s+info.size,0);
  assert.ok(total <= 20*1024*1024, `Artifact exceeded 20 MiB: ${total}`);
  for (const file of files) {
    const rel = file.slice(out.length+1);
    assert.ok(/^[A-Za-z0-9._/-]+$/.test(rel), `Unsafe filename: ${rel}`);
    assert.doesNotMatch(rel, /(^|\/)(node_modules|\.git|\.env[^/]*|\.next|worker|db)(\/|$)|\.(pem|key)$/i);
  }
});

test('legacy links keep usable migration pages and do not index outdated branding', async () => {
  for (const route of oldRoutes) {
    const p = manifest.pages.find(page=>page.path===`/${route}/`);
    assert.ok(p?.noindex, `Missing or indexable migration route ${route}`);
    const html = await readFile(join(out,p.file),'utf8');
    assert.match(html,/页面已迁移/);
    assert.match(html,/name="robots" content="noindex,follow"/);
    assert.doesNotMatch(html,/NIFULEI20|TALA888|SOL999|TEianunExampleAddress|eianun\.example/i);
  }
});

test('all catalog entries have a generated source-backed detail page', async()=>{
  for(const item of catalog.contents) {
    assert.equal(item.status,'published');
    assert.ok(item.sources.length > 0, item.id);
    const html = await readFile(join(out,'learn',item.slug,'index.html'),'utf8');
    assert.ok(html.includes(escapeHtml(item.title)),item.id);
    for(const source of item.sources) {
      assert.ok(safeUrl(source.url),item.id);
      assert.ok(html.includes(`href="${escapeHtml(source.url)}"`),`Missing source ${source.url}`);
    }
  }
  const index = await json(join(out,'search-index.json'));
  assert.equal(index.length,catalog.contents.length+catalog.tools.length+catalog.routes.length);
  for (const entry of index) assert.ok(manifest.pages.some(p=>manifest.basePath+p.path===entry.path));
});

test('renderer escapes untrusted text and rejects unsafe external links', async()=>{
  for(const url of ['javascript:alert(1)','http://example.com/','//example.com','https://user:pw@example.com','https://example.com/\nfoo','/relative']) assert.equal(safeUrl(url),null,url);
  assert.equal(safeUrl('https://example.com/a?b=1&c=2'),'https://example.com/a?b=1&c=2');
  const fixture=structuredClone(catalog);
  const payload='<img src=x onerror="alert(1)">';
  fixture.contents[0].title=payload;
  fixture.contents[0].summary=payload;
  fixture.contents[0].sources[0].url='javascript:alert(1)';
  const html=createRenderer(fixture).find(p=>p.path===`/learn/${fixture.contents[0].slug}/`).html;
  assert.ok(html.includes(escapeHtml(payload)));
  assert.ok(!html.includes(payload));
  assert.doesNotMatch(html,/href="javascript:/i);
  const client = await readFile(join(out,'assets/site.js'),'utf8');
  assert.doesNotMatch(client,/\b(?:innerHTML|outerHTML|insertAdjacentHTML|eval)\b/);
  assert.doesNotMatch(client,/newsletter-email|localStorage\.setItem\([^)]*email/i);
});

const run = (cmd,args,opts={})=>spawnSync(cmd,args,{encoding:'utf8',...opts});
const hash = bytes=>createHash('sha256').update(bytes).digest('hex');

// Isolate deployment checks in an ordinary temp directory with fake id and
// wget. No apk, OpenRC, root escalation, or external network calls are made.
const canMock = process.platform==='linux' && !existsSync('/etc/conf.d/eianun-web') && !existsSync('/etc/init.d/eianun-web') && run('tar',['--version']).status===0;
test('updater rejects a corrupt or unsafe artifact before touching the active version', {skip:!canMock}, async()=>{
  const tmp=await mkdtemp(join(tmpdir(),'eianun-release-test-'));
  try {
    const bin=join(tmp,'bin'); await mkdir(bin);
    for(const [name,source] of Object.entries({id:'#!/bin/sh\nprintf "0\\n"\n',wget:'#!/bin/sh\n[ "$1" = -qO ] || exit 98\ncase "$3" in https://github.com/illria/eianun-web/archive/*.tar.gz) cp "$FIXTURE_TAR" "$2" ;; *) exit 99 ;; esac\n'})) {
      await writeFile(join(bin,name),source); await chmod(join(bin,name),0o755);
    }
    const base=join(tmp,'site');
    const script=join(root,'server/eianun-web-update.sh');
    const makeArchive=async (commit, mode='valid')=>{
      const tree=join(tmp,`eianun-web-${commit}`);await cp(out,tree,{recursive:true});
      // Use independent fixture manifests generated from files in the built site.
      await writeFile(join(tree,'RELEASE'),commit+'\n');
      await rm(join(tree,'SHA256SUMS'),{force:true});
      const files=(await walk(tree)).sort();
      let hashes='';for(const file of files)hashes+=`${hash(await readFile(file))}  ./${file.slice(tree.length+1)}\n`;
      await writeFile(join(tree,'SHA256SUMS'),hashes);
      if(mode==='corrupt')await writeFile(join(tree,'index.html'),'bad payload');
      if(mode==='symlink')await symlink('/etc/passwd',join(tree,'bad-link'));
      const tar=join(tmp,`${commit}.tar.gz`);
      const r=run('tar',['-czf',tar,'-C',tmp,`eianun-web-${commit}`]);assert.equal(r.status,0,r.stderr);
      return tar;
    };
    const call=(commit,tar)=>run('sh',[script],{env:{...process.env,PATH:`${bin}:${process.env.PATH}`,EIANUN_WEB_DIR:base,EIANUN_WEB_RELEASE_COMMIT:commit,FIXTURE_TAR:tar,EIANUN_WEB_ARCHIVE_URL:''}});
    const first='a'.repeat(40), second='b'.repeat(40), third='c'.repeat(40), fourth='d'.repeat(40);
    let reply=call(first,await makeArchive(first));assert.equal(reply.status,0,reply.stderr+reply.stdout);
    assert.equal((await readFile(join(base,'RELEASE'),'utf8')).trim(),first);
    let active=await readlink(base);
    reply=call(second,await makeArchive(second,'corrupt'));assert.notEqual(reply.status,0,reply.stdout);assert.equal(await readlink(base),active);
    reply=call(third,await makeArchive(third,'symlink'));assert.notEqual(reply.status,0,reply.stdout);assert.equal(await readlink(base),active);
    reply=call(fourth,await makeArchive(fourth));assert.equal(reply.status,0,reply.stderr+reply.stdout);
    assert.equal((await readFile(join(base,'RELEASE'),'utf8')).trim(),fourth);
    assert.equal((await readFile(join(active,'RELEASE'),'utf8')).trim(),first);
    // Re-running an unchanged verified release must not rotate it; a damaged
    // active release must be repaired from the verified immutable artifact.
    const fourthActive=await readlink(base);
    reply=call(fourth,join(tmp,`${fourth}.tar.gz`));assert.equal(reply.status,0,reply.stderr+reply.stdout);
    assert.equal(await readlink(base),fourthActive);
    await writeFile(join(base,'index.html'),'local corruption');
    reply=call(fourth,join(tmp,`${fourth}.tar.gz`));assert.equal(reply.status,0,reply.stderr+reply.stdout);
    assert.notEqual(await readlink(base),fourthActive);
    assert.equal(await readFile(join(base,'index.html'),'utf8'),await readFile(join(out,'index.html'),'utf8'));
    await mkdir(`${base}.update-lock`);
    reply=call(fourth,join(tmp,`${fourth}.tar.gz`));assert.notEqual(reply.status,0,reply.stdout);
    assert.equal((await readFile(join(base,'RELEASE'),'utf8')).trim(),fourth);
  } finally {await rm(tmp,{recursive:true,force:true});}
});

test('tool evidence is dated, narrowly scoped to official sources, and covers each catalog tool', async()=>{
  const data=await json(join(root,'v2/content/tool-evidence.json'));
  assert.equal(data.version,1);
  const day = /^\d{4}-\d{2}-\d{2}$/;
  assert.match(data.reviewedAt,day);
  assert.ok(data.reviewedAt<=new Date().toISOString().slice(0,10),'Future review date');
  assert.deepEqual(data.tools.map(t=>t.id).sort(),catalog.tools.map(t=>t.id).sort());
  const hostAllow={
    ifast:['www.ifastgb.com'],lemfi:['www.lemfi.com','support.lemfi.com','lemfi.com'],paypal:['www.paypal.com'],
    bitget:['www.bitget.com'],kraken:['www.kraken.com','support.kraken.com'],lebara:['www.lebara.co.uk'],
    dito:['dito.ph'],chatgpt:['openai.com','help.openai.com']
  };
  for(const tool of data.tools){
    assert.match(tool.productType,/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(typeof tool.productTypeLabel==='string'&&tool.productTypeLabel.trim());
    assert.ok(Array.isArray(tool.evidence));
    const original=catalog.tools.find(t=>t.id===tool.id);
    const html=await readFile(join(out,'tools',original.slug,'index.html'),'utf8');
    if(!tool.evidence.length){
      assert.equal(tool.eligibility,null,`${tool.id}: unsupported eligibility`);
      assert.equal(tool.fees,null,`${tool.id}: unsupported fee`);
      assert.equal(tool.verifiedAt,null,`${tool.id}: unsupported verification date`);
      continue;
    }
    assert.ok(typeof tool.eligibility==='string'&&tool.eligibility.trim(),tool.id);
    assert.ok(typeof tool.fees==='string'&&tool.fees.trim(),tool.id);
    assert.match(tool.verifiedAt,day);
    assert.ok(tool.verifiedAt<=data.reviewedAt,tool.id);
    assert.ok(html.includes(escapeHtml(tool.eligibility)),`Missing eligibility on ${tool.id}`);
    assert.ok(html.includes(escapeHtml(tool.fees)),`Missing fees on ${tool.id}`);
    const urls=new Set();
    for(const ev of tool.evidence){
      assert.ok(safeUrl(ev.url),ev.url);
      assert.ok(hostAllow[tool.id]?.includes(new URL(ev.url).hostname),`Unverified evidence hostname: ${tool.id} ${ev.url}`);
      assert.match(ev.verifiedAt,day);assert.ok(ev.verifiedAt<=data.reviewedAt);
      assert.ok(typeof ev.label==='string'&&ev.label.trim());
      assert.ok(typeof ev.summary==='string'&&ev.summary.trim());
      assert.ok(!urls.has(ev.url),`Duplicate evidence URL: ${ev.url}`);urls.add(ev.url);
      assert.ok(html.includes(`href="${escapeHtml(ev.url)}"`),`Missing official evidence link: ${ev.url}`);
    }
  }
  // This release has eight researched tools. Future evidence may expand, but
  // no product gets a qualification/rate merely because its homepage worked.
  assert.ok(data.tools.filter(t=>t.evidence.length).length>=8);
  const byId=new Map(data.tools.map(t=>[t.id,t]));
  assert.equal(byId.get('bitget').productType,byId.get('kraken').productType);
  assert.equal(byId.get('lebara').productType,byId.get('dito').productType);
  assert.notEqual(byId.get('ifast').productType,byId.get('lemfi').productType);
  const toolPage=await readFile(join(out,'tools/index.html'),'utf8');
  const comparisons=[...toolPage.matchAll(/<input\b[^>]*\bdata-compare-tool\b[^>]*>/g)].map(m=>m[0]);
  assert.equal(comparisons.length,data.tools.length);
  for(const tool of data.tools){
    const checkbox=comparisons.find(tag=>tag.includes(`value="${tool.id}"`));
    assert.ok(checkbox,`Missing compare checkbox: ${tool.id}`);
    assert.ok(checkbox.includes(`data-product-type="${tool.productType}"`),`Missing comparison category: ${tool.id}`);
  }
});

test('new navigation routes render actual content and never fabricate incentives', async()=>{
  const paths=new Set(manifest.pages.map(p=>p.path));
  for(const path of ['/notes/','/sources/','/favorites/','/offers/']) assert.ok(paths.has(path),`Missing ${path}`);
  const notes=await readFile(join(out,'notes/index.html'),'utf8');
  const sourceCenter=await readFile(join(out,'sources/index.html'),'utf8');
  const favorites=await readFile(join(out,'favorites/index.html'),'utf8');
  assert.match(notes,/X/);
  const xNotes=catalog.contents.filter(c=>c.sources.some(s=>s.kind==='x'));
  assert.ok(xNotes.length>0,'Expected real source-backed X notes');
  assert.ok(xNotes.some(c=>notes.includes(`/learn/${c.slug}/`)),'X notes page does not link any actual catalog item');
  assert.match(sourceCenter,/YouTube/);assert.match(sourceCenter,/博客/);assert.match(sourceCenter,/>X\b|X 手记/);
  assert.match(favorites,/收藏/);
  const offers=await readFile(join(out,'offers/index.html'),'utf8');
  if(catalog.offers.length===0) assert.match(offers,/暂无|没有|未发布/,'Empty offer page should not imply live campaigns');
  for(const page of manifest.pages){
    const html=await readFile(join(out,page.file),'utf8');
    assert.doesNotMatch(html,/NIFULEI20|TALA888|SOL999|TEianunExampleAddress|eianun\.example/i);
    // Every new tab protects the opener and referrer, including channel and evidence links.
    for(const tag of [...html.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)].map(m=>m[0])){
      const rel=/\brel="([^"]+)"/.exec(tag)?.[1]?.split(/\s+/)||[];
      assert.ok(rel.includes('noopener')&&rel.includes('noreferrer'),`Unprotected target=_blank on ${page.path}`);
    }
  }
});

test('a configured canonical origin generates RSS and safe JSON-LD without touching the default artifact',async()=>{
  const tmp=await mkdtemp(join(tmpdir(),'eianun-seo-build-'));
  try {
    // Copy only source directory into a disposable fixture; main worktree's
    // default dist-static must stay exactly as built before tests began.
    await cp(join(root,'v2'),join(tmp,'v2'),{recursive:true});
    const before=hash(await readFile(join(out,'manifest.json')));
    const fixtureUrl='https://example.test';const base='/hub';
    const result=run(process.execPath,[join(tmp,'v2/build.mjs')],{cwd:tmp,env:{...process.env,SITE_URL:fixtureUrl,BASE_PATH:base}});
    assert.equal(result.status,0,result.stderr+result.stdout);
    const fixtureOut=join(tmp,'dist-static');
    const fixtureManifest=await json(join(fixtureOut,'manifest.json'));
    assert.equal(fixtureManifest.siteUrl,fixtureUrl);assert.equal(fixtureManifest.basePath,base);
    const feed=await readFile(join(fixtureOut,'feed.xml'),'utf8');
    assert.match(feed,/<rss\b/);assert.match(feed,/<channel>/);assert.match(feed,/<item>/);
    assert.ok(feed.includes(`${fixtureUrl}${base}/learn/`),'RSS must use absolute item links');
    const sitemap=await readFile(join(fixtureOut,'sitemap.xml'),'utf8');
    for(const page of fixtureManifest.pages){
      const html=await readFile(join(fixtureOut,page.file),'utf8');
      if(!page.noindex){
        const canonical=`${fixtureUrl}${base}${page.canonicalPath||page.path}`;
        assert.ok(html.includes(`rel="canonical" href="${canonical}"`),`Missing canonical ${page.path}`);
        assert.ok(html.includes(`${base}/feed.xml`)||html.includes(`${fixtureUrl}${base}/feed.xml`),`Missing feed discovery: ${page.path}`);
        assert.ok(sitemap.includes(`<loc>${canonical}</loc>`),`Missing sitemap entry: ${page.path}`);
        const scripts=[...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)];
        assert.ok(scripts.length>0,`Missing JSON-LD: ${page.path}`);
        for(const match of scripts){const data=JSON.parse(match[1]);assert.ok(data&&typeof data==='object');assert.ok(match[1].includes('https://schema.org'));}
      } else {
        assert.ok(!sitemap.includes(`<loc>${fixtureUrl}${base}${page.path}</loc>`),`Noindex page in sitemap: ${page.path}`);
      }
    }
    const injected=structuredClone(catalog);
    injected.contents[0].title='</script><img src=x onerror="alert(1)">';
    const detail=createRenderer(injected,{basePath:base,siteUrl:fixtureUrl}).find(p=>p.path===`/learn/${injected.contents[0].slug}/`).html;
    assert.doesNotMatch(detail,/<\/script>\s*<img\s+src=x/i);
    for(const match of detail.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) JSON.parse(match[1]);
    assert.equal(hash(await readFile(join(out,'manifest.json'))),before,'Fixture build changed the primary artifact');
  } finally {await rm(tmp,{recursive:true,force:true});}
});
