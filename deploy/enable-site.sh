#!/bin/bash
# Host must already have Apache proxy_http, headers, rewrite, SSL, and Certbot configured.
set -euo pipefail
cd "$(dirname "$0")"
domain=rust.leadstasker.online
curl -fsS http://127.0.0.1:4178/api/health
apache2ctl configtest
enable_site(){
  local name="$1"
  local config=/etc/apache2/sites-available/$name.conf
  test ! -e "$config"
  install -m 0644 "$name.conf" "$config"
  a2ensite "$name.conf"
  if ! apache2ctl configtest || ! systemctl reload apache2; then
    a2dissite "$name.conf"
    exit 1
  fi
}
install -d -m 0755 /var/www/leadssync-acme/.well-known/acme-challenge
enable_site leadssync-http
certbot certonly --webroot -w /var/www/leadssync-acme -d "$domain" --cert-name "$domain" --non-interactive --keep-until-expiring --deploy-hook "apache2ctl configtest && systemctl reload apache2"
enable_site leadssync-ssl
curl --retry 4 --retry-delay 1 -fsS "https://$domain/api/health"
