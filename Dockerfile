# Práctica 10 · Imagen de contenedor del Sistema de Préstamos de Biblioteca (equipo Up).
# Construir:  docker build -t biblioteca-up:1.0.0 .
# Ejecutar:   docker compose up   (levanta la app y un MySQL local, ver docker-compose.yml)

# Imagen base oficial y ligera: Node 22 (la versión que pide package.json) sobre Debian slim.
FROM node:22-bookworm-slim

# Ejecuta en modo producción: npm omite las dependencias de desarrollo (PGlite).
ENV NODE_ENV=production
# Dentro del contenedor la app escucha en todas las interfaces y en un puerto no privilegiado.
ENV HOST=0.0.0.0
ENV PORT=3000

# Carpeta de trabajo de la aplicación.
WORKDIR /app

# Primero solo los manifiestos: si el código cambia pero las dependencias no,
# Docker reutiliza esta capa y no vuelve a instalar todo.
COPY package.json package-lock.json ./

# Instalación exacta según package-lock.json, sin dependencias de desarrollo,
# y limpieza de la caché de npm para que la imagen pese menos.
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# Después el código. Solo lo que el servidor publica o ejecuta; las pruebas
# y lo que excluye .dockerignore no entran a la imagen.
COPY index.html ./
COPY assets ./assets
COPY server ./server

# Las pruebas de la API no se necesitan en producción.
RUN rm -rf server/test

# Usuario sin privilegios que ya trae la imagen oficial: nunca correr como root.
USER node

# Puerto que expone el contenedor; el balanceador apunta aquí.
EXPOSE 3000

# Revisión de salud del propio contenedor contra la misma ruta que usa el balanceador.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/salud').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Comando de arranque: el mismo que npm start, sin npm de intermediario
# para que las señales de apagado (SIGTERM) lleguen directo a Node.
CMD ["node", "server/index.js"]
