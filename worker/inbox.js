// 사진 보관함 (Cloudflare Worker)
// 고객 앱이 잠근 사진을 맡기고, 관리자 앱이 가져간 뒤 지운다. 이곳에서는 사진을 풀 수 없다.
// 필요한 연결: KV 이름 INBOX
// Gmail로도 받기(선택): 비밀 값 RESEND_KEY, 변수 MAIL_TO(받을 메일 주소). 둘 다 있을 때만, 관리자 앱에서 켠 경우에만 보낸다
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
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ready = env => !!(env.RESEND_KEY && env.MAIL_TO);
const mailOn = async (env, w) => ready(env) && (await env.INBOX.get('ml:' + w)) === '1';
const mail = (env, subject, html, attachments) => fetch('https://api.resend.com/emails', {
  method: 'POST', headers: { Authorization: 'Bearer ' + env.RESEND_KEY, 'content-type': 'application/json' },
  body: JSON.stringify({ from: env.MAIL_FROM || '내 보험 <onboarding@resend.dev>', to: [String(env.MAIL_TO).trim()], subject, html, attachments })
}).then(r => r.status, () => 0);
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
    // 고객 앱: 이 담당자가 Gmail로도 받는지 (켜져 있을 때만 고객에게 알리고 보낸다)
    if (u.pathname === '/mail/st' && m === 'GET') {
      const w = u.searchParams.get('w') || '';
      if (!/^[a-f0-9]{64}$/.test(w)) return J({ e: 'box' }, 400);
      return J({ on: await mailOn(env, w) ? 1 : 0 });
    }
    // 고객 앱: 서류 사진을 담당자 메일로 보낸다. 이곳에 남기지 않는다
    if (u.pathname === '/mail' && m === 'POST') {
      const w = u.searchParams.get('w') || '';
      if (!/^[a-f0-9]{64}$/.test(w)) return J({ e: 'box' }, 400);
      if (!(await mailOn(env, w))) return J({ e: 'off' }, 403);
      const b = await req.text();
      if (b.length > 20e6) return J({ e: 'big' }, 413);
      let o; try { o = JSON.parse(b); } catch { return J({ e: 'json' }, 400); }
      const img = Array.isArray(o?.img) ? o.img : [], docs = Array.isArray(o?.d) ? o.d.slice(0, 20) : [];
      if (!img.length || img.length > 40) return J({ e: 'img' }, 400);
      const att = [];
      for (let i = 0; i < img.length; i++) {
        const x = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(String(img[i]));
        if (!x) return J({ e: 'img' }, 400);
        att.push({ filename: '서류' + String(i + 1).padStart(2, '0') + '.' + (x[1] == 'jpeg' ? 'jpg' : x[1]), content: x[2] });
      }
      // 하루에 너무 많이 오지 않게 (보관함 하나당 하루 60통)
      const day = 'mc:' + w + ':' + new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10), cnt = +(await env.INBOX.get(day)) || 0;
      if (cnt >= 60) return J({ e: 'many' }, 429);
      await env.INBOX.put(day, String(cnt + 1), { expirationTtl: 60 * 60 * 48 });
      const n = String(o.n || '').slice(0, 40), k = String(o.k || '').slice(0, 60), at = new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 16).replace('T', ' ');
      const html = '<div style="font-family:sans-serif;font-size:15px;line-height:1.6"><p><b>' + esc(n || '고객') + '</b> 님이 서류 사진 ' + att.length + '장을 보냈습니다.</p>'
        + '<p>청구 종류: ' + esc(k) + '<br>보낸 때: ' + at + ' (한국 시간)</p>'
        + (docs.length ? '<p>고객이 찍었다고 표시한 서류:<br>' + docs.map(d => '· ' + esc(String(d).slice(0, 80))).join('<br>') + '</p>' : '')
        + '<p style="color:#666;font-size:13px">사진은 이 메일에만 있습니다. 보험 관리자 앱에는 알림과 청구 기록만 남습니다. 이 메일에는 건강 정보가 들어 있으니 다른 곳으로 전달하지 마세요.</p></div>';
      const st = await mail(env, '[내 보험] 새 서류 사진 ' + att.length + '장' + (k ? ' (' + k.replace(/[\r\n]/g, ' ') + ')' : ''), html, att);
      return st >= 200 && st < 300 ? J({ ok: 1 }) : J({ e: 'send', st }, 502);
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
    // 관리자 앱: Gmail로도 받기 켜기·끄기·확인·시험 메일
    if (u.pathname === '/mail/on') {
      if (m === 'GET') return J({ on: await mailOn(env, w) ? 1 : 0, ready: ready(env) ? 1 : 0 });
      if (m === 'DELETE') { await env.INBOX.delete('ml:' + w); return J({ ok: 1 }); }
      if (m === 'POST') { if (!ready(env)) return J({ e: 'ready' }, 409); await env.INBOX.put('ml:' + w, '1'); return J({ ok: 1 }); }
    }
    if (u.pathname === '/mail/test' && m === 'POST') {
      if (!ready(env)) return J({ e: 'ready' }, 409);
      const st = await mail(env, '[내 보험] 시험 메일', '<p style="font-family:sans-serif">보험 관리자 앱에서 보낸 시험 메일입니다. 이 메일이 보이면 고객 서류도 이 메일함으로 옵니다.</p>');
      return st >= 200 && st < 300 ? J({ ok: 1 }) : J({ e: 'send', st }, 502);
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
