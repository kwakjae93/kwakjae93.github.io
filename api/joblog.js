// 취업 활동 기록(job-log) 서버 코드 (Vercel 함수: /api/joblog)
// - GET: 누구나 볼 수 있음. 회사명(대외비)은 빼고 보냄. 비밀번호가 맞으면 전부
// - POST: 비밀번호(x-admin-key)가 맞을 때만 기록 추가·삭제
// 비밀 값은 코드에 없고 Vercel 환경 변수에 있음:
//   ADMIN_KEY (기록 비밀번호, 12자 이상)
//   KV_REST_API_URL / KV_REST_API_TOKEN (Upstash Redis, Vercel에서 연결하면 자동으로 생김)
// 테스트: 10_Projects/job-log-dev/api.test.js (공개 저장소 밖)
const crypto = require('crypto');
const J = require('../job-log/logic.js');

const DATA_KEY = 'joblog:v1';
const MIN_KEY_LEN = 12;

// Upstash Redis REST로 값 하나 읽고 쓰기
function upstashStore(url, token) {
  async function cmd(args) {
    const r = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
    if (!r.ok) throw new Error('저장소 응답 오류 ' + r.status);
    return (await r.json()).result;
  }
  return { get: () => cmd(['GET', DATA_KEY]), set: (v) => cmd(['SET', DATA_KEY, v]) };
}

function sameKey(given, real) {
  if (!real || real.length < MIN_KEY_LEN || typeof given !== 'string' || !given) return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(real).digest();
  return crypto.timingSafeEqual(a, b);
}

function newId() { return Date.now().toString(36) + crypto.randomBytes(3).toString('hex'); }

function makeHandler({ store, adminKey, today }) {
  return async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (!store) return res.status(503).json({ error: '저장소가 아직 연결되지 않았어요 (Vercel에서 Upstash Redis 연결 필요)' });
    const isAdmin = sameKey((req.headers || {})['x-admin-key'], adminKey);
    try {
      const raw = await store.get();
      let data = { entries: [] };
      if (raw) { try { data = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { data = { entries: [] }; } }
      if (!Array.isArray(data.entries)) data.entries = [];
      const view = () => ({ admin: isAdmin, today: today(), entries: isAdmin ? data.entries : J.publicEntries(data.entries) });

      if (req.method === 'GET') return res.status(200).json(view());
      if (req.method !== 'POST') return res.status(405).json({ error: 'GET 또는 POST만 돼요' });
      if (!isAdmin) return res.status(401).json({ error: '비밀번호가 맞지 않아요' });

      let body = req.body;
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
      body = body || {};

      if (body.action === 'check') return res.status(200).json(view());
      if (body.action === 'add') {
        let entry;
        try {
          entry = J.cleanEntry(body.entry, newId());
          if (entry.date > today()) throw new Error('오늘 이후 날짜는 기록할 수 없어요');
        } catch (e) { return res.status(400).json({ error: e.message }); }
        data.entries.push(entry);
        await store.set(JSON.stringify(data));
        return res.status(200).json(view());
      }
      if (body.action === 'delete') {
        const before = data.entries.length;
        data.entries = data.entries.filter((x) => x.id !== body.id);
        if (data.entries.length === before) return res.status(404).json({ error: '그 기록을 찾을 수 없어요' });
        await store.set(JSON.stringify(data));
        return res.status(200).json(view());
      }
      return res.status(400).json({ error: '모르는 요청이에요' });
    } catch (e) {
      return res.status(500).json({ error: '저장소를 읽거나 쓰지 못했어요' });
    }
  };
}

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const handler = makeHandler({
  store: url && token ? upstashStore(url, token) : null,
  adminKey: process.env.ADMIN_KEY || '',
  today: () => J.todayKST(),
});
module.exports = handler;
module.exports.makeHandler = makeHandler;
