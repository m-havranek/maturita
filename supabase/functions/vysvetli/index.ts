// Vysvetlenie úlohy cez Gemini. Nasadené do Supabase projektu s GEMINI_API_KEY (ten istý ako druhy-mozog):
//   npx supabase functions deploy vysvetli --project-ref akqxhunpxyeoblkzdrpd --no-verify-jwt
// Appka nemá prihlásenie, takže chráni len Origin a dĺžka vstupu.
// ponytail: Origin sa dá sfalšovať mimo prehliadača; ak niekto začne míňať kvótu, pridať rate limit (tabuľka podľa IP).
const ALLOWED = ['https://m-havranek.github.io', 'http://localhost:8765', 'http://127.0.0.1:8765'];
const KEY = Deno.env.get('GEMINI_API_KEY') ?? '';
// natvrdo, nie GEMINI_MODEL: ten je spoločný s druhy-mozog. Ide sa rovno na flash-lite: väčšie modely boli
// na bezplatnej úrovni preťažené a čakanie na ne trvalo 30 s, odpoveď dal nakoniec aj tak flash-lite do 1 s.
// [model, premýšľanie, o koľko ms od začiatku sa pridá]; ďalší sa pridá, keď predošlé zlyhali alebo mlčia,
// a vyhráva ten, kto prvý začne písať
const PLAN: [string, string, number][] = [
  ['gemini-3.5-flash-lite', 'medium', 0],
  ['gemini-3.5-flash-lite', 'minimal', 7000],
  ['gemini-3.5-flash', 'minimal', 11000],
];
const LIMIT = 25000; // celá odpoveď

const SYSTEM = `Si trpezlivý doučovateľ, ktorý pomáha študentovi pripraviť sa na slovenskú maturitu (anglický jazyk úroveň B1/B2 a slovenský jazyk a literatúra).
Dostaneš úlohu tak, ako ju študent vidí v appke: zadanie, možnosti, jeho odpoveď, správnu odpoveď a krátke vysvetlenie z appky, prípadne aj text, ku ktorému úloha patrí.
Odpovedaj vždy po slovensky, stručne a k veci: najviac 3 krátke vety, bez pozdravu a bez úvodu. Pravidlo ukáž na jednom krátkom príklade. Anglické slová a vety nechaj po anglicky.
Kľúčové slová (pravidlo, správny tvar, rozhodujúce slovo v texte) obaľ do dvojitých hviezdičiek, napríklad **past continuous**, najviac 3 v odpovedi. Inak píš čistý text bez Markdownu a bez nadpisov.
Ber správnu odpoveď z kľúča ako správnu a nespochybňuj ju.
Drž sa teórie, ktorú dostaneš, a neodporuj jej. Keď si niečím nie si istý, povedz to a nevymýšľaj si.
Pred odpoveďou si over každý vlastný príklad: či je po slovensky správne a či naozaj ukazuje to pravidlo.
Časté omyly v slovenčine: zhodný prívlastok sa zhoduje s podstatným menom v rode, čísle a páde (bratova kniha, pekný dom), aj keď stojí za ním (kniha bratova je tiež zhodný); nezhodný sa nezhoduje (kniha brata, dom z dreva).`;

const ASK = {
  zle: 'Vysvetli, prečo je moja odpoveď nesprávna: v čom presne je chyba a ako ju nabudúce rozpoznám.',
  tak: 'Vysvetli, prečo je správna odpoveď práve takáto: aké pravidlo alebo miesto v texte za tým je.',
};

const cors = (o: string) => ({
  'Access-Control-Allow-Origin': o,
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
});

type Win = { model: string; text: () => AsyncGenerator<string>; stop: () => void };

/* text z Gemini po kúskoch; úryvok bez riadneho konca je chyba, nie odpoveď */
async function* sse(res: Response) {
  const dec = new TextDecoder();
  let buf = '', end = '';
  const lines = async function* () {
    for await (const chunk of res.body!) {
      buf += dec.decode(chunk, { stream: true });
      for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) yield buf.slice(0, i).trim();
    }
    yield buf.trim(); // posledný riadok nemusí končiť \n
  };
  for await (const l of lines()) {
    if (!l.startsWith('data:')) continue;
    const c = JSON.parse(l.slice(5)).candidates?.[0];
    end = c?.finishReason ?? end;
    const t = (c?.content?.parts ?? []).map((p: { text?: string; thought?: boolean }) => (p.thought ? '' : p.text ?? '')).join('');
    if (t) yield t;
  }
  if (end !== 'STOP' && end !== 'MAX_TOKENS') throw new Error('neúplná odpoveď ' + end);
}

