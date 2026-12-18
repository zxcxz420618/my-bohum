const OFF='<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><p style="font:20px/1.6 sans-serif;padding:32px">인터넷 연결이 안 되어 있어요.<br>연결된 뒤 다시 열어 주세요.</p>';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
/* 새 서류 알림. 알림에는 고객 이름이나 내용을 넣지 않는다 */
const ADM=()=>new URL('admin/',self.registration.scope).href;
self.addEventListener('push',e=>e.waitUntil(self.registration.showNotification('보험 관리자',{body:'고객이 새 서류를 보냈어요. 눌러서 확인해 주세요.',icon:new URL('icons/a-192.png',self.registration.scope).href,badge:new URL('icons/a-192.png',self.registration.scope).href,tag:'newdoc',renotify:true})));
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(l=>{const w=l.find(c=>c.url.startsWith(ADM()));return w?w.focus():self.clients.openWindow(ADM())}))});
/* 저장해 두지 않고 늘 새로 받는다. 그래서 업데이트가 바로 보인다 */
self.addEventListener('fetch',e=>{if(e.request.mode==='navigate')e.respondWith(fetch(new Request(e.request.url,{cache:'no-store',credentials:'same-origin'})).catch(()=>new Response(OFF,{headers:{'content-type':'text/html; charset=utf-8'}})))});
