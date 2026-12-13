# Our own Telegram Bot API server (M5 phase 5, ADR-063): files up to 2 GB instead
# of the cloud API's 20 MB. There is no official image, so it is built from
# tdlib/telegram-bot-api at a pinned commit. In `--local` mode the server
# answers getFile with a path on its disk and serves no files, so nginx in the
# same container serves that folder on the private network, only to callers
# that send the bot token in `X-Bot-Token` (as the cloud's file URL requires it).
FROM alpine:3.22 AS build
RUN apk add --no-cache alpine-sdk linux-headers git zlib-dev openssl-dev gperf cmake
# Bot API 10.5 (2026-11-22).
ARG BOT_API_COMMIT=5df614c91dab8662cfbb24a501ec89949fdcfebb
RUN git clone https://github.com/tdlib/telegram-bot-api.git /src \
 && cd /src && git checkout "$BOT_API_COMMIT" && git submodule update --init --recursive
WORKDIR /src/build
RUN cmake -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX:PATH=/usr/local .. \
 && cmake --build . --target install -j"$(nproc)" \
 && strip /usr/local/bin/telegram-bot-api

FROM nginx:1.28-alpine
RUN apk add --no-cache libstdc++ openssl zlib su-exec \
 && addgroup -S botapi && adduser -S -G botapi -H botapi \
 && mkdir -p /var/lib/telegram-bot-api /tmp/telegram-bot-api \
 && chown -R botapi:botapi /var/lib/telegram-bot-api /tmp/telegram-bot-api /etc/nginx/conf.d \
 && rm -f /etc/nginx/conf.d/default.conf
COPY --from=build /usr/local/bin/telegram-bot-api /usr/local/bin/telegram-bot-api
COPY nginx.conf /etc/nginx/nginx.conf
COPY files.conf.template /etc/nginx/templates/default.conf.template
COPY run.sh /usr/local/bin/run-bot-api
RUN chmod 0755 /usr/local/bin/run-bot-api
# Only the token is substituted into the nginx config.
ENV NGINX_ENVSUBST_FILTER=^TELEGRAM_BOT_TOKEN$
# State lives in /var/lib/telegram-bot-api: a named volume in Compose, a Railway
# volume on Railway. No VOLUME instruction: Railway refuses Dockerfiles that have one.
# 8081: Bot API (the worker's TELEGRAM_API_ROOT); 8082: files (TELEGRAM_FILE_ROOT).
EXPOSE 8081 8082
CMD ["/usr/local/bin/run-bot-api"]
