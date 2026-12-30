-- Import av gamle målinger fra Netatmo. Bare for hentefunksjonen (service_role).
create function public.netatmo_forste(p_netatmo_id text) returns bigint
language sql stable security definer set search_path to '' as $$
  select extract(epoch from min(x.tid))::bigint from netatmo.malinger x join netatmo.moduler m on m.id = x.modul where m.netatmo_id = p_netatmo_id
$$;

create function public.netatmo_etterfyll(p_netatmo_id text, p_punkter jsonb) returns integer
language plpgsql security definer set search_path to '' as $$
declare v_antall integer;
begin
  insert into netatmo.malinger (modul, tid, temp, fukt, co2, stoy, trykk, regn_dag, vind, vind_retning, kast, kast_retning)
    select m.id, to_timestamp(k.tid), k.temp, k.fukt, k.co2, k.stoy, k.trykk, k.regn_dag, k.vind, k.vind_retning, k.kast, k.kast_retning
    from netatmo.moduler m
    cross join jsonb_to_recordset(p_punkter) as k(tid bigint, temp real, fukt real, co2 real, stoy real, trykk real, regn_dag real,
      vind real, vind_retning real, kast real, kast_retning real)
    where m.netatmo_id = p_netatmo_id
  on conflict (modul, tid) do nothing;
  get diagnostics v_antall = row_count;
  return v_antall;
end $$;

revoke all on function public.netatmo_forste(text), public.netatmo_etterfyll(text, jsonb) from public, anon, authenticated;
grant execute on function public.netatmo_forste(text), public.netatmo_etterfyll(text, jsonb) to service_role;

-- Starter importen for én modultype: NAMain, NAModule1 (ute), NAModule2 (vind), NAModule3 (regn) eller NAModule4 (ekstra inne).
create function netatmo.importer(p_type text) returns bigint
language sql security definer set search_path to '' as $$
  select net.http_post(
    url := 'https://xgijzzboplladoshjhek.supabase.co/functions/v1/netatmo-hent',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-netatmo-cron', (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'netatmo_cron')),
    body := jsonb_build_object('etterfyll', p_type), timeout_milliseconds := 120000)
$$;
revoke all on function netatmo.importer(text) from public;
