/* cache:'reload' = pri inštalácii vždy zo servera, nie zo starej HTTP cache (GitHub Pages má max-age=600).
   Verziu a zoznam dát doplní pri nasadení GitHub Action (.github/workflows/pages.yml).
   Nová verzia = nový cache; stará sa zmaže, keď používateľ potvrdí „obnoviť“. */
const V='maturita-__VERSION__',FILES=[/*FILES*/];
const SHELL=['./','index.html','manifest.webmanifest','icon.svg','icon-180.png','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL.concat(FILES).map(u=>new Request(u,{cache:'reload'}))))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V&&x!=='maturita-stav').map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('message',e=>{if(e.data==='skip')self.skipWaiting()});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  e.respondWith(caches.open(V).then(c=>c.match(e.request,{ignoreSearch:true}).then(r=>r||fetch(e.request).then(n=>{if(n.ok||n.type==='opaque')c.put(e.request,n.clone());return n}))));
});
/* pripomienka „Urob si dnešný kurz“: posiela ju server (Supabase maturita-push) o 17:00, ak sa v ten deň ešte neučil */
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch(x){}
  e.waitUntil(self.registration.showNotification('Maturita',{body:d.body||'Urob si dnešný kurz.',icon:'icon-192.png',tag:'pripomienka'}))});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.matchAll({type:'window'}).then(L=>L.length?L[0].focus():clients.openWindow('./#mapa')))});