function race(body: (think: string) => string): Promise<Win> {
  const ctl = PLAN.map(() => new AbortController());
  const wake: (() => void)[] = [];
  const run = async (i: number): Promise<Win> => {
    const [model, think, wait] = PLAN[i];
    // čaká na svoj čas alebo na to, že predošlý pokus zlyhal
    if (wait) await new Promise<void>((r) => { const t = setTimeout(r, wait); wake[i] = () => { clearTimeout(t); r(); }; });
    try {
      ctl[i].signal.throwIfAborted();
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`, {
        method: 'POST',
        signal: AbortSignal.any([ctl[i].signal, AbortSignal.timeout(LIMIT - wait)]),
        headers: { 'x-goog-api-key': KEY, 'Content-Type': 'application/json' },
        body: body(think),
      });
      if (!res.ok) { console.error('gemini', model, res.status, (await res.text()).slice(0, 300)); throw new Error(String(res.status)); }
      const it = sse(res), first = await it.next();
      if (first.done) throw new Error('prázdna odpoveď');
      return { model, stop: () => ctl[i].abort(), text: async function* () { yield first.value as string; yield* it; } };
    } catch (e) {
      if (!ctl[i].signal.aborted) { console.error(model, think, String(e)); wake[i + 1]?.(); }
      throw e;
    }
  };
  return Promise.any(PLAN.map((_, i) => run(i).then((w) => { ctl.forEach((c, j) => { if (j !== i) { c.abort(); wake[j]?.(); } }); return w; })));
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin') ?? '';
  if (!ALLOWED.includes(origin)) return new Response('forbidden', { status: 403 });
  const h = cors(origin);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  const out = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...h, 'Content-Type': 'application/json' } });

  // hist = doterajší rozhovor po prvej otázke, striedavo [odpoveď, doplňujúca otázka, odpoveď, …, nová otázka]
  let b: { mode?: string; ctx?: string; hist?: unknown[]; stream?: boolean };
  try { b = await req.json(); } catch { return out({ error: 'bad_json' }, 400); }
  const first = ASK[b.mode as keyof typeof ASK];
  const ctx = String(b.ctx ?? '').slice(0, 12000);
  const hist = (Array.isArray(b.hist) ? b.hist : []).map((x) => String(x).slice(0, 3000));
  if (!first || !ctx || hist.length % 2 || hist.length > 12) return out({ error: 'bad_request' }, 400);
  const contents = [`ÚLOHA:\n${ctx}\n\n${first}`, ...hist].map((text, i) => ({ role: i % 2 ? 'model' : 'user', parts: [{ text }] }));

  const body = (think: string) => JSON.stringify({
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents,
    generationConfig: { thinkingConfig: { thinkingLevel: think }, temperature: 0.4, maxOutputTokens: 4000 },
  });
  const t0 = Date.now();
  let win: Win;
  try { win = await race(body); } catch (e) {
    const st = e instanceof AggregateError ? e.errors : [e];
    return out({ error: st.some((x) => x?.message === '429') ? 'limit' : 'unavailable' }, 503);
  }
  console.log(win.model, 'prvé slovo', Date.now() - t0, 'ms');
  // staršia verzia appky čaká celý text naraz ako JSON
  if (!b.stream) {
    let text = '';
    try { for await (const x of win.text()) text += x; } catch (e) { console.error(win.model, String(e)); return out({ error: 'unavailable' }, 503); }
    return out({ text: text.trim() });
  }
  const it = win.text(), enc = new TextEncoder();
  return new Response(new ReadableStream({
    async pull(c) {
      try { const { done, value } = await it.next(); if (done) c.close(); else c.enqueue(enc.encode(value)); }
      catch (e) { console.error(win.model, String(e)); c.enqueue(enc.encode('\0')); c.close(); } // \0 = prerušené; c.error() by na Supabase nechalo spojenie visieť
    },
    cancel() { win.stop(); },
  }), { headers: { ...h, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
});
