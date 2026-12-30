import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { X_ID, X_HANDLE, BLOG_ID, YT_CHANNEL, parseFx, parseBlogger, parseYouTube, dedupe, plain, args, runImport } from '../import-sources.mjs';

const NOW=Date.parse('2026-12-27T10:00:00Z');
const WHEN='2026-12-20T12:30:00Z';
const fx=(id='123',extra={})=>({id,author:{id:X_ID,screen_name:X_HANDLE},text:'一段原创内容',created_at:WHEN,url:'https://x.com/Eianunbits/status/'+id,...extra});
const fxPayload=(results,cursor='')=>({code:200,results,cursor:{bottom:cursor}});
const blogEntry=(id='42',extra={})=>({
  id:{$t:'tag:blogger.com,1999:blog-'+BLOG_ID+'.post-'+id},title:{$t:'原创教程'},published:{$t:WHEN},updated:{$t:WHEN},content:{$t:'<p>正文 &amp; 示例</p><script>bad()</script>'},
  link:[{rel:'alternate',href:'https://eianunbits.blogspot.com/2026/12/article'+id+'.html'}],
  author:[{uri:{$t:'https://www.blogger.com/profile/123'}}],
  category:[{term:'eSIM'}],...extra});
const blogPayload=(entry=[blogEntry()],extra={})=>({feed:{id:{$t:'tag:blogger.com,1999:blog-'+BLOG_ID},'openSearch$totalResults':{$t:String(entry.length)},author:[{uri:{$t:'https://www.blogger.com/profile/123'}}],entry,...extra}});
const ytRow=(id='ABCDEFGHIJK',channel=YT_CHANNEL)=>'<entry><yt:videoId>'+id+'</yt:videoId><yt:channelId>'+channel+'</yt:channelId><title>原创 &amp; 教程</title><published>'+WHEN+'</published><updated>'+WHEN+'</updated><media:group><media:description>原始介绍 &lt;test&gt;</media:description></media:group></entry>';
const ytPayload=(rows=ytRow(),channel=YT_CHANNEL)=>'<feed><yt:channelId>'+channel+'</yt:channelId>'+rows+'</feed>';

