FROM node:22-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY index.html ./
COPY assets ./assets
COPY server ./server

USER node
EXPOSE 3000
CMD ["node", "server/index.js"]
