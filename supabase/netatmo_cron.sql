-- Hvert 10. minutt. Kjøres når netatmo-hent er rullet ut.
select cron.schedule('netatmo-hent', '3-59/10 * * * *', 'select netatmo.kjor()');
-- Blindern én gang i timen, når timesverdiene fra MET er klare.
select cron.schedule('netatmo-blindern', '23 * * * *', 'select netatmo.hent_blindern()');
