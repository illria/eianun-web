import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const script=fileURLToPath(new URL('../collection-summary.mjs',import.meta.url));
test('CI review export includes public links and counts, never raw drafts or third-party URLs',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'eianun-public-review-'));
  try{
    const paths=join(dir,'v2','.cache');await mkdir(paths,{recursive:true});
    await mkdir(join(dir,'v2','content'),{recursive:true});
    const write=(p,v)=>writeFile(p,JSON.stringify(v));
    const owner='1563022081922519042';
    const date='2026-12-30T00:00:00Z';
    const ownUrl='https://x.com/Eianunbits/status/123';
    const draft=(id,source,url,extra={})=>({id,source,url,status:'draft',kind:'post',publishedAt:date,title:'PRIVATE_DRAFT_TITLE',body:'PRIVATE_DRAFT_BODY',excerpt:'PRIVATE_DRAFT_EXCERPT',...extra});
    const drafts=[
      draft('x:123','x',ownUrl,{authorId:owner}),
      draft('x:dup','x',ownUrl,{authorId:owner}),
      draft('x:other','x','https://x.com/other/status/124',{authorId:'other'}),
      draft('blogger:ok','blogger','https://eianunbits.blogspot.com/2026/12/real_article.html'),
      draft('youtube:bad','youtube','https://evil.example/watch?v=abcdefghijk'),
      draft('youtube:secret','youtube','https://pw:secret@www.youtube.com/watch?v=abcdefghijk'),
      draft('x:unsafe','x','javascript:alert(1)',{authorId:owner})
    ];
    await write(join(dir,'v2','content','catalog.json'),{contents:[{id:'existing',sources:[{kind:'x',url:ownUrl}]}]});
    await write(join(paths,'source-drafts.json'),{generatedAt:date,items:drafts});
    await write(join(paths,'import-report.json'),{generatedAt:date,ok:true,status:{x:{ok:true,received:1,cached:1},blogger:{ok:true,received:1},youtube:{ok:true,received:0}}});
    await write(join(paths,'source-review.json'),{items:[{draft:drafts[0],state:'already-published',exactMatchedId:'existing'}]});
    const run=spawnSync(process.execPath,[script],{cwd:dir,env:{...process.env,GITHUB_STEP_SUMMARY:join(dir,'summary.md')},encoding:'utf8'});
    assert.equal(run.status,0,run.stderr);
    const raw=await readFile(join(paths,'public-review-index.json'),'utf8');
    const index=JSON.parse(raw);assert.equal(index.entries.length,2);
    assert.equal(index.entries.find(x=>x.source==='x').reviewState,'already-published');
    assert.equal(index.entries.find(x=>x.source==='blogger').reviewState,'candidate');
    for(const forbidden of ['PRIVATE_DRAFT_','evil.example','pw:secret','other/status','javascript:']) assert.ok(!raw.includes(forbidden),forbidden);
    const counts=JSON.parse(await readFile(join(paths,'public-collection-report.json')));
    assert.equal(counts.pending,1);assert.equal(counts.alreadyIndexed,1);
    assert.match(await readFile(join(dir,'summary.md'),'utf8'),/No content published/);
  }finally {await rm(dir,{recursive:true,force:true});}
});
