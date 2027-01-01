#!/bin/sh
# hPanel custom cron. No secrets in the command line, web root or inherited app environment.
set -eu
umask 077
PATH=/usr/bin:/bin
export PATH
root="$HOME/.config/staypunch360"
config="$root/cron.env"
[ "$(stat -c '%u:%a' "$root")" = "$(id -u):700" ] || exit 1
[ -f "$config" ] && [ ! -L "$config" ] && [ "$(stat -c '%u:%a' "$config")" = "$(id -u):600" ] || exit 1
cd "$root/app"
exec env -i PATH="$PATH" HOME="$HOME" NODE_ENV=production \
  timeout -k 5s 110s "$root/node" --env-file="$config" --import tsx scripts/deliver-email.ts
