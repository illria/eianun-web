/** Produce a minimal public-source index for Actions review; never include post bodies or credentials. */
import { readFile, mkdir, writeFile, appendFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const root = resolve('v2/.cache');
const read = async path => {
  try { return JSON.parse(await readFile(path,'utf8')); }
  catch(e) { if(e.code === 'ENOENT') return null; throw e; }
};
const report = await read(resolve(root,'import-report.json'));
const snapshot = await read(resolve(root,'source-drafts.json'));
const plan = await read(resolve(root,'source-review.json'));
const catalog = await read(resolve('v2/content/catalog.json'));
const authorId='1563022081922519042';
const iso = v => typeof v==='string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null;
function canonical(kind,value){
  try{
    const u=new URL(value);
    if(u.protocol!=='https:'||u.username||u.password)return null;
    if(kind==='youtube'){
      const id=u.hostname==='youtu.be'?u.pathname.slice(1):['youtube.com','www.youtube.com','m.youtube.com'].includes(u.hostname)&&u.pathname==='/watch'?u.searchParams.get('v'):null;
      return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
    }
    if(kind==='blogger'||kind==='blog'){
      return u.hostname==='eianunbits.blogspot.com'&&/^\/\d{4}\/\d{2}\/[a-z0-9_-]+\.html$/i.test(u.pathname)?u.origin+u.pathname:null;
    }
    if(kind==='x' && ['x.com','twitter.com','www.x.com','www.twitter.com'].includes(u.hostname)){
      const m=u.pathname.match(/^\/Eianunbits\/status\/(\d{1,20})\/?$/i);
      return m?`https://x.com/Eianunbits/status/${m[1]}`:null;
    }
  }catch{}
  return null;
}
const known=new Map();
for(const c of catalog?.contents||[]) for(const s of c.sources||[]) {
  const u=canonical(s.kind,s.url); if(u) known.set(u,c.id);
}
const planned=new Map((plan?.items||[]).filter(x=>x?.draft?.id).map(x=>[x.draft.id,x]));
const entries=[]; const seen=new Set();
for(const item of snapshot?.items||[]){
  const source=item.source;
  if(!['youtube','blogger','x'].includes(source)||item.status!=='draft'||(source==='x'&&String(item.authorId)!==authorId))continue;
  const url=canonical(source,item.url); if(!url||seen.has(url))continue;
  seen.add(url);
  const reviewed=planned.get(item.id);
  const validPlan=reviewed&&reviewed.draft.source===source&&canonical(source,reviewed.draft.url)===url;
  const state=validPlan&&['candidate','already-published','stale-source'].includes(reviewed.state)?reviewed.state:known.has(url)?'already-published':'candidate';
  entries.push({source,url,kind:['video','article','note','post','blog'].includes(item.kind)?item.kind:'source',publishedAt:iso(item.publishedAt),matchedContentId:known.get(url)||null,reviewState:state});
}
const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const statuses={};
for(const key of ['blogger','youtube','x']){
  const item=report?.status?.[key];
  statuses[key]=item?{ok:item.ok===true,received:count(item.received),cached:count(item.cached),invalid:count(item.invalid),excluded:count(item.excluded),failureCount:Array.isArray(item.failures)?item.failures.length:null}:{ok:false,received:null,cached:null,invalid:null,excluded:null,failureCount:null};
}
const summary={schemaVersion:1,generatedAt:new Date().toISOString(),lastReportAt:iso(report?.generatedAt),lastSnapshotAt:iso(snapshot?.generatedAt),allProvidersOk:report?.ok===true,reviewPlanPrepared:!!plan,providers:statuses,entries:entries.length,pending:entries.filter(e=>e.reviewState==='candidate').length,alreadyIndexed:entries.filter(e=>e.reviewState==='already-published').length,stale:entries.filter(e=>e.reviewState==='stale-source').length,note:'Public source index only. No post body, draft text, new publication or automatic approval.'};
await mkdir(root,{recursive:true});
await writeFile(resolve(root,'public-review-index.json'),JSON.stringify({schemaVersion:1,generatedAt:summary.generatedAt,entries},null,2)+'\n');
await writeFile(resolve(root,'public-collection-report.json'),JSON.stringify(summary,null,2)+'\n');
if(process.env.GITHUB_STEP_SUMMARY){
  const lines=['## EIANUN public source draft collection','| provider | health | received | cached |','|---|---|---:|---:|',...Object.entries(statuses).map(([k,v])=>`| ${k} | ${v.ok?'OK':'Review'} | ${v.received??'—'} | ${v.cached??'—'} |`),'',`Pending review: ${summary.pending}; already indexed: ${summary.alreadyIndexed}.`,'No content published. The artifact contains only public source links and statistics.'];
  await appendFile(process.env.GITHUB_STEP_SUMMARY,lines.join('\n')+'\n');
}
console.log(`Public draft index: ${summary.entries} links, ${summary.pending} pending, ${summary.alreadyIndexed} already indexed; all providers OK: ${summary.allProvidersOk}`);
