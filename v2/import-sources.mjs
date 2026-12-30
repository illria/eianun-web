#!/usr/bin/env node
import { mkdir, readFile, rename, writeFile, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

export const X_ID = '1563022081922519042';
export const X_HANDLE = 'Eianunbits';
export const BLOG_ID = '1851036973524076163';
export const YT_CHANNEL = 'UCgpUTP0UcL3FqZ6W7d7dmWg';
const FX = 'https://api.fxtwitter.com/2/profile/';
const BLOG = 'https://eianunbits.blogspot.com/feeds/posts/default';
const YT = 'https://www.youtube.com/feeds/videos.xml';
const SOURCES = ['x', 'blogger', 'youtube'];
const delay = ms => new Promise(r => setTimeout(r, ms));
const text = x => typeof x === 'string' ? x.trim() : '';
const required = (x, name) => { const v = text(x); if (!v) throw new Error('Missing ' + name); return v; };
function date(value, now) {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) throw new Error('Invalid published date');
  if (ms > now + 300000) throw new Error('Future published date');
  return new Date(ms).toISOString();
}
function decode(s) {
  return (s || '').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (m,k)=>{
    const v = {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '}[k.toLowerCase()];
    if(v !== undefined)return v;
    const n = k.startsWith('#x') ? parseInt(k.slice(2),16) : parseInt(k.slice(1),10);
    return n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
  });
}
export function plain(s) {
  return decode(text(s).replace(/<(script|style|iframe)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'').replace(/<(?:br\b[^>]*|\/(?:p|div|li|h[1-6]|section))\s*>/gi,'\n').replace(/<[^>]+>/g,' ')).replace(/[^\S\n]+/g,' ').replace(/\n{3,}/g,'\n\n').trim();
}
const unwrap = v => text(v?.$t);
const safeUrl = (s, hosts) => {
  try { const u = new URL(s); return u.protocol === 'https:' && hosts.includes(u.hostname) && !u.username && !u.password ? u.href : null; } catch { return null; }
};
function record(source, id, url, title, body, publishedAt, extra = {}) {
  return { id: source + ':' + id, source, sourceId:id, url, title: title.slice(0,300), body, excerpt:body.slice(0,280), publishedAt, status:'draft', ...extra };
}
export function dedupe(items) {
  const map = new Map();
  for (const item of items) {
    const prev = map.get(item.id);
    if (!prev || item.kind === 'article' && prev.kind !== 'article' || item.kind === prev.kind && item.contentCompleteness==='full' && prev.contentCompleteness!=='full' || item.kind === prev.kind && item.contentCompleteness===prev.contentCompleteness && (item.updatedAt && (!prev.updatedAt || item.updatedAt > prev.updatedAt) || (!item.updatedAt || item.updatedAt===prev.updatedAt) && item.body.length >= prev.body.length)) map.set(item.id,item);
  }
  return [...map.values()].sort((a,b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id));
}
export function parseFx(payload, now=Date.now()) {
  if (payload?.code !== 200 || !Array.isArray(payload.results)) throw new Error('Malformed FxEmbed timeline');
  let excluded=0, invalid=0;
  const items=[];
  for(const t of payload.results) {
    if (t?.author?.id !== X_ID || t.reposted_by) {excluded++;continue;}
    try {
      const id = required(String(t.id ?? ''),'X ID');
      if(!/^\d+$/.test(id))throw new Error('non-numeric X ID');
      const u = safeUrl(t.url,['x.com','twitter.com','www.x.com','www.twitter.com']);
      if(u && !new URL(u).pathname.endsWith('/status/'+id)) throw new Error('X URL ID mismatch');
      const url='https://x.com/'+X_HANDLE+'/status/'+id;
      const a=t.article;
      const articleBlocks=Array.isArray(a?.content?.blocks)?a.content.blocks.map(b=>text(b?.text)).filter(Boolean).join('\n\n'):'';
      const body=articleBlocks || text(a?.preview_text) || text(t.raw_text?.text) || text(t.raw_text) || text(t.text);
      if (!body && !text(a?.title))throw new Error('empty X content');
      const title=text(a?.title)||body.split('\n').find(Boolean)||'';
      const publishedAt=date(a?.created_at || t.created_at || (Number.isFinite(t.created_timestamp)?new Date(t.created_timestamp*1000).toISOString():''),now);
      items.push(record('x',id,url,title,body,publishedAt,{kind:a?'article':'post',authorId:X_ID,isReply:!!t.replying_to,contentCompleteness:a?(articleBlocks?'full':'excerpt'):'post',articleId:a?.id?String(a.id):undefined, updatedAt:a?.modified_at||undefined, image:safeUrl(a?.cover_media?.media_info?.original_img_url,['pbs.twimg.com'])||undefined}));
    } catch {invalid++;}
  }
  return {items:dedupe(items),excluded,invalid,cursor:text(payload.cursor?.bottom)};
}
export function parseBlogger(payload, now=Date.now()) {
  const f=payload?.feed;
  if (!f || unwrap(f.id)!=='tag:blogger.com,1999:blog-'+BLOG_ID) throw new Error('Blogger feed identity mismatch');
  const total=Number(f['openSearch$totalResults']?.$t);
  if(!Number.isFinite(total)||total<0||(!Array.isArray(f.entry)&&total!==0))throw new Error('Malformed Blogger entries');
  let invalid=0; const items=[];
  const blocked = new Set((f.author||[]).map(a=>unwrap(a.uri)).filter(Boolean));
  for (const e of f.entry||[]) {
    try {
      const raw=unwrap(e.id), m=raw.match(new RegExp('^tag:blogger\\.com,1999:blog-'+BLOG_ID+'\\.post-(\\d+)$'));
      const url=safeUrl(e.link?.find(l=>l.rel==='alternate')?.href,['eianunbits.blogspot.com']);
      if(!m||!url||!/^\/\d{4}\/\d{2}\/[^/]+\.html$/.test(new URL(url).pathname))throw new Error('Blogger entry mismatch');
      const authors=(e.author||[]).map(a=>unwrap(a.uri)).filter(Boolean);
      if(blocked.size&&authors.length&&!authors.some(a=>blocked.has(a)))throw new Error('Blogger author mismatch');
      const title=required(unwrap(e.title),'Blogger title');
      const body=plain(unwrap(e.content)||unwrap(e.summary));
      if(!body)throw new Error('Blogger body missing');
      items.push(record('blogger',m[1],url,title,body,date(unwrap(e.published),now),{kind:'article',updatedAt:unwrap(e.updated)||undefined,labels:(e.category||[]).map(c=>text(c.term)).filter(Boolean),contentCompleteness:e.content?'full':'excerpt'}));
    }catch {invalid++;}
  }
  return {items:dedupe(items),invalid,total};
}
function xmlValue(xml, tag) {
  const esc=tag.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const v=xml.match(new RegExp('<'+esc+'(?:\\s[^>]*)?>([\\s\\S]*?)<\\/'+esc+'>','i'))?.[1]||'';
  return decode(v.replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/,'$1')).trim();
}
export function parseYouTube(xml,now=Date.now()) {
  if(typeof xml!=='string'||!/<feed(?:\s|>)/i.test(xml)||!/<\/feed>/i.test(xml)||/<!DOCTYPE|<!ENTITY/i.test(xml))throw new Error('Malformed YouTube Atom feed');
  const header=xml.split(/<entry(?:\s|>)/i)[0];
  const feedChannel=xmlValue(header,'yt:channelId');
  if (![YT_CHANNEL,YT_CHANNEL.slice(2)].includes(feedChannel))throw new Error('YouTube feed identity mismatch');
  const rows=[...xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi)];
  if(!rows.length && /<entry(?:\s|>)/i.test(xml))throw new Error('Malformed YouTube entries');
  let invalid=0; const items=[];
  for(const [,row] of rows) {
    try{
      const id=required(xmlValue(row,'yt:videoId'),'video ID');
      if(!/^[A-Za-z0-9_-]{11}$/.test(id)||xmlValue(row,'yt:channelId')!==YT_CHANNEL)throw new Error('YouTube entry mismatch');
      const title=required(xmlValue(row,'title'),'video title');
      const body=xmlValue(row,'media:description');
      items.push(record('youtube',id,'https://www.youtube.com/watch?v='+id,title,body,date(xmlValue(row,'published'),now),{kind:'video',updatedAt:xmlValue(row,'updated')||undefined, image:'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg'}));
    }catch {invalid++;}
  }
  return {items:dedupe(items),invalid};
}
async function get(url,{fetcher=fetch,timeoutMs=15000,retries=2,maxBytes=8*1024*1024,wait=delay}={}) {
  let last;
  for(let attempt=0;attempt<=retries;attempt++){
    try {
      const res=await fetcher(url,{headers:{'User-Agent':'EianunContentHub/2.0','Accept':'application/json, application/atom+xml, application/xml, text/xml'},signal:AbortSignal.timeout(timeoutMs),redirect:'error'});
      if(!res.ok){const e=new Error('HTTP '+res.status);e.status=res.status;throw e;}
      const length=Number(res.headers.get('content-length'));
      if(length>maxBytes)throw new Error('Response exceeds byte limit');
      if(!res.body)throw new Error('Empty response body');
      const reader=res.body.getReader(), parts=[];let bytes=0;
      try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>maxBytes)throw new Error('Response exceeds byte limit');parts.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
      return Buffer.concat(parts).toString('utf8');
    }catch(e){
      last=e;if(attempt===retries||e.status&&e.status<500&&e.status!==429)break;
      await wait(Math.min(1000*2**attempt,4000));
    }
  }
  throw last;
}
function endpoint(base,params){const u=new URL(base);for(const [k,v] of Object.entries(params))if(v!==undefined&&v!=='')u.searchParams.set(k,String(v));return u.href;}
const json = async (url,opts) => JSON.parse(await get(url,opts));
async function fxPath(path,params,opts) {
  try{return await json(endpoint(FX+'id:'+X_ID+'/'+path,params),opts);}
  catch (e) {
    if(e.status!==400&&e.status!==404&&e.status!==500&&e.status!==502&&e.status!==503&&e.status!==504)throw e;
    const profile=await json(FX+X_HANDLE,opts);
    if(profile.code!==200||profile.user?.id!==X_ID)throw new Error('FxEmbed handle identity mismatch');
    return json(endpoint(FX+X_HANDLE+'/'+path,params),opts);
  }
}
async function loadX(opts) {
  let items=[],excluded=0,invalid=0,pages=0,articleCount=0;
  const failures=[];
  for(const path of ['statuses','articles']) {
    let cursor='', page=0, ownCount=0; const seen=new Set();
    try {
      for(;page<opts.xPages;page++){
        const p=await fxPath(path,{count:Math.min(opts.limit,10),with_replies:path==='statuses'?1:undefined,cursor},opts);
        const result=parseFx(p,opts.now); pages++;excluded+=result.excluded;invalid+=result.invalid;
        if(result.invalid)throw new Error('Invalid FxEmbed rows: '+result.invalid);
        if(path==='articles')articleCount+=result.items.length;
        items=dedupe([...items,...result.items]);ownCount+=result.items.length;
        if(!result.cursor||seen.has(result.cursor)||!result.items.length||ownCount>=opts.limit)break;
        seen.add(result.cursor);cursor=result.cursor;
      }
    } catch(e){failures.push('FxEmbed '+path+' page '+(page+1)+': '+e.message);}
  }
  return {items:items.slice(0,opts.limit),excluded,invalid,pages,articleCount,failures};
}
async function loadBlog(opts) {
  let items=[],invalid=0,total=0,pages=0;
  for(let start=1;start<=opts.limit;){
    const size=Math.min(100,opts.limit-start+1);
    const p=await json(endpoint(BLOG,{alt:'json','max-results':size,'start-index':start}),opts);
    const result=parseBlogger(p,opts.now); invalid+=result.invalid;pages++;total=result.total;
    if(result.invalid)throw new Error('Invalid Blogger rows: '+result.invalid);
    items=dedupe([...items,...result.items]);
    const n=p.feed.entry?.length||0;
    if(!n||start+n>total)break;
    start+=n;
  }
  return {items:items.slice(0,opts.limit),invalid,total,pages};
}
async function loadYT(opts) {
  const p=await get(endpoint(YT,{channel_id:YT_CHANNEL}),opts);
  const result=parseYouTube(p,opts.now);
  if(result.invalid)throw new Error('Invalid YouTube rows: '+result.invalid);
  return {...result,items:result.items.slice(0,opts.limit)};
}
const runners={x:loadX,blogger:loadBlog,youtube:loadYT};
async function readExisting(path) {
  try{
    const j=JSON.parse(await readFile(path,'utf8'));
    if(j.schemaVersion!==1||!j.providers||typeof j.providers!=='object')throw new Error('Unsupported cache schema');
    return j;
  }catch(e){if(e.code==='ENOENT')return {schemaVersion:1,providers:{}};throw e;}
}
async function atomicJSON(path,obj){
  await mkdir(dirname(path),{recursive:true});
  const temp=path+'.'+randomUUID()+'.tmp';
  try{await writeFile(temp,JSON.stringify(obj,null,2)+'\n',{flag:'wx',mode:0o600});await rename(temp,path);}finally{await rm(temp,{force:true}).catch(()=>{});}
}
export async function runImport(options={}){
  const opts={limit:100,xPages:3,timeoutMs:15000,retries:2,now:Date.now(),out:resolve('v2/.cache'),dryRun:false,...options};
  const target=resolve(opts.out,'source-drafts.json');
  const prior=await readExisting(target);
  const providers={...prior.providers};
  const status={};
  const partialProviders={...prior.partialProviders};
  await Promise.all(SOURCES.map(async source=>{
    try{
      const result=await runners[source](opts);
      const old=providers[source]?.items||[];
      if(result.failures?.length){
        partialProviders[source]={fetchedAt:new Date(opts.now).toISOString(),items:result.items,failures:result.failures};
        const {items,...stats}=result;
        status[source]={ok:false,error:result.failures.join('; '),cached:old.length,retained:!!providers[source],partialReceived:items.length,partialDraftsOnly:true,...stats};
        return;
      }
      if(!result.items.length&&old.length)throw new Error('Refusing to replace nonempty snapshot with empty feed');
      delete partialProviders[source];
      const latest = new Map(old.map(item=>[item.id,item]));
      let added=0,updated=0,unchanged=0,preserved=0;
      for(const item of result.items){
        const previous=latest.get(item.id);
        if(previous?.kind==='article'&&(item.kind!=='article'||previous.contentCompleteness==='full'&&item.contentCompleteness!=='full')){preserved++;continue;}
        if(!previous)added++;else if(JSON.stringify(previous)!==JSON.stringify(item))updated++;else unchanged++;
        latest.set(item.id,item);
      }
      providers[source]={fetchedAt:new Date(opts.now).toISOString(),items:dedupe([...latest.values()]).slice(0,1000)};
      const {items,...stats}=result;
      status[source]={ok:true,received:items.length,cached:providers[source].items.length,added,updated,unchanged,preserved,...stats};
    }catch(e){status[source]={ok:false,error:String(e.message||e).slice(0,500),cached:providers[source]?.items?.length||0,retained:!!providers[source]};}
  }));
  const items=dedupe(SOURCES.flatMap(s=>providers[s]?.items||[]));
  const report={schemaVersion:1,generatedAt:new Date(opts.now).toISOString(),dryRun:opts.dryRun,status,counts:{total:items.length},ok:SOURCES.every(s=>status[s].ok)};
  if(!opts.dryRun){
    await atomicJSON(target,{schemaVersion:1,generatedAt:report.generatedAt,providers,partialProviders,items});
    await atomicJSON(resolve(opts.out,'import-report.json'),report);
  }
  return report;
}
export function args(argv){
  const o={};const minMax={limit:[1,1000],xPages:[1,20],timeoutMs:[1000,120000],retries:[0,5]};
  const flagMap={'--limit':'limit','--x-pages':'xPages','--timeout-ms':'timeoutMs','--retries':'retries'};
  for(let i=0;i<argv.length;i++){
    const v=argv[i];
    if(v==='--dry-run')o.dryRun=true;
    else if(v==='--out'){o.out=required(argv[++i],'out path');if(o.out.startsWith('--'))throw new Error('Invalid --out');}
    else if(v==='--help'||v==='-h')o.help=true;
    else if(flagMap[v]){const key=flagMap[v];const n=Number(argv[++i]);if(!Number.isInteger(n)||n<minMax[key][0]||n>minMax[key][1])throw new Error('Invalid '+v);o[key]=n;}
    else throw new Error('Unknown option '+v);
  }
  return o;
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const opts=args(process.argv.slice(2));
    if(opts.help)console.log('Usage: node v2/import-sources.mjs [--out DIR] [--dry-run] [--limit 100] [--x-pages 3] [--timeout-ms 15000] [--retries 2]');
    else{const report=await runImport(opts);console.log(JSON.stringify(report,null,2));if(!report.ok)process.exitCode=1;}
  }catch(e){console.error('Import failed:',e.message);process.exitCode=1;}
}
