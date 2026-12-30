# Netatmo-huben

Svar og tekster på norsk. Se README.md for oppbygning.

- «Alt mulig» deles med Hjemmehub, hage, budsjett m.m. Endre bare skjemaet `netatmo` og funksjonene `public.netatmo_*`.
- Jakob valgte 30.12.2026 at siden ikke skal ha innlogging. Bare `netatmo_naa` og `netatmo_historikk` er åpne for alle. De skal aldri gi ut MAC-adresser, sted eller feilkoder.
- Repoet er åpent: ingen nøkler, adresser eller ekte målinger her.
- `netatmo-hent` har verify_jwt av med vilje. Den sjekker nøkkelen fra cron-jobben med `netatmo_start()`.
- Et nytt refresh token må lagres før noe annet gjøres. Det gamle er dødt.
- Netatmo gir vind i km/t. Siden viser m/s. `sum_rain_24` behandles som summen siden midnatt.
- Er databasen endret, legg SQL-en i `supabase/`. Kjør `npm test` før push.
