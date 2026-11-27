#!/bin/bash
# P10: ejecutar la imagen publicada en ECR junto a un MySQL desechable (como docker-compose.yml)
set -e
R=596639492392.dkr.ecr.us-east-2.amazonaws.com/biblioteca-up:1.0.0
aws ecr get-login-password | docker login --username AWS --password-stdin ${R%%/*} >/dev/null
docker pull -q $R
docker rm -f p10-app p10-db >/dev/null 2>&1 || true
docker network create p10 >/dev/null 2>&1 || true
docker run -d --name p10-db --network p10 -e MYSQL_ROOT_PASSWORD=raiz-local -e MYSQL_DATABASE=biblioteca \
  -e MYSQL_USER=biblioteca_app -e MYSQL_PASSWORD=clave-local mysql:8.4 >/dev/null
echo "Esperando a MySQL..."
until docker exec p10-db mysql -ubiblioteca_app -pclave-local -h127.0.0.1 -e 'SELECT 1' biblioteca >/dev/null 2>&1; do sleep 3; done
docker run -d --name p10-app --network p10 -p 3000:3000 -e NODE_ENV=development -e HOST=0.0.0.0 \
  -e APP_URL=http://localhost:3000 -e APP_TIMEZONE=America/Mazatlan \
  -e DATABASE_URL=mysql://biblioteca_app:clave-local@p10-db:3306/biblioteca -e SETUP_TOKEN=codigo-local $R >/dev/null
sleep 10
docker images $R --format 'Imagen: {{.Repository}}:{{.Tag}}  tamaño {{.Size}}'
docker ps --filter name=p10 --format '{{.Names}}  {{.Image}}  {{.Status}}  {{.Ports}}'
echo -n "GET /salud -> "; curl -s localhost:3000/salud; echo
echo -n "GET /      -> "; curl -s -o /dev/null -w 'HTTP %{http_code}, %{size_download} bytes\n' localhost:3000/
docker logs p10-app 2>&1 | tail -3 | cut -c1-160
