/* 공부 노트 💬 질문함 — GitHub 저장소에 쌓는 비동기 질문 큐 (API 비용 0원)
   · 질문은 study/qa.json 에 커밋되고, 피클이 나중에 answer 를 채우면 답변 말풍선으로 보인다.
   · 토큰은 /office/ 톡방과 같은 localStorage 키(office.gh.token)를 함께 쓴다. */
(function () {
  'use strict';

  var REPO = 'jhc6996-ctrl/shorts-rader';
  var QPATH = 'study/qa.json';
  var RAW_URL = 'https://raw.githubusercontent.com/' + REPO + '/main/' + QPATH;
  var API_URL = 'https://api.github.com/repos/' + REPO + '/contents/' + QPATH;
  var LS_TOKEN = 'office.gh.token';        /* /office/ 톡방과 공유 */
  var LS_TOKEN_ALT = 'study.gh.token';
  var LS_DRAFT = 'study.qa.draft';
  var LS_NAME = 'study.qa.name';

  var CAT = {
    nose: { icon: '👃', name: '코·실리프팅' },
    face: { icon: '⚖️', name: '안면비대칭' },
    skin: { icon: '🧴', name: '피부·외용제' }
  };

  var st = { items: [], loaded: false, loading: false, err: '', open: false, busy: false, ctx: null, lastQ: '' };
  var pinned = { id: '' };
  var el = {};

  /* ---------- helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function nl2br(s) { return esc(s).replace(/\r?\n/g, '<br />'); }
  function nowIso() { return new Date().toISOString(); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function b64(str) {
    var bytes = new TextEncoder().encode(str), bin = '', i;
    for (i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }
  function unb64(s) {
    var bin = atob(String(s || '').replace(/\s+/g, '')), arr = new Uint8Array(bin.length), i;
    for (i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(arr);
  }
  function safeUrl(u) {
    u = String(u || '');
    return /^https?:\/\//i.test(u) ? u : '';
  }

  /* ---------- token ---------- */
  function getToken() {
    try { return localStorage.getItem(LS_TOKEN) || localStorage.getItem(LS_TOKEN_ALT) || ''; } catch (e) { return ''; }
  }
  function setToken(t) {
    try {
      if (t) { localStorage.setItem(LS_TOKEN, t); localStorage.removeItem(LS_TOKEN_ALT); }
      else { localStorage.removeItem(LS_TOKEN); localStorage.removeItem(LS_TOKEN_ALT); }
    } catch (e) {}
  }
  function getName() {
    try { return localStorage.getItem(LS_NAME) || 'jh'; } catch (e) { return 'jh'; }
  }
  function setName(n) {
    try { n ? localStorage.setItem(LS_NAME, n) : localStorage.removeItem(LS_NAME); } catch (e) {}
  }

  /* ---------- 원격 읽기 : 토큰(API) → raw → 같은 폴더 ---------- */
  function ghHeaders(token, json) {
    var h = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (json) h['Content-Type'] = 'application/json';
    if (token) h.Authorization = 'Bearer ' + token;
    return h;
  }
  function parseQa(text) {
    var d = (typeof text === 'string') ? JSON.parse(text) : text;
    if (!d || typeof d !== 'object') throw new Error('형식 오류');
    if (!Array.isArray(d.items)) d.items = [];
    return d;
  }
  function readApiFile(token) {
    return fetch(API_URL + '?ref=main&t=' + Date.now(), { headers: ghHeaders(token), cache: 'no-store' })
      .then(function (r) {
        if (r.status === 404) return { data: { v: 1, items: [] }, sha: null };
        if (!r.ok) throw new Error('GitHub ' + r.status);
        return r.json().then(function (j) {
          return { data: parseQa(unb64(j.content)), sha: j.sha };
        });
      });
  }
  function readRemote() {
    var token = getToken(), tries = [];
    if (token) {
      tries.push(function () { return readApiFile(token).then(function (x) { return x.data; }); });
    }
    /* 토큰 없이도 GitHub API(공개 읽기)를 먼저 — raw/Pages 는 CDN 캐시가 5~10분 남는다 */
    tries.push(function () { return readApiFile('').then(function (x) { return x.data; }); });
    tries.push(function () {
      return fetch(RAW_URL + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('raw ' + r.status);
        return r.text();
      }).then(parseQa);
    });
    tries.push(function () {
      return fetch('qa.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) {
        if (!r.ok) throw new Error('qa.json ' + r.status);
        return r.text();
      }).then(parseQa);
    });
    var errs = [];
    return step(tries, 0);
    function step(list, i) {
      if (i >= list.length) return Promise.reject(new Error(errs.join(' / ') || '연결 실패'));
      return list[i]().catch(function (e) {
        errs.push((e && e.message) || 'error');
        return step(list, i + 1);
      });
    }
  }

  /* ---------- 원격 쓰기 : 질문 1건 커밋 ---------- */
  function commitItem(item, attempt) {
    attempt = attempt || 0;
    var token = getToken();
    if (!token) return Promise.reject(new Error('토큰 없음'));
    return readApiFile(token).then(function (cur) {
      var d = cur.data, exists = d.items.some(function (x) { return x && x.id === item.id; });
      if (!exists) d.items.push(item);
      d.v = d.v || 1;
      d.updated = nowIso();
      var body = {
        message: 'study: 질문 — ' + String(item.sectionTitle || item.docTitle || item.catName || 'note').slice(0, 60),
        content: b64(JSON.stringify(d, null, 2) + '\n'),
        branch: 'main'
      };
      if (cur.sha) body.sha = cur.sha;
      return fetch(API_URL, {
        method: 'PUT',
        headers: ghHeaders(token, true),
        body: JSON.stringify(body)
      }).then(function (r) {
        if (r.ok) return d;
        return r.text().then(function (t) {
          var e = new Error('GitHub ' + r.status);
          e.status = r.status; e.detail = t.slice(0, 200);
          throw e;
        });
      });
    }).catch(function (e) {
      /* 다른 곳에서 동시에 커밋해 sha 가 바뀐 경우 한 번만 다시 */
      if ((e.status === 409 || e.status === 422) && attempt < 2) return commitItem(item, attempt + 1);
      throw e;
    });
  }

  /* ---------- 지금 보고 있는 문서·섹션 ---------- */
  function computeCtx() {
    var cat = document.body.getAttribute('data-cat') || 'nose';
    var c = CAT[cat] || { icon: '📚', name: '공부 노트' };
    var ctx = { cat: cat, catName: c.name, icon: c.icon, doc: '', docTitle: '', sectionId: '', sectionTitle: '' };
    var view = document.getElementById('view');
    if (!view || view.style.display === 'none') return ctx;   /* 전체 검색 화면 */
    var secs = document.querySelectorAll('details.sec'), best = null, bestTop = -1e9, openBest = null, openTop = -1e9, i, r;
    var line = Math.min(window.innerHeight * 0.4, 260);
    if (st.open && window.innerWidth < 760) line = Math.min(window.innerHeight * 0.2, 180);  /* 바텀시트가 가리는 부분 제외 */
    for (i = 0; i < secs.length; i++) {
      if (secs[i].classList.contains('hidden')) continue;
      r = secs[i].getBoundingClientRect();
      if (r.top <= line && r.top > bestTop) { bestTop = r.top; best = secs[i]; }
      if (secs[i].open && r.top <= line && r.bottom > 0 && r.top > openTop) { openTop = r.top; openBest = secs[i]; }
    }
    /* 사용자가 목차·섹션제목으로 연 섹션이 아직 화면에 있으면 그게 '지금 보는 곳' */
    var pinEl = pinned.id ? document.getElementById(pinned.id) : null;
    if (pinEl && pinEl.classList && pinEl.classList.contains('sec')) {
      var pr = pinEl.getBoundingClientRect();
      if (pr.top < window.innerHeight * 0.7 && pr.bottom > 0) best = pinEl;
      else if (openBest) best = openBest;
    } else if (openBest) best = openBest;
    var host = best || document.querySelector('.docgroup');
    if (host) {
      var g = host.closest ? host.closest('.docgroup') : null;
      if (g) {
        ctx.doc = g.id.replace(/^doc-/, '');
        var t = g.querySelector('.dochead .ti');
        if (t) ctx.docTitle = t.textContent.trim();
      }
    }
    if (best) {
      ctx.sectionId = best.id;
      var s = best.querySelector('summary');
      if (s) ctx.sectionTitle = s.textContent.trim();
    }
    return ctx;
  }
  function ctxText(o) {
    var parts = [(o.icon || '📚') + ' ' + (o.catName || '공부 노트')];
    if (o.docTitle) parts.push(o.docTitle);
    if (o.sectionTitle) parts.push(o.sectionTitle);
    return parts.join(' · ');
  }

  /* ---------- 렌더 ---------- */
  function renderCtx() {
    st.ctx = computeCtx();
    if (!el.ctx) return;
    el.ctx.innerHTML = '<span class="pin">📍 질문 대상</span><span class="ctxt">' + esc(ctxText(st.ctx)) + '</span>';
  }

  function sourcesHtml(list) {
    if (!list || !list.length) return '';
    var h = '<div class="qa-src"><b>출처</b>';
    list.forEach(function (s) {
      if (!s) return;
      var u = safeUrl(s.url);
      var label = esc(s.title || u || '링크');
      h += '<div class="row">' + (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener">' + label + '</a>' : label) + '</div>';
    });
    return h + '</div>';
  }

  function itemHtml(it) {
    var h = '<div class="qa-item">';
    h += '<div class="qa-meta"><span class="qa-tag">' + esc(ctxText({
      icon: (CAT[it.cat] || {}).icon, catName: it.catName || (CAT[it.cat] || {}).name || it.cat,
      docTitle: it.docTitle, sectionTitle: it.sectionTitle
    })) + '</span><span class="qa-time">' + esc(fmtTime(it.ts)) + '</span></div>';
    h += '<div class="qa-q">' + nl2br(it.q || '') + '</div>';
    var a = it.answer;
    if (a && (a.text || a.html)) {
      h += '<div class="qa-a"><div class="qa-aby">💬 ' + esc(a.by || '피클') + ' · ' + esc(fmtTime(a.ts)) + '</div>';
      h += nl2br(a.text || '');
      h += sourcesHtml(a.sources);
      h += '</div>';
    } else {
      h += '<div class="qa-pend">답변 대기 중 · 복사해서 피클에게 보내면 바로 답을 받아요</div>';
    }
    h += '<div class="qa-itemact"><button class="qa-mini" data-copy="' + esc(it.id) + '">질문 복사</button></div>';
    h += '</div>';
    return h;
  }

  function renderList() {
    if (!el.list) return;
    if (!st.loaded && st.loading) { el.list.innerHTML = '<div class="qa-empty">불러오는 중…</div>'; return; }
    if (st.err && !st.loaded) {
      el.list.innerHTML = '<div class="qa-empty">목록을 불러오지 못했어요.<br /><span class="qa-dim">' + esc(st.err) + '</span>' +
        '<br /><button class="qa-btn" id="qaRetry" type="button">다시 시도</button></div>';
      var rb = $('qaRetry');
      if (rb) rb.addEventListener('click', function () { st.err = ''; loadQa(); });
      return;
    }
    var items = st.items.slice().sort(function (a, b) {
      return String((b && b.ts) || '').localeCompare(String((a && a.ts) || ''));
    });
    if (!items.length) {
      el.list.innerHTML = '<div class="qa-empty">아직 질문이 없어요.<br />궁금한 부분을 아래에 그대로 적어 주세요.<br />' +
        '<span class="qa-dim">예: 코끝 실이 6개월 뒤에 왜 처지나요?</span></div>';
      return;
    }
    el.list.innerHTML = items.map(itemHtml).join('');
    Array.prototype.forEach.call(el.list.querySelectorAll('[data-copy]'), function (b) {
      b.addEventListener('click', function () {
        var it = st.items.filter(function (x) { return x.id === b.getAttribute('data-copy'); })[0];
        if (it) copyToClipboard(fmtForPickle(it), '질문을 복사했어요. 피클에게 보내면 돼요.');
      });
    });
  }

  function renderBadge() {
    var n = st.items.filter(function (x) { return x && (!x.status || x.status === 'pending') && !x.answer; }).length;
    if (!el.badge) return;
    el.badge.hidden = !n;
    el.badge.textContent = n > 99 ? '99+' : String(n);
    if (el.sub) {
      el.sub.textContent = st.loaded
        ? '질문 ' + st.items.length + ' · 답변 대기 ' + n + ' · ↻ 새로고침으로 최신 답변 확인'
        : '질문을 남기면 피클이 답을 달아 드려요 (API 비용 0원)';
    }
  }

  function msg(text, isErr) {
    if (!el.msg) return;
    el.msg.textContent = text || '';
    el.msg.className = 'qa-msg' + (isErr ? ' err' : '');
  }

  /* ---------- 복사 ---------- */
  function copyToClipboard(text, okMsg, failMsg) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', '');
      ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      return ok;
    }
    var done = function (ok) { msg(ok ? (okMsg || '복사했어요.') : (failMsg || '복사가 막혔어요. 질문 칸의 내용을 직접 선택해 주세요.'), !ok); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(fallback()); });
    } else done(fallback());
  }

  function fmtForPickle(o) {
    var lines = ['[공부노트 질문]'];
    if (o.catName) lines.push('과목: ' + o.catName);
    if (o.docTitle) lines.push('문서: ' + o.docTitle);
    if (o.sectionTitle) lines.push('섹션: ' + o.sectionTitle);
    if (o.sectionId) lines.push('섹션ID: ' + o.sectionId);
    lines.push('질문: ' + String(o.q || '').trim());
    return lines.join('\n');
  }

  /* ---------- 질문 보내기 ---------- */
  function makeItem(text) {
    var c = st.ctx || computeCtx();
    return {
      id: 'q-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      ts: nowIso(),
      cat: c.cat, catName: c.catName,
      doc: c.doc || '', docTitle: c.docTitle || '',
      sectionId: c.sectionId || '', sectionTitle: c.sectionTitle || '',
      q: text,
      author: getName(),
      status: 'pending',
      answer: null
    };
  }

  function send() {
    if (st.busy) return;
    var text = (el.input.value || '').trim();
    if (!text) { msg('질문을 먼저 적어 주세요.', true); if (el.input) el.input.focus(); return; }
    var item = makeItem(text);
    if (!getToken()) {
      copyToClipboard(fmtForPickle(item),
        '복사했어요 → 피클에게 붙여넣어 보내면 답이 여기에 달려요. (토큰을 넣으면 여기서 바로 저장돼요)',
        '복사가 막혔어요. [토큰]에 GitHub 토큰을 넣으면 바로 저장돼요.');
      return;
    }
    st.busy = true; msg('저장 중…', false);
    if (el.send) el.send.disabled = true;
    commitItem(item).then(function (d) {
      st.items = d.items || [];
      st.loaded = true; st.err = '';
      el.input.value = ''; el.input.style.height = '';
      try { localStorage.removeItem(LS_DRAFT); } catch (e) {}
      renderList(); renderBadge();
      msg('질문을 저장했어요. 피클이 확인하고 답을 달면 여기 나타나요.');
      if (el.list) el.list.scrollTop = 0;
    }).catch(function (e) {
      copyToClipboard(fmtForPickle(item),
        '저장이 안 돼서 대신 복사했어요 (' + (e.message || 'error') + ') → 피클에게 붙여넣어 보내 주세요.',
        '저장 실패 (' + (e.message || 'error') + ')');
    }).then(function () {
      st.busy = false; if (el.send) el.send.disabled = false;
    });
  }

  /* ---------- 패널 열기/닫기 ---------- */
  function fitSheet() {
    if (!el.sheet) return;
    if (!st.open || window.innerWidth >= 760 || !window.visualViewport) { el.sheet.style.bottom = ''; return; }
    var vv = window.visualViewport;
    var kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    el.sheet.style.bottom = kb > 40 ? kb + 'px' : '';
  }
  function openPanel() {
    st.open = true;
    el.wrap.hidden = false;
    document.body.classList.add('qa-open');
    if (el.fab) el.fab.setAttribute('aria-expanded', 'true');
    renderCtx(); renderList(); renderBadge();
    if (el.input) {
      try { el.input.value = localStorage.getItem(LS_DRAFT) || el.input.value || ''; } catch (e) {}
    }
    if (!st.loaded) loadQa();
    if (window.innerWidth >= 760 && el.input) setTimeout(function () { el.input.focus(); }, 60);
    fitSheet();
  }
  function closePanel() {
    st.open = false;
    el.wrap.hidden = true;
    if (el.tokenBox) el.tokenBox.hidden = true;
    document.body.classList.remove('qa-open');
    if (el.fab) el.fab.setAttribute('aria-expanded', 'false');
    if (el.input && !el.input.value.trim()) { try { localStorage.removeItem(LS_DRAFT); } catch (e) {} }
  }

  function loadQa() {
    if (st.loading) return;
    st.loading = true;
    renderList();
    readRemote().then(function (d) {
      st.items = (d && d.items) || [];
      st.loaded = true; st.loading = false; st.err = '';
      renderList(); renderBadge();
    }).catch(function (e) {
      st.loading = false;
      st.err = (e && e.message) || '연결 실패';
      renderList(); renderBadge();
    });
  }

  /* ---------- 토큰 박스 ---------- */
  function tokenBox() {
    var has = !!getToken();
    el.tokenInput.value = '';
    el.tokenInput.placeholder = has ? '토큰이 저장돼 있어요 (새 값으로 바꾸려면 입력)' : 'github_pat_… 또는 ghp_…';
    el.tokenMsg.textContent = has ? '✅ 토큰 있음 · 질문이 바로 저장돼요' : '토큰이 없어요 · [복사해서 피클에게]로 보낼 수 있어요';
    el.tokenMsg.className = 'qa-msg';
    el.name.value = getName();
  }

  /* ---------- init ---------- */
  function init() {
    el.fab = $('qaFab'); el.badge = $('qaBadge'); el.wrap = $('qaWrap'); el.sheet = $('qaSheet');
    el.list = $('qaList'); el.ctx = $('qaCtx'); el.input = $('qaInput'); el.send = $('qaSend');
    el.copy = $('qaCopy'); el.refresh = $('qaRefresh'); el.close = $('qaClose');
    el.tokenBtn = $('qaTokenBtn'); el.tokenBox = $('qaTokenBox'); el.tokenInput = $('qaTokenInput');
    el.tokenSave = $('qaTokenSave'); el.tokenClear = $('qaTokenClear'); el.tokenMsg = $('qaTokenMsg');
    el.name = $('qaName'); el.msg = $('qaMsg'); el.sub = $('qaSub');
    if (!el.fab || !el.wrap) return;

    el.fab.addEventListener('click', function () { st.open ? closePanel() : openPanel(); });
    el.close.addEventListener('click', closePanel);
    $('qaScrim').addEventListener('click', closePanel);
    el.refresh.addEventListener('click', function () { msg('불러오는 중…'); loadQa(); setTimeout(function () { msg(''); }, 1200); });
    el.send.addEventListener('click', send);
    el.copy.addEventListener('click', function () {
      var text = (el.input.value || '').trim();
      var item = text ? makeItem(text) : null;
      if (!item) { msg('질문을 먼저 적어 주세요.', true); return; }
      copyToClipboard(fmtForPickle(item), '복사했어요 → 피클에게 붙여넣어 보내면 답이 여기에 달려요.');
    });
    el.input.addEventListener('input', function () {
      el.input.style.height = 'auto';
      el.input.style.height = Math.min(el.input.scrollHeight, 120) + 'px';
      try { localStorage.setItem(LS_DRAFT, el.input.value); } catch (e) {}
    });
    el.input.addEventListener('focus', function () { if (st.open) renderCtx(); });
    el.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); send(); }
    });
    el.tokenBtn.addEventListener('click', function () {
      var on = el.tokenBox.hidden;
      el.tokenBox.hidden = !on;
      if (on) { tokenBox(); setTimeout(function () { try { el.tokenBox.scrollIntoView({ block: 'nearest' }); } catch (e) {} }, 30); }
    });
    el.tokenSave.addEventListener('click', function () {
      var t = (el.tokenInput.value || '').trim();
      if (t && !/^(ghp_|github_pat_|gho_|ghu_|ghs_)/.test(t)) {
        el.tokenMsg.textContent = '토큰 형식이 아니에요 (github_pat_… 또는 ghp_…)';
        el.tokenMsg.className = 'qa-msg err';
        return;
      }
      if (t) setToken(t);
      setName((el.name.value || '').trim().slice(0, 20));
      tokenBox();
      el.tokenMsg.textContent = t ? '저장했어요. 이제 질문을 바로 저장할 수 있어요.' : '이름만 저장했어요.';
    });
    el.tokenClear.addEventListener('click', function () {
      setToken('');
      tokenBox();
      el.tokenMsg.textContent = '토큰을 지웠어요. 이제 [복사해서 피클에게]로 보내요.';
    });

    /* 현재 섹션 추적 */
    var tick = null;
    function scheduleCtx() {
      if (tick) return;
      tick = setTimeout(function () { tick = null; if (st.open) renderCtx(); }, 180);
    }
    window.addEventListener('scroll', scheduleCtx, { passive: true });
    document.addEventListener('click', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[data-jump]') : null;
      if (a) { pinned.id = a.getAttribute('data-jump') || ''; scheduleCtx(); }
    }, true);
    window.addEventListener('resize', function () { scheduleCtx(); fitSheet(); });
    document.addEventListener('toggle', function (e) {
      if (!e.target || !e.target.classList || !e.target.classList.contains('sec')) return;
      if (e.target.open) pinned.id = e.target.id;
      scheduleCtx();
    }, true);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && st.open) closePanel();
    });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', fitSheet);
      window.visualViewport.addEventListener('scroll', fitSheet);
    }

    renderBadge();
    /* 첫 화면에서 답변 대기 수를 배지에 띄우기 위해 한 번만 미리 읽는다 */
    setTimeout(function () { if (!st.loaded && !st.loading) loadQa(); }, 1200);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  /* 앱에서도 쓸 수 있게 최소 노출 */
  window.STUDY_QA = { open: function () { if (!st.open) openPanel(); }, load: loadQa, ctx: computeCtx };
})();
