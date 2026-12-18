// 사진 보관함 (Cloudflare Worker)
// 고객 앱이 잠근 사진을 맡기고, 관리자 앱이 가져간 뒤 지운다. 이곳에서는 사진을 풀 수 없다.
// 필요한 연결: KV 이름 INBOX
const ORIGIN = 'https://zxcxz420618.github.io';
const CORS = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Max-Age': '86400' };
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...CORS, 'content-type': 'application/json' } });
const PUSH = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;
const SUBJ = 'https://zxcxz420618.github.io/';
const b64u = a => btoa(String.fromCharCode(...new Uint8Array(a))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// 알림은 내용 없이 '울리기'만 한다. 고객 이름이나 사진 내용은 보내지 않는다
const ring = async (env, w) => {
  try {
    const raw = await env.INBOX.get('p:' + w); if (!raw) return 0;
    const s = JSON.parse(raw), e = new URL(s.e);
    if (e.protocol !== 'https:' || !PUSH.test(e.hostname)) return 0;
    const key = await crypto.subtle.importKey('jwk', s.vk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const enc = o => b64u(new TextEncoder().encode(JSON.stringify(o)));
    const un = enc({ typ: 'JWT', alg: 'ES256' }) + '.' + enc({ aud: e.origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: SUBJ });
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(un));
    const r = await fetch(s.e, { method: 'POST', headers: { TTL: '86400', Urgency: 'high', Authorization: 'vapid t=' + un + '.' + b64u(sig) + ', k=' + s.vp, 'Content-Length': '0' } });
    if (r.status === 404 || r.status === 410) await env.INBOX.delete('p:' + w);
    return r.status;
  } catch { return 0; }
};
const hex = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
export default {
  async fetch(req, env, ctx) {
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
      // q=1: 고객이 앱을 열었다는 작은 표시. 알림은 울리지 않는다
      if (u.searchParams.get('q') !== '1') {
        const job = ring(env, w);
        if (ctx && ctx.waitUntil) ctx.waitUntil(job); else await job;
      }
      return J({ ok: 1 });
    }
    const r = u.searchParams.get('r') || '';
    if (r.length < 32) return J({ e: 'key' }, 400);
    const w = await hex(r);
    if (u.pathname === '/list' && m === 'GET') {
      const l = await env.INBOX.list({ prefix: 'm:' + w + ':' });
      return J({ items: l.keys.map(k => ({ id: k.name.split(':')[2], t: k.metadata?.t || 0 })) });
    }
    if (u.pathname === '/sub' && m === 'POST') {
      const t = await req.text(); if (t.length > 5000) return J({ e: 'big' }, 413);
      let o; try { o = JSON.parse(t); } catch { return J({ e: 'json' }, 400); }
      const ep = String(o?.sub?.endpoint || ''), vk = o?.vk, vp = String(o?.vp || '');
      let h = ''; try { const x = new URL(ep); h = x.protocol === 'https:' ? x.hostname : ''; } catch {}
      if (!PUSH.test(h) || !vk || vk.kty !== 'EC' || vk.crv !== 'P-256' || !vk.d || !/^[\w-]{80,90}$/.test(vp)) return J({ e: 'sub' }, 400);
      await env.INBOX.put('p:' + w, JSON.stringify({ e: ep, vk: { kty: 'EC', crv: 'P-256', d: vk.d, x: vk.x, y: vk.y }, vp }));
      return J({ ok: 1 });
    }
    if (u.pathname === '/sub' && m === 'DELETE') { await env.INBOX.delete('p:' + w); return J({ ok: 1 }); }
    // 관리자 기록 보관: 비밀번호로 잠긴 채로만 받는다. 여기서는 풀 수 없다
    if (u.pathname === '/vault' && m === 'GET') {
      const v = await env.INBOX.get('v:' + w);
      if (v == null) return J({ e: 'none' }, 404);
      return new Response(JSON.stringify({ t: +(await env.INBOX.get('vt:' + w)) || 0, b: v }), { headers: { ...CORS, 'content-type': 'application/json' } });
    }
    if (u.pathname === '/vault' && m === 'POST') {
      const b = await req.text();
      if (b.length > 20e6) return J({ e: 'big' }, 413);
      let o; try { o = JSON.parse(b); } catch { return J({ e: 'json' }, 400); }
      if (!o || typeof o.b !== 'string' || !Number.isFinite(o.t) || !Number.isFinite(o.base)) return J({ e: 'bad' }, 400);
      const cur = +(await env.INBOX.get('vt:' + w)) || 0;
      if (cur && cur !== o.base && !o.force) return J({ e: 'newer', t: cur }, 409);
      await env.INBOX.put('v:' + w, o.b);
      await env.INBOX.put('vt:' + w, String(o.t));
      return J({ ok: 1, t: o.t });
    }
    if (u.pathname === '/ping' && m === 'POST') { const st = await ring(env, w); return st >= 200 && st < 300 ? J({ ok: 1 }) : J({ e: 'ring', st }, 502); }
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
