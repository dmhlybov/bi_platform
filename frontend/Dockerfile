# Frontend (Vite/React) image. Build from repo root: docker build -f frontend/Dockerfile .
# Stage 1: build (yarn)
FROM node:20-alpine AS builder

WORKDIR /app

COPY frontend/package.json frontend/yarn.lock* ./
RUN yarn install --frozen-lockfile 2>/dev/null || yarn install

COPY frontend .
# Build-time API base URL (e.g. https://api.example.com)
ARG VITE_API_URL=
ENV VITE_API_URL=${VITE_API_URL}

RUN yarn build

# Stage 2: serve with nginx
FROM nginx:alpine

RUN rm -f /etc/nginx/conf.d/default.conf
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf

COPY --from=builder /app/dist /usr/share/nginx/html

# Default: serve on 80; API is typically on another host/port or behind same nginx
EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
