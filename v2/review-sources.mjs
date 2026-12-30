#!/usr/bin/env node
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile, rm, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { X_HANDLE } from './import-sources.mjs';

const PROVIDERS=['x','blogger','youtube'];
const SOURCE_KINDS={x:'x',blogger:'blog',youtube:'youtube'};
const slugOk=v=>typeof v==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v);
const idOk=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9_-]*$/.test(v);
const text=v=>typeof v==='string'&&v.trim().length>0;
const check=(condition,message)=>{if(!condition)throw new Error(message);};
const digest=v=>createHash('sha256').update(typeof v==='string'?v:JSON.stringify(v)).digest('hex');
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(v)&&Number.isFinite(Date.parse(v));
function dateOnly(v,now){
  return typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v&&v<=new Date(now).toISOString().slice(0,10);
}
const unique=(list,key,validator,label)=>{
  check(Array.isArray(list),label+' must be an array');
  const set=new Set();
  for(const item of list){check(item&&validator(item[key]),label+' invalid '+key);check(!set.has(item[key]),label+' duplicate '+key+': '+item[key]);set.add(item[key]);}
  return set;
};
const refs=(values,ids,label)=>{check(Array.isArray(values)&&values.every(v=>ids.has(v)),label+' has invalid references');check(new Set(values).size===values.length,label+' has duplicate references');};
const asUrl=v=>{try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port?u:null;}catch{return null;}};
/** Return a provider identity rather than a tracking URL. Only exact resource paths qualify. */
export function canonicalSource(kind,url){
  const u=asUrl(url);if(!u)return null;
  const host=u.hostname.toLowerCase();
  if(kind==='youtube'){
    const id=host==='youtu.be'?u.pathname.match(/^\/([\w-]{11})\/?$/)?.[1]:['youtube.com','www.youtube.com','m.youtube.com'].includes(host)&&u.pathname==='/watch'?u.searchParams.get('v'):null;
    return /^[\w-]{11}$/.test(id||'')&&u.searchParams.getAll('v').length<=1?'youtube:'+id:null;
  }
  if(kind==='x'){
    if(!['x.com','twitter.com','www.x.com','www.twitter.com','mobile.twitter.com'].includes(host))return null;
    const m=u.pathname.match(/^\/[A-Za-z0-9_]+\/status\/(\d+)\/?$/i);
    return m?'x:'+m[1]:null;
  }
  if(kind==='blog'||kind==='blogger'){
    if(host!=='eianunbits.blogspot.com'||!/^\/\d{4}\/\d{2}\/[^/]+\.html$/.test(u.pathname))return null;
    return 'blog:'+u.pathname;
  }
  return null;
}
const canonicalAddress=(source)=>canonicalSource(source.kind,source.url);
const sourceFingerprint=item=>digest(item);
function snapshotDrafts(cache){
  check(cache?.schemaVersion===1&&cache.providers&&Array.isArray(cache.items),'Unsupported source snapshot schema');
  const canonicalSet=new Set(),main=new Map();
  for(const provider of PROVIDERS){
    const p=cache.providers[provider];if(!p)continue;
    check(validDate(p.fetchedAt)&&Array.isArray(p.items),'Invalid provider snapshot '+provider);
    for(const item of p.items){
      check(item&&item.source===provider&&item.status==='draft'&&text(item.sourceId)&&item.id===provider+':'+item.sourceId&&text(item.title)&&typeof item.body==='string'&&validDate(item.publishedAt),'Invalid draft record '+item?.id);
      const key=canonicalSource(SOURCE_KINDS[provider],item.url);
      check(key,'Invalid draft source URL '+item.id);
      if(provider!=='blogger')check(key===item.id,'Draft source ID mismatch '+item.id);
      if(provider==='x')check(new URL(item.url).pathname.split('/')[1].toLowerCase()===X_HANDLE.toLowerCase(),'Foreign X author '+item.id);
      check(!main.has(item.id)&&!canonicalSet.has(key),'Duplicate draft identity '+item.id);
      main.set(item.id,item);canonicalSet.add(key);
    }
  }
  check(cache.items.length===main.size,'Snapshot aggregate/provider count mismatch');
  const seen=new Set();
  for(const item of cache.items){check(main.has(item?.id)&&!seen.has(item.id)&&sourceFingerprint(main.get(item.id))===sourceFingerprint(item),'Snapshot aggregate/provider content mismatch '+item?.id);seen.add(item.id);}
  return main;
}
export function validateCatalog(c){
  check(c&&typeof c.site==='object'&&c.site!==null,'Invalid catalog.site');
  for(const k of ['name','tagline','description'])check(text(c.site[k]),'Invalid site.'+k);
  check(c.site.channels&&typeof c.site.channels==='object'&&Object.values(c.site.channels).every(asUrl),'Invalid site channels');
  for(const k of ['topics','contents','tools','routes','updates','offers'])check(Array.isArray(c[k]),'Invalid catalog '+k);
  const topics=unique(c.topics,'id',slugOk,'topics');
  const contents=unique(c.contents,'id',idOk,'contents');
  const tools=unique(c.tools,'id',idOk,'tools');
  unique(c.contents,'slug',slugOk,'contents');unique(c.tools,'slug',slugOk,'tools');unique(c.routes,'slug',slugOk,'routes');unique(c.updates,'id',idOk,'updates');
  const canonical=new Map();
  for(const t of c.topics)check(text(t.title)&&text(t.description),'Invalid topic '+t.id);
  for(const e of c.contents){
    check(text(e.title)&&text(e.summary)&&topics.has(e.topic)&&['guide','note','article'].includes(e.kind)&&e.status==='published','Invalid content '+e.id);
    check(Array.isArray(e.tags)&&e.tags.every(text)&&Array.isArray(e.sources)&&e.sources.length>0,'Invalid content sources/tags '+e.id);
    for(const s of e.sources){
      const identity=canonicalAddress(s);
      check(['youtube','blog','x'].includes(s.kind)&&identity&&text(s.label),'Invalid content source '+e.id);
      check(!canonical.has(identity),'Duplicate catalog source '+identity);
      canonical.set(identity,e.id);
    }
    if(e.thumbnailUrl){
      const u=asUrl(e.thumbnailUrl);
      check(u&&['i.ytimg.com','img.youtube.com'].includes(u.hostname)&&e.sources.some(s=>s.kind==='youtube'&&u.pathname==='/vi/'+canonicalAddress(s).slice(8)+'/hqdefault.jpg'),'Invalid thumbnail '+e.id);
    }
    refs(e.toolIds,tools,e.id+'.toolIds');
    check((e.publishedAt===null||validDate(e.publishedAt))&&validDate(e.verifiedAt),'Invalid content dates '+e.id);
  }
  for(const t of c.tools){
    check(text(t.name)&&text(t.summary)&&topics.has(t.topic)&&['review','verified'].includes(t.status),'Invalid tool '+t.id);
    check((t.officialUrl===null||asUrl(t.officialUrl))&&(t.verifiedAt===null||validDate(t.verifiedAt)),'Invalid tool verification '+t.id);
    if(t.status==='verified')check(t.officialUrl&&t.verifiedAt,'Missing tool verification '+t.id);
    refs(t.contentIds,contents,t.id+'.contentIds');
  }
  for(const r of c.routes){
    check(text(r.title)&&text(r.summary)&&Array.isArray(r.steps)&&r.steps.length,'Invalid route '+r.slug);
    unique(r.steps,'id',idOk,r.slug+'.steps');
    for(const step of r.steps){check(text(step.title)&&text(step.description),'Invalid route step '+step.id);refs(step.contentIds,contents,step.id+'.contentIds');refs(step.toolIds,tools,step.id+'.toolIds');}
  }
  for(const u of c.updates)check(text(u.title)&&text(u.summary)&&text(u.status)&&topics.has(u.topic)&&validDate(u.date)&&asUrl(u.sourceUrl),'Invalid update '+u.id);
  for(const o of c.offers)check((!o.url||asUrl(o.url))&&(!o.sourceUrl||asUrl(o.sourceUrl)),'Invalid offer URL');
  return {topics,contents,tools,canonical};
}
const normalizeTitle=s=>String(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
function bigrams(s){const a=Array.from(s),out=new Set();for(let i=0;i<a.length-1;i++)out.add(a[i]+a[i+1]);return out;}
export function titleScore(a,b){
  a=normalizeTitle(a);b=normalizeTitle(b);if(!a||!b)return 0;if(a===b)return 1;
  if(Math.min(a.length,b.length)<6)return 0;
  if(a.includes(b)||b.includes(a))return Math.min(a.length,b.length)>=8?Math.min(.94,.55+Math.min(a.length,b.length)/Math.max(a.length,b.length)*.39):0;
  const A=bigrams(a),B=bigrams(b);let inter=0;for(const x of A)if(B.has(x))inter++;
  return inter/(A.size+B.size-inter||1);
}
const publicItem=item=>({id:item.id,source:item.source,sourceId:item.sourceId,kind:item.kind,title:item.title,url:item.url,publishedAt:item.publishedAt,excerpt:item.excerpt||'',contentCompleteness:item.contentCompleteness||null,isReply:!!item.isReply||item.source==='x'&&item.title.startsWith('@')});
function candidatesFor(item,catalog,drafts){
  const catalogMatches=catalog.contents.map(c=>({id:c.id,title:c.title,score:titleScore(item.title,c.title)})).filter(x=>x.score>=.45).sort((a,b)=>b.score-a.score).slice(0,5).map(x=>({...x,score:Number(x.score.toFixed(3))}));
  const draftMatches=[...drafts.values()].filter(d=>d.id!==item.id&&d.source!==item.source).map(d=>({id:d.id,title:d.title,score:titleScore(item.title,d.title)})).filter(x=>x.score>=.65).sort((a,b)=>b.score-a.score).slice(0,5).map(x=>({...x,score:Number(x.score.toFixed(3))}));
  return {catalogMatches,draftMatches};
}
function reviewHealth(cache,report){
  const current=report?.schemaVersion===1&&report.generatedAt===cache.generatedAt&&!report.dryRun;
  return Object.fromEntries(PROVIDERS.map(s=>[s,{ok:!!current&&report.status?.[s]?.ok===true&&!!cache.providers[s],cached:cache.providers[s]?.items.length||0,partial:cache.partialProviders?.[s]?.items?.length||0,fetchedAt:cache.providers[s]?.fetchedAt||null,reason:current?report.status?.[s]?.error||null:'Import health report missing or out of sync'}]));
}
const paths=opts=>({catalog:resolve(opts.catalog||'v2/content/catalog.json'),snapshot:resolve(opts.out||'v2/.cache','source-drafts.json'),report:resolve(opts.out||'v2/.cache','import-report.json'),plan:resolve(opts.plan||resolve(opts.out||'v2/.cache','source-review.json'))});
async function read(path,optional=false){
  try{const raw=await readFile(path,'utf8');return{raw,data:JSON.parse(raw),hash:digest(raw)};}catch(e){if(optional&&e.code==='ENOENT')return null;throw e;}
}
async function inputFiles(p){
  check(new Set(Object.values(p)).size===4,'Input and plan paths must be distinct');
  const [catalog,snapshot,report]=await Promise.all([read(p.catalog),read(p.snapshot),read(p.report,true)]);
  return{catalog,snapshot,report};
}
async function atomic(path,data,mode=0o600,beforeWrite=async()=>{}){
  await mkdir(dirname(path),{recursive:true});const tmp=path+'.'+randomUUID()+'.tmp';
  try{await writeFile(tmp,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode});await beforeWrite();await rename(tmp,path);}finally{await rm(tmp,{force:true}).catch(()=>{});}
}
export async function generateReview(options={}){
  const p=paths(options),f=await inputFiles(p),cache=f.snapshot.data,catalog=f.catalog.data,existing=validateCatalog(catalog),drafts=snapshotDrafts(cache);
  const health=reviewHealth(cache,f.report?.data);
  const previous=await read(p.plan,true);
  if(previous?.data?.items?.some(x=>x.approved===true||x.decision&&x.decision!=='pending')&&!options.replacePlan)throw new Error('Existing plan contains editorial decisions; use --replace-plan to explicitly replace it');
  const items=[...drafts.values()].map(item=>{
    const key=canonicalSource(SOURCE_KINDS[item.source],item.url),existingId=existing.canonical.get(key)||null;
    const state=existingId?'already-published':!health[item.source].ok?'stale-source':'candidate';
    return {draft:publicItem(item),sourceFingerprint:sourceFingerprint(item),canonicalKey:key,state,exactMatchedId:existingId,...(existingId?{catalogMatches:[],draftMatches:[]}:candidatesFor(item,catalog,drafts)),decision:'pending',approved:false,editorial:null,targetId:null,source:null,sourceVerified:false,verifiedAt:null};
  });
  const counts={total:items.length,alreadyPublished:items.filter(x=>x.state==='already-published').length,candidates:items.filter(x=>x.state==='candidate').length,stale:items.filter(x=>x.state==='stale-source').length,possibleMatches:items.filter(x=>x.state==='candidate'&&(x.catalogMatches.length||x.draftMatches.length)).length,partialExcluded:PROVIDERS.reduce((n,s)=>n+health[s].partial,0)};
  const plan={schemaVersion:1,generatedAt:new Date(options.now??Date.now()).toISOString(),inputHashes:{catalog:f.catalog.hash,snapshot:f.snapshot.hash,importReport:f.report?.hash||null},providerHealth:health,counts,items};
  await atomic(p.plan,plan,0o600,async()=>{
    const current=await read(p.plan,true);
    check((current?.hash||null)===(previous?.hash||null),'Review plan changed while generating; no overwrite');
  });
  return{ok:true,mode:'review',plan:p.plan,counts,providerHealth:health};
}
function approvedSource(row,item,decision,now){
  const sources=decision==='create'?row.editorial?.sources:[row.source];
  check(row.sourceVerified===true&&dateOnly(row.verifiedAt,now),'Missing explicit source verification for '+item.id);
  check(Array.isArray(sources)&&sources.length===1&&sources[0],'Exactly one approved source is required for '+item.id+'; approve other sources separately with attach');
  const s=sources[0],kind=SOURCE_KINDS[item.source],identity=canonicalSource(kind,item.url);
  check(s.kind===kind&&canonicalSource(s.kind,s.url)===identity&&text(s.label),'Approved source does not match fetched draft '+item.id);
  return{kind,url:item.url,label:s.label.trim(),verifiedAt:row.verifiedAt};
}
export async function applyReview(options={}){
  check(options.confirmReviewed===true,'Apply requires --confirm-reviewed and individually approved decisions');
  const p=paths(options),initial=await inputFiles(p),planFile=await read(p.plan),plan=planFile.data;
  const matchHashes=f=>plan?.schemaVersion===1&&plan.inputHashes?.catalog===f.catalog.hash&&plan.inputHashes?.snapshot===f.snapshot.hash&&plan.inputHashes?.importReport===(f.report?.hash||null);
  check(matchHashes(initial),'Review plan is stale: catalog, source cache or health report changed');
  const drafts=snapshotDrafts(initial.snapshot.data),health=reviewHealth(initial.snapshot.data,initial.report?.data);
  const catalog=structuredClone(initial.catalog.data),validated=validateCatalog(catalog),now=options.now??Date.now();
  check(Array.isArray(plan.items),'Invalid review items');
  const seen=new Set(),approved=[];
  for(const row of plan.items){
    const id=row?.draft?.id,item=drafts.get(id);
    check(item&&!seen.has(id)&&row.sourceFingerprint===sourceFingerprint(item),'Invalid or changed draft selection '+id);seen.add(id);
    check(['pending','create','attach','ignore'].includes(row.decision),'Invalid review decision '+id);
    if(row.decision==='pending'){check(row.approved!==true,'Pending item cannot be approved '+id);continue;}
    check(row.approved===true,'Non-pending decision must be individually approved '+id);
    if(row.decision==='ignore'){approved.push({row,item});continue;}
    check(health[item.source].ok,'Source provider is stale or failed: '+item.source);
    approved.push({row,item});
  }
  const changed=[],ignored=[];
  // Create before attach so an approved attachment can refer to a newly created content ID.
  const ordered=[...approved.filter(x=>x.row.decision==='create'),...approved.filter(x=>x.row.decision==='attach'),...approved.filter(x=>x.row.decision==='ignore')];
  for(const {row,item} of ordered){
    if(row.decision==='ignore'){ignored.push(item.id);continue;}
    const source=approvedSource(row,item,row.decision,now),identity=canonicalAddress(source);
    check(!validated.canonical.has(identity),'Source already published; choose ignore: '+item.id);
    if(row.decision==='create'){
      const e=row.editorial;
      check(e&&e.status==='published'&&idOk(e.id)&&slugOk(e.slug)&&text(e.title)&&text(e.summary)&&validated.topics.has(e.topic)&&['guide','article','note'].includes(e.kind)&&Array.isArray(e.tags)&&e.tags.every(text)&&e.verifiedAt===row.verifiedAt,'Incomplete editorial fields or publication intent '+item.id);
      check(!catalog.contents.some(c=>c.id===e.id||c.slug===e.slug),'Duplicate catalog ID/slug '+e.id);
      refs(e.toolIds,validated.tools,'editorial.toolIds');
      const entry={id:e.id,slug:e.slug,title:e.title.trim(),summary:e.summary.trim(),topic:e.topic,tags:e.tags.map(x=>x.trim()),kind:e.kind,sources:[source],publishedAt:item.publishedAt,verifiedAt:row.verifiedAt,toolIds:[...e.toolIds],status:'published'};
      catalog.contents.push(entry);validated.canonical.set(identity,e.id);changed.push({draftId:item.id,decision:'create',contentId:e.id});
    }else{
      const target=catalog.contents.find(c=>c.id===row.targetId);
      check(target,'Attachment target does not exist '+row.targetId);
      target.sources.push(source);validated.canonical.set(identity,target.id);changed.push({draftId:item.id,decision:'attach',contentId:target.id});
    }
  }
  validateCatalog(catalog);
  if(changed.length){
    const lock=p.catalog+'.review.lock';
    let acquired=false;
    try{
      await writeFile(lock,String(process.pid),{flag:'wx',mode:0o600});acquired=true;
      const mode=(await stat(p.catalog)).mode&0o777;
      await atomic(p.catalog,catalog,mode,async()=>{
        const fresh=await inputFiles(p),currentPlan=await read(p.plan);
        check(matchHashes(fresh)&&currentPlan.hash===planFile.hash,'Inputs changed during apply; no catalog overwrite');
      });
    }finally{if(acquired)await rm(lock,{force:true}).catch(()=>{});}
  }
  return{ok:true,mode:'apply',changed,ignored,counts:{created:changed.filter(x=>x.decision==='create').length,attached:changed.filter(x=>x.decision==='attach').length,ignored:ignored.length,pending:plan.items.filter(x=>x.decision==='pending').length},catalogChanged:changed.length>0};
}
export function reviewArgs(argv){
  const opts={};
  for(let i=0;i<argv.length;i++){
    const token=argv[i];
    if(['--apply','--confirm-reviewed','--replace-plan','--help','-h'].includes(token))opts[{'--apply':'apply','--confirm-reviewed':'confirmReviewed','--replace-plan':'replacePlan','--help':'help','-h':'help'}[token]]=true;
    else if(['--out','--catalog','--plan'].includes(token)){const value=argv[++i];check(text(value)&&!value.startsWith('--'),'Missing value for '+token);opts[token.slice(2)]=value;}
    else throw new Error('Unknown option '+token);
  }
  check(!opts.confirmReviewed||opts.apply,'--confirm-reviewed requires --apply');
  check(!opts.replacePlan||!opts.apply,'--replace-plan cannot be used with --apply');
  return opts;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    const options=reviewArgs(process.argv.slice(2));
    if(options.help)console.log('Usage: node v2/review-sources.mjs [--out DIR] [--catalog PATH] [--plan PATH] [--replace-plan]\nGenerate review drafts only. Edit selected review items and explicitly approve them.\nApply: node v2/review-sources.mjs --apply --confirm-reviewed [--out DIR] [--catalog PATH] [--plan PATH]');
    else console.log(JSON.stringify(await(options.apply?applyReview(options):generateReview(options)),null,2));
  }catch(e){console.error('Review failed:',e.message);process.exitCode=1;}
}
