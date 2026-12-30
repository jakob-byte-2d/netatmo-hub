-- Grunnlag for overvannsanalyse: regnmåleren med full oppløsning (om lag 5 minutter). IVF-verdiene for Blindern (SN18701) er en fil,
-- hentet 30.12.2026 fra https://rim.k8s.met.no/api/v2/ivf/values?stationids=18701&unit=mm (Norsk klimaservicesenter). Frost v0 har dem ikke lenger.
create table netatmo.regn_fin (tid timestamptz primary key, mm real not null);
comment on table netatmo.regn_fin is 'Regn per intervall fra Netatmo med scale=max. Bare intervaller med regn. tid er tidspunktet Netatmo oppgir.';

alter table netatmo.regn_fin enable row level security;

-- Hentingen fortsetter der den slapp, med ett døgns overlapp.
create function public.netatmo_regn_fin_start() returns bigint
language sql stable security definer set search_path to '' as $$
  select extract(epoch from coalesce((select max(tid) - interval '1 day' from netatmo.regn_fin),
    (select min(x.tid) from netatmo.malinger x join netatmo.moduler m on m.id = x.modul where m.type = 'NAModule3')))::bigint
$$;

create function public.netatmo_regn_fin_lagre(p_punkter jsonb) returns integer
language plpgsql security definer set search_path to '' as $$
declare v_antall integer;
begin
  insert into netatmo.regn_fin (tid, mm) select to_timestamp(k.tid), k.mm from jsonb_to_recordset(p_punkter) as k(tid bigint, mm real) where k.mm > 0
  on conflict (tid) do update set mm = excluded.mm;
  get diagnostics v_antall = row_count;
  return v_antall;
end $$;

-- Kjøres for hånd: select netatmo.hent_finregn();
create function netatmo.hent_finregn() returns bigint
language sql security definer set search_path to '' as $$
  select net.http_post(
    url := 'https://xgijzzboplladoshjhek.supabase.co/functions/v1/netatmo-hent',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-netatmo-cron', (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'netatmo_cron')),
    body := '{"finregn": true}'::jsonb, timeout_milliseconds := 140000)
$$;

revoke all on function netatmo.hent_finregn() from public;
revoke all on function public.netatmo_regn_fin_start(), public.netatmo_regn_fin_lagre(jsonb) from public, anon, authenticated;
grant execute on function public.netatmo_regn_fin_start(), public.netatmo_regn_fin_lagre(jsonb) to service_role;
