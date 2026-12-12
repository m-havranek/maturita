// Vysvetlenie úlohy cez Gemini. Nasadené do Supabase projektu s GEMINI_API_KEY (ten istý ako druhy-mozog):
//   npx supabase functions deploy vysvetli --project-ref akqxhunpxyeoblkzdrpd --no-verify-jwt
// Appka nemá prihlásenie, takže chráni len Origin a dĺžka vstupu.
// ponytail: Origin sa dá sfalšovať mimo prehliadača; ak niekto začne míňať kvótu, pridať rate limit (tabuľka podľa IP).
const ALLOWED = ['https://m-havranek.github.io', 'http://localhost:8765', 'http://127.0.0.1:8765'];
const KEY = Deno.env.get('GEMINI_API_KEY') ?? '';
// natvrdo, nie GEMINI_MODEL: ten je spoločný s druhy-mozog; flash-lite robil vecné chyby v slovenskej gramatike
const MODEL = 'gemini-3.5-flash';

const SYSTEM = `Si trpezlivý doučovateľ, ktorý pomáha študentovi pripraviť sa na slovenskú maturitu (anglický jazyk úroveň B1/B2 a slovenský jazyk a literatúra).
Dostaneš úlohu tak, ako ju študent vidí v appke: zadanie, možnosti, jeho odpoveď, správnu odpoveď a krátke vysvetlenie z appky, prípadne aj text, ku ktorému úloha patrí.
Odpovedaj vždy po slovensky, jednoducho a konkrétne, najviac 6 viet. Pravidlo ukáž na príklade. Anglické slová a vety nechaj po anglicky.
Ber správnu odpoveď z kľúča ako správnu a nespochybňuj ju. Píš čistý text bez Markdownu, bez nadpisov a bez hviezdičiek.`;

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

  // bezplatná úroveň často vráti 503/429; dva rýchle pokusy navyše
  let res!: Response;
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((r) => setTimeout(r, 1000 * i));
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents,
        generationConfig: { thinkingConfig: { thinkingLevel: 'minimal' }, maxOutputTokens: 800 },
      }),
    });
    if (res.status !== 503 && res.status !== 429) break;
  }
  if (!res.ok) {
    console.error('gemini', res.status, (await res.text()).slice(0, 300));
    return out({ error: res.status === 429 ? 'limit' : 'unavailable' }, 503);
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('').trim();
  return text ? out({ text }) : out({ error: 'empty' }, 502);
});
