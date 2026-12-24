FROM golang:1.27-bookworm AS api-build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY cmd/soundstage ./cmd/soundstage
COPY internal ./internal
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/soundstage ./cmd/soundstage

FROM debian:bookworm-slim AS api
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tzdata && rm -rf /var/lib/apt/lists/* \
    && useradd --uid 1000 --create-home app && mkdir -p /app/media && chown app:app /app/media
WORKDIR /app
COPY --from=api-build /out/soundstage /usr/local/bin/soundstage
USER app
CMD ["soundstage","judge"]

FROM node:24-bookworm-slim AS ui
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY index.html ./
COPY src ./src
COPY desktop ./desktop
COPY shared ./shared
COPY tests ./tests
COPY tsconfig.json ./tsconfig.json
COPY public ./public
COPY scripts/build.ts ./scripts/build.ts
RUN npm run build:web

FROM nginx:alpine AS gateway
COPY --from=ui /app/web-dist/ /srv/site/
COPY deploy/default.conf.template /etc/nginx/templates/default.conf.template
COPY deploy/forward.conf /etc/nginx/forward.conf
