# Build stage: on the build machine's own platform. The output is static files, the same for every architecture;
# building per target ran npm ci + ng build under QEMU for arm64, which hung the push step until the 6 h job limit.
FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && rm -f dist/web/browser/config.json

# Runtime: unprivileged nginx (listens on 8080, runs as uid 101)
FROM nginxinc/nginx-unprivileged:1.29-alpine
# Pick up Alpine security fixes newer than the base image; make the runtime-config dir writable by nginx
USER root
RUN apk upgrade --no-cache && mkdir -p /usr/share/nginx/config && chown 101:101 /usr/share/nginx/config
USER 101
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --chmod=0555 nginx/40-nuzul-config.sh /docker-entrypoint.d/40-nuzul-config.sh
COPY --from=build /app/dist/web/browser /usr/share/nginx/html
EXPOSE 8080
