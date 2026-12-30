import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canonicalSource, titleScore, generateReview, applyReview, validateCatalog, reviewArgs } from '../review-sources.mjs';
import { runImport, X_ID, X_HANDLE, BLOG_ID, YT_CHANNEL } from '../import-sources.mjs';
const NOW=Date.parse('2026-12-27T12:00:00Z'),DAY='2026-12-27',STAMP=new Date(NOW).toISOString(),PUBLISHED='2026-12-20T00:00:00Z';
const xurl=id=>'https://x.com/Eianunbits/status/'+id;
const burl='https://eianunbits.blogspot.com/2026/12/paypal-guide.html';
const yurl='https://www.youtube.com/watch?v=ABCDEFGHIJK';
const sourceLabel=(kind,url)=>({kind,url,label:'核对原始来源'});
const catalogFixture=()=>({site:{name:'EIANUN',tagline:'实用教程',description:'实用教程资料',channels:{x:'https://x.com/Eianunbits'}},topics:[{id:'accounts',title:'账户',description:'跨境账户'}],contents:[{id:'paypal',slug:'paypal',title:'PayPal 跨境账户教程',summary:'原始编辑摘要，不得覆盖',kind:'guide',topic:'accounts',tags:['PayPal'],sources:[sourceLabel('x','https://twitter.com/Eianunbits/status/123?s=20')],publishedAt:PUBLISHED,verifiedAt:DAY,toolIds:[],status:'published'}],tools:[],routes:[],updates:[],offers:[]});
const draft=(source,sourceId,url,title,extra={})=>({id:source+':'+sourceId,source,sourceId,url,title,body:'原始文本',excerpt:'原始摘要',publishedAt:PUBLISHED,status:'draft',kind:'article',...extra});
const mainItems=[draft('x','123',xurl('123'),'已有条目'),draft('x','124',xurl('124'),'另一个帖子'),draft('blogger','42',burl,'PayPal 跨境账户教程：详细说明'),draft('youtube','ABCDEFGHIJK',yurl,'PayPal 跨境账户教程：详细说明',{kind:'video'})];
function snapshot(items=mainItems,{partial=false}={}){
  const providers=Object.fromEntries(['x','blogger','youtube'].map(s=>[s,{fetchedAt:STAMP,items:items.filter(i=>i.source===s)}]));
  return {schemaVersion:1,generatedAt:STAMP,providers,items,partialProviders:partial?{x:{items:[draft('x','999',xurl('999'),'不完整源不能审批')]}}:{}};
}
const report=(stale=false)=>({schemaVersion:1,generatedAt:STAMP,dryRun:false,status:{x:{ok:!stale,error:stale?'upstream 500':undefined},blogger:{ok:true},youtube:{ok:true}}});
const put=(path,obj)=>writeFile(path,JSON.stringify(obj,null,2)+'\n');
const get=async path=>JSON.parse(await readFile(path,'utf8'));
async function workspace({items,stale=false,partial=false}={}){
  const out=await mkdtemp(join(tmpdir(),'eianun-review-'));
  const catalog=join(out,'catalog.json'),plan=join(out,'source-review.json'),source=join(out,'source-drafts.json'),health=join(out,'import-report.json');
  await put(catalog,catalogFixture());await put(source,snapshot(items,{partial}));await put(health,report(stale));
  return{out,catalog,plan,source,health,now:NOW};
}
const choose=(plan,id)=>plan.items.find(x=>x.draft.id===id);
function approveCreate(row,override={}){
  Object.assign(row,{decision:'create',approved:true,sourceVerified:true,verifiedAt:DAY,editorial:{id:'paypal-new',slug:'paypal-new',title:'人工核实的新教程',summary:'已核实原始来源。产品条件需向官方确认。',topic:'accounts',kind:'article',tags:['PayPal'],toolIds:[],status:'published',verifiedAt:DAY,sources:[sourceLabel('blog',row.draft.url)],...override}});
}
function approveAttach(row,targetId='paypal',kind='youtube'){
  Object.assign(row,{decision:'attach',approved:true,targetId,sourceVerified:true,verifiedAt:DAY,source:sourceLabel(kind,row.draft.url)});
}
test('canonical identities ignore tracking and reject foreign paths/invalid video IDs',()=>{
  assert.equal(canonicalSource('x','https://twitter.com/Eianunbits/status/123?s=20'),'x:123');
  assert.equal(canonicalSource('youtube','https://youtu.be/ABCDEFGHIJK?si=tracking'),'youtube:ABCDEFGHIJK');
  assert.equal(canonicalSource('youtube',yurl+'&t=7'),'youtube:ABCDEFGHIJK');
  assert.equal(canonicalSource('blog',burl+'?m=1#comments'),'blog:/2026/12/paypal-guide.html');
  assert.equal(canonicalSource('youtube','https://www.youtube.com/@Eianun'),null);
  assert.equal(canonicalSource('blog','https://evil.example/2026/12/paypal-guide.html'),null);
  assert.equal(canonicalSource('x','http://x.com/Eianunbits/status/123'),null);
  assert.ok(titleScore('PayPal 跨境账户教程','PayPal 跨境账户教程：详细说明')>.55);
  assert.equal(titleScore('完全不同','另一个主题'),0);
});
test('review plan lists exact source matches, cross-source title suggestions, and excludes partial/stale drafts',async()=>{
  const w=await workspace({stale:true,partial:true});
  try{
    const before=await readFile(w.catalog,'utf8');
    const r=await generateReview(w),p=await get(w.plan);
    assert.deepEqual(r.counts,{total:4,alreadyPublished:1,candidates:2,stale:1,possibleMatches:2,partialExcluded:1});
    assert.equal(choose(p,'x:123').exactMatchedId,'paypal');
    assert.equal(choose(p,'x:124').state,'stale-source');
    assert.equal(choose(p,'blogger:42').catalogMatches[0].id,'paypal');
    assert.equal(choose(p,'blogger:42').draftMatches[0].id,'youtube:ABCDEFGHIJK');
    assert.ok(p.items.every(x=>x.decision==='pending'&&x.approved===false));
    assert.equal(choose(p,'x:999'),undefined);
    assert.equal(await readFile(w.catalog,'utf8'),before);
    approveAttach(choose(p,'x:124'),'paypal','x');await put(w.plan,p);
    await assert.rejects(applyReview({...w,confirmReviewed:true}),/stale or failed/);
    assert.equal(await readFile(w.catalog,'utf8'),before);
  }finally{await rm(w.out,{recursive:true,force:true});}
});
test('default pending remains private, apply requires confirmation and explicit fully verified approvals',async()=>{
  const w=await workspace();
  try{
    await generateReview(w);const before=await readFile(w.catalog,'utf8');
    await assert.rejects(applyReview(w),/confirm-reviewed/);
    const noOp=await applyReview({...w,confirmReviewed:true});assert.equal(noOp.catalogChanged,false);
    const p=await get(w.plan);const row=choose(p,'blogger:42');row.decision='create';
    await put(w.plan,p);await assert.rejects(applyReview({...w,confirmReviewed:true}),/individually approved/);
    row.approved=true;await put(w.plan,p);await assert.rejects(applyReview({...w,confirmReviewed:true}),/source verification/);
    assert.equal(await readFile(w.catalog,'utf8'),before);
    await assert.rejects(generateReview(w),/explicitly replace/);
    const fresh=await generateReview({...w,replacePlan:true});assert.equal(fresh.counts.candidates,3);
  }finally{await rm(w.out,{recursive:true,force:true});}
});
test('explicit create and attachment write selected content only, preserve existing editorial text, and dedupe next run',async()=>{
  const w=await workspace();
  try{
    await generateReview(w);const p=await get(w.plan);
    approveCreate(choose(p,'blogger:42'));
    approveAttach(choose(p,'youtube:ABCDEFGHIJK'),'paypal-new');
    // Exact source is ignored explicitly; another draft remains pending.
    const exact=choose(p,'x:123');exact.approved=true;exact.decision='ignore';
    await put(w.plan,p);
    const r=await applyReview({...w,confirmReviewed:true});
    assert.deepEqual(r.counts,{created:1,attached:1,ignored:1,pending:1});
    const c=await get(w.catalog);
    assert.equal(c.contents.length,2);assert.equal(c.contents[0].summary,'原始编辑摘要，不得覆盖');assert.equal(c.contents[0].sources.length,1);
    assert.deepEqual(c.contents[1].sources.map(s=>[s.kind,s.url]),[['blog',burl],['youtube',yurl]]);
    assert.equal(c.contents[1].title,'人工核实的新教程');assert.equal(c.contents[1].status,'published');
    validateCatalog(c);
    await assert.rejects(applyReview({...w,confirmReviewed:true}),/stale/);
    const next=await generateReview({...w,replacePlan:true});assert.equal(next.counts.alreadyPublished,3);assert.equal(next.counts.candidates,1);
  }finally{await rm(w.out,{recursive:true,force:true});}
});
test('attach adds only a source to existing content; canonical duplicate cannot be written',async()=>{
  const w=await workspace();
  try{
    await generateReview(w);let p=await get(w.plan);approveAttach(choose(p,'x:123'),'paypal','x');
    await put(w.plan,p);const before=await readFile(w.catalog,'utf8');
    await assert.rejects(applyReview({...w,confirmReviewed:true}),/already published/);
    assert.equal(await readFile(w.catalog,'utf8'),before);
    p=await get(w.plan);choose(p,'x:123').decision='pending';choose(p,'x:123').approved=false;
    approveAttach(choose(p,'youtube:ABCDEFGHIJK'));await put(w.plan,p);
    await applyReview({...w,confirmReviewed:true});
    const result=await get(w.catalog),old=JSON.parse(before);
    assert.deepEqual({...result.contents[0],sources:[]},{...old.contents[0],sources:[]});
    assert.equal(result.contents[0].sources.length,2);
  }finally{await rm(w.out,{recursive:true,force:true});}
});
test('batch failure is atomic for altered URLs, missing editorial fields, invalid target, and stale file hashes',async()=>{
  const w=await workspace();
  try{
    await generateReview(w);const p=await get(w.plan),before=await readFile(w.catalog,'utf8');
    approveCreate(choose(p,'blogger:42'));approveAttach(choose(p,'youtube:ABCDEFGHIJK'),'missing');
    await put(w.plan,p);await assert.rejects(applyReview({...w,confirmReviewed:true}),/target does not exist/);
    assert.equal(await readFile(w.catalog,'utf8'),before);
    choose(p,'youtube:ABCDEFGHIJK').targetId='paypal';
    choose(p,'blogger:42').editorial.sources[0].url='https://eianunbits.blogspot.com/2026/12/different.html';
    await put(w.plan,p);await assert.rejects(applyReview({...w,confirmReviewed:true}),/does not match/);
    assert.equal(await readFile(w.catalog,'utf8'),before);
    approveCreate(choose(p,'blogger:42'),{topic:'wrong'});await put(w.plan,p);await assert.rejects(applyReview({...w,confirmReviewed:true}),/Incomplete editorial/);
    assert.equal(await readFile(w.catalog,'utf8'),before);
    approveCreate(choose(p,'blogger:42'));await put(w.plan,p);
    const s=await get(w.source);s.generatedAt='2026-12-27T13:00:00Z';await put(w.source,s);
    await assert.rejects(applyReview({...w,confirmReviewed:true}),/stale/);assert.equal(await readFile(w.catalog,'utf8'),before);
  }finally{await rm(w.out,{recursive:true,force:true});}
});
test('malformed aggregate cannot produce or overwrite a review plan',async()=>{
  const w=await workspace();
  try{
    await generateReview(w);const before=await readFile(w.plan,'utf8');
    const s=await get(w.source);s.items[0].body='tampered';await put(w.source,s);
    await assert.rejects(generateReview(w),/aggregate\/provider content mismatch/);
    assert.equal(await readFile(w.plan,'utf8'),before);
  }finally{await rm(w.out,{recursive:true,force:true});}
});
test('CLI uses separate explicit apply and confirmation switches',()=>{
  assert.deepEqual(reviewArgs(['--apply','--confirm-reviewed','--out','/tmp/cache']),{apply:true,confirmReviewed:true,out:'/tmp/cache'});
  assert.throws(()=>reviewArgs(['--confirm-reviewed']),/requires --apply/);
  assert.throws(()=>reviewArgs(['--apply','--replace-plan']),/cannot/);
});
test('incremental importer reports added, updated, unchanged and keeps older cached items',async()=>{
  const out=await mkdtemp(join(tmpdir(),'eianun-incremental-'));
  try{
    let cycle=0;
    const fxRow=(id,body)=>({id,author:{id:X_ID,screen_name:X_HANDLE},text:body,created_at:PUBLISHED,url:xurl(id)});
    const fetcher=async u=>{
      const x=new URL(u);
      if(x.hostname==='api.fxtwitter.com'){
        const results=x.pathname.endsWith('/articles')?[]:cycle===0?[fxRow('1','初版')]:cycle===1?[fxRow('1','修改版'),fxRow('2','新增条目')]:[fxRow('2','新增条目')];
        return new Response(JSON.stringify({code:200,results,cursor:{}}));
      }
      if(x.hostname==='eianunbits.blogspot.com')return new Response(JSON.stringify({feed:{id:{$t:'tag:blogger.com,1999:blog-'+BLOG_ID},'openSearch$totalResults':{$t:'0'},entry:[]}}));
      if(x.hostname==='www.youtube.com')return new Response('<feed><yt:channelId>'+YT_CHANNEL+'</yt:channelId></feed>');
      throw new Error('unexpected URL');
    };
    const opts={out,now:NOW,retries:0,xPages:1,fetcher};
    const first=await runImport(opts);assert.equal(first.ok,true);assert.equal(first.status.x.added,1);
    cycle=1;const second=await runImport(opts);assert.equal(second.status.x.added,1);assert.equal(second.status.x.updated,1);
    cycle=2;const third=await runImport(opts);assert.equal(third.status.x.unchanged,1);assert.equal(third.status.x.cached,2);
    assert.equal((await get(join(out,'source-drafts.json'))).providers.x.items.find(i=>i.id==='x:1').body,'修改版');
  }finally{await rm(out,{recursive:true,force:true});}
});
