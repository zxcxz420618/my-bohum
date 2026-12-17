// 사진 보관함 (Cloudflare Worker)
// 고객 앱이 잠근 사진을 맡기고, 관리자 앱이 가져간 뒤 지운다. 이곳에서는 사진을 풀 수 없다.
// 필요한 연결: KV 이름 INBOX
const ORIGIN = 'https://zxcxz420618.github.io';
const CORS = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Max-Age': '86400' };
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'content-type': 'application/json' } });
const hex = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
export default {
  async fetch(req, env) {
    const u = new URL(req.url), m = req.method;
    if (m === 'OPTIONS') return new Response(null, { headers: CORS });
    if (!env.INBOX) return J({ e: 'KV 연결(INBOX)이 없습니다' }, 500);
    if (u.pathname === '/drop' && m === 'POST') {
      const w = u.searchParams.get('w') || '';
      if (!/^[a-f0-9]{64}$/.test(w)) return J({ e: 'box' }, 400);
      const b = await req.text();
      if (b.length > 20e6) return J({ e: 'big' }, 413);
      const id = Date.now() + '-' + crypto.randomUUID().slice(0, 8);
      await env.INBOX.put('m:' + w + ':' + id, b, { expirationTtl: 60 * 60 * 24 * 30, metadata: { t: Date.now(), s: b.length } });
      return J({ ok: 1 });
    }
    const r = u.searchParams.get('r') || '';
    if (r.length < 32) return J({ e: 'key' }, 400);
    const w = await hex(r);
    if (u.pathname === '/list' && m === 'GET') {
      const l = await env.INBOX.list({ prefix: 'm:' + w + ':' });
      return J({ items: l.keys.map(k => ({ id: k.name.split(':')[2], t: k.metadata?.t || 0 })) });
    }
    const id = u.searchParams.get('id') || '';
    if (!/^[\w-]{5,40}$/.test(id)) return J({ e: 'id' }, 400);
    const key = 'm:' + w + ':' + id;
    if (u.pathname === '/get' && m === 'GET') {
      const v = await env.INBOX.get(key);
      return v == null ? J({ e: 'none' }, 404) : new Response(v, { headers: { ...CORS, 'content-type': 'application/json' } });
    }
    if (u.pathname === '/del' && m === 'DELETE') { await env.INBOX.delete(key); return J({ ok: 1 }); }
    return J({ e: 'path' }, 404);
  }
};
