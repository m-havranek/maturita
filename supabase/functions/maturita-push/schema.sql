-- Pripomienky „Urob si dnešný kurz“ cez Web Push (aj iPhone s appkou na ploche, iOS 16.4+).
-- Spustené raz: npx supabase db query --remote -f supabase/functions/maturita-push/schema.sql
-- Bez RLS politík = do tabuľky vidí len service role, teda edge funkcia maturita-push.
create table if not exists public.maturita_push(
  endpoint text primary key,
  sub jsonb not null,
  den date,              -- posledný deň, keď sa učil (čas v Bratislave)
  ozn date,              -- posledný deň, keď dostal pripomienku
  due int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.maturita_push enable row level security;

-- Každú celú hodinu; funkcia pošle len o 17:00 v Bratislave (tak to sedí aj pri letnom čase).
-- Heslo pre cron je vo Vault aj v secrets funkcie (CRON_SECRET).
select cron.unschedule('maturita-push') where exists (select 1 from cron.job where jobname = 'maturita-push');
select cron.schedule('maturita-push', '0 * * * *', $$
  select net.http_post(
    url := 'https://akqxhunpxyeoblkzdrpd.supabase.co/functions/v1/maturita-push',
    headers := jsonb_build_object('content-type', 'application/json',
      'x-cron', (select decrypted_secret from vault.decrypted_secrets where name = 'maturita_push_cron')),
    body := '{"a":"send"}'::jsonb)
$$);
