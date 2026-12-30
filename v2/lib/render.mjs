/** Static HTML renderer. Data is always escaped; URLs are validated before use. */
export const escapeHtml = (value = '') => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const e = escapeHtml;
export const safeUrl = (input) => {
  if (typeof input !== 'string' || !input.startsWith('https://') || /[\\\s\u0000-\u001f\u007f]/.test(input)) return null;
  try {
    const url = new URL(input);
    return url.protocol === 'https:' && !url.username && !url.password ? input : null;
  } catch { return null; }
};
const a = (href, text, cls = '') => `<a href="${e(href)}"${cls ? ` class="${e(cls)}"` : ''}>${e(text)}</a>`;
const external = (url, text, cls = '') => {
  const href = safeUrl(url);
  return href ? `<a href="${e(href)}"${cls ? ` class="${e(cls)}"` : ''} target="_blank" rel="noopener noreferrer">${e(text)} <span aria-hidden="true">↗</span></a>` : '';
};
const kinds = {guide:'实用教程',note:'实用笔记',article:'图文文章'};
const statuses = {review:'待核验',verified:'官网已核验',published:'已发布',active:'有效',expired:'已结束',updated:'已更新'};
const dateText = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : '';
const time = (value, label) => dateText(value) ? `<span>${e(label)} <time datetime="${e(dateText(value))}">${e(dateText(value))}</time></span>` : '';
const tagList = tags => (tags?.length ? `<ul class="tag-list">${tags.map(t=>`<li class="pill">${e(t)}</li>`).join('')}</ul>` : '');
const field = (value, fallback = '尚未核验') => value == null || value === '' ? fallback : Array.isArray(value) ? value.join('、') : typeof value === 'object' ? Object.entries(value).map(([k,v])=>`${k}：${v}`).join('；') : String(value);
const status = s => `<span class="badge" data-status="${e(s)}">${e(statuses[s] || s || '待核验')}</span>`;