test('FxEmbed excludes other authors and reposts, deduplicates articles without truncating full body',()=>{
  const p=fxPayload([fx(),fx('123',{article:{id:'7',title:'长文标题',content:{blocks:[{text:'第一块'},{text:'第二块'}]}}}),fx('456',{author:{id:'999',screen_name:X_HANDLE}}),fx('789',{reposted_by:{id:X_ID}}),fx('321',{created_at:'bad-date'}),fx('654',{url:'https://x.com/Eianunbits/status/999'})],'next-page');
  const r=parseFx(p,NOW);
  assert.equal(r.excluded,2);assert.equal(r.invalid,2);assert.equal(r.items.length,1);
  assert.equal(r.items[0].kind,'article');assert.equal(r.items[0].contentCompleteness,'full');
  assert.equal(r.items[0].body,'第一块\n\n第二块');assert.equal(r.items[0].status,'draft');
  assert.equal(r.cursor,'next-page');
  assert.throws(()=>parseFx({code:500,results:[]},NOW),/Malformed/);
});
test('FxEmbed marks excerpt-only article and rejects future published dates',()=>{
  const r=parseFx(fxPayload([fx('1',{article:{title:'只有摘要',preview_text:'摘要',content:{blocks:[]}}}),fx('2',{created_at:'2026-12-28T12:30:00Z'})]),NOW);
  assert.equal(r.items[0].contentCompleteness,'excerpt');assert.equal(r.invalid,1);
});
test('Blogger validates blog identity, source URL and author; removes embedded executable markup',()=>{
  const r=parseBlogger(blogPayload([blogEntry(),blogEntry(),blogEntry('99',{link:[{rel:'alternate',href:'https://evil.example/2026/12/a.html'}]}),blogEntry('98',{author:[{uri:{$t:'https://www.blogger.com/profile/666'}}]})]),NOW);
  assert.equal(r.items.length,1);assert.equal(r.invalid,2);
  assert.equal(r.items[0].body,'正文 & 示例');assert.deepEqual(r.items[0].labels,['eSIM']);
  assert.throws(()=>parseBlogger(blogPayload([],{id:{$t:'tag:blogger.com,1999:blog-999'}}),NOW),/identity mismatch/);
  assert.equal(plain('<style>x</style><p>标题 &lt;测试&gt;</p>'),'标题 <测试>');
});
test('YouTube validates feed channel, entry channel, video id and decodes XML entities',()=>{
  const r=parseYouTube(ytPayload(ytRow()+ytRow()+ytRow('12345678901','foreign')+ytRow('bad')),NOW);
  assert.equal(r.items.length,1);assert.equal(r.invalid,2);
  assert.equal(r.items[0].url,'https://www.youtube.com/watch?v=ABCDEFGHIJK');
  assert.equal(r.items[0].title,'原创 & 教程');assert.equal(r.items[0].body,'原始介绍 <test>');
  assert.throws(()=>parseYouTube(ytPayload(ytRow(),'wrong'),NOW),/identity mismatch/);
  assert.throws(()=>parseYouTube('<!DOCTYPE bad><feed></feed>',NOW),/Malformed/);
});
test('dedupe does not collide between platforms and argument limits are bounded',()=>{
  assert.equal(dedupe([{id:'x:1',publishedAt:WHEN,body:'a'},{id:'blogger:1',publishedAt:WHEN,body:'b'}]).length,2);
  assert.deepEqual(args(['--limit','20','--dry-run','--out','/tmp/xx']),{limit:20,dryRun:true,out:'/tmp/xx'});
  assert.throws(()=>args(['--limit','10001']),/Invalid/);
  assert.throws(()=>args(['--bad']),/Unknown/);
});
const jsonResponse=p=>new Response(JSON.stringify(p),{headers:{'content-type':'application/json'}});
function fixtures({failBlog=false,failFx=false,foreignFallback=false}={}) {
  return async u=>{
    const x=new URL(u);
    if(x.hostname==='api.fxtwitter.com'&&x.pathname.includes('/statuses')){
      if(failFx&&x.pathname.includes('id:'))return new Response('',{status:500});
      if(x.searchParams.has('cursor'))return jsonResponse(fxPayload([fx('124')]));
      return jsonResponse(fxPayload([fx('123'),fx('456',{author:{id:'wrong'}})],'page2'));
    }
    if(x.hostname==='api.fxtwitter.com'&&x.pathname.includes('/articles'))return jsonResponse(fxPayload([fx('123',{article:{id:'7',title:'长文',preview_text:'摘要',content:{blocks:[]}}})]));
    if(x.hostname==='api.fxtwitter.com'&&x.pathname.endsWith('/'+X_HANDLE))return jsonResponse({code:200,user:{id:foreignFallback?'wrong':X_ID}});
    if(x.hostname==='eianunbits.blogspot.com')return failBlog?new Response('',{status:503}):jsonResponse(blogPayload());
    if(x.hostname==='www.youtube.com')return new Response(ytPayload());
    throw new Error('unexpected test URL '+u);
  }
}
test('successful imports create draft-only cache, dry-run is non-writing and provider failure preserves prior data',async()=>{
  const out=await mkdtemp(join(tmpdir(),'eianun-import-test-'));
  try{
    const options={out,now:NOW,retries:0,fetcher:fixtures(),xPages:3,limit:10};
    const dry=await runImport({...options,dryRun:true});
    assert.equal(dry.ok,true);assert.equal(dry.counts.total,4);
    await assert.rejects(readFile(join(out,'source-drafts.json')),e=>e.code==='ENOENT');
    const first=await runImport(options);assert.equal(first.ok,true);
    const before=JSON.parse(await readFile(join(out,'source-drafts.json'),'utf8'));
    assert.equal(before.items.length,4);assert.ok(before.items.every(x=>x.status==='draft'));
    assert.equal(before.providers.x.items.find(x=>x.sourceId==='123').kind,'article');
    const second=await runImport({...options,fetcher:fixtures({failBlog:true})});
    assert.equal(second.ok,false);assert.equal(second.status.blogger.retained,true);assert.equal(second.status.blogger.cached,1);
    const after=JSON.parse(await readFile(join(out,'source-drafts.json'),'utf8'));
    assert.deepEqual(after.providers.blogger,before.providers.blogger);
    const persisted=JSON.parse(await readFile(join(out,'import-report.json'),'utf8'));
    assert.equal(persisted.ok,false);
  }finally{await rm(out,{recursive:true,force:true});}
});
test('FxEmbed stable ID upstream failure may fallback only after verifying handle profile',async()=>{
  const out=await mkdtemp(join(tmpdir(),'eianun-fx-fallback-'));
  try{
    const options={out,now:NOW,retries:0,xPages:1,dryRun:true};
    const ok=await runImport({...options,fetcher:fixtures({failFx:true})});
    assert.equal(ok.status.x.ok,true);
    const bad=await runImport({...options,fetcher:fixtures({failFx:true,foreignFallback:true})});
    assert.equal(bad.status.x.ok,false);assert.match(bad.status.x.error,/identity mismatch/);
  } finally{await rm(out,{recursive:true,force:true});}
});
test('one failed X stream retains full prior X snapshot; successful article stream stays partial-only',async()=>{
  const out=await mkdtemp(join(tmpdir(),'eianun-x-partial-'));
  try{
    const options={out,now:NOW,retries:0,xPages:2,limit:10};
    await runImport({...options,fetcher:fixtures()});
    const before=JSON.parse(await readFile(join(out,'source-drafts.json'),'utf8'));
    const report=await runImport({...options,fetcher:fixtures({failFx:true,foreignFallback:true})});
    assert.equal(report.ok,false);assert.equal(report.status.x.retained,true);
    assert.equal(report.status.x.partialReceived,1);assert.equal(report.status.x.partialDraftsOnly,true);
    const after=JSON.parse(await readFile(join(out,'source-drafts.json'),'utf8'));
    assert.deepEqual(after.providers.x,before.providers.x);
    assert.equal(after.partialProviders.x.items.length,1);
    assert.equal(after.items.length,before.items.length);
  }finally{await rm(out,{recursive:true,force:true});}
});
