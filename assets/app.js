/* ==========================================================
   学习平台 · 应用逻辑（v3 清单模式）
   ----------------------------------------------------------
   核心变化：不再以时长衡量，改为「完成项」——
   在清单上打勾 = 一次学习记录；所有统计都按项数计算。
   数据仍存于浏览器 localStorage。
   ========================================================== */
(function () {
  'use strict';

  /* ============================ 工具 ============================ */
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.prototype.slice.call((root || document).querySelectorAll(sel));

  const pad = (n) => String(n).padStart(2, '0');
  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ESC_MAP[c]);

  const WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  const dk = (d) => {
    const x = d || new Date();
    return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
  };
  const parseDk = (k) => {
    const p = String(k).split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  };
  const addDays = (d, n) => {
    const x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
  };
  const startOfWeek = (d) => {
    const x = new Date(d || new Date());
    const wd = (x.getDay() + 6) % 7;
    x.setDate(x.getDate() - wd);
    x.setHours(0, 0, 0, 0);
    return x;
  };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const fmtCount = (n) => (n || 0) + ' 项';

  function dateLabel(d) {
    const x = d || new Date();
    return x.getFullYear() + '年' + (x.getMonth() + 1) + '月' + x.getDate() + '日 · ' + WEEK_CN[x.getDay()];
  }
  function shortDate(k) {
    const d = parseDk(k);
    return d.getMonth() + 1 + '月' + d.getDate() + '日';
  }
  function greet() {
    const h = new Date().getHours();
    if (h < 6) return '夜深了';
    if (h < 9) return '早上好';
    if (h < 12) return '上午好';
    if (h < 14) return '中午好';
    if (h < 18) return '下午好';
    return '晚上好';
  }
  function timeAgo(ts) {
    const diff = Date.now() - ts;
    if (diff < 3600000) return '刚刚';
    const day = Math.floor(diff / 86400000);
    if (day < 1) return '今天';
    if (day === 1) return '昨天';
    if (day < 30) return day + ' 天前';
    return Math.floor(day / 30) + ' 个月前';
  }

  /* ============================ 状态 ============================ */
  const STORE_KEY = 'studyhub.state.v2';
  const VERSION = 3;

  function seedState() {
    const subjects = STUDY_SEED.subjects.map((s) => ({
      id: s.id,
      name: s.name,
      icon: s.icon || '📘',
      color: s.color || '#8b5cf6',
      desc: s.desc || '',
      modules: s.modules.map((m) => ({
        id: m.id,
        name: m.name,
        topics: m.topics.map((t) => ({ id: t.id, name: t.name, done: false })),
      })),
    }));
    return {
      version: VERSION,
      profile: { name: '同学', dailyGoalItems: 3 },
      subjects: subjects,
      checks: [],
      sessions: [],
      createdAt: Date.now(),
    };
  }

  function findIn(subjects, id) {
    for (let i = 0; i < subjects.length; i++) {
      const s = subjects[i];
      for (let j = 0; j < s.modules.length; j++) {
        const m = s.modules[j];
        for (let k = 0; k < m.topics.length; k++) {
          if (m.topics[k].id === id) return { subject: s, module: m, topic: m.topics[k] };
        }
      }
    }
    return null;
  }

  /* v2（时长制）→ v3（清单制）：把旧的 session 转成 check 条目，原 sessions 保留不删 */
  function migrate(s) {
    const old = Array.isArray(s.sessions) ? s.sessions : [];
    old.forEach((sess) => {
      if (!sess || !sess.date) return;
      const ts = sess.createdAt || parseDk(sess.date).getTime() + 12 * 3600e3;
      const ids = Array.isArray(sess.topicIds) ? sess.topicIds.filter(Boolean) : [];
      if (ids.length) {
        ids.forEach((id) => {
          const f = findIn(s.subjects, id);
          if (!f) return;
          s.checks.push({
            id: uid(),
            date: sess.date,
            subjectId: f.subject.id,
            topicId: id,
            note: sess.note || '',
            ts: ts,
          });
        });
      } else if (sess.subjectId) {
        s.checks.push({
          id: uid(),
          date: sess.date,
          subjectId: sess.subjectId,
          topicId: null,
          note: sess.note || '',
          ts: ts,
        });
      }
    });
  }

  function normalize(s) {
    if (!s || !Array.isArray(s.subjects) || !s.subjects.length) return null;
    s.subjects.forEach((sub) => {
      sub.modules = Array.isArray(sub.modules) ? sub.modules : [];
      sub.modules.forEach((m) => {
        m.topics = Array.isArray(m.topics) ? m.topics : [];
      });
    });
    s.sessions = Array.isArray(s.sessions) ? s.sessions : [];
    s.checks = Array.isArray(s.checks) ? s.checks.filter((c) => c && c.date) : [];
    s.profile = Object.assign({ name: '同学' }, s.profile || {});
    if (s.version !== VERSION) migrate(s);
    s.profile.dailyGoalItems = clamp(Math.round(+s.profile.dailyGoalItems || 3), 1, 50);
    delete s.profile.dailyGoal;
    s.version = VERSION;
    return s;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return seedState();
      const s = normalize(JSON.parse(raw));
      return s || seedState();
    } catch (e) {
      return seedState();
    }
  }

  let state = loadState();
  let DEMO = false;

  function save() {
    if (DEMO) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch (e) {
      toast('保存失败：浏览器存储不可用');
    }
  }

  /* 演示数据：?demo=1，不写入本地存储 */
  function demoState() {
    const s = seedState();
    let seedN = 20261204;
    const rnd = function () {
      seedN = (seedN * 1103515245 + 12345) % 2147483648;
      return seedN / 2147483648;
    };

    s.subjects.forEach(function (sub, si) {
      const ts = allTopics(sub);
      const ratio = [0.58, 0.45, 0.32][si] || 0.4;
      ts.forEach(function (t, i) {
        t.done = i < Math.floor(ts.length * ratio);
      });
    });

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const notes = ['把推导重新写了一遍', '这部分和之前学的连上了', '有点卡，回头再看一遍', '做了 5 道例题', '看视频 + 读教材', ''];

    for (let d = 44; d >= 0; d--) {
      const date = addDays(today, -d);
      if (date.getDay() === 0 && d > 2) continue;
      if (rnd() < 0.15) continue;
      const n = 1 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) {
        const sub = s.subjects[Math.floor(rnd() * s.subjects.length)];
        const pool = allTopics(sub).filter(function (t) {
          return t.done;
        });
        const t = pool.length ? pool[Math.floor(rnd() * pool.length)] : null;
        s.checks.push({
          id: uid() + '-' + d + '-' + i,
          date: dk(date),
          subjectId: sub.id,
          topicId: t ? t.id : null,
          note: rnd() < 0.35 ? notes[Math.floor(rnd() * notes.length)] : '',
          ts: date.getTime() + 9 * 3600e3 + i * 3600e3,
        });
      }
    }
    return s;
  }

  /* ============================ 选择器 ============================ */
  const subjectById = (id) => state.subjects.filter((s) => s.id === id)[0];
  const allTopics = (s) => s.modules.reduce((a, m) => a.concat(m.topics), []);
  const subjStat = (s) => {
    const t = allTopics(s);
    const done = t.filter((x) => x.done).length;
    return { done: done, total: t.length, pct: t.length ? (done / t.length) * 100 : 0 };
  };

  const dayChecks = (k) => state.checks.filter((c) => c.date === k);
  const checkCount = (k) => dayChecks(k).length;
  const totalChecks = () => state.checks.length;
  const subjectChecks = (id) => state.checks.filter((c) => c.subjectId === id).length;

  function daySubjectChecks(k) {
    const map = {};
    dayChecks(k).forEach((c) => {
      map[c.subjectId] = (map[c.subjectId] || 0) + 1;
    });
    return map;
  }

  function streak() {
    let n = 0;
    let d = new Date();
    if (checkCount(dk(d)) === 0) d = addDays(d, -1);
    while (checkCount(dk(d)) > 0) {
      n += 1;
      d = addDays(d, -1);
    }
    return n;
  }

  function topicName(id) {
    const f = findIn(state.subjects, id);
    return f ? f.topic.name : '';
  }
  function findTopic(id) {
    return findIn(state.subjects, id);
  }
  const nextTopic = (s) => allTopics(s).filter((t) => !t.done)[0] || null;
  const currentModule = (s) => s.modules.filter((m) => m.topics.some((t) => !t.done))[0] || null;

  /* ============================ 图形 ============================ */
  function ring(pct, size, color, stroke) {
    stroke = stroke || 7;
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const off = c * (1 - clamp(pct, 0, 100) / 100);
    return (
      '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" class="ring">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="rgba(255,255,255,.09)" stroke-width="' + stroke + '"/>' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="' + stroke + '" stroke-linecap="round" stroke-dasharray="' + c + '" stroke-dashoffset="' + off + '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/>' +
      '</svg>'
    );
  }

  function heatColor(n, goal) {
    if (!n) return 'rgba(255,255,255,.055)';
    if (n >= goal) return '#a78bfa';
    if (n >= Math.max(1, Math.ceil(goal / 2))) return 'rgba(124,92,255,.55)';
    return 'rgba(124,92,255,.30)';
  }

  function heatmapSVG() {
    const weeks = 52;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const start = addDays(startOfWeek(today), -7 * (weeks - 1));
    const cell = 15;
    const gap = 3;
    const left = 24;
    const top = 16;
    const W = left + weeks * (cell + gap) + 2;
    const H = top + 7 * (cell + gap) + 2;
    const goal = state.profile.dailyGoalItems || 3;

    let rects = '';
    let labels = '';
    let lastMonth = -1;

    for (let w = 0; w < weeks; w++) {
      for (let d = 0; d < 7; d++) {
        const date = addDays(start, w * 7 + d);
        if (date > today) continue;
        const n = checkCount(dk(date));
        const x = left + w * (cell + gap);
        const y = top + d * (cell + gap);
        if (d === 0 && (w === 0 || (date.getMonth() !== lastMonth && date.getDate() <= 7))) {
          lastMonth = date.getMonth();
          labels += '<text x="' + x + '" y="' + (top - 5) + '" fill="#5d6779" font-size="9">' + (date.getMonth() + 1) + '月</text>';
        }
        rects +=
          '<rect x="' + x + '" y="' + y + '" width="' + cell + '" height="' + cell + '" rx="3" fill="' + heatColor(n, goal) + '">' +
          '<title>' + dk(date) + ' · ' + (n ? n + ' 项' : '没有记录') + '</title></rect>';
      }
    }

    const wdNames = ['一', '', '三', '', '五', '', '日'];
    let wd = '';
    for (let d = 0; d < 7; d++) {
      if (wdNames[d]) {
        wd += '<text x="0" y="' + (top + d * (cell + gap) + cell - 3) + '" fill="#5d6779" font-size="9">' + wdNames[d] + '</text>';
      }
    }

    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" style="max-width:100%;height:auto">' + labels + wd + rects + '</svg>';
  }

  function lineChartSVG(days) {
    days = days || 30;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const arr = [];
    for (let i = days - 1; i >= 0; i--) arr.push(addDays(today, -i));
    const vals = arr.map((d) => checkCount(dk(d)));
    const goal = state.profile.dailyGoalItems || 3;
    const max = Math.max(goal + 1, Math.max.apply(null, vals), 3);
    const W = 720;
    const H = 220;
    const L = 34;
    const R = 12;
    const T = 14;
    const B = 24;
    const iw = W - L - R;
    const ih = H - T - B;
    const X = (i) => L + (days === 1 ? 0 : (iw * i) / (days - 1));
    const Y = (v) => T + ih * (1 - v / max);

    let grid = '';
    for (let i = 0; i <= 3; i++) {
      const v = (max * i) / 3;
      const y = Y(v);
      grid +=
        '<line x1="' + L + '" y1="' + y + '" x2="' + (W - R) + '" y2="' + y + '" stroke="rgba(255,255,255,.06)"/>' +
        '<text x="' + (L - 6) + '" y="' + (y + 3) + '" text-anchor="end" fill="#5d6779" font-size="9">' + Math.round(v) + '</text>';
    }

    const gy = Y(goal);
    const goalLine = '<line x1="' + L + '" y1="' + gy + '" x2="' + (W - R) + '" y2="' + gy + '" stroke="rgba(52,211,153,.55)" stroke-dasharray="4 4"/>';

    const pts = vals.map((v, i) => [X(i), Y(v)]);
    const poly = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
    let area = 'M ' + L + ',' + (T + ih);
    pts.forEach((p) => (area += ' L ' + p[0].toFixed(1) + ',' + p[1].toFixed(1)));
    area += ' L ' + (W - R) + ',' + (T + ih) + ' Z';

    const dots = pts
      .map((p, i) =>
        vals[i] > 0
          ? '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="2.6" fill="#8b5cf6"><title>' + dk(arr[i]) + ' · ' + vals[i] + ' 项</title></circle>'
          : ''
      )
      .join('');

    const xlabels = arr
      .map((d, i) =>
        i % 5 === 0 || i === days - 1
          ? '<text x="' + X(i) + '" y="' + (H - 6) + '" text-anchor="middle" fill="#5d6779" font-size="9">' + (d.getMonth() + 1) + '/' + d.getDate() + '</text>'
          : ''
      )
      .join('');

    return (
      '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto" preserveAspectRatio="xMidYMid meet">' +
      '<defs><linearGradient id="areaG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8b5cf6" stop-opacity=".34"/><stop offset="1" stop-color="#8b5cf6" stop-opacity="0"/></linearGradient></defs>' +
      grid + goalLine +
      '<path d="' + area + '" fill="url(#areaG)"/>' +
      '<path d="' + poly + '" fill="none" stroke="#a78bfa" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' +
      dots + xlabels +
      '</svg>'
    );
  }

  function donutHTML() {
    const data = state.subjects
      .map((s) => ({ s: s, n: subjectChecks(s.id) }))
      .filter((x) => x.n > 0);
    const total = data.reduce((a, b) => a + b.n, 0);
    if (!total) return '<div class="empty">还没有打卡记录，去清单勾掉第一项吧</div>';

    const size = 176;
    const R = 72;
    const C = 2 * Math.PI * R;
    let acc = 0;
    const segs = data
      .map((x) => {
        const frac = x.n / total;
        const dash = (frac * C).toFixed(2) + ' ' + (C - frac * C).toFixed(2);
        const off = (-acc * C).toFixed(2);
        acc += frac;
        return (
          '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + R + '" fill="none" stroke="' + x.s.color +
          '" stroke-width="19" stroke-dasharray="' + dash + '" stroke-dashoffset="' + off + '">' +
          '<title>' + esc(x.s.name) + ' · ' + fmtCount(x.n) + '</title></circle>'
        );
      })
      .join('');

    const legend = data
      .slice()
      .sort((a, b) => b.n - a.n)
      .map(
        (x) =>
          '<div class="legend-item"><i style="background:' + x.s.color + '"></i><span>' + esc(x.s.name) +
          '</span><span class="pct">' + Math.round((x.n / total) * 100) + '%</span></div>'
      )
      .join('');

    return (
      '<div class="donut-wrap"><div class="donut-center">' +
      '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + R + '" fill="none" stroke="rgba(255,255,255,.05)" stroke-width="19"/>' +
      '<g transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')">' + segs + '</g></svg>' +
      '<div class="big"><b>' + total + '</b><small>累计完成项</small></div></div>' +
      '<div class="legend-list">' + legend + '</div></div>'
    );
  }

  /* ============================ 组件 ============================ */
  function chkRow(s, t) {
    return (
      '<label class="chk' + (t.done ? ' done' : '') + '" style="--c:' + s.color + '">' +
      '<input type="checkbox" data-action="toggle-topic" data-id="' + t.id + '"' + (t.done ? ' checked' : '') + '>' +
      '<span>' + esc(t.name) + '</span></label>'
    );
  }

  function subjRow(s) {
    const st = subjStat(s);
    const todayN = daySubjectChecks(dk())[s.id] || 0;
    const nt = nextTopic(s);
    return (
      '<div class="subj-row">' +
      '<div class="subj-ico" style="--c:' + s.color + '">' + esc(s.icon) + '</div>' +
      '<div class="subj-main">' +
      '<div class="subj-name">' + esc(s.name) + '<span class="muted">' + st.done + '/' + st.total + ' 项</span></div>' +
      '<div class="track"><i style="width:' + st.pct.toFixed(1) + '%;background:' + s.color + '"></i></div>' +
      '<div class="subj-next">' + (nt ? '下一步：' + esc(nt.name) : '全部完成 🎉') + '</div>' +
      '</div>' +
      '<div class="subj-side"><small>今日</small><b>' + todayN + '<span>项</span></b></div>' +
      '<button class="btn btn-sm" data-action="go-checklist" data-id="' + s.id + '">去打卡</button>' +
      '</div>'
    );
  }

  function recItem(c) {
    const sub = subjectById(c.subjectId);
    const color = sub ? sub.color : '#5d6779';
    const name = sub ? sub.name : '已删除学科';
    const tn = c.topicId ? topicName(c.topicId) : '';
    const t = c.ts ? new Date(c.ts) : null;
    const timeStr = t && c.date === dk() ? pad(t.getHours()) + ':' + pad(t.getMinutes()) : '';
    return (
      '<div class="rec">' +
      '<div class="rec-dot" style="background:' + color + '"></div>' +
      '<div>' +
      '<div class="rec-top"><b>' + esc(name) + '</b>' +
      (tn ? '<span class="tag">' + esc(tn) + '</span>' : '<span class="tag">其他学习</span>') +
      (timeStr ? '<time>' + timeStr + '</time>' : '') + '</div>' +
      (c.note ? '<p class="rec-note">' + esc(c.note) + '</p>' : '') +
      '</div>' +
      '<button class="icon-btn" data-action="del-check" data-id="' + c.id + '" title="删除这条记录">✕</button>' +
      '</div>'
    );
  }

  function chipsHtml(subjectId, selected) {
    const s = subjectById(subjectId);
    if (!s) return '<span class="dim">请先添加一个学科</span>';
    const sel = {};
    (selected || []).forEach((id) => (sel[id] = true));
    const topics = allTopics(s);
    if (!topics.length) return '<span class="dim">这个学科还没有主题，去「内容库」添加</span>';
    return topics
      .map(
        (t) =>
          '<label class="chip' + (sel[t.id] ? ' on' : '') + '" style="--c:' + s.color + '">' +
          '<input type="checkbox" value="' + t.id + '"' + (sel[t.id] ? ' checked' : '') + '>' +
          (t.done ? '✓ ' : '') + esc(t.name) + '</label>'
      )
      .join('');
  }

  /* ============================ 视图：总览 ============================ */
  function viewDashboard() {
    const goal = state.profile.dailyGoalItems || 3;
    const today = checkCount(dk());
    const pct = goal ? clamp((today / goal) * 100, 0, 100) : 0;
    const weekStart = startOfWeek();
    let weekN = 0;
    for (let i = 0; i < 7; i++) weekN += checkCount(dk(addDays(weekStart, i)));
    const topicsDone = state.subjects.reduce((a, s) => a + subjStat(s).done, 0);
    const topicsTotal = state.subjects.reduce((a, s) => a + subjStat(s).total, 0);
    const activeDays = Object.keys(
      state.checks.reduce((a, c) => {
        a[c.date] = 1;
        return a;
      }, {})
    ).length;
    const st = streak();
    const remain = Math.max(0, goal - today);

    const heroLine =
      today >= goal
        ? '今日目标已完成，保持这个节奏 👏'
        : today > 0
          ? '再完成 ' + remain + ' 项就到今天的目标了'
          : '勾掉第一项，今天就算开始了';

    const todayList = dayChecks(dk()).map(recItem).join('');

    const planRows = state.subjects
      .map((s) => {
        const t = nextTopic(s);
        if (!t) return '';
        return chkRow(s, t);
      })
      .filter(Boolean)
      .join('');

    return (
      '<section class="hero">' +
      '<div>' +
      '<p class="eyebrow">' + greet() + '，' + esc(state.profile.name) + ' · ' + dateLabel() + '</p>' +
      '<h1>' + (today ? '今天已完成 <em>' + today + '</em> 项' : '今天，还没开始') + '</h1>' +
      '<p class="lede">' + heroLine + '　·　每日目标 ' + goal + ' 项</p>' +
      '<div class="hero-actions">' +
      '<button class="btn btn-primary" data-action="go-checklist">去清单打卡</button>' +
      '<button class="btn" data-action="open-record">补记一项</button>' +
      '</div></div>' +
      '<div class="hero-ring">' + ring(pct, 128, '#a78bfa', 10) +
      '<div class="center"><b>' + Math.round(pct) + '%</b><small>今日目标</small></div></div>' +
      '</section>' +

      '<div class="stat-grid">' +
      '<div class="stat"><div class="k">🔥 连续打卡</div><div class="v">' + st + '<small>天</small></div><div class="d">' + (st ? '别断了这条链' : '今天开始') + '</div></div>' +
      '<div class="stat"><div class="k">📅 本周完成</div><div class="v">' + weekN + '<small>项</small></div><div class="d">周一到今天</div></div>' +
      '<div class="stat"><div class="k">✅ 累计完成</div><div class="v">' + totalChecks() + '<small>项</small></div><div class="d">' + activeDays + ' 天有记录</div></div>' +
      '<div class="stat"><div class="k">📚 已掌握主题</div><div class="v">' + topicsDone + '<small>/ ' + topicsTotal + '</small></div><div class="d">进度 ' + (topicsTotal ? Math.round((topicsDone / topicsTotal) * 100) : 0) + '%</div></div>' +
      '</div>' +

      '<div class="grid-2">' +
      '<div class="card"><div class="card-head"><h3>今日学科进度</h3><span class="sub">' + state.subjects.length + ' 个学科</span></div>' +
      '<div class="subj-list">' + state.subjects.map(subjRow).join('') + '</div></div>' +
      '<div class="card"><div class="card-head"><h3>最近 7 天</h3><span class="sub">单位：项</span></div>' + weekBars() + '</div>' +
      '</div>' +

      '<div class="card"><div class="card-head"><h3>下一步</h3><span class="sub">每科的下一项，勾掉即完成</span></div>' +
      '<div class="chk-list">' + (planRows || '<div class="empty">全部主题都完成了 🎉</div>') + '</div></div>' +

      '<div class="card"><div class="card-head"><h3>今日记录</h3><span class="sub">' + (today ? '共 ' + today + ' 项' : '还没有记录') + '</span></div>' +
      (todayList || '<div class="empty">今天还没有打卡，去清单勾掉第一项吧</div>') +
      '</div>'
    );
  }

  function weekBars() {
    const start = startOfWeek();
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(start, i);
      days.push({ d: d, key: dk(d), n: checkCount(dk(d)), map: daySubjectChecks(dk(d)) });
    }
    const goal = state.profile.dailyGoalItems || 3;
    const max = Math.max(goal, Math.max.apply(null, days.map((x) => x.n)), 3);

    const cols = days
      .map((x) => {
        const h = (x.n / max) * 100;
        const segs = state.subjects
          .map((s) => {
            const n = x.map[s.id] || 0;
            if (!n) return '';
            return '<i class="seg" style="background:' + s.color + ';flex-grow:' + n + '" title="' + esc(s.name) + ' ' + n + ' 项"></i>';
          })
          .join('');
        return (
          '<div class="bar-col' + (x.key === dk() ? ' today' : '') + '">' +
          '<div class="bar-val">' + (x.n || '') + '</div>' +
          '<div class="bar-track"><div class="bar" style="height:' + h.toFixed(1) + '%">' + segs + '</div></div>' +
          '<div class="bar-label">' + (x.key === dk() ? '今天' : WEEK_CN[x.d.getDay()]) + '</div>' +
          '</div>'
        );
      })
      .join('');

    const legend = state.subjects
      .map((s) => '<span><i style="background:' + s.color + '"></i>' + esc(s.name) + '</span>')
      .join('');

    const total = days.reduce((a, b) => a + b.n, 0);
    return (
      '<div class="bars">' + cols +
      (total ? '' : '<div class="bar-hint">还没有记录，勾掉第一项吧</div>') +
      '</div><div class="legend">' + legend + '</div>'
    );
  }

  /* ============================ 视图：清单 ============================ */
  function viewChecklist() {
    const goal = state.profile.dailyGoalItems || 3;
    const today = checkCount(dk());
    const pct = goal ? clamp((today / goal) * 100, 0, 100) : 0;

    const cards = state.subjects
      .map((s) => {
        const cur = currentModule(s);
        const st = subjStat(s);
        const todayN = daySubjectChecks(dk())[s.id] || 0;
        const head =
          '<header class="plan-head">' +
          '<div class="subj-ico" style="--c:' + s.color + '">' + esc(s.icon) + '</div>' +
          '<div class="plan-title"><h3>' + esc(s.name) + '</h3>' +
          '<p class="dim">' + (cur ? '当前模块：' + esc(cur.name) : '全部模块完成') + '</p></div>' +
          '<div class="plan-count"><b>' + todayN + '</b><small>今日项</small></div>' +
          '</header>';

        if (!cur) {
          return '<article class="card plan-card" style="--c:' + s.color + '">' + head +
            '<div class="empty">这个学科已经全部完成 🎉</div></article>';
        }

        const rows = cur.topics.map((t) => chkRow(s, t)).join('');
        const rest = s.modules.filter((m) => m !== cur && m.topics.some((t) => !t.done)).length;

        return (
          '<article class="card plan-card" style="--c:' + s.color + '">' + head +
          '<div class="chk-list">' + rows + '</div>' +
          '<footer class="plan-foot">' +
          '<span class="dim">' + st.done + '/' + st.total + ' 已完成' + (rest ? ' · 后面还有 ' + rest + ' 个模块' : '') + '</span>' +
          '<button class="btn btn-ghost btn-sm" data-action="go-content">查看全部主题</button>' +
          '</footer></article>'
        );
      })
      .join('');

    return (
      '<div class="hero plan-hero">' +
      '<div>' +
      '<p class="eyebrow">' + dateLabel() + '</p>' +
      '<h1>今天完成 <em>' + today + '</em> 项</h1>' +
      '<p class="lede">目标 ' + goal + ' 项 · 连续 ' + streak() + ' 天 · 勾掉一项就算一次学习</p>' +
      '<div class="hero-actions">' +
      '<button class="btn" data-action="open-record">补记一项</button>' +
      '</div></div>' +
      '<div class="hero-ring">' + ring(pct, 128, '#a78bfa', 10) +
      '<div class="center"><b>' + Math.round(pct) + '%</b><small>今日目标</small></div></div>' +
      '</div>' +

      '<div class="plan-grid">' + cards + '</div>'
    );
  }

  /* ============================ 视图：记录 ============================ */
  function viewRecords() {
    const sorted = state.checks
      .slice()
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.ts || 0) - (a.ts || 0)));

    const groups = [];
    const index = {};
    sorted.forEach((c) => {
      if (!index[c.date]) {
        index[c.date] = { date: c.date, items: [] };
        groups.push(index[c.date]);
      }
      index[c.date].items.push(c);
    });

    const body = groups.length
      ? groups
          .map((g) => {
            const d = parseDk(g.date);
            return (
              '<div class="day-group">' +
              '<div class="day-title"><b>' + (g.date === dk() ? '今天' : shortDate(g.date)) + '</b><span>' + WEEK_CN[d.getDay()] + '</span><span style="margin-left:auto">' + fmtCount(g.items.length) + '</span></div>' +
              g.items.map(recItem).join('') +
              '</div>'
            );
          })
          .join('')
      : '<div class="empty">还没有任何打卡记录</div>';

    return (
      '<div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap">' +
      '<div><h3>全部打卡</h3><p class="dim" style="font-size:12px">共 ' + state.checks.length + ' 项 · 每天按项数统计，不看时长</p></div>' +
      '<button class="btn btn-primary" data-action="open-record">＋ 补记一项</button>' +
      '</div>' +
      '<div class="card">' + body + '</div>'
    );
  }

  /* ============================ 视图：内容库 ============================ */
  const openModules = new Set();

  function moduleBlock(s, m) {
    const done = m.topics.filter((t) => t.done).length;
    const total = m.topics.length;
    const pct = total ? (done / total) * 100 : 0;
    const isOpen = openModules.has(m.id);
    return (
      '<div class="module' + (isOpen ? ' open' : '') + '">' +
      '<div class="mod-head">' +
      '<button class="mod-toggle" data-action="toggle-module" data-id="' + m.id + '">' +
      '<span class="chev">▶</span><span>' + esc(m.name) + '</span>' +
      '<span class="cnt">' + done + '/' + total + '</span>' +
      '<span class="track" style="width:46px;margin:0 0 0 4px"><i style="width:' + pct.toFixed(0) + '%;background:' + s.color + '"></i></span>' +
      '</button>' +
      '<button class="icon-btn" data-action="add-topic" data-sub="' + s.id + '" data-id="' + m.id + '" title="添加主题">＋</button>' +
      '<button class="icon-btn" data-action="del-module" data-sub="' + s.id + '" data-id="' + m.id + '" title="删除模块">🗑</button>' +
      '</div>' +
      '<div class="mod-body">' +
      (m.topics
        .map(
          (t) =>
            '<label class="topic' + (t.done ? ' done' : '') + '" style="--c:' + s.color + '">' +
            '<input type="checkbox" data-action="toggle-topic" data-id="' + t.id + '"' + (t.done ? ' checked' : '') + '>' +
            '<span>' + esc(t.name) + '</span></label>'
        )
        .join('') || '<div class="empty" style="padding:8px 0">暂无主题</div>') +
      '</div></div>'
    );
  }

  function subjectCard(s) {
    const st = subjStat(s);
    return (
      '<article class="card subject-card" style="--c:' + s.color + '">' +
      '<header class="sc-head">' +
      '<div class="sc-ico">' + esc(s.icon) + '</div>' +
      '<div class="sc-titles"><h3>' + esc(s.name) + '</h3><p>' + esc(s.desc || '　') + '</p></div>' +
      '<div>' + ring(st.pct, 46, s.color, 5) + '</div>' +
      '</header>' +
      '<div class="sc-meta"><span>' + st.done + '/' + st.total + ' 项</span><span>' + s.modules.length + ' 个模块</span><span>打卡 ' + subjectChecks(s.id) + ' 次</span></div>' +
      '<div class="modules">' + (s.modules.map((m) => moduleBlock(s, m)).join('') || '<div class="empty">还没有模块</div>') + '</div>' +
      '<footer class="sc-foot">' +
      '<button data-action="add-module" data-id="' + s.id + '">＋ 模块</button>' +
      '<button data-action="edit-subject" data-id="' + s.id + '">编辑</button>' +
      '<button class="danger" data-action="del-subject" data-id="' + s.id + '">删除</button>' +
      '</footer>' +
      '</article>'
    );
  }

  function viewContent() {
    const topicTotal = state.subjects.reduce((a, s) => a + subjStat(s).total, 0);
    const doneTotal = state.subjects.reduce((a, s) => a + subjStat(s).done, 0);
    return (
      '<div class="card" style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap">' +
      '<div><h3>' + state.subjects.length + ' 个学科 · ' + topicTotal + ' 个主题</h3>' +
      '<p class="dim" style="font-size:12px">已掌握 ' + doneTotal + ' 个 · 勾选会同时记录到今天，后续可随时增加学科</p></div>' +
      '<div style="display:flex;gap:8px"><button class="btn btn-ghost btn-sm" data-action="expand-all">全部展开</button>' +
      '<button class="btn btn-primary" data-action="add-subject">＋ 添加学科</button></div>' +
      '</div>' +
      '<div class="subject-grid">' + state.subjects.map(subjectCard).join('') + '</div>'
    );
  }

  /* ============================ 视图：统计 ============================ */
  function viewStats() {
    const total = totalChecks();
    const activeDays = Object.keys(
      state.checks.reduce((a, c) => {
        a[c.date] = 1;
        return a;
      }, {})
    ).length;
    const avg = activeDays ? total / activeDays : 0;
    const goal = state.profile.dailyGoalItems || 3;
    const hitDays = Object.keys(
      state.checks.reduce((a, c) => {
        a[c.date] = (a[c.date] || 0) + 1;
        return a;
      }, {})
    ).filter((k) => checkCount(k) >= goal).length;

    const rank = state.subjects
      .map((s) => ({ s: s, n: subjectChecks(s.id), st: subjStat(s) }))
      .sort((a, b) => b.n - a.n);

    return (
      '<div class="stat-grid">' +
      '<div class="stat"><div class="k">✅ 累计完成</div><div class="v">' + total + '<small>项</small></div><div class="d">共 ' + state.checks.length + ' 条打卡</div></div>' +
      '<div class="stat"><div class="k">📈 有记录的天数</div><div class="v">' + activeDays + '<small>天</small></div><div class="d">平均每天 ' + avg.toFixed(1) + ' 项</div></div>' +
      '<div class="stat"><div class="k">🎯 达标天数</div><div class="v">' + hitDays + '<small>天</small></div><div class="d">每日目标 ' + goal + ' 项</div></div>' +
      '<div class="stat"><div class="k">🔥 当前连续</div><div class="v">' + streak() + '<small>天</small></div><div class="d">保持住</div></div>' +
      '</div>' +

      '<div class="card"><div class="card-head"><h3>打卡热力图</h3><span class="sub">最近一年 · 颜色越亮当天完成得越多</span></div>' +
      '<div class="heatmap-wrap">' + heatmapSVG() + '</div>' +
      '<div class="heatmap-legend">少<i style="background:rgba(255,255,255,.055)"></i>' +
      '<i style="background:rgba(124,92,255,.30)"></i><i style="background:rgba(124,92,255,.55)"></i>' +
      '<i style="background:#a78bfa"></i>多</div></div>' +

      '<div class="card"><div class="card-head"><h3>最近 30 天趋势</h3><span class="sub">虚线为每日目标</span></div>' + lineChartSVG(30) + '</div>' +

      '<div class="grid-2">' +
      '<div class="card"><div class="card-head"><h3>完成项分布</h3><span class="sub">按学科</span></div>' + donutHTML() + '</div>' +
      '<div class="card"><div class="card-head"><h3>学科进度</h3><span class="sub">主题掌握度</span></div>' +
      rank
        .map(
          (x) =>
            '<div style="margin-bottom:14px">' +
            '<div style="display:flex;justify-content:space-between;font-size:12.5px;margin-bottom:5px">' +
            '<span>' + esc(x.s.icon + ' ' + x.s.name) + '</span>' +
            '<span class="dim" style="font-variant-numeric:tabular-nums">' + x.st.done + '/' + x.st.total + ' · ' + Math.round(x.st.pct) + '%</span></div>' +
            '<div class="track"><i style="width:' + x.st.pct.toFixed(1) + '%;background:' + x.s.color + '"></i></div>' +
            '<div class="dim" style="font-size:11px;margin-top:3px">已打卡 ' + x.n + ' 次</div>' +
            '</div>'
        )
        .join('') +
      '</div></div>' +

      '<div class="card"><div class="card-head"><h3>知识地图</h3><span class="sub">每个方块是一个模块，颜色越满说明掌握得越多</span></div>' +
      state.subjects.map(knowledgeMap).join('') + '</div>'
    );
  }

  function knowledgeMap(s) {
    const st = subjStat(s);
    const tiles = s.modules
      .map((m) => {
        const total = m.topics.length;
        const done = m.topics.filter((t) => t.done).length;
        const p = total ? (done / total) * 100 : 0;
        return (
          '<div class="km-tile" style="--c:' + s.color + ';--p:' + p.toFixed(0) + '%">' +
          '<span class="km-name">' + esc(m.name) + '</span>' +
          '<span class="km-num">' + done + '/' + total + ' 主题</span>' +
          '<div class="km-bar"><i style="width:' + p.toFixed(1) + '%"></i></div></div>'
        );
      })
      .join('');

    const dots = allTopics(s)
      .map((t) => '<i class="km-dot' + (t.done ? ' on' : '') + '" style="--c:' + s.color + '" title="' + esc(t.name) + '"></i>')
      .join('');

    return (
      '<div class="km-subject">' +
      '<div class="km-head"><span>' + esc(s.icon) + '</span><span>' + esc(s.name) + '</span>' +
      '<em>' + st.done + '/' + st.total + ' · ' + Math.round(st.pct) + '%</em></div>' +
      '<div class="km-tiles">' + tiles + '</div>' +
      '<div class="km-dots">' + dots + '</div>' +
      '</div>'
    );
  }

  /* ============================ 视图：设置 ============================ */
  function backupHint() {
    const t = state.profile.lastBackupAt;
    return t ? '上次备份：' + timeAgo(t) : '还没有备份过';
  }

  function viewSettings() {
    const isFile = location.protocol === 'file:';
    const phoneCard =
      '<div class="card" style="grid-column:1/-1"><div class="card-head"><h3>访问方式</h3>' +
      '<span class="sub">' + (isFile ? '本地文件模式' : '网页版') + '</span></div>' +
      '<p class="dim" style="font-size:12.5px;line-height:1.9">' +
      (isFile
        ? '当前是本地文件打开。线上版在 <code>https://marcyline.github.io/learning-hub/</code>，手机直接访问那个地址即可。'
        : '当前地址：<code>' + esc(location.origin) + '</code>。手机浏览器打开同一地址后，用菜单里的「添加到主屏幕」即可像 App 一样使用。') +
      '</p></div>';

    return (
      '<div class="settings-grid">' +
      '<div class="card"><div class="card-head"><h3>学习目标</h3></div>' +
      '<div class="setting-row"><div><div class="label">昵称</div><div class="hint">显示在首页问候语里</div></div>' +
      '<input type="text" id="set-name" value="' + esc(state.profile.name) + '" style="width:130px"></div>' +
      '<div class="setting-row"><div><div class="label">每日目标（项）</div><div class="hint">每天勾掉几项就算达标</div></div>' +
      '<input type="number" id="set-goal" min="1" max="50" step="1" value="' + state.profile.dailyGoalItems + '"></div>' +
      '<div class="setting-row"><div><div class="label">保存设置</div><div class="hint">修改后点这里生效</div></div>' +
      '<button class="btn btn-primary btn-sm" data-action="save-settings">保存</button></div>' +
      '</div>' +

      '<div class="card"><div class="card-head"><h3>数据备份</h3><span class="sub">' + backupHint() + '</span></div>' +
      '<p class="dim" style="font-size:12px;line-height:1.7">数据只存在<b>这个浏览器</b>的本地存储里。换设备、清缓存、换浏览器之前，先备份一份。</p>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px">' +
      '<button class="btn btn-primary" data-action="copy-backup">复制备份文本</button>' +
      '<button class="btn" data-action="export">下载备份文件</button>' +
      '</div>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px">' +
      '<button class="btn" data-action="paste-import">粘贴导入</button>' +
      '<button class="btn" data-action="import">从文件导入</button>' +
      '<button class="btn btn-ghost" data-action="reset" style="color:#fb7185">清空全部数据</button>' +
      '</div>' +
      '<p class="dim" style="font-size:11px;line-height:1.7;margin-top:12px">「复制备份文本」可以直接存进备忘录、微信收藏，或上传网盘；换设备后打开新地址，用「粘贴导入」贴回来即可。</p>' +
      '<input type="file" id="import-file" accept=".json,application/json" style="display:none">' +
      '<p class="dim" style="font-size:11px;margin-top:8px">当前：' + state.subjects.length + ' 个学科 / ' + state.checks.length + ' 条打卡 / 建站于 ' + shortDate(dk(new Date(state.createdAt || Date.now()))) + '</p>' +
      '</div>' +

      phoneCard +

      '<div class="card" style="grid-column:1/-1"><div class="card-head"><h3>使用说明</h3></div>' +
      '<p class="dim" style="font-size:12.5px;line-height:1.9">' +
      '1. 打开「清单」，每科显示当前模块的主题，**学完一项就勾掉一项**，一天勾几项就是今天的成绩。<br>' +
      '2. 勾选会自动记一条打卡；「记录」页能看到每天勾了什么，也能补记（忘了勾的时候）。<br>' +
      '3. 一个模块勾完，会自动进入下一个模块；想调整计划就去「内容库」加模块、加主题。<br>' +
      '4. 不用计时、不用开始/结束，学习过程本身不需要被秒表打断。' +
      '</p></div>' +
      '</div>'
    );
  }

  /* ============================ 路由 ============================ */
  const TITLES = {
    dashboard: '总览',
    checklist: '今日清单',
    records: '学习记录',
    content: '内容库',
    stats: '数据统计',
    settings: '设置',
  };
  const VIEWS = {
    dashboard: viewDashboard,
    checklist: viewChecklist,
    records: viewRecords,
    content: viewContent,
    stats: viewStats,
    settings: viewSettings,
  };

  let current = 'dashboard';

  function render() {
    $('#top-title').textContent = TITLES[current] || '总览';
    $('#top-date').textContent = dateLabel();
    $('#top-today').textContent = checkCount(dk());
    $('#side-streak').textContent = streak();
    $$('#nav button').forEach((b) => {
      b.classList.toggle('active', b.dataset.view === current);
      if (b.dataset.view === current) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    $('#view-root').innerHTML = VIEWS[current]();
    document.title = '我的学习平台 · Study Hub';
  }

  function setView(v) {
    if (!VIEWS[v]) return;
    current = v;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ============================ 弹窗 ============================ */
  function modal(opts) {
    const root = $('#modal-root');
    root.innerHTML =
      '<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">' +
      '<div class="modal-head"><h3>' + opts.title + '</h3>' +
      '<button class="icon-btn" data-action="close-modal" aria-label="关闭">✕</button></div>' +
      '<div class="modal-body">' + opts.body + '</div>' +
      (opts.actions ? '<div class="modal-foot">' + opts.actions + '</div>' : '') +
      '</div></div>';
    root.classList.add('open');
    const first = root.querySelector('input[type="text"], select, textarea');
    if (first && opts.focus !== false) setTimeout(() => first.focus(), 60);
  }

  function closeModal() {
    const root = $('#modal-root');
    root.classList.remove('open');
    root.innerHTML = '';
  }

  function toast(msg) {
    const box = $('#toast-root');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 320);
    }, 2200);
  }

  /* ============================ 打卡 ============================ */
  function addCheck(subjectId, topicId, note, date) {
    date = date || dk();
    if (topicId) {
      const dup = state.checks.some((c) => c.date === date && c.topicId === topicId);
      if (dup) return false;
    }
    state.checks.push({
      id: uid(),
      date: date,
      subjectId: subjectId,
      topicId: topicId || null,
      note: note || '',
      ts: Date.now(),
    });
    return true;
  }

  function toggleTopic(id, done) {
    const f = findTopic(id);
    if (!f) return;
    f.topic.done = done;
    const today = dk();
    if (done) {
      addCheck(f.subject.id, id, '');
    } else {
      state.checks = state.checks.filter((c) => !(c.date === today && c.topicId === id));
    }
    save();
    render();
  }

  /* ============================ 补记弹窗 ============================ */
  function openRecordModal(pre) {
    pre = pre || {};
    if (!state.subjects.length) return toast('先在「内容库」添加一个学科');
    const sid = pre.subjectId || (state.subjects[0] && state.subjects[0].id);
    const body =
      '<div class="form-row two">' +
      '<label class="field"><span>日期</span><input type="date" id="rec-date" value="' + (pre.date || dk()) + '"></label>' +
      '<label class="field"><span>学科</span><select id="rec-subject">' +
      state.subjects.map((s) => '<option value="' + s.id + '"' + (s.id === sid ? ' selected' : '') + '>' + esc(s.icon + ' ' + s.name) + '</option>').join('') +
      '</select></label>' +
      '</div>' +
      '<div class="field"><span>完成的主题（可多选，不选则记为「其他学习」1 项）</span><div class="topic-picker" id="rec-topics">' + chipsHtml(sid, pre.topicIds) + '</div></div>' +
      '<label class="field"><span>备注</span><textarea id="rec-note" placeholder="今天学到了什么？一句话也好">' + esc(pre.note || '') + '</textarea></label>' +
      '<label class="check"><input type="checkbox" id="rec-mark" checked> 同时把这些主题标记为已完成</label>';

    modal({
      title: '补记一项',
      body: body,
      actions: '<button class="btn btn-ghost" data-action="close-modal">取消</button><button class="btn btn-primary" data-action="save-record">保存</button>',
      focus: false,
    });
  }

  function saveRecord() {
    const dateEl = $('#rec-date');
    const subEl = $('#rec-subject');
    if (!dateEl || !subEl) return;

    const date = dateEl.value;
    const subjectId = subEl.value;
    const note = $('#rec-note').value.trim();
    const mark = $('#rec-mark').checked;
    const topicIds = $$('#rec-topics input:checked').map((i) => i.value);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return toast('请选择有效日期');
    if (!subjectId) return toast('请选择学科');

    let added = 0;
    if (!topicIds.length) {
      state.checks.push({ id: uid(), date: date, subjectId: subjectId, topicId: null, note: note, ts: Date.now() });
      added = 1;
    } else {
      topicIds.forEach((id) => {
        const dup = state.checks.some((c) => c.date === date && c.topicId === id);
        if (!dup) {
          state.checks.push({ id: uid(), date: date, subjectId: subjectId, topicId: id, note: note, ts: Date.now() });
          added++;
        }
        if (mark) {
          const f = findTopic(id);
          if (f) f.topic.done = true;
        }
      });
    }
    save();
    closeModal();
    render();
    toast(added ? '已记录 ' + added + ' 项' : '这些主题今天已经记过了');
  }

  function delCheck(id) {
    if (!confirm('删除这条打卡记录？（不会改变主题的完成状态）')) return;
    state.checks = state.checks.filter((c) => c.id !== id);
    save();
    render();
    toast('已删除记录');
  }

  /* ============================ 学科 / 模块 / 主题 ============================ */
  function openSubjectModal(edit) {
    const s = edit ? subjectById(edit) : null;
    const body =
      '<label class="field"><span>学科名称</span><input type="text" id="sub-name" value="' + (s ? esc(s.name) : '') + '" placeholder="例如：线性代数"></label>' +
      '<div class="form-row two">' +
      '<label class="field"><span>图标（一个 emoji）</span><input type="text" id="sub-icon" value="' + (s ? esc(s.icon) : '📘') + '" maxlength="4"></label>' +
      '<label class="field"><span>主题色</span><input type="color" id="sub-color" value="' + (s ? s.color : '#8b5cf6') + '" style="height:38px;padding:3px"></label>' +
      '</div>' +
      '<label class="field"><span>一句话描述（可选）</span><input type="text" id="sub-desc" value="' + (s ? esc(s.desc || '') : '') + '" placeholder="想从这个学科得到什么"></label>';
    modal({
      title: s ? '编辑学科' : '添加学科',
      body: body,
      actions: '<button class="btn btn-ghost" data-action="close-modal">取消</button><button class="btn btn-primary" data-action="' + (s ? 'update-subject' : 'create-subject') + '" data-id="' + (s ? s.id : '') + '">保存</button>',
    });
  }

  function createSubject(id) {
    const name = $('#sub-name').value.trim();
    if (!name) return toast('请填写学科名称');
    const s = {
      id: id || uid(),
      name: name,
      icon: $('#sub-icon').value.trim() || '📘',
      color: $('#sub-color').value || '#8b5cf6',
      desc: $('#sub-desc').value.trim(),
      modules: [],
    };
    if (id) {
      const old = subjectById(id);
      s.modules = old ? old.modules : [];
      state.subjects = state.subjects.map((x) => (x.id === id ? s : x));
    } else {
      state.subjects.push(s);
    }
    save();
    closeModal();
    render();
    toast(id ? '已更新' : '已添加学科：' + name);
  }

  function delSubject(id) {
    const s = subjectById(id);
    if (!s) return;
    if (!confirm('删除「' + s.name + '」及它的 ' + subjectChecks(id) + ' 条打卡记录？此操作不可撤销。')) return;
    state.subjects = state.subjects.filter((x) => x.id !== id);
    state.checks = state.checks.filter((x) => x.subjectId !== id);
    save();
    render();
    toast('已删除');
  }

  function openModuleModal(subjectId) {
    modal({
      title: '添加模块',
      body: '<label class="field"><span>模块名称</span><input type="text" id="mod-name" placeholder="例如：第三章 角动量"></label>' +
        '<p class="dim" style="font-size:11.5px">模块是主题的分组，比如教材的章，或者一个知识板块。</p>',
      actions: '<button class="btn btn-ghost" data-action="close-modal">取消</button>' +
        '<button class="btn btn-primary" data-action="create-module" data-sub="' + subjectId + '">保存</button>',
    });
  }

  function createModule(subjectId) {
    const name = $('#mod-name').value.trim();
    if (!name) return toast('请填写模块名称');
    const s = subjectById(subjectId);
    if (!s) return;
    const m = { id: uid(), name: name, topics: [] };
    s.modules.push(m);
    openModules.add(m.id);
    save();
    closeModal();
    render();
    toast('已添加模块');
  }

  function openTopicModal(subjectId, moduleId) {
    modal({
      title: '添加主题',
      body: '<label class="field"><span>主题名称（一行一个，可批量添加）</span>' +
        '<textarea id="topic-names" rows="5" placeholder="波函数与概率诠释\n定态薛定谔方程"></textarea></label>' +
        '<p class="dim" style="font-size:11.5px">主题是最小学习单元，也就是清单里的一行，勾掉即完成。</p>',
      actions: '<button class="btn btn-ghost" data-action="close-modal">取消</button>' +
        '<button class="btn btn-primary" data-action="create-topic" data-sub="' + subjectId + '" data-id="' + moduleId + '">保存</button>',
    });
  }

  function createTopic(subjectId, moduleId) {
    const raw = $('#topic-names').value.split('\n');
    const names = raw.map((x) => x.trim()).filter(Boolean);
    if (!names.length) return toast('请至少填写一个主题');
    const s = subjectById(subjectId);
    if (!s) return;
    const m = s.modules.filter((x) => x.id === moduleId)[0];
    if (!m) return;
    names.forEach((n) => m.topics.push({ id: uid(), name: n, done: false }));
    openModules.add(m.id);
    save();
    closeModal();
    render();
    toast('已添加 ' + names.length + ' 个主题');
  }

  function delModule(subjectId, moduleId) {
    const s = subjectById(subjectId);
    if (!s) return;
    const m = s.modules.filter((x) => x.id === moduleId)[0];
    if (!m) return;
    if (!confirm('删除模块「' + m.name + '」及其中 ' + m.topics.length + ' 个主题？')) return;
    s.modules = s.modules.filter((x) => x.id !== moduleId);
    save();
    render();
    toast('已删除模块');
  }

  /* ============================ 备份 / 恢复 ============================ */
  function markBackup() {
    state.profile.lastBackupAt = Date.now();
    save();
  }

  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'studyhub-backup-' + dk() + '.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    markBackup();
    render();
    toast('备份文件已下载');
  }

  function copyBackup() {
    const text = JSON.stringify(state);
    markBackup();
    const done = function () {
      render();
      toast('备份文本已复制，存到备忘录或网盘即可');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () {
        render();
        showBackupText(text);
      });
    } else {
      render();
      showBackupText(text);
    }
  }

  function showBackupText(text) {
    modal({
      title: '备份文本',
      body:
        '<p class="dim" style="font-size:12px;margin-bottom:10px">自动复制没成功，请点一下下面的框，全选后复制。</p>' +
        '<textarea id="backup-raw" rows="9" style="font-family:ui-monospace,Consolas,monospace;font-size:11px;line-height:1.5">' + esc(text) + '</textarea>',
      actions: '<button class="btn btn-primary" data-action="close-modal">关闭</button>',
      focus: false,
    });
    const ta = $('#backup-raw');
    if (ta) {
      ta.focus();
      ta.select();
    }
  }

  function applyImported(data) {
    data.profile = Object.assign({ name: '同学' }, data.profile || {});
    data.profile.lastBackupAt = Date.now();
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
    state = normalize(loadState()) || seedState();
    openModules.clear();
    state.subjects.forEach(function (s) {
      if (s.modules[0]) openModules.add(s.modules[0].id);
    });
    render();
  }

  function openPasteImport() {
    modal({
      title: '粘贴备份导入',
      body:
        '<label class="field"><span>把之前复制的备份文本粘贴到这里</span>' +
        '<textarea id="paste-box" rows="8" placeholder=\'以 {"version":3 开头的一整段文本\'></textarea></label>' +
        '<p class="dim" style="font-size:11.5px">导入会覆盖这台设备上的全部数据（学科、打卡记录都会一起恢复）。</p>',
      actions:
        '<button class="btn btn-ghost" data-action="close-modal">取消</button>' +
        '<button class="btn btn-primary" data-action="do-paste-import">导入</button>',
      focus: false,
    });
  }

  function doPasteImport() {
    const box = $('#paste-box');
    if (!box) return;
    const raw = box.value.trim();
    if (!raw) return toast('还没有粘贴内容');
    let data;
    try {
      data = JSON.parse(raw);
      if (!data || !Array.isArray(data.subjects) || !data.subjects.length) throw new Error('bad');
    } catch (e) {
      return toast('导入失败：内容不是有效的备份');
    }
    if (!confirm('导入会覆盖当前全部数据，确定继续？')) return;
    applyImported(data);
    closeModal();
    toast('导入成功');
  }

  function importData(file) {
    const reader = new FileReader();
    reader.onload = function () {
      try {
        const data = JSON.parse(String(reader.result));
        if (!data || !Array.isArray(data.subjects) || !data.subjects.length) throw new Error('格式不对');
        if (!confirm('导入会覆盖当前全部数据，确定继续？')) return;
        applyImported(data);
        toast('导入成功');
      } catch (err) {
        toast('导入失败：文件格式不正确');
      }
    };
    reader.readAsText(file);
  }

  function resetAll() {
    if (!confirm('确定清空全部学习数据？建议先备份。')) return;
    if (!confirm('真的确定吗？这个操作无法撤销。')) return;
    localStorage.removeItem(STORE_KEY);
    state = seedState();
    openModules.clear();
    state.subjects.forEach((s) => s.modules[0] && openModules.add(s.modules[0].id));
    save();
    render();
    toast('已重置为初始课程');
  }

  /* ============================ 事件 ============================ */
  function onClick(e) {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    if (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA') return;

    const a = el.dataset.action;
    const id = el.dataset.id;

    switch (a) {
      case 'nav':
        setView(el.dataset.view);
        break;
      case 'go-checklist':
        setView('checklist');
        break;
      case 'go-content':
        setView('content');
        break;
      case 'close-modal':
        closeModal();
        break;
      case 'open-record':
        openRecordModal();
        break;

      case 'toggle-module':
        if (openModules.has(id)) openModules.delete(id);
        else openModules.add(id);
        render();
        break;
      case 'expand-all': {
        const allOpen = state.subjects.every((s) => s.modules.every((m) => openModules.has(m.id)));
        state.subjects.forEach((s) =>
          s.modules.forEach((m) => (allOpen ? openModules.delete(m.id) : openModules.add(m.id)))
        );
        render();
        break;
      }
      case 'add-subject':
        openSubjectModal(null);
        break;
      case 'edit-subject':
        openSubjectModal(id);
        break;
      case 'update-subject':
        createSubject(id);
        break;
      case 'create-subject':
        createSubject(null);
        break;
      case 'del-subject':
        delSubject(id);
        break;
      case 'add-module':
        openModuleModal(id);
        break;
      case 'create-module':
        createModule(el.dataset.sub);
        break;
      case 'del-module':
        delModule(el.dataset.sub, id);
        break;
      case 'add-topic':
        openTopicModal(el.dataset.sub, id);
        break;
      case 'create-topic':
        createTopic(el.dataset.sub, id);
        break;

      case 'save-record':
        saveRecord();
        break;
      case 'del-check':
        delCheck(id);
        break;

      case 'save-settings': {
        const name = $('#set-name').value.trim() || '同学';
        const goal = clamp(Math.round(+$('#set-goal').value || 3), 1, 50);
        state.profile.name = name;
        state.profile.dailyGoalItems = goal;
        save();
        render();
        toast('设置已保存');
        break;
      }
      case 'export':
        exportData();
        break;
      case 'copy-backup':
        copyBackup();
        break;
      case 'paste-import':
        openPasteImport();
        break;
      case 'do-paste-import':
        doPasteImport();
        break;
      case 'import':
        $('#import-file').click();
        break;
      case 'reset':
        resetAll();
        break;
      default:
        break;
    }
  }

  function onChange(e) {
    const el = e.target;

    if (el.id === 'import-file') {
      const f = el.files && el.files[0];
      if (f) importData(f);
      el.value = '';
      return;
    }

    if (el.dataset && el.dataset.action === 'toggle-topic') {
      toggleTopic(el.dataset.id, el.checked);
      return;
    }

    if (el.id === 'rec-subject') {
      $('#rec-topics').innerHTML = chipsHtml(el.value, []);
      return;
    }

    if (el.closest && el.closest('.topic-picker') && el.type === 'checkbox') {
      const chip = el.closest('.chip');
      if (chip) chip.classList.toggle('on', el.checked);
    }
  }

  /* ============================ 启动 ============================ */
  function init() {
    const q = new URLSearchParams(location.search);
    DEMO = q.get('demo') === '1';
    if (DEMO) state = demoState();
    if (q.get('view') && VIEWS[q.get('view')]) current = q.get('view');

    if (!state.subjects.length) state = seedState();
    state.subjects.forEach((s) => {
      if (s.modules[0]) openModules.add(s.modules[0].id);
    });

    document.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });

    const modalRoot = $('#modal-root');
    modalRoot.addEventListener('click', (e) => {
      if (e.target.classList && e.target.classList.contains('modal-backdrop')) closeModal();
    });

    render();
    if (DEMO) setTimeout(() => toast('演示模式：这里的数据不会保存'), 500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
