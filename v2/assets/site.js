/* EIANUN v2 progressive enhancement: all source content is static HTML. */
(() => {
  'use strict';
  const doc = document;
  const root = doc.documentElement;
  const $ = (s, parent = doc) => parent.querySelector(s);
  const $$ = (s, parent = doc) => [...parent.querySelectorAll(s)];
  const store = {
    get(key, fallback) {
      try { const value = localStorage.getItem(key); return value == null ? fallback : JSON.parse(value); }
      catch { return fallback; }
    },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } }
  };
  const create = (tag, text) => { const el = doc.createElement(tag); if (text != null) el.textContent = text; return el; };

  // Only collapse the responsive navigation when enhancement is actually loaded.
  const nav = $('.main-nav');
  const menu = $('[data-menu-toggle]');
  if (nav && menu) {
    if (!nav.id) nav.id = 'main-nav';
    menu.setAttribute('aria-controls', nav.id);
    const menuState = (open) => {
      nav.classList.toggle('is-open', open);
      menu.setAttribute('aria-expanded', String(open));
      menu.setAttribute('aria-label', open ? '关闭导航' : '打开导航');
    };
    menuState(false);
    menu.addEventListener('click', () => menuState(!nav.classList.contains('is-open')));
    nav.addEventListener('click', e => { if (e.target.closest('a')) menuState(false); });
    doc.addEventListener('keydown', e => {
      if (e.key === 'Escape' && nav.classList.contains('is-open')) { menuState(false); menu.focus(); }
    });
    root.classList.add('js-enabled');
  }

  const theme = $('[data-theme-toggle]');
  if (theme) {
    const preferredDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
    const savedTheme = store.get('eianun-v2-theme', null);
    let currentTheme = ['light','dark'].includes(savedTheme) ? savedTheme : preferredDark?.matches ? 'dark' : 'light';
    const applyTheme = (value) => {
      root.dataset.theme = value;
      theme.setAttribute('aria-pressed', String(value === 'dark'));
      theme.setAttribute('aria-label', value === 'dark' ? '切换浅色主题' : '切换深色主题');
      theme.title = value === 'dark' ? '浅色主题' : '深色主题';
      theme.textContent = value === 'dark' ? '浅色' : '深色';
    };
    applyTheme(currentTheme);
    theme.addEventListener('click', () => {
      currentTheme = root.dataset.theme === 'dark' ? 'light' : 'dark';
      applyTheme(currentTheme); store.set('eianun-v2-theme', currentTheme);
    });
  }

  // Missing remote thumbnails are optional; keep the title and source links available.
  const hideBrokenThumbnail = img => {
    const wrapper = img.closest('.thumbnail-link,.hero-video-link');
    if (wrapper) wrapper.hidden = true; else img.hidden = true;
  };
  for (const img of $$('.content-thumbnail,.hero-thumbnail')) {
    img.addEventListener('error', () => hideBrokenThumbnail(img));
    if (img.complete && img.naturalWidth === 0) hideBrokenThumbnail(img);
  }

  // Search and filters operate on real server-generated items, never invented results.
  const search = $('#site-search');
  const topicFilter = $('[data-topic-filter]');
  const kindFilter = $('[data-kind-filter]');
  const sourceFilter = $('[data-source-filter]');
  const statusFilter = $('[data-status-filter]');
  const searchItems = $$('[data-search-item]');
  const resultCount = $('[data-search-count]');
  const emptyState = $('[data-empty-state]');
  const normal = value => String(value || '').normalize('NFKC').toLocaleLowerCase().trim();
  const matchFilter = (actual, expected) => {
    const key = normal(expected);
    if (!key || ['all','全部','*'].includes(key)) return true;
    return normal(actual).split(/[\s,|;]+/).includes(key) || normal(actual) === key;
  };
  if (searchItems.length && (search || topicFilter || kindFilter || sourceFilter || statusFilter)) {
    const params = new URLSearchParams(location.search);
    if (search && params.has('q')) search.value = params.get('q') || '';
    for (const [control, key] of [[topicFilter,'topic'],[kindFilter,'kind'],[sourceFilter,'source'],[statusFilter,'status']]) {
      const value = params.get(key);
      if (control && value && Array.from(control.options).some(option => option.value === value)) control.value = value;
    }
    const shareFilters = () => {
      const url = new URL(location.href);
      for (const [key, value] of [['q',search?.value],['topic',topicFilter?.value],['kind',kindFilter?.value],['source',sourceFilter?.value],['status',statusFilter?.value]]) {
        if (value?.trim()) url.searchParams.set(key,value.trim()); else url.searchParams.delete(key);
      }
      if (url.href !== location.href) try { history.replaceState(history.state,'',url.href); } catch {}
    };
    const filter = () => {
      const words = normal(search?.value).split(/\s+/).filter(Boolean);
      let count = 0;
      for (const item of searchItems) {
        const haystack = normal([item.dataset.searchText, item.textContent, item.dataset.topic, item.dataset.kind, item.dataset.source, item.dataset.status].join(' '));
        const visible = words.every(word => haystack.includes(word)) && matchFilter(item.dataset.topic, topicFilter?.value) && matchFilter(item.dataset.kind, kindFilter?.value) && matchFilter(item.dataset.source, sourceFilter?.value) && matchFilter(item.dataset.status, statusFilter?.value);
        item.hidden = !visible;
        if (visible) count++;
      }
      if (resultCount) { resultCount.setAttribute('aria-live','polite'); resultCount.textContent = `显示 ${count} / ${searchItems.length} 项`; }
      if (emptyState) emptyState.hidden = count !== 0;
      shareFilters();
    };
    search?.addEventListener('input', filter);
    topicFilter?.addEventListener('change', filter);
    kindFilter?.addEventListener('change', filter);
    sourceFilter?.addEventListener('change', filter);
    statusFilter?.addEventListener('change', filter);
    const filterForm = search?.closest('form');
    if (filterForm) filterForm.addEventListener('submit', e => {
      const action = filterForm.getAttribute('action');
      if (!action || action === '#' || new URL(action, location.href).pathname === location.pathname) { e.preventDefault(); filter(); }
    });
    $('[data-filter-reset]')?.addEventListener('click', () => {
      if (search) search.value = '';
      if (topicFilter) topicFilter.selectedIndex = 0;
      if (kindFilter) kindFilter.selectedIndex = 0;
      if (sourceFilter) sourceFilter.selectedIndex = 0;
      if (statusFilter) statusFilter.selectedIndex = 0;
      filter(); search?.focus();
    });
    filter();
  }

  // Route checklist state is keyed by stable route and step IDs, stored only locally.
  const checks = $$('[data-route-check]');
  if (checks.length) {
    let completed = store.get('eianun-v2-route-progress', {});
    if (!completed || typeof completed !== 'object' || Array.isArray(completed)) completed = {};
    const key = el => `${el.dataset.routeId || 'route'}:${el.dataset.stepId || el.id || el.value}`;
    for (const check of checks) check.checked = completed[key(check)] === true;
    const renderProgress = () => {
      for (const progress of $$('[data-route-progress]')) {
        const route = progress.dataset.routeId;
        const scope = route ? checks.filter(el => el.dataset.routeId === route) : checks;
        const count = scope.filter(el => el.checked).length;
        progress.max = Math.max(scope.length,1); progress.value = count;
        progress.setAttribute('aria-label', `路线已完成 ${count} / ${scope.length} 项`);
      }
      for (const label of $$('[data-route-label]')) {
        const route = label.dataset.routeId;
        const scope = route ? checks.filter(el => el.dataset.routeId === route) : checks;
        const count = scope.filter(el => el.checked).length;
        label.setAttribute('aria-live','polite');
        label.textContent = `${count} / ${scope.length} 项完成（${scope.length ? Math.round(count/scope.length*100) : 0}%）`;
      }
    };
    for (const check of checks) check.addEventListener('change', () => {
      completed[key(check)] = check.checked;
      const saved = store.set('eianun-v2-route-progress', completed);
      renderProgress();
      if (!saved) for (const label of $$('[data-route-label]')) label.textContent += ' · 浏览器禁用本地存储';
    });
    for (const reset of $$('[data-route-reset]')) reset.addEventListener('click', () => {
      const route = reset.dataset.routeId;
      for (const check of checks) {
        if (!route || check.dataset.routeId === route) { check.checked = false; delete completed[key(check)]; }
      }
      const saved = store.set('eianun-v2-route-progress', completed);
      renderProgress();
      if (!saved) for (const label of $$('[data-route-label]')) label.textContent += ' · 浏览器禁用本地存储';
    });
    renderProgress();
  }

  // Comparison uses attributes supplied with the cards and never fabricates prices or rankings.
  const compareChecks = $$('[data-compare-tool]');
  const panel = $('[data-compare-panel]');
  const compareBody = $('[data-compare-body]');
  const clearCompare = $('[data-compare-clear]');
  if (panel && compareBody && compareChecks.length) {
    const max = 3;
    const status = create('p'); status.setAttribute('role','status'); status.className='compare-status';
    compareBody.before(status);
    const compareHint = create('p','工具对比仅限同一已知细分类的 2–3 项；先取消当前选择才能切换分类。细分类待核验的工具暂不可对比。');
    compareHint.className = 'compare-status';
    compareChecks[0].closest('.card-grid')?.before(compareHint);
    panel.id ||= 'tool-comparison';
    const compareJump = create('a','查看对比'); compareJump.href='#'+panel.id; compareJump.className='compare-jump button button-primary'; compareJump.hidden=true;
    compareHint.after(compareJump);
    const compareHeading = create('caption','所选工具信息对比');
    const fields = [['主题','topic'],['细分类','productTypeLabel'],['来源／核验状态','status'],['费用','fees'],['可用地区与资格','eligibility'],['复核日期','verifiedAt']];
    const typeOf = item => String(item.dataset.productType || '').trim();
    const knownType = item => !!typeOf(item) && typeOf(item) !== 'unknown';
    const safeUrl = value => {
      if (typeof value !== 'string' || !value || /[\s\u0000-\u001f\u007f\\]/.test(value)) return null;
      try {
        if (value.startsWith('/') && !value.startsWith('//')) { const path = new URL(value, location.origin); return path.origin === location.origin ? path.href : null; }
        if (!value.startsWith('https://')) return null;
        const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
      }
      catch { return null; }
    };
    const drawCompare = () => {
      let selected = compareChecks.filter(el => el.checked);
      const firstValid = selected.find(knownType);
      const productType = firstValid ? typeOf(firstValid) : '';
      const typeLabel = firstValid?.dataset.productTypeLabel || firstValid?.dataset.topic || '';
      for (const item of selected) { if (!knownType(item) || typeOf(item) !== productType) item.checked = false; }
      selected = compareChecks.filter(el => el.checked);
      for (const item of selected.slice(max)) item.checked = false;
      selected = selected.slice(0,max);
      panel.hidden = selected.length === 0;
      compareJump.hidden = selected.length < 2;
      compareJump.textContent = `查看 ${selected.length} 项同类工具对比 →`;
      for (const c of compareChecks) {
        const different = selected.length > 0 && typeOf(c) !== productType;
        c.disabled = !knownType(c) || (!c.checked && (selected.length >= max || different));
        c.title = !knownType(c) ? '细分类待核验，暂不可对比' : different ? '仅可对比同类工具' : selected.length >= max && !c.checked ? '最多选择 3 项' : '';
      }
      status.textContent = `已选 ${selected.length} / ${max} 个${typeLabel ? '「'+typeLabel+'」' : ''}工具${selected.length < 2 ? '；继续选择至少一个工具进行比较。' : '。'}`;
      compareBody.replaceChildren();
      if (selected.length < 2) return;
      const table = create('table'); table.className = 'compare-table'; table.append(compareHeading);
      const head = create('thead'); const headings = create('tr');
      const keyHead = create('th','维度'); keyHead.scope = 'col'; headings.append(keyHead);
      for (const item of selected) { const th = create('th',item.dataset.name || '未命名工具'); th.scope='col'; headings.append(th); }
      head.append(headings); table.append(head);
      const body = create('tbody');
      for (const [label, field] of fields) {
        if (!['topic','status','productTypeLabel'].includes(field) && !selected.some(item => item.dataset[field])) continue;
        const row = create('tr'); const th = create('th',label); th.scope='row'; row.append(th);
        for (const item of selected) row.append(create('td', item.dataset[field] || '未提供'));
        body.append(row);
      }
      const evidenceRow = create('tr'); const evidenceHead = create('th','原始证据与日期'); evidenceHead.scope='row'; evidenceRow.append(evidenceHead);
      for (const item of selected) {
        const cell = create('td'); const list = create('ul'); list.className='compare-evidence';
        let evidence = []; try { evidence = JSON.parse(item.dataset.evidence || '[]'); } catch {}
        if (Array.isArray(evidence)) {
          for (const entry of evidence.slice(0,20)) {
            if (!entry || typeof entry !== 'object' || typeof entry.label !== 'string' || typeof entry.url !== 'string' || !entry.url.startsWith('https://')) continue;
            const url = safeUrl(entry.url); if (!url) continue;
            const li = create('li'); const anchor=create('a',entry.label.slice(0,200)); anchor.href=url; anchor.target='_blank'; anchor.rel='noopener noreferrer'; li.append(anchor);
            if (typeof entry.verifiedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(entry.verifiedAt)) li.append(create('span',` · ${entry.verifiedAt.slice(0,10)}`));
            if (typeof entry.summary === 'string' && entry.summary.trim()) li.append(create('p',entry.summary.slice(0,500)));
            list.append(li);
          }
        }
        if (list.children.length) cell.append(list); else cell.textContent='尚无可展示的核验证据';
        evidenceRow.append(cell);
      }
      body.append(evidenceRow);
      const links = create('tr'); const linkHead = create('th','详情/来源'); linkHead.scope='row'; links.append(linkHead);
      for (const item of selected) {
        const cell = create('td'); const url = safeUrl(item.dataset.url);
        if (url) { const link = create('a','查看详情 ↗'); link.href=url; if (new URL(url).origin !== location.origin) { link.target='_blank'; link.rel='noopener noreferrer'; } cell.append(link); }
        else cell.textContent = '未提供'; links.append(cell);
      }
      body.append(links); table.append(body); compareBody.append(table);
    };
    for (const check of compareChecks) check.addEventListener('change', drawCompare);
    clearCompare?.addEventListener('click', () => {
      const selected = compareChecks.find(el => el.checked && !el.closest('[hidden]'));
      for (const check of compareChecks) check.checked = false;
      drawCompare(); (selected || compareChecks.find(el => !el.closest('[hidden]')))?.focus();
    });
    drawCompare();
  }

  // Local-only bookmarks: stable IDs, validated same-origin paths and safe DOM text.
  const bookmarkKey = 'eianun-v2-favorites';
  const bookmarkButtons = $$('[data-save-item]');
  const bookmarkList = $('[data-bookmark-list]');
  const bookmarkEmpty = $('[data-bookmark-empty]');
  const bookmarkClear = $('[data-bookmark-clear]');
  const bookmarkCount = $$('[data-bookmark-count]');
  if (bookmarkButtons.length || bookmarkList || bookmarkCount.length) {
    const allowedKind = new Set(['guide','note','article','tool','route','content','video','blog','x']);
    const internalPath = input => {
      if (typeof input !== 'string' || !input.startsWith('/') || input.startsWith('//') || /[\s\u0000-\u001f\u007f\\]/.test(input)) return null;
      try { const url = new URL(input, location.origin); return url.origin === location.origin ? url.pathname + url.search + url.hash : null; }
      catch { return null; }
    };
    const validateBookmark = value => {
      const id = typeof value?.id === 'string' ? value.id.trim().slice(0,200) : '';
      const name = typeof value?.name === 'string' ? value.name.trim().slice(0,300) : '';
      const url = internalPath(value?.url);
      const kind = allowedKind.has(value?.kind) ? value.kind : 'content';
      return id && name && url ? {id,name,url,kind} : null;
    };
    let bookmarks = [];
    const bookmarkCatalog = $('[data-bookmark-catalog]');
    const catalogCollection = bookmarkCatalog?.content || bookmarkCatalog;
    const catalogEntries = catalogCollection ? $$('[data-item-id]',catalogCollection) : [];
    const catalog = new Map(catalogEntries.map(node => validateBookmark({id:node.dataset.itemId,name:node.dataset.itemName,url:node.dataset.itemUrl,kind:node.dataset.itemKind})).filter(Boolean).map(item => [item.id,item]));
    const kindNames = {guide:'视频教程',note:'实用笔记',article:'文章',tool:'工具',route:'路线',content:'内容',video:'视频',blog:'博客',x:'X 文章'};
    const readBookmarks = () => {
      const saved = store.get(bookmarkKey, []);
      return Array.isArray(saved) ? [...new Map(saved.slice(0,500).map(validateBookmark).filter(Boolean).map(x => [x.id,x])).values()] : [];
    };
    bookmarks = readBookmarks();
    let readFailed = false; try { void localStorage.getItem(bookmarkKey); } catch { readFailed = true; }
    const announce = create('p'); announce.setAttribute('role','status'); announce.className='bookmark-message';
    if (bookmarkList) bookmarkList.before(announce); else if (bookmarkButtons.length) bookmarkButtons[0].after(announce);
    const persist = () => {
      const saved = store.set(bookmarkKey, bookmarks);
      announce.textContent = saved ? '收藏已更新，仅保存在此浏览器。' : '当前无法保存到本地存储，刷新后可能丢失。';
    };
    const buttonRecord = button => validateBookmark({id:button.dataset.itemId,name:button.dataset.itemName,url:button.dataset.itemUrl,kind:button.dataset.itemKind});
    const drawBookmarks = () => {
      const ids = new Set(bookmarks.map(x => x.id));
      for (const button of bookmarkButtons) {
        const entry = buttonRecord(button);
        button.disabled = !entry;
        const active = !!entry && ids.has(entry.id);
        button.setAttribute('aria-pressed', String(active));
        button.textContent = active ? '★ 已收藏' : '☆ 收藏';
        button.setAttribute('aria-label', `${active ? '取消收藏' : '收藏'}${entry ? '：'+entry.name : ''}`);
      }
      for (const count of bookmarkCount) count.textContent = String(bookmarks.length);
      const current = bookmarkCatalog ? bookmarks.map(item => catalog.get(item.id)).filter(Boolean) : bookmarks;
      const missing = bookmarks.length-current.length;
      if (bookmarkEmpty) bookmarkEmpty.hidden = current.length !== 0 || readFailed;
      if (bookmarkClear) bookmarkClear.disabled = bookmarks.length === 0;
      if (!bookmarkList) return;
      bookmarkList.replaceChildren();
      if (missing > 0) {
        const note = create('p',`${missing} 项收藏的原内容已不在当前目录中，暂不显示。`); note.className='notice'; bookmarkList.append(note);
      }
      for (const item of [...current].reverse()) {
        const card = create('article'); card.className='bookmark-card';
        const meta = create('span',kindNames[item.kind]); meta.className='badge'; card.append(meta);
        const heading = create('h3'); const link = create('a',item.name); link.href=item.url; heading.append(link); card.append(heading);
        const remove = create('button','取消收藏'); remove.type='button'; remove.className='button-secondary'; remove.setAttribute('aria-label',`取消收藏：${item.name}`);
        remove.addEventListener('click', () => {
          bookmarks = bookmarks.filter(x => x.id !== item.id); persist(); drawBookmarks();
          const next = $('button', bookmarkList); (next || bookmarkClear)?.focus();
        });
        card.append(remove); bookmarkList.append(card);
      }
    };
    for (const button of bookmarkButtons) button.addEventListener('click', () => {
      const entry = buttonRecord(button); if (!entry) return;
      const exists = bookmarks.some(x => x.id === entry.id);
      if (!exists && bookmarks.length >= 500) { announce.textContent='本地收藏已达 500 项，请先取消部分收藏。'; return; }
      bookmarks = exists ? bookmarks.filter(x => x.id !== entry.id) : [...bookmarks,entry];
      persist(); drawBookmarks();
    });
    bookmarkClear?.addEventListener('click', () => { bookmarks = []; persist(); drawBookmarks(); if (bookmarkList) { bookmarkList.tabIndex=-1; bookmarkList.focus(); } });
    window.addEventListener('storage', e => { if (e.key === bookmarkKey || e.key === null) { bookmarks = readBookmarks(); drawBookmarks(); } });
    drawBookmarks();
    if (readFailed) announce.textContent = '浏览器本地存储不可用，无法读取已保存的收藏；当前操作可能仅在本次页面有效。';
  }
})();
