// 취업 활동 기록(job-log) 계산. 브라우저와 서버(api/joblog.js), Node 테스트에서 같이 씀
// 테스트: 10_Projects/job-log-dev/ (공개 저장소 밖)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.JobLog = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // 종류: unit = 시간(0.5 단위) 또는 개수(정수)
  var TYPES = {
    공부: { icon: '📚', unit: '시간', color: 1 },
    게임플레이: { icon: '🎮', unit: '시간', color: 2 },
    TC: { icon: '🧪', unit: '개', color: 3 },
    버그리포트: { icon: '🐞', unit: '개', color: 4 },
    지원: { icon: '📮', unit: '곳', color: 5 },
    기획서: { icon: '📝', unit: '개', color: 6 },
    프로그래밍: { icon: '💻', unit: '시간', color: 7 },
    영상: { icon: '🎬', unit: '번', color: 8 },
  };
  var NOTE_MAX = 200;

  // ── 날짜: 'YYYY-MM-DD' 글자, 시간대 문제를 피하려고 UTC로 계산 ──
  function toUTC(d) { return new Date(d + 'T00:00:00Z'); }
  function fmt(dt) { return dt.toISOString().slice(0, 10); }
  function isDate(d) {
    if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    var dt = toUTC(d);
    return !isNaN(dt) && fmt(dt) === d;
  }
  function addDays(d, n) { var dt = toUTC(d); dt.setUTCDate(dt.getUTCDate() + n); return fmt(dt); }
  function weekStart(d) { var w = toUTC(d).getUTCDay(); return addDays(d, w === 0 ? -6 : 1 - w); }
  // 한국 시간 오늘
  function todayKST(now) {
    var t = (now || new Date()).getTime() + 9 * 3600 * 1000;
    return new Date(t).toISOString().slice(0, 10);
  }

  // ── 기록 하나 검사 ──
  function cleanEntry(input, id) {
    input = input || {};
    var type = input.type;
    if (!Object.prototype.hasOwnProperty.call(TYPES, type)) throw new Error('종류를 골라 주세요');
    if (!isDate(input.date)) throw new Error('날짜를 확인해 주세요');
    var out = { id: id, date: input.date, type: type };
    if (type === '지원') {
      var c = String(input.company || '').trim();
      if (!c) throw new Error('지원한 회사명을 적어 주세요');
      if (c.length > 60) throw new Error('회사명은 60자까지예요');
      out.n = 1;
      out.company = c;
    } else if (TYPES[type].unit === '시간') {
      var h = Number(input.n);
      if (!(h > 0 && h <= 24 && Math.round(h * 2) === h * 2)) throw new Error('시간은 0.5시간 단위로 24시간까지 적어 주세요');
      out.n = h;
    } else {
      var k = Number(input.n);
      if (!(k >= 1 && k <= 1000 && Math.floor(k) === k)) throw new Error('개수는 1 이상 정수로 적어 주세요');
      out.n = k;
    }
    var note = String(input.note || '').trim();
    if (note.length > NOTE_MAX) throw new Error('메모는 ' + NOTE_MAX + '자까지예요');
    if (note) out.note = note;
    // 증빙 링크 (보완 1): 결과물을 확인할 수 있는 주소
    var link = String(input.link || '').trim();
    if (link) {
      if (!/^https?:\/\/[^\s]+$/i.test(link)) throw new Error('링크는 http:// 또는 https://로 시작하는 주소만 돼요');
      if (link.length > 300) throw new Error('링크는 300자까지예요');
      out.link = link;
    }
    return out;
  }

  // 공개용: 지원 기록의 회사명(대외비)·메모·링크를 뺌 (링크·메모로 회사가 드러날 수 있어서)
  function publicEntries(list) {
    return (list || []).map(function (x) {
      var o = {};
      for (var k in x) if (k !== 'company' && !(x.type === '지원' && (k === 'note' || k === 'link'))) o[k] = x[k];
      return o;
    });
  }

  function sumBy(list, pred) {
    var t = {};
    Object.keys(TYPES).forEach(function (k) { t[k] = 0; });
    (list || []).forEach(function (x) { if (t[x.type] !== undefined && (!pred || pred(x))) t[x.type] += Number(x.n) || 0; });
    Object.keys(t).forEach(function (k) { t[k] = Math.round(t[k] * 10) / 10; });
    return t;
  }
  function totals(list) { return sumBy(list); }

  // 연속 기록: 기록한 날이 오늘까지 며칠 이어졌는지. 오늘 아직이면 어제부터 셈
  function streak(list, today) {
    var days = {};
    (list || []).forEach(function (x) { days[x.date] = true; });
    var d = days[today] ? today : addDays(today, -1), n = 0;
    while (days[d]) { n++; d = addDays(d, -1); }
    return n;
  }

  // 잔디: 최근 weeks주 (월요일 시작 ~ 이번 주 일요일), 날짜별 기록 개수
  function grass(list, today, weeks) {
    var cnt = {};
    (list || []).forEach(function (x) { cnt[x.date] = (cnt[x.date] || 0) + 1; });
    var start = addDays(weekStart(today), -7 * (weeks - 1)), out = [];
    for (var i = 0; i < weeks * 7; i++) { var d = addDays(start, i); out.push({ date: d, n: cnt[d] || 0, future: d > today }); }
    return out;
  }

  // 이번 주 vs 지난주
  function weekCompare(list, today) {
    var w0 = weekStart(today), p0 = addDays(w0, -7);
    var a = sumBy(list, function (x) { return x.date >= w0 && x.date <= addDays(w0, 6); });
    var b = sumBy(list, function (x) { return x.date >= p0 && x.date < w0; });
    var out = {};
    Object.keys(TYPES).forEach(function (k) { out[k] = { 이번주: a[k], 지난주: b[k] }; });
    return out;
  }

  // 목표 (과제): TC 7, 버그리포트 100, 지원 30, 기획서 주 1개, 프로그래밍 하루 8시간, 영상 매일
  var GOALS = { TC: 7, 버그리포트: 100, 지원: 30, 기획서_주: 1, 프로그래밍_하루: 8 };
  function goals(list, today) {
    var t = totals(list), w0 = weekStart(today);
    var week = sumBy(list, function (x) { return x.date >= w0 && x.date <= addDays(w0, 6); });
    var day = sumBy(list, function (x) { return x.date === today; });
    return {
      TC: { 지금: t.TC, 목표: GOALS.TC },
      버그리포트: { 지금: t.버그리포트, 목표: GOALS.버그리포트 },
      지원: { 지금: t.지원, 목표: GOALS.지원 },
      기획서: { 지금: week.기획서, 목표: GOALS.기획서_주 },
      프로그래밍: { 지금: day.프로그래밍, 목표: GOALS.프로그래밍_하루 },
      영상: day.영상 > 0,
    };
  }

  // 프로그래밍 하루 8시간을 채운 날 수 (보완 2). 같은 날 기록은 더함
  function fullDays(list, today) {
    var byDay = {};
    (list || []).forEach(function (x) { if (x.type === '프로그래밍') byDay[x.date] = (byDay[x.date] || 0) + Number(x.n); });
    var w0 = weekStart(today), w1 = addDays(w0, 6), mon = today.slice(0, 7), out = { 이번주: 0, 이번달: 0 };
    Object.keys(byDay).forEach(function (d) {
      if (byDay[d] < GOALS.프로그래밍_하루) return;
      if (d >= w0 && d <= w1) out.이번주++;
      if (d.slice(0, 7) === mon) out.이번달++;
    });
    return out;
  }

  // 백업 파일 (보완 4)
  function backup(list, today) {
    return { filename: 'job-log_' + today + '.json', text: JSON.stringify({ app: 'job-log', version: 1, saved: today, entries: list || [] }, null, 2) };
  }

  // 배지: 누적이 이정표에 닿은 날
  var MILESTONES = {
    공부: [10, 50, 100], 게임플레이: [10, 50], TC: [1, 7], 버그리포트: [10, 50, 100],
    지원: [1, 10, 30], 기획서: [1, 4], 프로그래밍: [8, 40, 100], 영상: [1, 10],
  };
  function badges(list) {
    var sorted = (list || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
    var out = [];
    if (sorted.length) out.push({ key: '첫기록', type: null, n: 0, date: sorted[0].date, label: '첫 기록' });
    var sum = {};
    sorted.forEach(function (x) {
      var before = sum[x.type] || 0, after = before + Number(x.n);
      sum[x.type] = after;
      (MILESTONES[x.type] || []).forEach(function (m) {
        if (before < m && after >= m) out.push({ key: x.type + '-' + m, type: x.type, n: m, date: x.date, label: x.type + ' ' + m + TYPES[x.type].unit });
      });
    });
    return out;
  }

  // 이번 달 숫자를 있는 그대로 문장으로
  var SENT = {
    공부: function (n) { return '공부를 ' + n + '시간 했어요.'; },
    게임플레이: function (n) { return '게임을 ' + n + '시간 플레이하며 기록했어요.'; },
    TC: function (n) { return '테스트 케이스(TC) ' + n + '개를 썼어요.'; },
    버그리포트: function (n) { return '버그리포트 ' + n + '개를 썼어요.'; },
    지원: function (n) { return n + '곳에 지원했어요.'; },
    기획서: function (n) { return '기획서 ' + n + '개를 썼어요.'; },
    프로그래밍: function (n) { return '프로그래밍을 ' + n + '시간 공부했어요.'; },
    영상: function (n) { return '만든 것을 영상으로 ' + n + '번 보냈어요.'; },
  };
  function sentences(list, today) {
    var mon = today.slice(0, 7), m = Number(today.slice(5, 7));
    var t = sumBy(list, function (x) { return x.date.slice(0, 7) === mon; });
    return Object.keys(TYPES).filter(function (k) { return t[k] > 0; }).map(function (k) { return m + '월에 ' + SENT[k](t[k]); });
  }

  return {
    TYPES: TYPES, GOALS: GOALS, MILESTONES: MILESTONES, isDate: isDate, addDays: addDays, weekStart: weekStart, todayKST: todayKST,
    cleanEntry: cleanEntry, publicEntries: publicEntries, totals: totals, streak: streak, grass: grass,
    weekCompare: weekCompare, goals: goals, badges: badges, sentences: sentences, fullDays: fullDays, backup: backup,
  };
});
