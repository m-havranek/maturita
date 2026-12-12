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
/* pripomienka: Chrome občas zobudí SW (periodic sync); ak sa v ten deň ešte neučil, popoludní raz ukáže upozornenie.
   Stav (deň učenia, počet chýb na dnes) zapisuje appka do cache maturita-stav. */
const dk=()=>{const d=new Date();return d.getFullYear()+'-'+(d.getMonth()+1)+'-'+d.getDate()};
self.addEventListener('periodicsync',e=>{if(e.tag!=='pripomienka')return;e.waitUntil((async()=>{
  const h=new Date().getHours();if(h<9||h>21)return;
  const c=await caches.open('maturita-stav'),get=async k=>{const r=await c.match(k);return r?r.json():null},t=dk();
  const A=[await get('stav-anj'),await get('stav-sjl')].filter(Boolean);
  if(!A.length||A.some(x=>x.den===t)||(await get('ozn'))===t)return;
  const n=A.reduce((a,x)=>a+(x.due||0),0);
  await c.put('ozn',new Response(JSON.stringify(t)));
  await self.registration.showNotification('Maturita',{body:'Dnes si sa ešte neučil. '+(n?`Na opakovanie čaká ${n} ${n===1?'chyba':n<5?'chyby':'chýb'}.`:'Stačí 10 minút.'),icon:'icon-192.png',tag:'pripomienka'});
})())});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.matchAll({type:'window'}).then(L=>L.length?L[0].focus():clients.openWindow('./#mapa')))});
