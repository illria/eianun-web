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

  // Search and filters operate on real server-generated items, never invented results.
  const search = $('#site-search');
  const topicFilter = $('[data-topic-filter]');
  const kindFilter = $('[data-kind-filter]');
  const searchItems = $$('[data-search-item]');
  const resultCount = $('[data-search-count]');
  const emptyState = $('[data-empty-state]');
  const normal = value => String(value || '').normalize('NFKC').toLocaleLowerCase().trim();
  const matchFilter = (actual, expected) => {
    const key = normal(expected);
    if (!key || ['all','全部','*'].includes(key)) return true;
    return normal(actual).split(/[\s,|;]+/).includes(key) || normal(actual) === key;
  };
  if (searchItems.length && (search || topicFilter || kindFilter)) {
    const params = new URLSearchParams(location.search);
    if (search && params.has('q')) search.value = params.get('q') || '';
    for (const [control, key] of [[topicFilter,'topic'],[kindFilter,'kind']]) {
      const value = params.get(key);
      if (control && value && Array.from(control.options).some(option => option.value === value)) control.value = value;
    }
    const shareFilters = () => {
      const url = new URL(location.href);
      for (const [key, value] of [['q',search?.value],['topic',topicFilter?.value],['kind',kindFilter?.value]]) {
        if (value?.trim()) url.searchParams.set(key,value.trim()); else url.searchParams.delete(key);
      }
      if (url.href !== location.href) try { history.replaceState(history.state,'',url.href); } catch {}
    };
    const filter = () => {
      const words = normal(search?.value).split(/\s+/).filter(Boolean);
      let count = 0;
      for (const item of searchItems) {
        const haystack = normal([item.dataset.searchText, item.textContent, item.dataset.topic, item.dataset.kind].join(' '));
        const visible = words.every(word => haystack.includes(word)) && matchFilter(item.dataset.topic, topicFilter?.value) && matchFilter(item.dataset.kind, kindFilter?.value);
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
    const filterForm = search?.closest('form');
    if (filterForm) filterForm.addEventListener('submit', e => {
      const action = filterForm.getAttribute('action');
      if (!action || action === '#' || new URL(action, location.href).pathname === location.pathname) { e.preventDefault(); filter(); }
    });
    $('[data-filter-reset]')?.addEventListener('click', () => {
      if (search) search.value = '';
      if (topicFilter) topicFilter.selectedIndex = 0;
      if (kindFilter) kindFilter.selectedIndex = 0;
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
    const compareHeading = create('caption','所选工具信息对比');
    const fields = [['分类','topic'],['实测／核验状态','status'],['费用','fees'],['可用地区与资格','eligibility'],['复核日期','verifiedAt']];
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
      const selected = compareChecks.filter(el => el.checked);
      panel.hidden = selected.length === 0;
      for (const c of compareChecks) c.disabled = !c.checked && selected.length >= max;
      status.textContent = `已选 ${selected.length} / ${max} 个工具${selected.length < 2 ? '；继续选择至少一个工具进行比较。' : '。'}`;
      compareBody.replaceChildren();
      if (!selected.length) return;
      const table = create('table'); table.className = 'compare-table'; table.append(compareHeading);
      const head = create('thead'); const headings = create('tr');
      const keyHead = create('th','维度'); keyHead.scope = 'col'; headings.append(keyHead);
      for (const item of selected) { const th = create('th',item.dataset.name || '未命名工具'); th.scope='col'; headings.append(th); }
      head.append(headings); table.append(head);
      const body = create('tbody');
      for (const [label, field] of fields) {
        if (!['topic','status'].includes(field) && !selected.some(item => item.dataset[field])) continue;
        const row = create('tr'); const th = create('th',label); th.scope='row'; row.append(th);
        for (const item of selected) row.append(create('td', item.dataset[field] || '未提供'));
        body.append(row);
      }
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
})();