export function createRenderer(catalog, {basePath = '', siteUrl = ''} = {}) {
  const {site, topics, contents, tools, routes, updates, offers} = catalog;
  const href = path => `${basePath}${path}`;
  const topicMap = new Map(topics.map(t=>[t.id,t]));
  const contentMap = new Map(contents.map(c=>[c.id,c]));
  const toolMap = new Map(tools.map(t=>[t.id,t]));
  const topicName = id => topicMap.get(id)?.title || id;
  const topicHref = id => href(`/topics/${id}/`);
  const contentHref = c => href(`/learn/${c.slug}/`);
  const toolHref = t => href(`/tools/${t.slug}/`);
  const routeHref = r => href(`/routes/${r.slug}/`);
  const youtubeSource = c => (c.sources||[]).find(source=>source.kind==='youtube' && safeUrl(source.url));
  const videoId = source => {
    if(!source)return null;
    const u = new URL(source.url);
    const id=u.hostname==='youtu.be'?u.pathname.slice(1):u.searchParams.get('v');
    return /^[A-Za-z0-9_-]{11}$/.test(id||'')?id:null;
  };
  const thumbnail = (c, hero=false) => {
    const source=youtubeSource(c), id=videoId(source);
    if(!id)return '';
    const supplied=safeUrl(c.thumbnailUrl||source.thumbnailUrl);
    const img=supplied&&['i.ytimg.com','img.youtube.com'].includes(new URL(supplied).hostname)?supplied:null;
    if(!img)return '';
    return '<a class="'+(hero?'hero-video-link':'thumbnail-link')+'" href="'+e(hero?source.url:contentHref(c))+'"'+(hero?' target="_blank" rel="noopener noreferrer"':'')+'><img class="'+(hero?'hero-thumbnail':'content-thumbnail')+'" src="'+e(img)+'" alt="'+e(c.title)+' 视频封面" width="480" height="270" loading="'+(hero?'eager':'lazy')+'" decoding="async" referrerpolicy="no-referrer"></a>';
  };
  const siteName = site.name || 'Eianun科技碎片';
  const title = (name) => name === siteName ? name : `${name} | ${siteName}`;
  const nav = [['首页','/'],['教程中心','/learn/'],['X 手记','/notes/'],['内容来源','/sources/'],['工具库','/tools/'],['路线图','/routes/'],['更新','/updates/']];
  const channelLabels = {youtube:'YouTube 频道',blog:'博客',x:'X'};
  const sourceLabels={youtube:'YouTube',blog:'博客',x:'X'};
  const sourceKinds=c=>[...new Set((c?.sources||[]).filter(x=>safeUrl(x.url)).map(x=>x.kind))];
  const sourcesOfIds=ids=>[...new Set((ids||[]).flatMap(id=>sourceKinds(contentMap.get(id))))];
  const toolSources=t=>sourcesOfIds([...(t.contentIds||[]),...contents.filter(c=>(c.toolIds||[]).includes(t.id)).map(c=>c.id)]);
  const routeSources=r=>sourcesOfIds(r.steps.flatMap(step=>step.contentIds||[]));
  const xNotes=contents.filter(c=>c.kind==='note'&&sourceKinds(c).includes('x'));
  const sourceBadges=c=>sourceKinds(c).map(k=>a(href(`/sources/${k}/`),sourceLabels[k]||k,'badge source-badge')).join(' ');
  const saveButton=(type,id,name,url)=>`<button type="button" class="save-button" data-save-item data-item-id="${e(type+'-'+id)}" data-item-name="${e(name)}" data-item-url="${e(url)}" data-item-kind="${e(type)}" aria-pressed="false" aria-label="收藏 ${e(name)}">收藏</button>`;
  const evidenceJSON=t=>JSON.stringify(t.evidence||[]);
  const duration=c=>Number.isInteger(c.durationSeconds)&&c.durationSeconds>0?`<span class="video-duration">${Math.floor(c.durationSeconds/60)}:${String(c.durationSeconds%60).padStart(2,'0')}</span>`:'';
  const evidenceList=t=> t.evidence?.length?`<ul class="source-list evidence-list">${t.evidence.map(x=>`<li><strong>${external(x.url,x.label)}</strong> ${time(x.verifiedAt,'核验')}<p>${e(x.summary)}</p></li>`).join('')}</ul>`:'<p class="empty-state">暂无费用或资格的独立核验证据。</p>';
  const jsonScript=data=>`<script type="application/ld+json">${JSON.stringify(data).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026')}</script>`;
  const siteAbs=path=>siteUrl+href(path);
  const breadcrumbData=(path,ancestors=[])=>({'@type':'BreadcrumbList',itemListElement:[{name:'首页',path:'/'},...ancestors].map((item,i)=>({'@type':'ListItem',position:i+1,name:item.name,item:siteAbs(item.path)}))});
  const structuredData=(path,pageTitle,description,extra)=>{
    if(!siteUrl)return '';
    const item={'@context':'https://schema.org','@graph':[]};
    if(path==='/')item['@graph'].push({'@type':'WebSite',name:siteName,description,url:siteAbs('/'),'sameAs':Object.values(site.channels||{}).filter(safeUrl)});
    else {
      const c=extra.content;
      const page={'@type':c?'Article':'WebPage',name:pageTitle,description,url:siteAbs(path)};
      if(c){page.headline=c.title;page.mainEntityOfPage=siteAbs(path);page.citation=c.sources.map(x=>x.url).filter(safeUrl);if(safeUrl(c.thumbnailUrl))page.image=c.thumbnailUrl;}
      item['@graph'].push(page);
      const parent=path.startsWith('/learn/')&&path!=='/learn/'?[{name:'教程中心',path:'/learn/'}]:path.startsWith('/tools/')&&path!=='/tools/'?[{name:'工具库',path:'/tools/'}]:path.startsWith('/routes/')&&path!=='/routes/'?[{name:'学习路线',path:'/routes/'}]:path.startsWith('/sources/')&&path!=='/sources/'?[{name:'内容来源',path:'/sources/'}]:[];
      item['@graph'].push(breadcrumbData(path,[...parent,{name:pageTitle,path}]));
    }
    return jsonScript(item);
  };
  const channelLinks = () => Object.entries(site.channels || {}).map(([k,url])=>external(url, channelLabels[k]||k)).join(' ');
  const section = (heading, body, more = '', desc='') => `<section class="section"><div class="section-head"><div><h2 class="section-title">${e(heading)}</h2>${desc? `<p>${e(desc)}</p>`:''}</div>${more}</div>${body}</section>`;
  const grid = (cards, message = '暂无内容') => cards.length ? `<div class="card-grid">${cards.join('')}</div>` : `<p class="empty-state">${e(message)}</p>`;
  const crumb = items => `<nav class="breadcrumb" aria-label="面包屑">${a(href('/'),'首页')}${items.map(([label,p]) => ` <span aria-hidden="true">/</span> ${p ? a(href(p),label) : `<span aria-current="page">${e(label)}</span>`}`).join('')}</nav>`;
  const heading = (h, desc, ancestors=[]) => `${crumb([...ancestors,[h,null]])}<header class="page-heading"><h1>${e(h)}</h1><p>${e(desc)}</p></header>`;
  const topicCard = t => `<article class="topic-card"><span class="topic-icon" aria-hidden="true">${e(t.icon||'•')}</span><h3>${a(topicHref(t.id),t.title)}</h3><p>${e(t.description)}</p><span class="card-meta">${contents.filter(c=>c.topic===t.id).length} 篇内容 · ${tools.filter(x=>x.topic===t.id).length} 项工具</span></article>`;
  const contentCard = c => `<article class="content-card" data-search-item data-search-text="${e([c.title,c.summary,...(c.tags||[]),topicName(c.topic),...sourceKinds(c)].join(' '))}" data-topic="${e(c.topic)}" data-kind="${e(c.kind)}" data-source="${e(sourceKinds(c).join(' '))}" data-status="${e(c.status)}">${thumbnail(c)}<div class="card-meta">${status(c.status)} <span>${e(kinds[c.kind]||c.kind)}</span> ${duration(c)} ${sourceBadges(c)}</div><h3>${a(contentHref(c),c.title)}</h3><p>${e(c.summary)}</p>${tagList(c.tags)}<div class="card-meta">${a(topicHref(c.topic),topicName(c.topic))} ${time(c.publishedAt,'来源发布日期')} ${time(c.verifiedAt,'核验')}</div>${saveButton('content',c.id,c.title,contentHref(c))}</article>`;
  const toolCard = (t, compare = false) => `<article class="tool-card" data-search-item data-search-text="${e([t.name,t.summary,topicName(t.topic),t.productTypeLabel].join(' '))}" data-topic="${e(t.topic)}" data-kind="tool" data-source="${e(toolSources(t).join(' '))}" data-status="${e(t.status)}"><div class="card-meta">${status(t.status)} <span>${e(t.productTypeLabel||topicName(t.topic))}</span></div><h3>${a(toolHref(t),t.name)}</h3><p>${e(t.summary)}</p><div class="card-meta">${time(t.verifiedAt,'官网核验')||'需自行核验'} ${external(t.officialUrl,'官方网站')}</div>${t.evidence?.length?`<p class="card-meta">${t.evidence.length} 条来源证据 · ${a(toolHref(t),'查看证据')}</p>`:''}${compare?`<label class="compare-option"><input type="checkbox" data-compare-tool value="${e(t.id)}" data-name="${e(t.name)}" data-topic="${e(topicName(t.topic))}" data-product-type="${e(t.productType||'unknown')}" data-product-type-label="${e(t.productTypeLabel||'类型待核验')}" data-status="${e(statuses[t.status]||t.status)}" data-url="${e(safeUrl(t.officialUrl)||'')}" data-fees="${e(field(t.fees))}" data-eligibility="${e(field(t.eligibility))}" data-verified-at="${e(t.evidenceVerifiedAt||'')}" data-evidence="${e(evidenceJSON(t))}"> 加入对比</label>`:''}${saveButton('tool',t.id,t.name,toolHref(t))}</article>`;
  const routeCard = r => `<article class="route-card" data-search-item data-search-text="${e([r.title,r.summary,...r.steps.map(s=>s.title)].join(' '))}" data-topic="" data-kind="route" data-source="${e(routeSources(r).join(' '))}" data-status="published"><div class="card-meta"><span>${r.steps.length} 个步骤</span></div><h3>${a(routeHref(r),r.title)}</h3><p>${e(r.summary)}</p>${a(routeHref(r),'查看路线 →','button button-secondary')}${saveButton('route',r.slug,r.title,routeHref(r))}</article>`;
  const sourceList = c => `<ul class="source-list">${c.sources.map(s=>`<li>${a(href(`/sources/${s.kind}/`),sourceLabels[s.kind]||s.kind,'badge source-badge')} ${external(s.url,s.label || channelLabels[s.kind] || '查看原文')}</li>`).join('')}</ul>`;
  const controls = (filterKind=true,global=false) => `<div class="filter-bar"><label>搜索<input class="search-input" id="site-search" type="search" placeholder="输入关键词" autocomplete="off"></label><label>主题<select data-topic-filter><option value="">全部主题</option>${topics.map(t=>`<option value="${e(t.id)}">${e(t.title)}</option>`).join('')}</select></label>${filterKind?`<label>类型<select data-kind-filter><option value="">全部类型</option>${Object.entries(kinds).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}${global?'<option value="tool">工具</option><option value="route">路线</option>':''}</select></label>`:''}<label>来源<select data-source-filter><option value="">全部来源</option>${Object.entries(sourceLabels).map(([k,v])=>`<option value="${k}">${e(v)}</option>`).join('')}</select></label><label>状态<select data-status-filter><option value="">全部状态</option>${Object.entries({published:'已发布',verified:'官网已核验',review:'待核验'}).map(([k,v])=>`<option value="${k}">${e(v)}</option>`).join('')}</select></label><button type="button" data-filter-reset>重置筛选</button><p data-search-count aria-live="polite"></p></div><p class="empty-state" data-empty-state hidden>没有匹配的结果，试试其他关键词。</p>`;
  const layout = ({pageTitle,description,path,body,noindex=false,canonicalPath=path,content=null}) => {
    const canonical = siteUrl && !noindex ? `<link rel="canonical" href="${e(siteUrl + href(canonicalPath))}">` : siteUrl && canonicalPath!==path ? `<link rel="canonical" href="${e(siteUrl + href(canonicalPath))}">` : '';
    return `<!doctype html>
<html lang="zh-CN" data-theme="light"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${e(title(pageTitle))}</title><meta name="description" content="${e(description)}"><meta name="theme-color" content="#101827"><meta property="og:type" content="website"><meta property="og:title" content="${e(title(pageTitle))}"><meta property="og:description" content="${e(description)}">${siteUrl&&!noindex?`<meta property="og:url" content="${e(siteUrl + href(canonicalPath))}">`:''}${canonical}${!noindex?structuredData(path,pageTitle,description,{content}):''}${siteUrl?`<link rel="alternate" type="application/rss+xml" title="${e(siteName)} 更新订阅" href="${e(href('/feed.xml'))}">`:''}${noindex?'<meta name="robots" content="noindex,follow">':''}<link rel="icon" href="${e(href('/assets/favicon.svg'))}" type="image/svg+xml"><link rel="stylesheet" href="${e(href('/assets/site.css'))}"><script src="${e(href('/assets/site.js'))}" defer></script></head>
<body><a class="skip-link" href="#main-content">跳至主要内容</a><header class="site-header"><div class="container header-inner"><a class="site-brand" href="${e(href('/'))}"><span class="brand-mark" aria-hidden="true">E</span><span>${e(siteName)}</span></a><nav class="main-nav" id="main-nav" aria-label="主要导航">${nav.map(([label,p])=>`<a href="${e(href(p))}"${path===p||(p!=='/'&&path.startsWith(p))?' aria-current="page"':''}>${e(label)}</a>`).join('')}</nav><div class="header-actions">${a(href('/favorites/'),'收藏')}<button type="button" data-theme-toggle aria-label="切换主题">主题</button><button type="button" data-menu-toggle aria-label="切换导航" aria-controls="main-nav" aria-expanded="false">菜单</button></div></div></header><main class="container" id="main-content">${body}</main><footer class="site-footer"><div class="container"><div><strong>${e(siteName)}</strong><p>${e(site.tagline || site.description)}</p></div><nav class="footer-links" aria-label="页脚导航">${a(href('/offers/'),'优惠与推广')}${a(href('/cooperate/'),'品牌合作')}${a(href('/disclosure/'),'免责声明')}${a(href('/privacy/'),'隐私政策')}${a(href('/about/'),'关于本站')}${siteUrl?a(href('/feed.xml'),'RSS 订阅'):''}${channelLinks()}</nav><p>教程仅供学习参考。产品条款与地区资格以官方实时规定为准，不构成投资建议。</p></div></footer></body></html>\n`;
  };
  const pages = [];
  const add=(path,pageTitle,description,body,extra={})=>pages.push({path,title:title(pageTitle),description,html:layout({pageTitle,description,path,body,...extra}),...extra});
  const search = `<form class="hero-search" action="${e(href('/search/'))}" method="get" role="search"><label for="home-search">搜索教程</label><input id="home-search" class="search-input" type="search" name="q" placeholder="搜索手机号、银行卡、AI、工具…"><button class="button button-primary" type="submit">搜索</button></form>`;
  const featured=contents.find(c=>youtubeSource(c)&&c.thumbnailUrl)||contents.find(c=>youtubeSource(c));
  const featuredVideo=featured?`<aside class="hero-aside"><p class="eyebrow">精选视频</p>${thumbnail(featured,true)}<h2>${a(contentHref(featured),featured.title)}</h2><p>${time(featured.publishedAt,'来源发布日期')} ${time(featured.verifiedAt,'来源核验')||'来源：YouTube'} ${duration(featured)}</p><p>${external(youtubeSource(featured).url,'观看原视频')}</p><div class="hero-actions">${channelLinks()}</div><p class="card-meta">${contents.length} 篇已收录内容 · ${topics.length} 个主题</p></aside>`:`<aside class="hero-aside"><p class="eyebrow">内容入口</p><h2>看得懂，用得上</h2><p>从真实的公开内容出发，按主题整理可循的学习路径。</p><div class="hero-actions">${channelLinks()}</div></aside>`;
  add('/',siteName,site.description,`<section class="hero"><div class="hero-copy"><span class="eyebrow">EIANUN · 科技碎片</span><h1>${e(site.tagline || siteName)}</h1><p>${e(site.description)}</p>${search}<div class="hero-actions">${a(href('/learn/'),'浏览教程','button button-primary')}${a(href('/routes/'),'从路线开始','button button-secondary')}</div></div>${featuredVideo}</section>${section('按主题探索',grid(topics.map(topicCard)))}${section('近期教程',grid(contents.filter(c=>c.kind!=='note').slice(0,6).map(contentCard)),a(href('/learn/'),'全部教程 →'))}${section('X 手记',grid(xNotes.slice(0,4).map(contentCard)),a(href('/notes/'),'全部手记 →'),'创作者公开记录的经验、思考和变化，不将来源内容当成实时政策。')}${section('学习路线',grid(routes.slice(0,4).map(routeCard)),a(href('/routes/'),'全部路线 →'))}${section('实用工具',grid(tools.slice(0,4).map(t=>toolCard(t))),a(href('/tools/'),'全部工具 →'))}${section('最近更新',updates.length?`<ul class="list-grid">${updates.slice(0,3).map(updateCard).join('')}</ul>`:'<p class="empty-state">暂无正式核验的更新。</p>',a(href('/updates/'),'查看更新 →'))}`);
  add('/learn/','教程中心','从公开视频和原文整理的实用科技教程，按主题、类型和关键词探索。',`${heading('教程中心','从真实来源出发，按主题查找视频与图文教程。')}${controls()}${grid(contents.map(contentCard))}<noscript><p class="notice">搜索和筛选需要 JavaScript；全部教程仍可直接阅读。</p></noscript>`);
  add('/search/','全站搜索','搜索教程、工具与学习路线。',`${heading('全站搜索','输入关键词查找教程、工具与路线。')}${controls(true,true)}${grid([...contents.map(contentCard),...tools.map(t=>toolCard(t)),...routes.map(routeCard)])}<noscript><p class="notice">搜索需要 JavaScript；可浏览下方全部内容。</p></noscript>`);
  add('/notes/','X 手记','从作者公开 X 帖文整理的真实手记，保留原始来源与核验日期。',`${heading('X 手记','短记录、个人实践与服务提醒；非实时状态保证。')}${controls()}${grid(xNotes.map(contentCard))}<noscript><p>筛选需要 JavaScript；所有已收录手记仍可阅读。</p></noscript>`);
  const sourceChannels=Object.entries(sourceLabels);
  add('/sources/','内容来源','按 YouTube、博客及 X 渠道探索已核验的公开内容。',`${heading('内容来源','每篇索引都保留可点击的原始来源。')}${grid(sourceChannels.map(([k,label])=>`<article class="topic-card source-card"><h3>${a(href(`/sources/${k}/`),label)}</h3><p>${contents.filter(c=>sourceKinds(c).includes(k)).length} 篇关联内容</p>${external(site.channels[k],`访问 ${label} 官方渠道`)}</article>`))}`);
  for(const [k,label] of sourceChannels)add(`/sources/${k}/`,`${label} 内容来源`,`已收录的 ${label} 公开内容和原始链接。`,`${heading(`${label} 内容来源`,'查看关联内容与原始资料。',[['内容来源','/sources/']])}<p>${external(site.channels[k],`访问 ${label} 官方渠道`)}</p>${controls()}${grid(contents.filter(c=>sourceKinds(c).includes(k)).map(contentCard))}`);
  const bookmarkCatalog=`<template data-bookmark-catalog>${[...contents.map(c=>['content',c.id,c.title,contentHref(c)]),...tools.map(t=>['tool',t.id,t.name,toolHref(t)]),...routes.map(r=>['route',r.slug,r.title,routeHref(r)])].map(([kind,id,name,url])=>`<span data-item-id="${e(kind+'-'+id)}" data-item-name="${e(name)}" data-item-url="${e(url)}" data-item-kind="${e(kind)}"></span>`).join('')}</template>`;
  add('/favorites/','我的收藏','将公开教程、工具和路线保存在当前浏览器，方便下次查找。',`${heading('我的收藏','收藏保存在当前浏览器，不需要登录，也不会上传。')}<div class="section"><button type="button" data-bookmark-clear>清空收藏</button><p data-bookmark-empty class="empty-state">还没有收藏，浏览教程、工具或路线后点击收藏。</p><div data-bookmark-list class="card-grid" aria-live="polite"></div>${bookmarkCatalog}${a(href('/learn/'),'浏览教程','button button-secondary')}<noscript><p class="notice">收藏管理需要 JavaScript，其他公开页面仍可直接阅读。</p></noscript></div>`,{noindex:true});
  for (const t of topics) {
    add(`/topics/${t.id}/`,t.title,t.description,`${heading(t.title,t.description,[['教程中心','/learn/']])}${section('相关教程',grid(contents.filter(c=>c.topic===t.id).map(contentCard)))}${section('相关工具',grid(tools.filter(x=>x.topic===t.id).map(x=>toolCard(x))))}`);
  }
  for (const c of contents) {
    const relatedTools=(c.toolIds||[]).map(id=>toolMap.get(id)).filter(Boolean);
    const related=contents.filter(x=>x.topic===c.topic&&x.id!==c.id).slice(0,3);
    add(`/learn/${c.slug}/`,c.title,c.summary,`${crumb([['教程中心','/learn/'],[topicName(c.topic),`/topics/${c.topic}/`],[c.title,null]])}<article class="prose"><header class="page-heading"><div class="card-meta">${status(c.status)} ${e(kinds[c.kind]||c.kind)} ${time(c.publishedAt,'来源发布日期')} ${time(c.verifiedAt,'核验')} ${duration(c)} ${sourceBadges(c)}</div><h1>${e(c.title)}</h1><p>${e(c.summary)}</p>${tagList(c.tags)}${saveButton('content',c.id,c.title,contentHref(c))}</header><section class="section"><h2>原始教程与来源</h2>${sourceList(c)}<p class="notice">本页是来源索引与摘要，并非产品当前条款保证。详细步骤请阅读或观看原始内容。</p></section></article>${section('相关工具',grid(relatedTools.map(t=>toolCard(t))))}${section('同主题教程',grid(related.map(contentCard)))}`,{content:c});
  }
  add('/tools/','工具库','按用途探索相关工具，查看核验状态、官网和原始教程。',`${heading('工具库','按主题探索工具。费用及使用资格未核验时不作承诺。')}${controls(false)}${grid(tools.map(t=>toolCard(t,true)))}<section class="section compare-panel" data-compare-panel hidden><div class="section-head"><h2>工具对比</h2><button type="button" data-compare-clear>清空</button></div><div data-compare-body></div></section><noscript><p class="notice">工具详情可直接阅读；搜索和交互式对比需要 JavaScript。</p></noscript>`);
  for(const t of tools){
    const related=[...new Map([...(t.contentIds||[]).map(id=>contentMap.get(id)),...contents.filter(c=>(c.toolIds||[]).includes(t.id))].filter(Boolean).map(c=>[c.id,c])).values()];
    add(`/tools/${t.slug}/`,t.name,t.summary,`${heading(t.name,t.summary,[['工具库','/tools/']])}<article class="prose"><dl class="meta-list"><dt>官网入口状态</dt><dd>${status(t.status)} ${time(t.verifiedAt,'访问核验日期')}</dd><dt>条款核验日期</dt><dd>${time(t.evidenceVerifiedAt,'日期')||'尚未核验'}</dd><dt>主题</dt><dd>${a(topicHref(t.topic),topicName(t.topic))}</dd><dt>产品类型</dt><dd>${e(t.productTypeLabel||'待核验')}</dd><dt>可用地区与资格</dt><dd>${e(field(t.eligibility))}</dd><dt>费用</dt><dd>${e(field(t.fees))}</dd><dt>官方入口</dt><dd>${external(t.officialUrl,'查看官网')||'尚未核验入口'}</dd></dl>${saveButton('tool',t.id,t.name,toolHref(t))}<p class="notice">官网链接可达不代表费用或资格已核验。已确认的具体字段请查看下方证据；使用前检查官方最新规则。</p><section class="section"><h2>核验依据</h2>${evidenceList(t)}</section></article>${section('相关教程',grid(related.map(contentCard)))}`);
  }
  add('/routes/','学习路线','按步骤学习跨境通信、海外账户、实用工具与科技技能。',`${heading('学习路线','根据自己的需求选择路线；无需注册即可逐步学习。')}${grid(routes.map(routeCard))}`);
  for(const r of routes){
    add(`/routes/${r.slug}/`,`学习路线：${r.title}`,r.summary,`${heading(r.title,r.summary,[['学习路线','/routes/']])}${saveButton('route',r.slug,r.title,routeHref(r))}<section class="section"><div class="section-head"><h2>路线步骤</h2><div class="route-progress"><progress data-route-progress data-route-id="${e(r.slug)}" max="${r.steps.length||1}" value="0" aria-label="路线完成进度"></progress><span data-route-label data-route-id="${e(r.slug)}">0 / ${r.steps.length}</span><button type="button" data-route-reset data-route-id="${e(r.slug)}">重置进度</button></div></div><p>勾选仅代表个人学习进度，不代表产品资格或服务申请成功。</p><ol class="route-steps">${r.steps.map(s=>`<li class="route-step"><label><input type="checkbox" data-route-check data-route-id="${e(r.slug)}" data-step-id="${e(s.id)}"> <strong>${e(s.title)}</strong></label><p>${e(s.description)}</p>${s.contentIds?.length?`<ul class="source-list">${s.contentIds.map(id=>contentMap.get(id)).filter(Boolean).map(c=>`<li>${a(contentHref(c),c.title)}</li>`).join('')}</ul>`:''}${s.toolIds?.length?`<ul class="source-list">${s.toolIds.map(id=>toolMap.get(id)).filter(Boolean).map(t=>`<li>${a(toolHref(t),t.name)}</li>`).join('')}</ul>`:''}</li>`).join('')}</ol><noscript><p>当前可阅读所有步骤；进度保存需要 JavaScript。</p></noscript></section>`);
  }
  function updateCard(u){return `<li class="content-card"><div class="card-meta">${time(u.date,'更新')} ${status(u.status)}</div><h3>${e(u.title)}</h3><p>${e(u.summary)}</p>${external(u.sourceUrl,'查看来源')}</li>`;}
  add('/updates/','更新与核验','产品政策、教程和工具的日期化更新记录与来源。',`${heading('更新与核验','记录变动，不将过往优惠或条款当作实时事实。')}${updates.length?`<ul class="list-grid">${updates.map(updateCard).join('')}</ul>`:'<p class="empty-state">暂无经过核验的更新记录。</p>'}`);
  add('/offers/','优惠与推广','收录经过确认的优惠与推广入口；条件以官方为准。',`${heading('优惠与推广','若使用推广链接，创作者可能取得佣金。活动会变化，请以官方页面为准。')}${offers.length?grid(offers.map(o=>`<article class="content-card"><h3>${e(o.title||o.name)}</h3><p>${e(o.summary||o.description||'')}</p><p>${e(field(o.eligibility))}</p>${external(o.sourceUrl||o.url,'查看原始入口')}</article>`)):'<p class="empty-state">当前没有已核验并发布的优惠活动。</p>'}${a(href('/disclosure/'),'了解推广披露')}`);
  add('/about/','关于本站','了解 Eianun科技碎片、内容来源以及更新原则。',`${heading('关于本站','把散落的科技内容整理成容易查找、可以继续学习的知识入口。')}<article class="prose"><h2>${e(siteName)}</h2><p>${e(site.description)}</p><p>本站把公开教程、工具资料和路线组织为可检索的索引；来源链接用于回到原作品。未核实的费用、资格和实际体验不会被写成保证。</p><h2>官方内容渠道</h2><div class="source-list">${channelLinks()}</div><h2>纠错与反馈</h2><p>如发现链接失效或信息变化，可通过上述公开创作者渠道反馈。</p></article>`);
  add('/cooperate/','品牌合作','了解 Eianun科技碎片的内容合作方向及公开联络入口。',`${heading('品牌合作','欢迎与本站内容相关的产品、工具和技术合作。')}<article class="prose"><h2>合作方向</h2><ul><li>科技产品与服务教程</li><li>实用工具的实际使用体验</li><li>与创作者频道主题相关的内容合作</li></ul><p>合作需明确内容范围、披露、使用权与核验责任。本站不承诺未经核实的用户数据或推广效果。</p><h2>联系渠道</h2><p>通过下列公开创作者渠道查看现行联系方式。</p><div class="source-list">${channelLinks()}</div></article>`);
  add('/disclosure/','免责声明与推广披露','内容、风险、商业合作与第三方服务的说明。',`${heading('免责声明与推广披露','请根据所在地法律和服务提供者的实时规则独立作出判断。')}<article class="prose"><h2>内容性质</h2><p>本站整理技术教程和公开资料，不构成投资、法律或税务建议。金融、加密资产及跨境服务存在风险，产品使用资格、费用、可用地区和规则可能变化。</p><h2>推广链接</h2><p>部分外部链接可能涉及商业合作或推荐佣金；有确认依据时标明。佣金关系不等于产品保证；本站不为平台审批、交易结果或资金安全提供承诺。</p><h2>第三方内容</h2><p>外部链接及视频由对应平台提供。应在提交身份资料或支付资金前确认官方域名与现行条款。</p></article>`);
  add('/privacy/','隐私与本地功能','静态站点的本地搜索、主题、对比和学习进度说明。',`${heading('隐私与本地功能','本站不要求创建账号即可浏览公开内容。')}<article class="prose"><h2>浏览器本地功能</h2><p>主题偏好、路线勾选、收藏与交互筛选在浏览器侧处理。搜索关键词（q）、主题（topic）、内容类型（kind）、来源（source）和核验状态（status）可以同步到页面 URL，以便刷新、返回或分享时保留筛选；本站不会主动上传搜索词，但访问或分享搜索链接可能使这些参数进入浏览器、代理或托管服务的访问日志。请不要在搜索框输入身份证件、密码、私钥或其他敏感信息。可以通过浏览器设置清除站点数据；无需填写个人资料即可阅读。</p><h2>外部链接</h2><p>视频封面来自 YouTube 的公开图片服务；加载封面时可能产生第三方网络请求。点击 YouTube、博客、X 或工具官网后，受相应第三方隐私政策约束。站点托管服务可能按自身设置记录访问日志。请不要通过公开反馈发送私密信息。</p></article>`);
  add('/404.html','页面不存在','未找到请求的页面。',`${heading('页面不存在','这个链接可能已更新，请返回首页或者从教程中心重新查找。')}<div class="hero-actions">${a(href('/'),'返回首页','button button-primary')}${a(href('/learn/'),'浏览教程','button button-secondary')}</div>`,{noindex:true});
  const aliases={'nifulei-bank':'/topics/accounts/','nifulei-broker':'/topics/web3/','nifulei-crypto':'/topics/web3/','nifulei-esim':'/topics/esim/','nifulei-roadmap':'/routes/','nifulei-journey':'/routes/','nifulei-about':'/about/','nifulei-partner':'/cooperate/'};
  for(const [old,p] of Object.entries(aliases)){
    const target=pages.find(page=>page.path===p);
    if(!target)continue;
    const anchors=({'nifulei-bank':['intl','hk','us','cn'],'nifulei-broker':['hk','us','chain'],'nifulei-crypto':['exchange','dex','card','cold'],'nifulei-esim':['esim-num','esim-data','esim-writer'],'nifulei-about':['origin','contact','donate']})[old]||[];
    add(`/${old}/`,`历史页面迁移：${target.title}`,`原页面已迁移到 ${target.title}。`,`${heading('页面已迁移','原页面的旧链接仍可打开；请前往新的对应栏目继续阅读。')}${anchors.map(id=>`<span id="${e(id)}"></span>`).join('')}${a(href(p),`前往 ${target.title}`,'button button-primary')}`,{noindex:true,canonicalPath:p});
  }
  return pages;
}
