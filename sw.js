const OFF='<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><p style="font:20px/1.6 sans-serif;padding:32px">인터넷 연결이 안 되어 있어요.<br>연결된 뒤 다시 열어 주세요.</p>';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
/* 저장해 두지 않고 늘 새로 받는다. 그래서 업데이트가 바로 보인다 */
self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(fetch(new Request(e.request.url,{cache:'no-store',credentials:'same-origin'})).catch(()=>new Response(OFF,{headers:{'content-type':'text/html; charset=utf-8'}})))});
