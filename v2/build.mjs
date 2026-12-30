import { readFile, writeFile, mkdir, rm, cp, rename, mkdtemp, chmod, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRenderer, escapeHtml, safeUrl } from './lib/render.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dataPath = join(root, 'v2/content/catalog.json');
const output = join(root, 'dist-static');
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const slugOk = value => typeof value==='string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const idOk = value => typeof value==='string' && /^[a-z0-9][a-z0-9_-]*$/.test(value);
const nonempty = value => typeof value==='string' && value.trim().length>0;
const requireText = (o, keys, path) => keys.forEach(k=>assert(nonempty(o[k]),`${path}.${k} must be nonempty text`));
const requireArray = (a, path) => assert(Array.isArray(a),`${path} must be an array`);
const unique = (list,key,path,validator=idOk) => {
  const values=new Set();
  for(const item of list){
    assert(item && typeof item === 'object', `${path}: invalid item`);
    assert(validator(item[key]),`${path} invalid ${key}: ${item[key]}`);
    assert(!values.has(item[key]),`${path} duplicate ${key}: ${item[key]}`);
    values.add(item[key]);
  }
  return values;
};
const refs = (items, ids, path) => {
  requireArray(items,path);
  for(const id of items)assert(ids.has(id),`${path}: missing reference ${id}`);
};
const dateOk = value => value===null || (typeof value==='string' && /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value) && !Number.isNaN(Date.parse(value)));
const checkUrl = (url,path,nullable=false) => assert((nullable && url===null)||safeUrl(url),`${path}: expected a safe HTTPS URL`);
const rawBase = process.env.BASE_PATH || '';
const basePath = rawBase==='/'?'':rawBase.replace(/\/$/,'');
assert(!basePath || /^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(basePath),'BASE_PATH must be empty or a safe /prefix');
let siteUrl = '';
if(process.env.SITE_URL){
  const candidate=safeUrl(process.env.SITE_URL);
  assert(candidate,'SITE_URL must be an HTTPS origin');
  const parsed=new URL(candidate);
  assert(parsed.pathname==='/'&&!parsed.search&&!parsed.hash,'SITE_URL must be an origin, use BASE_PATH for path prefix');
  siteUrl=parsed.origin;
}

const catalog=JSON.parse(await readFile(dataPath,'utf8'));
assert(catalog.site && typeof catalog.site==='object','site must be an object');
requireText(catalog.site,['name','tagline','description'],'site');
assert(catalog.site.channels && typeof catalog.site.channels==='object','site.channels must be an object');
for(const [k,url] of Object.entries(catalog.site.channels))checkUrl(url,`site.channels.${k}`);
for(const k of ['topics','contents','tools','routes','updates','offers'])requireArray(catalog[k],k);
const topicIds=unique(catalog.topics,'id','topics',slugOk);
const contentIds=unique(catalog.contents,'id','contents');
const toolIds=unique(catalog.tools,'id','tools');
unique(catalog.contents,'slug','contents',slugOk);
unique(catalog.tools,'slug','tools',slugOk);
unique(catalog.routes,'slug','routes',slugOk);
unique(catalog.updates,'id','updates');
assert(topicIds.size>0,'catalog must contain topics');
for(const t of catalog.topics)requireText(t,['title','description'],`topic ${t.id}`);
for(const c of catalog.contents){
  const p=`content ${c.id}`;
  requireText(c,['title','summary','topic','kind','status'],p);
  assert(topicIds.has(c.topic),`${p}: bad topic ${c.topic}`);
  assert(['guide','note','article'].includes(c.kind),`${p}: bad kind`);
  assert(c.status==='published',`${p}: unpublished content cannot enter static catalog`);
  requireArray(c.tags,`${p}.tags`); assert(c.tags.every(nonempty),`${p}.tags contains non-text`);
  requireArray(c.sources,`${p}.sources`); assert(c.sources.length>0,`${p}: missing sources`);
  for(const s of c.sources){
    assert(['youtube','blog','x'].includes(s.kind),`${p}: unsupported source kind`);
    checkUrl(s.url,`${p}.source`);
    requireText(s,['label'],`${p}.source`);
    if(s.kind==='youtube'){
      const u=new URL(s.url);
      assert((['www.youtube.com','youtube.com','m.youtube.com'].includes(u.hostname)&&u.pathname==='/watch'&&/^[A-Za-z0-9_-]{11}$/.test(u.searchParams.get('v')||''))||(u.hostname==='youtu.be'&&/^\/[A-Za-z0-9_-]{11}$/.test(u.pathname)),`${p}: source must link to an exact YouTube video`);
    }
  }
  if(c.thumbnailUrl){
    checkUrl(c.thumbnailUrl,`${p}.thumbnailUrl`);
    const thumb=new URL(c.thumbnailUrl);
    const youtubeIds=c.sources.filter(s=>s.kind==='youtube').map(s=>{const u=new URL(s.url);return u.hostname==='youtu.be'?u.pathname.slice(1):u.searchParams.get('v');});
    assert(['i.ytimg.com','img.youtube.com'].includes(thumb.hostname)&&youtubeIds.some(id=>thumb.pathname===`/vi/${id}/hqdefault.jpg`),`${p}: thumbnail does not match a verified source video ID`);
  }
  refs(c.toolIds,toolIds,`${p}.toolIds`);
  assert(dateOk(c.publishedAt),`${p}: invalid publishedAt`);
  assert(typeof c.verifiedAt==='string'&&dateOk(c.verifiedAt),`${p}: invalid verifiedAt`);
}
for(const t of catalog.tools){
  const p=`tool ${t.id}`;
  requireText(t,['name','summary','topic','status'],p);
  assert(topicIds.has(t.topic),`${p}: bad topic`);
  assert(['review','verified'].includes(t.status),`${p}: invalid status`);
  checkUrl(t.officialUrl,`${p}.officialUrl`,true);
  refs(t.contentIds,contentIds,`${p}.contentIds`);
  assert(dateOk(t.verifiedAt),`${p}: invalid verifiedAt`);
  if(t.status==='verified')assert(t.officialUrl&&t.verifiedAt,`${p}: verified requires officialUrl and verifiedAt`);
}
for(const r of catalog.routes){
  const p=`route ${r.slug}`;
  requireText(r,['title','summary'],p);
  requireArray(r.steps,`${p}.steps`);assert(r.steps.length>0,`${p}: missing steps`);
  unique(r.steps,'id',`${p}.steps`);
  for(const s of r.steps){
    requireText(s,['title','description'],`${p}.${s.id}`);
    refs(s.contentIds,contentIds,`${p}.${s.id}.contentIds`);
    refs(s.toolIds,toolIds,`${p}.${s.id}.toolIds`);
  }
}
for(const u of catalog.updates){
  const p=`update ${u.id}`;
  requireText(u,['title','summary','status','topic'],p);
  assert(topicIds.has(u.topic),`${p}: invalid topic`); assert(dateOk(u.date)&&u.date!==null,`${p}: invalid date`);
  checkUrl(u.sourceUrl,`${p}.sourceUrl`);
}
for(const o of catalog.offers){
  if(o.url)checkUrl(o.url,'offer.url');
  if(o.sourceUrl)checkUrl(o.sourceUrl,'offer.sourceUrl');
}

