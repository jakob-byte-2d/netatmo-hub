# Netatmo-huben

Svar og tekster på norsk. Se README.md for oppbygning.

Siden ligger på https://netatmo.byte2d.no (GitHub Pages, eget domene siden 30.12.2026). Push til `main` publiserer.

- «Alt mulig» deles med Hjemmehub, hage, budsjett m.m. Endre bare skjemaet `netatmo` og funksjonene `public.netatmo_*`.
- Jakob valgte 30.12.2026 at siden ikke skal ha innlogging. Bare `netatmo_naa`, `netatmo_alt` og `netatmo_historikk` (ikke lenger i bruk på siden) er åpne for alle. De skal aldri gi ut MAC-adresser, sted eller feilkoder.
- Jakob ville 30.12.2026 bare ha utvendige målinger på siden. Innemålingene samles fortsatt inn, men de åpne funksjonene skal aldri gi dem ut. Unntaket er lufttrykket, som kommer fra innemodulen.
- Repoet er åpent: ingen nøkler, adresser eller ekte målinger her.
- `netatmo-hent` har verify_jwt av med vilje. Den sjekker nøkkelen fra cron-jobben med `netatmo_start()`.
- Et nytt refresh token må lagres før noe annet gjøres. Det gamle er dødt.
- Netatmo gir vind i km/t. Siden viser m/s. `sum_rain_24` behandles som summen siden midnatt.
- Blindern ligger i `netatmo.moduler` som typene `MET` og `METREGN`. `netatmo_historikk` og `netatmo_naa` i `supabase/netatmo_blindern.sql` erstatter dem i `netatmo_opprett.sql`.
- Sammenligningen bruker bare timer der begge har målt. MET skal krediteres på siden (CC BY 4.0).
- Er databasen endret, legg SQL-en i `supabase/`. Kjør `npm test` før push.
- `netatmo-husk` (verify_jwt av) legger frost og vanning i `hjem.oppgaver`, på bestilling fra Jakob 30.12.2026. Den skal bare endre rader som står i `netatmo.husk`, og aldri skjemaet `hjem`. Stedet ligger i `netatmo.husk_valg`, ikke i repoet.
- Dashbordet med stor graf, regnhendelser, hyetogram og IVF er bestilt og godkjent av Jakob 30.12.2026. Avrenningskalkulator er strøket.
- Gjentaksintervall leses av de offisielle kurvene for Blindern. Lag aldri egne IVF-kurver av målingene hjemme, serien er for kort. 5 minutter er for lavt anslått.
- Stedet til værvarselet er avrundet og ligger bare i `netatmo.husk_valg`. `netatmo_alt` skal ikke gi det ut.
