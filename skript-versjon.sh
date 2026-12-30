#!/bin/sh
# Merker filene med versjonen, så nettleseren aldri blander gamle og nye filer. Brukes av publiser.yml: skript-versjon.sh <mappe> <versjon>
set -e
sed -i -E "s#(href|src)=\"(stil\.css|app\.js)\"#\1=\"\2?v=$2\"#" "$1/index.html"
sed -i -E "s#(from |import\()\"\./([a-z]+\.js)\"#\1\"./\2?v=$2\"#" "$1"/*.js
printf '{"versjon":"%s"}' "$2" > "$1/versjon.json"
