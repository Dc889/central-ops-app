FROM node:22-alpine

WORKDIR /app
ENV CONTROL_HOST=0.0.0.0 \
    CONTROL_PORT=8095 \
    INTERVAL_MS=2000

COPY collector.mjs /app/collector.mjs

RUN mkdir -p /data && chown node:node /data

USER node
EXPOSE 8095

HEALTHCHECK --interval=10s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.CONTROL_PORT + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "/app/collector.mjs"]