const pages=createRenderer(catalog,{basePath,siteUrl});
const pathSet=new Set();
const indexedTitles=new Set();
for(const page of pages){
  assert(page.path==='/'||page.path==='/404.html'||/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*\/$/.test(page.path),`unsafe page path: ${page.path}`);
  assert(!pathSet.has(page.path),`duplicate route: ${page.path}`);pathSet.add(page.path);
  if(!page.noindex){assert(!indexedTitles.has(page.title),`duplicate indexable page title: ${page.title}`);indexedTitles.add(page.title);}
}
const staging=await mkdtemp(join(root,'.dist-static-build-'));
const previous=join(root,'.dist-static-previous');
const assets=['site.css','site.js','favicon.svg'];
const manifest={version:2,basePath,siteUrl:siteUrl||null,paths:pages.map(p=>p.path),pages:[],assets:assets.map(a=>`/assets/${a}`)};
try{
  await mkdir(join(staging,'assets'),{recursive:true});
  for(const asset of assets)await cp(join(root,'v2','assets',asset),join(staging,'assets',asset));
  for(const page of pages){
    const file=page.path==='/404.html'?'404.html':page.path==='/'?'index.html':page.path.slice(1)+'index.html';
    const dest=resolve(staging,file);
    assert(dest.startsWith(staging+'/'),`unsafe output file: ${file}`);
    await mkdir(dirname(dest),{recursive:true});
    await writeFile(dest,page.html);
    manifest.pages.push({path:page.path,file,title:page.title,description:page.description,noindex:!!page.noindex,canonicalPath:page.canonicalPath||page.path,bytes:Buffer.byteLength(page.html)});
  }
  const index=[...catalog.contents.map(c=>({kind:c.kind,path:`${basePath}/learn/${c.slug}/`,title:c.title,summary:c.summary,topic:c.topic,tags:c.tags})),...catalog.tools.map(t=>({kind:'tool',path:`${basePath}/tools/${t.slug}/`,title:t.name,summary:t.summary,topic:t.topic,tags:[]})),...catalog.routes.map(r=>({kind:'route',path:`${basePath}/routes/${r.slug}/`,title:r.title,summary:r.summary,topic:null,tags:[]}))];
  await writeFile(join(staging,'search-index.json'),JSON.stringify(index));
  await writeFile(join(staging,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
  await writeFile(join(staging,'.nojekyll'),'');
  if(siteUrl){
    const indexed=pages.filter(p=>!p.noindex);
    await writeFile(join(staging,'sitemap.xml'),`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${indexed.map(p=>`<url><loc>${escapeHtml(siteUrl+basePath+p.path)}</loc></url>`).join('\n')}\n</urlset>\n`);
    await writeFile(join(staging,'robots.txt'),`User-agent: *\nAllow: /\nSitemap: ${siteUrl+basePath}/sitemap.xml\n`);
  }else{
    await writeFile(join(staging,'robots.txt'),'User-agent: *\nAllow: /\n');
  }
  const normalizePermissions = async dir => {
    await chmod(dir,0o755);
    for(const item of await readdir(dir,{withFileTypes:true})){
      const path=join(dir,item.name);
      if(item.isDirectory()) await normalizePermissions(path);
      else await chmod(path,0o644);
    }
  };
  await normalizePermissions(staging);
  await rm(previous,{recursive:true,force:true});
  let hadPrevious=false;
  try{await rename(output,previous);hadPrevious=true;}catch(error){if(error.code!=='ENOENT')throw error;}
  try{await rename(staging,output);}catch(error){if(hadPrevious)await rename(previous,output);throw error;}
  await rm(previous,{recursive:true,force:true});
  console.log(`Built ${pages.length} static routes, ${index.length} search records → dist-static`);
}catch(error){
  await rm(staging,{recursive:true,force:true});
  throw error;
}
