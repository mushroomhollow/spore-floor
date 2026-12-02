# Spore Floor is a static site - no build step, no runtime dependencies, no
# backend. The image is nginx plus the four source files, and nothing else.

FROM nginx:1.27-alpine

LABEL org.opencontainers.image.title="Spore Floor" \
      org.opencontainers.image.description="Drag-and-drop house layout builder" \
      org.opencontainers.image.licenses="Unlicense" \
      org.opencontainers.image.source="https://github.com/mushroomhollow/spore-floor"

COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf

COPY index.html styles.css /usr/share/nginx/html/
COPY js/                   /usr/share/nginx/html/js/

EXPOSE 80

# Uses busybox wget, which ships with the alpine base image.
HEALTHCHECK --interval=30s --timeout=3s --start-period=3s --retries=3 \
  CMD wget -qO- http://127.0.0.1/healthz >/dev/null 2>&1 || exit 1
