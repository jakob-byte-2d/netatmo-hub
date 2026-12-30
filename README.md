# Netatmo-huben

Viser målingene fra egen Netatmo-værstasjon: ute, inne, regn og vind, med historikk.

- **Henting:** databasen kaller Supabase-funksjonen `netatmo-hent` hvert 10. minutt (`supabase/netatmo_cron.sql`). Den henter fra Netatmos API og lagrer nye målinger.
- **Lagring:** skjemaet `netatmo` i Supabase-prosjektet «Alt mulig» (`supabase/netatmo_opprett.sql`).
- **Visning:** `nettside/`, ren HTML og JavaScript uten byggesteg. Publiseres til GitHub Pages ved push til `main`.

Siden har ingen innlogging. Alle med adressen kan se målingene, også de innendørs.

## Nøkler

Legges bare inn i Supabase under Edge Functions → Secrets, **aldri i dette repoet**:
`NETATMO_CLIENT_ID`, `NETATMO_CLIENT_SECRET` og `NETATMO_REFRESH_TOKEN`.

Netatmo gir et nytt refresh token hver gang det brukes. Det nyeste ligger kryptert i Supabase Vault (`netatmo_token`), så verdien i Secrets brukes bare første gang.
Står det `token_ugyldig` i `netatmo.tilstand`: lag et nytt token på dev.netatmo.com med `read_station` og bytt ut `NETATMO_REFRESH_TOKEN`. Funksjonen oppdager det selv.

## Utvikling

`npm test` kjører testene. `npm start` viser siden på http://localhost:8080. Legg til `?demo` for oppdiktede data.
