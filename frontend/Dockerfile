# ── Stage 1: build ───────────────────────────────────────────────────────────
FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps

COPY . .

# VITE_* vars are baked in at build time — pass them as build args
ARG VITE_API_BASE_URL=/api
ARG VITE_BACKEND_ORIGIN
ARG VITE_CASHFREE_MODE=production
ARG VITE_GOOGLE_CLIENT_ID
ARG VITE_FACEBOOK_APP_ID
ARG VITE_DISCORD_CLIENT_ID
ARG VITE_DISCORD_REDIRECT_URI

ENV VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_BACKEND_ORIGIN=$VITE_BACKEND_ORIGIN \
    VITE_CASHFREE_MODE=$VITE_CASHFREE_MODE \
    VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID \
    VITE_FACEBOOK_APP_ID=$VITE_FACEBOOK_APP_ID \
    VITE_DISCORD_CLIENT_ID=$VITE_DISCORD_CLIENT_ID \
    VITE_DISCORD_REDIRECT_URI=$VITE_DISCORD_REDIRECT_URI

RUN npm run build

# ── Stage 2: serve static files via nginx ────────────────────────────────────
FROM nginx:1.27-alpine

COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx-spa.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
