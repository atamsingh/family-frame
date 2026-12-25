# One container for everywhere. It keeps nothing itself: all state is in the database at DATABASE_URL.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY vite.config.ts tsconfig.json ./
COPY src src
COPY themes themes
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src src
COPY modules modules
COPY themes themes
COPY --from=build /app/dist dist
USER node
EXPOSE 4800
# Not through npm, so the stop signal reaches the app and modules can shut down cleanly.
CMD ["node", "--import", "tsx", "src/server/main.ts"]
