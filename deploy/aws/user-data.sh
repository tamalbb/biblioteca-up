#!/bin/bash
# Datos de usuario para plantilla-servidor-biblioteca (Ubuntu, x86_64).
# Cada instancia nueva instala y arranca la versión indicada en S3.
set -euxo pipefail

REGION="us-east-2"
BUCKET="biblioteca-up-596639492392"
RELEASE_KEY="releases/actual.tar.gz"
SECRET_ID="biblioteca/produccion"
NODE_MAJOR="22"

export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ca-certificates curl jq unzip xz-utils

workdir="$(mktemp -d)"
cd "$workdir"

curl -fsSL "https://awscli.amazonaws.com/awscli-exe-linux-x86_64.zip" -o awscli.zip
unzip -q awscli.zip
./aws/install --update

# Node LTS, verificado con las sumas publicadas por nodejs.org.
base="https://nodejs.org/dist/latest-v${NODE_MAJOR}.x"
curl -fsSL "$base/SHASUMS256.txt" -o SHASUMS256.txt
file="$(awk '/linux-x64\.tar\.xz$/ {print $2}' SHASUMS256.txt)"
curl -fsSL "$base/$file" -o "$file"
grep " $file\$" SHASUMS256.txt | sha256sum -c -
tar -xJf "$file" -C /usr/local --strip-components=1

id biblioteca >/dev/null 2>&1 || useradd --system --home-dir /opt/biblioteca --shell /usr/sbin/nologin biblioteca
release="/opt/biblioteca/releases/$(date +%Y%m%d%H%M%S)"
mkdir -p "$release" /etc/biblioteca

aws s3 cp "s3://$BUCKET/$RELEASE_KEY" release.tar.gz --region "$REGION"
tar -xzf release.tar.gz -C "$release"
(cd "$release" && npm ci --omit=dev --no-audit --no-fund)
ln -sfn "$release" /opt/biblioteca/actual
chown -R root:root /opt/biblioteca
chmod -R a+rX /opt/biblioteca

# Las claves se leen al arrancar y solo quedan en un archivo protegido.
umask 077
aws secretsmanager get-secret-value --secret-id "$SECRET_ID" --region "$REGION" --query SecretString --output text \
  | jq -r 'to_entries[] | "\(.key)=\(.value | tostring | @json)"' > /etc/biblioteca/biblioteca.env
chown root:biblioteca /etc/biblioteca/biblioteca.env
chmod 640 /etc/biblioteca/biblioteca.env
chmod 750 /etc/biblioteca
chown root:biblioteca /etc/biblioteca

install -m 644 "$release/deploy/aws/biblioteca.service" /etc/systemd/system/biblioteca.service
systemctl daemon-reload
systemctl enable --now biblioteca.service

cd /
rm -rf "$workdir"
