FROM node:24-bookworm-slim

WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
RUN npm ci

COPY app ./app
COPY components ./components
COPY features ./features
COPY lib ./lib
COPY public ./public
COPY next.config.ts postcss.config.mjs tsconfig.json THIRD-PARTY-NOTICES.md ./

EXPOSE 3000
CMD ["npm", "run", "dev", "--", "--hostname", "0.0.0.0"]
