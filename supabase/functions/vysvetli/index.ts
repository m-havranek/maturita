// Vysvetlenie úlohy cez Gemini. Nasadené do Supabase projektu s GEMINI_API_KEY (ten istý ako druhy-mozog):
//   npx supabase functions deploy vysvetli --project-ref akqxhunpxyeoblkzdrpd --no-verify-jwt
// Appka nemá prihlásenie, takže chráni len Origin a dĺžka vstupu.
// ponytail: Origin sa dá sfalšovať mimo prehliadača; ak niekto začne míňať kvótu, pridať rate limit (tabuľka podľa IP).
const ALLOWED = ['https://m-havranek.github.io', 'http://localhost:8765', 'http://127.0.0.1:8765'];
const KEY = Deno.env.get('GEMINI_API_KEY') ?? '';
// natvrdo, nie GEMINI_MODEL: ten je spoločný s druhy-mozog. flash je presnejší v slovenskej gramatike,
// ale na bezplatnej úrovni býva preťažený (503 alebo visí aj minútu), preto limit a záložný flash-lite.
// [model, limit ms, premýšľanie, max tokenov]; Hydrogen nepozná 'minimal' a premýšľanie mu míňa ~600 tokenov
const PLAN: [string, number, string, number][] = [
  ['gemini-4-hydrogen', 12000, 'low', 2500],
  ['gemini-4-hydrogen', 12000, 'low', 2500], // 503 vracia do sekundy, druhý pokus je lacný
  ['gemini-3.5-flash', 6000, 'minimal', 400],
  ['gemini-3.5-flash-lite', 10000, 'minimal', 400],
  ['gemini-3.5-flash-lite', 10000, 'minimal', 400],
];

const SYSTEM = `Si trpezlivý doučovateľ, ktorý pomáha študentovi pripraviť sa na slovenskú maturitu (anglický jazyk úroveň B1/B2 a slovenský jazyk a literatúra).
Dostaneš úlohu tak, ako ju študent vidí v appke: zadanie, možnosti, jeho odpoveď, správnu odpoveď a krátke vysvetlenie z appky, prípadne aj text, ku ktorému úloha patrí.
Odpovedaj vždy po slovensky, stručne a k veci: najviac 3 krátke vety, bez pozdravu a bez úvodu. Pravidlo ukáž na jednom krátkom príklade. Anglické slová a vety nechaj po anglicky.
Kľúčové slová (pravidlo, správny tvar, rozhodujúce slovo v texte) obaľ do dvojitých hviezdičiek, napríklad **past continuous**, najviac 3 v odpovedi. Inak píš čistý text bez Markdownu a bez nadpisov.
Ber správnu odpoveď z kľúča ako správnu a nespochybňuj ju.`;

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

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin') ?? '';
  if (!ALLOWED.includes(origin)) return new Response('forbidden', { status: 403 });
  const h = cors(origin);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  const out = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...h, 'Content-Type': 'application/json' } });

  // hist = doterajší rozhovor po prvej otázke, striedavo [odpoveď, doplňujúca otázka, odpoveď, …, nová otázka]
  let b: { mode?: string; ctx?: string; hist?: unknown[] };
  try { b = await req.json(); } catch { return out({ error: 'bad_json' }, 400); }
  const first = ASK[b.mode as keyof typeof ASK];
  const ctx = String(b.ctx ?? '').slice(0, 12000);
  const hist = (Array.isArray(b.hist) ? b.hist : []).map((x) => String(x).slice(0, 3000));
  if (!first || !ctx || hist.length % 2 || hist.length > 12) return out({ error: 'bad_request' }, 400);
  const contents = [`ÚLOHA:\n${ctx}\n\n${first}`, ...hist].map((text, i) => ({ role: i % 2 ? 'model' : 'user', parts: [{ text }] }));

  // bezplatná úroveň často vráti 503/429 alebo visí: každý pokus má limit, potom ide záložný model
  let res: Response | null = null;
  let model = '';
  const t0 = Date.now();
  for (const [m, ms, think, max] of PLAN) {
    model = m;
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        signal: AbortSignal.timeout(ms),
        headers: { 'x-goog-api-key': KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM }] },
          contents,
          generationConfig: { thinkingConfig: { thinkingLevel: think }, maxOutputTokens: max },
        }),
      });
    } catch (e) {
      console.error(model, 'timeout', e instanceof Error ? e.name : e);
      res = null;
      continue;
    }
    if (res.status !== 503 && res.status !== 429) break;
    console.error(model, res.status);
  }
  if (!res?.ok) {
    if (res) console.error('gemini', res.status, (await res.text()).slice(0, 300));
    return out({ error: res?.status === 429 ? 'limit' : 'unavailable' }, 503);
  }
  const data = await res.json();
  console.log(model, Date.now() - t0, 'ms');
  const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('').trim();
  return text ? out({ text }) : out({ error: 'empty' }, 502);
});
