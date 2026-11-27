#!/bin/bash
# P04 · Sitio estático en S3 con política de solo lectura y ciclo de vida.  Uso: ./p04.sh crear | publicar | ciclo
set -euo pipefail; cd "$(dirname "$0")"; source comun.sh
B=biblioteca-up-sitio-$CUENTA; URL="http://$B.s3-website.$REGION.amazonaws.com"
case "${1:-}" in
crear)
  aws s3api create-bucket --bucket $B --create-bucket-configuration LocationConstraint=$REGION >/dev/null
  aws s3api put-bucket-tagging --bucket $B --tagging "TagSet=[$TAGS]"
  echo "== $(t) Bucket $B; bloqueo de acceso público por omisión:"; aws s3api get-public-access-block --bucket $B --query PublicAccessBlockConfiguration --output yaml
  mkdir -p /tmp/sitio/publico
  cat > /tmp/sitio/publico/index.html <<'H'
<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Biblio · Biblioteca FI Los Mochis</title>
<body style="font-family:system-ui;max-width:44em;margin:2em auto;padding:0 1em;color:#1b2a4a">
<img src="portada.svg" alt="" width="120" style="float:right">
<h1>Sistema de Préstamos de Biblioteca</h1>
<p>Consulta el catálogo, aparta libros y recibe avisos de devolución.</p>
<h2>Horario</h2><p>Lunes a viernes de 7:00 a 20:00.</p>
<h2>Reglas de préstamo</h2><ul><li>Hasta 3 libros a la vez.</li><li>7 días de préstamo, renovable una vez.</li><li>Sanción por cada día de retraso.</li></ul>
<p>Proyecto del equipo <b>Up</b> · Cómputo en la Nube · Grupo 503 · UAS FI Los Mochis.</p></body></html>
H
  cat > /tmp/sitio/publico/portada.svg <<'S'
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160"><rect width="120" height="160" rx="6" fill="#1b2a4a"/><rect x="12" y="20" width="96" height="6" fill="#f2b632"/><text x="60" y="90" font-family="sans-serif" font-size="22" fill="#fff" text-anchor="middle">Biblio</text><text x="60" y="115" font-family="sans-serif" font-size="11" fill="#f2b632" text-anchor="middle">equipo Up</text></svg>
S
  aws s3 cp /tmp/sitio/publico/ s3://$B/publico/ --recursive --quiet
  aws s3api put-bucket-website --bucket $B --website-configuration '{"IndexDocument":{"Suffix":"index.html"}}'
  sleep 5; echo "== $(t) Antes de publicar: $URL/publico/index.html -> $(curl -s -o /tmp/r.xml -w 'HTTP %{http_code}' $URL/publico/index.html) $(grep -o '<Code>[^<]*' /tmp/r.xml | head -1)" ;;
publicar)
  aws s3api put-public-access-block --bucket $B --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=false,RestrictPublicBuckets=false
  cat > /tmp/politica-sitio.json <<J
{"Version":"2012-10-17","Statement":[{"Sid":"LecturaPublicaSoloDelSitio","Effect":"Allow","Principal":"*","Action":"s3:GetObject","Resource":"arn:aws:s3:::$B/publico/*"}]}
J
  aws s3api put-bucket-policy --bucket $B --policy file:///tmp/politica-sitio.json
  aws s3api put-bucket-website --bucket $B --website-configuration '{"IndexDocument":{"Suffix":"index.html"}}'
  sleep 5; echo "== $(t) Después: $URL/publico/index.html -> $(curl -s -o /dev/null -w 'HTTP %{http_code}, %{size_download} bytes' $URL/publico/index.html)"
  echo "   Fuera de publico/: $URL/otro.txt -> $(curl -s -o /dev/null -w 'HTTP %{http_code}' $URL/otro.txt)"
  aws s3api get-bucket-policy --bucket $B --query Policy --output text | jq . ;;
ciclo)
  aws s3api put-bucket-lifecycle-configuration --bucket $B --lifecycle-configuration '{"Rules":[{"ID":"a-intelligent-tiering-baja-tras-30-dias-sin-acceso","Status":"Enabled","Filter":{"Prefix":"publico/"},"Transitions":[{"Days":0,"StorageClass":"INTELLIGENT_TIERING"}]}]}'
  echo "== $(t) Regla de ciclo de vida"; aws s3api get-bucket-lifecycle-configuration --bucket $B --output yaml ;;
*) echo "Uso: $0 crear | publicar | ciclo"; exit 1 ;;
esac
