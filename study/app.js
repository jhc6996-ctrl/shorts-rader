/* 공부 노트 — 탭 · 검색 · 아코디언 · 라이트박스 */
(function () {
  'use strict';

  var DATA = window.STUDY_DATA || {};
  var ORDER = ['nose', 'face', 'skin'];
  var LABEL = {
    nose: { icon: '👃', name: '코·실리프팅', short: '코', accent: '#0f766e', soft: '#e6f4f1', ink: '#0b5b55',
            daccent: '#5ec8bb', dsoft: '#12312e', dink: '#8fe0d5' },
    face: { icon: '⚖️', name: '안면비대칭', short: '안면', accent: '#4f46e5', soft: '#eeedfd', ink: '#3b33c4',
            daccent: '#a5a0f8', dsoft: '#1d1b3a', dink: '#c3bffa' },
    skin: { icon: '🧴', name: '피부·외용제', short: '피부', accent: '#b45309', soft: '#fdf3e4', ink: '#8a4008',
            daccent: '#e0a35c', dsoft: '#2c2117', dink: '#efc48c' }
  };

  var state = { cat: 'nose', q: '', scope: 'tab', open: {} };

  /* ---------- theme / font ---------- */
  var html = document.documentElement;
  var savedTheme = localStorage.getItem('study-theme');
  if (savedTheme) html.setAttribute('data-theme', savedTheme);
  else if (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) html.setAttribute('data-theme', 'dark');

  var FSS = [15, 16, 17.5, 19];
  var fsIdx = parseInt(localStorage.getItem('study-fs') || '1', 10);
  function applyFs() { document.body.style.setProperty('--fs', FSS[fsIdx] + 'px'); }
  applyFs();

  document.getElementById('themeBtn').addEventListener('click', function () {
    var next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    html.setAttribute('data-theme', next);
    localStorage.setItem('study-theme', next);
  });
  document.getElementById('fsBtn').addEventListener('click', function () {
    fsIdx = (fsIdx + 1) % FSS.length; applyFs(); localStorage.setItem('study-fs', String(fsIdx));
  });

  /* ---------- category accent css ---------- */
  var css = '';
  ORDER.forEach(function (id) {
    var c = LABEL[id];
    css += 'body[data-cat="' + id + '"]{--accent:' + c.accent + ';--accent-soft:' + c.soft + ';--accent-ink:' + c.ink + '}';
    css += 'html[data-theme="dark"] body[data-cat="' + id + '"]{--accent:' + c.daccent + ';--accent-soft:' + c.dsoft + ';--accent-ink:' + c.dink + '}';
  });
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function plain(htmlStr) {
    var d = document.createElement('div'); d.innerHTML = htmlStr;
    return (d.textContent || '').replace(/\s+/g, ' ').trim();
  }
  function debounce(fn, ms) {
    var t; return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms); };
  }

  /* ---------- text index ---------- */
  var idx = [];   // {cat, id, title, part, doc, text}
  ORDER.forEach(function (cid) {
    var d = DATA[cid]; if (!d) return;
    (d.sections || []).forEach(function (s) {
      var raw = plain(s.html);
      idx.push({ cat: cid, id: s.id, title: s.title, part: s.part || '', doc: s.doctitle, text: raw.toLowerCase(), raw: raw });
    });
  });

  /* ---------- tabs ---------- */
  var tabsEl = document.getElementById('tabs');
  function renderTabs() {
    tabsEl.innerHTML = ORDER.map(function (id) {
      var c = LABEL[id];
      var n = state.q ? matchCount(id) : (DATA[id] ? DATA[id].sections.length : 0);
      return '<button class="tab" role="tab" data-cat="' + id + '" aria-selected="' + (state.cat === id && !resultsOn()) + '">' +
        '<span>' + c.icon + ' <span class="tlong">' + c.name + '</span><span class="tshort">' + c.short + '</span></span><span class="cnt">' + n + '</span></button>';
    }).join('');
    Array.prototype.forEach.call(tabsEl.querySelectorAll('.tab'), function (b) {
      b.addEventListener('click', function () { switchCat(b.dataset.cat); });
    });
  }
  function matchCount(cid) {
    if (!state.q) return DATA[cid] ? DATA[cid].sections.length : 0;
    var n = 0;
    idx.forEach(function (r) { if (r.cat === cid && r.text.indexOf(state.q) >= 0) n++; });
    return n;
  }

  /* ---------- category view ---------- */
  var viewEl = document.getElementById('view');
  var resultsEl = document.getElementById('results');

  function stats(d) {
    var chars = (d.sections || []).reduce(function (a, s) { return a + plain(s.html).length; }, 0);
    return { docs: (d.docs || []).length, secs: (d.sections || []).length, chars: chars };
  }

  function renderCat() {
    var cid = state.cat, d = DATA[cid], c = LABEL[cid];
    document.body.setAttribute('data-cat', cid);
    if (!d) { viewEl.innerHTML = '<div class="empty">자료를 불러오지 못했어요.</div>'; return; }
    var s = stats(d);
    var h = '';
    h += '<section class="hero"><h1>' + c.icon + ' ' + esc(d.title) + '</h1>' +
      '<div class="sub">' + esc(d.subtitle) + '</div>' +
      '<div class="stats"><span>자료 <b>' + s.docs + '</b>편</span><span>섹션 <b>' + s.secs + '</b></span>' +
      '<span>분량 약 <b>' + Math.round(s.chars / 1000) + '천 자</b></span></div></section>';

    /* key takeaways */
    h += '<div class="card"><h2><span class="dot"></span>핵심 요약</h2><div class="grid">';
    (d.takeaways || []).forEach(function (t) {
      h += '<div class="tk"><div class="t">' + t.t + '</div><div class="b">' + t.b + '</div></div>';
    });
    h += '</div></div>';

    /* tables */
    if ((d.tables || []).length) {
      h += '<div class="card tables"><h2><span class="dot"></span>한눈에 보는 비교표</h2>';
      d.tables.forEach(function (t) {
        h += '<div class="tb"><h3>' + esc(t.title) + '</h3><div class="table-wrap">' + t.html + '</div></div>';
      });
      h += '</div>';
    }

    /* patient scripts */
    if ((d.sayings || []).length) {
      h += '<div class="card"><h2><span class="dot"></span>환자 설명 한 줄</h2><div class="sayings">';
      d.sayings.forEach(function (x) {
        h += '<div class="say"><div class="l">' + esc(x.l) + '</div><div class="t">' + esc(x.t) + '</div></div>';
      });
      h += '</div></div>';
    }

    /* keyword chips */
    if ((d.chips || []).length) {
      h += '<div class="chips">' + d.chips.map(function (k) {
        return '<button class="kw" data-kw="' + esc(k) + '">' + esc(k) + '</button>';
      }).join('') + '</div>';
    }

    /* toolbar */
    h += '<div class="toolbar"><button class="btn" id="allOpen">전체 펼치기</button>' +
      '<button class="btn" id="allClose">전체 접기</button>' +
      '<span class="small">제목을 누르면 펼쳐집니다</span></div>';

    /* TOC — 자료 단위 (데스크톱에서는 좌측 고정) */
    var toc = '<aside class="tocwrap"><nav class="toc" id="toc"><span class="toclabel">목차 · 자료 ' + (d.docs || []).length + '편</span>';
    (d.docs || []).forEach(function (doc) {
      if (!d.sections.some(function (x) { return x.doc === doc.key; }) && !doc.lead) return;
      toc += '<a href="#doc-' + doc.key + '" data-jump="doc-' + doc.key + '">' + esc(doc.title) + '</a>';
    });
    toc += '</nav></aside>';
    h += '<div class="layout">' + toc + '<div class="content">';

    /* docs + sections */
    var i = 0;
    (d.docs || []).forEach(function (doc, di) {
      var secs = d.sections.filter(function (x) { return x.doc === doc.key; });
      if (!secs.length && !doc.lead) return;
      h += '<div class="docgroup" id="doc-' + doc.key + '">';
      h += '<div class="dochead"><span class="idx">' + (di + 1) + '</span><div><div class="ti">' + esc(doc.title) + '</div>' +
        (doc.note ? '<div class="no">' + esc(doc.note) + '</div>' : '') + '</div></div>';
      if (secs.length > 1) {
        h += '<div class="secchips">' + secs.map(function (sec) {
          return '<a href="#' + sec.id + '" data-jump="' + sec.id + '">' + esc(sec.title) + '</a>';
        }).join('') + '</div>';
      }
      if (doc.lead) h += '<div class="body lead">' + doc.lead + '</div>';
      var lastPart = '';
      secs.forEach(function (sec) {
        if (sec.part && sec.part !== lastPart) { h += '<div class="parthead">' + esc(sec.part) + '</div>'; lastPart = sec.part; }
        i++;
        h += '<details class="sec" id="' + sec.id + '" data-id="' + sec.id + '"><summary>' + esc(sec.title) + '</summary>' +
          '<div class="body">' + sec.html + '</div></details>';
      });
      h += '</div>';
    });

    h += '</div></div>';   /* /content /layout */
    h += '<div class="foot">코·안면비대칭·피부 공부 노트 · 논문·공개 자료와 진료 기록을 정리한 개인 학습용 문서입니다.<br />' +
      '치료 결정이나 환자 설명의 근거로 쓸 때는 원문 출처와 <span class="badge ev-unknown">[미확인]</span> 표시를 함께 확인하세요.</div>';

    viewEl.innerHTML = h;
    /* 표 폭: 열 수에 맞춰 최소 폭을 잡아 좁은 화면에서도 읽히게 */
    Array.prototype.forEach.call(viewEl.querySelectorAll('table.md-table'), function (tb) {
      var cols = tb.querySelectorAll('thead th').length || (tb.querySelector('tr') ? tb.querySelector('tr').children.length : 0);
      if (cols) { tb.style.minWidth = Math.max(260, cols * 92) + 'px'; }
    });
    bindView(d);
    if (state.q) applySearch();
  }

  function bindView(d) {
    var openAll = document.getElementById('allOpen');
    var closeAll = document.getElementById('allClose');
    if (openAll) openAll.addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('details.sec'), function (x) { x.open = true; });
    });
    if (closeAll) closeAll.addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('details.sec'), function (x) { x.open = false; window.scrollTo({ top: 0, behavior: 'smooth' }); });
    });
    Array.prototype.forEach.call(document.querySelectorAll('.kw'), function (b) {
      b.addEventListener('click', function () {
        var q = document.getElementById('q');
        q.value = b.dataset.kw; state.q = b.dataset.kw.toLowerCase().trim();
        state.scope = 'tab'; setScope('tab');
        applySearch();
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('#toc a'), function (a) {
      a.addEventListener('click', function (e) {
        e.preventDefault();
        var sec = document.getElementById(a.dataset.jump);
        if (!sec) return;
        if (sec.tagName === 'DETAILS') sec.open = true;
        sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        history.replaceState(null, '', '#' + sec.id);
      });
    });
  }

  /* ---------- search ---------- */
  function setScope(which) {
    state.scope = which;
    document.getElementById('scopeTab').classList.toggle('on', which === 'tab');
    document.getElementById('scopeAll').classList.toggle('on', which === 'all');
  }
  document.getElementById('scopeTab').addEventListener('click', function () { setScope('tab'); if (state.q) applySearch(); });
  document.getElementById('scopeAll').addEventListener('click', function () { setScope('all'); if (state.q) applySearch(); });

  function resultsOn() { return state.scope === 'all' && state.q; }

  var qEl = document.getElementById('q');
  qEl.addEventListener('input', debounce(function () {
    state.q = qEl.value.trim().toLowerCase();
    applySearch();
  }, 110));
  qEl.addEventListener('search', function () { state.q = ''; applySearch(); });

  function unhighlight(root) {
    Array.prototype.forEach.call(root.querySelectorAll('mark'), function (m) {
      var t = m.parentNode; t.replaceChild(document.createTextNode(m.textContent), m); t.normalize();
    });
  }
  function highlight(root, q) {
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null, false);
    var nodes = [], n;
    while ((n = walker.nextNode())) {
      if (n.nodeValue && n.nodeValue.toLowerCase().indexOf(q) >= 0 && n.parentNode.nodeName !== 'MARK' &&
          n.parentNode.nodeName !== 'SUMMARY' && !n.parentNode.closest('script,style')) nodes.push(n);
    }
    nodes.forEach(function (node) {
      var txt = node.nodeValue, low = txt.toLowerCase(), frag = document.createDocumentFragment(), pos = 0, at;
      while ((at = low.indexOf(q, pos)) >= 0) {
        if (at > pos) frag.appendChild(document.createTextNode(txt.slice(pos, at)));
        var mk = document.createElement('mark'); mk.textContent = txt.substr(at, q.length);
        frag.appendChild(mk); pos = at + q.length;
      }
      if (pos < txt.length) frag.appendChild(document.createTextNode(txt.slice(pos)));
      node.parentNode.replaceChild(frag, node);
    });
    return nodes.length;
  }

  function snippet(text, q) {
    var low0 = text.toLowerCase();
    var i = low0.indexOf(q);
    if (i < 0) return esc(text.slice(0, 90));
    var a = Math.max(0, i - 45), b = Math.min(text.length, i + q.length + 60);
    var s = text.slice(a, b).replace(/[<>&]/g, ' ');
    var low = s.toLowerCase(), at = low.indexOf(q);
    if (at < 0) return s;
    return (a > 0 ? '…' : '') + esc(s.slice(0, at)) + '<mark>' + esc(s.substr(at, q.length)) + '</mark>' + esc(s.slice(at + q.length)) + (b < text.length ? '…' : '');
  }

  var lastQ = '';
  function applySearch() {
    var q = state.q;
    if (!lastQ && q) window.scrollTo({ top: 0, behavior: 'auto' });
    lastQ = q;
    renderTabs();
    if (!q) {
      resultsEl.classList.remove('on'); resultsEl.innerHTML = '';
      viewEl.style.display = '';
      document.body.classList.remove('searching');
      var meta0 = document.getElementById('searchMeta'); if (meta0) meta0.remove();
      Array.prototype.forEach.call(document.querySelectorAll('details.sec'), function (s) {
        s.classList.remove('hidden'); unhighlight(s);
      });
      return;
    }
    if (state.scope === 'all') {
      viewEl.style.display = 'none';
      resultsEl.classList.add('on');
      var hits = idx.filter(function (r) { return r.text.indexOf(q) >= 0; });
      var h = '<div class="reshead">전체에서 <b>' + hits.length + '</b>개 섹션이 “' + esc(q) + '”와 맞았습니다</div>';
      if (!hits.length) h += '<div class="empty">맞는 내용이 없어요. 다른 단어로 해보세요.<br />예: 합병증, 익상근, 말라세지아, 아젤라산</div>';
      hits.forEach(function (r) {
        var sn = snippet(r.raw || r.text, q);
        h += '<button class="res" data-cat="' + r.cat + '" data-id="' + r.id + '">' +
          '<div class="cat">' + LABEL[r.cat].icon + ' ' + LABEL[r.cat].name + ' · ' + esc(r.doc) + '</div>' +
          '<div class="ti">' + esc(r.title) + '</div>' +
          '<div class="sn">' + sn + '</div></button>';
      });
      resultsEl.innerHTML = h;
      Array.prototype.forEach.call(resultsEl.querySelectorAll('.res'), function (b) {
        b.addEventListener('click', function () {
          switchCat(b.dataset.cat, true);
          var sec = document.getElementById(b.dataset.id);
          if (sec) { sec.open = true; sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
        });
      });
      return;
    }
    /* scope: current tab */
    resultsEl.classList.remove('on'); resultsEl.innerHTML = '';
    viewEl.style.display = '';
    document.body.classList.add('searching');
    var shown = 0;
    Array.prototype.forEach.call(document.querySelectorAll('details.sec'), function (s) {
      unhighlight(s);
      var rec = idx.find(function (r) { return r.id === s.dataset.id; });
      var hit = rec && rec.text.indexOf(q) >= 0;
      s.classList.toggle('hidden', !hit);
      if (hit) { s.open = true; highlight(s, q); shown++; }
    });
    var meta = document.getElementById('searchMeta');
    if (!meta) {
      meta = document.createElement('div'); meta.id = 'searchMeta'; meta.className = 'reshead';
      viewEl.insertBefore(meta, viewEl.firstChild);
    }
    meta.innerHTML = shown
      ? '<b>' + LABEL[state.cat].name + '</b> 안에서 <b>' + shown + '</b>개 섹션이 “' + esc(q) + '”와 맞았습니다 · <span class="jumpall">전체에서 보기</span>'
      : '';
    meta.onclick = function (e) { if (e.target.classList.contains('jumpall')) { setScope('all'); applySearch(); } };
    var tip = document.getElementById('searchTip');
    if (!shown) {
      if (!tip) {
        tip = document.createElement('div'); tip.id = 'searchTip'; tip.className = 'empty';
        viewEl.insertBefore(tip, viewEl.firstChild);
      }
      tip.innerHTML = '이 탭에서 “' + esc(q) + '”와 맞는 섹션이 없어요. <span style="color:var(--accent-ink)">전체</span>로 찾아보세요.';
    } else if (tip) tip.remove();
  }

  /* ---------- tab switching ---------- */
  function switchCat(cid, keepResults) {
    state.cat = cid;
    history.replaceState(null, '', '#' + cid);
    if (!keepResults) { state.scope = 'tab'; setScope('tab'); }
    renderCat();
    renderTabs();
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (state.q) applySearch();
  }

  /* ---------- lightbox ---------- */
  var lb = document.getElementById('lb'), lbImg = lb.querySelector('img'), lbCap = lb.querySelector('.cap');
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t.tagName === 'IMG' && t.closest('figure.doc-fig')) {
      lbImg.src = t.src; lbCap.textContent = (t.closest('figure').querySelector('figcaption') || {}).textContent || '';
      lb.classList.add('on'); document.body.style.overflow = 'hidden';
    }
  });
  function closeLb() { lb.classList.remove('on'); document.body.style.overflow = ''; }
  lb.addEventListener('click', closeLb);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { closeLb(); }
    if (e.key === '/' && document.activeElement !== qEl) { e.preventDefault(); qEl.focus(); }
  });

  /* ---------- floating ---------- */
  document.getElementById('topBtn').addEventListener('click', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });
  document.getElementById('expandBtn').addEventListener('click', function () {
    var secs = document.querySelectorAll('details.sec'), allOpen = Array.prototype.every.call(secs, function (s) { return s.open; });
    Array.prototype.forEach.call(secs, function (s) { s.open = !allOpen; });
  });

  /* ---------- boot ---------- */
  var hash = (location.hash || '').replace('#', '');
  if (ORDER.indexOf(hash) >= 0) state.cat = hash;
  else if (hash && !/^[a-z]+-\d+$/.test(hash)) state.cat = 'nose';
  renderCat(); renderTabs();
  if (hash && /^[a-z]+-\d+$/.test(hash)) {
    var target = document.getElementById(hash);
    if (target) { target.open = true; setTimeout(function () { target.scrollIntoView(); }, 120); }
  }
})();
