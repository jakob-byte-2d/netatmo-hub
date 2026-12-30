-- Hvert 10. minutt. Kjøres når netatmo-hent er rullet ut.
select cron.schedule('netatmo-hent', '3-59/10 * * * *', 'select netatmo.kjor()');
