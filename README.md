# Netatmo-huben

Siden: https://netatmo.byte2d.no

Viser målingene fra egen Netatmo-værstasjon: temperatur ute, regn, vind og lufttrykk, med historikk. Innemålingene lagres, men vises ikke.

- **Henting:** databasen kaller Supabase-funksjonen `netatmo-hent` hvert 10. minutt (`supabase/netatmo_cron.sql`). Den henter fra Netatmos API og lagrer nye målinger.
- **Lagring:** skjemaet `netatmo` i Supabase-prosjektet «Alt mulig» (`supabase/netatmo_opprett.sql`).
- **Gamle målinger:** importert fra Netatmo 30.12.2026, tilbake til 21.04.2026, som halvtimer (`supabase/netatmo_etterfyll.sql`). `select netatmo.importer('NAModule1')` henter det som er eldre enn den første målingen for en modultype.
- **Blindern:** `netatmo-blindern` henter timesverdier for SN18700 fra [Frost](https://frost.met.no/) (MET Norge) én gang i timen (`supabase/netatmo_blindern.sql`). Første gang hentes alt tilbake til egne målinger. Nøkkelen er `FROST_CLIENT_ID` i Supabase.
- **Huskelisten i Hjemmehub:** `netatmo-husk` ser to ganger om dagen på varselet fra [MET Norge](https://api.met.no/) og egne målinger, og legger frost og vanning i huskelisten (`supabase/netatmo_husk.sql`).
  Grensene står i `netatmo.husk_valg` og kan endres der uten ny utrulling. Reglene ligger i `supabase/functions/netatmo-husk/husk.js`.
- **Regn hvert 5. minutt:** `netatmo.regn_fin`, hentet sammen med de andre målingene (`supabase/netatmo_overvann.sql`).
- **Værvarsel:** fra MET Norge, hentet av `netatmo-blindern` én gang i timen til `netatmo.varsel`.
- **Data til siden:** `netatmo.lag_side()` samler alt i én rad etter hver henting, og siden leser den med `netatmo_alt` (`supabase/netatmo_dashboard.sql`).
- **IVF:** `nettside/ivf.json` er de offisielle verdiene for Blindern (SN18701, 1968–2025) fra Norsk klimaservicesenter, i mm per varighet og gjentaksintervall. Hentet 30.12.2026.
- **Visning:** `nettside/`, ren HTML og JavaScript uten byggesteg. Forhåndsvis med `npm start` og `?demo` (`?demo&langt` gir mer enn ett år). Publiseres til GitHub Pages ved push til `main`.
- **App på startskjermen:** `nettside/manifest.webmanifest` og `nettside/ikoner/` gjør at siden kan installeres fra Chrome på Android.

Siden har ingen innlogging. Alle med adressen kan se de utvendige målingene. Innemålingene gis aldri ut av databasen, bortsett fra lufttrykket.

## Nøkler

Legges bare inn i Supabase under Edge Functions → Secrets, **aldri i dette repoet**:
`NETATMO_CLIENT_ID`, `NETATMO_CLIENT_SECRET`, `NETATMO_REFRESH_TOKEN` og `FROST_CLIENT_ID`.

Netatmo gir et nytt refresh token hver gang det brukes. Det nyeste ligger kryptert i Supabase Vault (`netatmo_token`), så verdien i Secrets brukes bare første gang.
Står det `token_ugyldig` i `netatmo.tilstand`: lag et nytt token på dev.netatmo.com med `read_station` og bytt ut `NETATMO_REFRESH_TOKEN`. Funksjonen oppdager det selv.

## Utvikling

`npm test` kjører testene. `npm start` viser siden på http://localhost:8080. Legg til `?demo` for oppdiktede data.
