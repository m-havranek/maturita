// Pripomienka „Urob si dnešný kurz“ cez Web Push. Nasadenie:
//   npx supabase functions deploy maturita-push --project-ref akqxhunpxyeoblkzdrpd --no-verify-jwt
// Secrets: VAPID_PUBLIC, VAPID_PRIVATE, CRON_SECRET. Tabuľka a cron: schema.sql vedľa.
// Appka posiela: {a:'sub', sub, den, due} pri zapnutí, {a:'den', endpoint, den, due} keď sa učí, {a:'unsub', endpoint}.
// pg_cron každú hodinu posiela {a:'send'} s hlavičkou x-cron; poslať sa reálne posiela len o 17:00 v Bratislave.
// ponytail: zápis chráni len Origin (appka nemá prihlásenie); ak by niekto plnil tabuľku, pridať limit počtu riadkov.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const ALLOWED = ['https://m-havranek.github.io', 'http://localhost:8765', 'http://127.0.0.1:8765'];
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
webpush.setVapidDetails('https://m-havranek.github.io', Deno.env.get('VAPID_PUBLIC')!, Deno.env.get('VAPID_PRIVATE')!);

const TZ = 'Europe/Bratislava';
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: TZ }).format(new Date()); // 2026-12-17
const hour = () => +new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(new Date());
const chyb = (n: number) => `${n} ${n === 1 ? 'chyba' : n < 5 ? 'chyby' : 'chýb'}`;
// appka píše deň ako 2026-12-7; do stĺpca date ide len platný tvar
const day = (x: unknown) => (typeof x === 'string' && /^\d{4}-\d{1,2}-\d{1,2}$/.test(x) ? x : null);
const num = (x: unknown) => (Number.isInteger(x) && (x as number) >= 0 && (x as number) < 100000 ? (x as number) : 0);
const okEndpoint = (e: unknown) => typeof e === 'string' && e.startsWith('https://') && e.length < 1000;

async function send() {
  if (hour() !== 17) return { skip: 'not 17:00' };
  const t = today();
  const { data, error } = await db.from('maturita_push').select('endpoint,sub,den,ozn,due')
    .or(`den.is.null,den.lt.${t}`);
  if (error) throw error;
  let sent = 0, gone = 0;
  for (const r of data ?? []) {
    if (r.ozn === t) continue; // dnes už pripomenuté (cron sa môže zopakovať)
    const body = 'Urob si dnešný kurz. ' + (r.due ? `Na opakovanie čaká ${chyb(r.due)}.` : 'Stačí 10 minút.');
    try {
      await webpush.sendNotification(r.sub, JSON.stringify({ body }), { TTL: 6 * 3600, urgency: 'normal' });
      await db.from('maturita_push').update({ ozn: t }).eq('endpoint', r.endpoint);
      sent++;
    } catch (e) {
      // 404/410 = odber zrušený (odinštalovaná appka, zrušené povolenie)
      const s = (e as { statusCode?: number }).statusCode;
      if (s === 404 || s === 410) { await db.from('maturita_push').delete().eq('endpoint', r.endpoint); gone++; }
      else console.error('push', s, (e as Error).message);
    }
  }
  return { sent, gone };
}

Deno.serve(async (req) => {
  if (req.method === 'POST' && req.headers.get('x-cron')) {
    if (req.headers.get('x-cron') !== Deno.env.get('CRON_SECRET')) return new Response('forbidden', { status: 403 });
    return Response.json(await send());
  }
  const origin = req.headers.get('Origin') ?? '';
  if (!ALLOWED.includes(origin)) return new Response('forbidden', { status: 403 });
  const h = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' };
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return new Response('method', { status: 405, headers: h });

  const b = await req.json().catch(() => ({}));
  let q;
  if (b.a === 'sub' && okEndpoint(b.sub?.endpoint) && b.sub?.keys?.p256dh && b.sub?.keys?.auth)
    q = db.from('maturita_push').upsert({ endpoint: b.sub.endpoint, sub: { endpoint: b.sub.endpoint, keys: { p256dh: String(b.sub.keys.p256dh), auth: String(b.sub.keys.auth) } }, den: day(b.den), due: num(b.due) });
  else if (b.a === 'den' && okEndpoint(b.endpoint))
    q = db.from('maturita_push').update({ den: day(b.den), due: num(b.due) }).eq('endpoint', b.endpoint);
  else if (b.a === 'unsub' && okEndpoint(b.endpoint))
    q = db.from('maturita_push').delete().eq('endpoint', b.endpoint);
  else return new Response('bad request', { status: 400, headers: h });

  const { error } = await q;
  if (error) { console.error(error); return new Response('db', { status: 500, headers: h }); }
  return new Response('ok', { headers: h });
});
