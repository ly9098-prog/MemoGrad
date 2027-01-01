# Stage 1: Build dependencies
FROM python:3.11-slim AS builder

WORKDIR /app
# Keep the Aliyun mirror as the local default; GitHub-hosted runners override
# PIP_INDEX_URL with https://pypi.org/simple/ because Aliyun can time out there.
ARG PIP_INDEX_URL=https://mirrors.aliyun.com/pypi/simple/
ARG PIP_TIMEOUT=120
ARG PIP_RETRIES=5
# requirements.lock is resolved for Python 3.11 / linux from requirements.txt
# (uv pip compile requirements.txt --python-version 3.11 --python-platform linux
#  --generate-hashes -o requirements.lock); pip refuses any file whose hash differs.
COPY requirements.txt requirements.lock ./
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install --timeout="${PIP_TIMEOUT}" --retries="${PIP_RETRIES}" --user \
      -i "${PIP_INDEX_URL}" --require-hashes --no-deps -r requirements.lock

# Local development keeps the optional OCR runtime available by default. Cloud
# production sets INSTALL_OCR=false because OCR is provided by the remote API.
ARG INSTALL_OCR=true
COPY requirements-ocr.txt .
RUN --mount=type=cache,target=/root/.cache/pip \
    if [ "$INSTALL_OCR" = "true" ]; then \
      pip install --timeout="${PIP_TIMEOUT}" --retries="${PIP_RETRIES}" --user \
        -i "${PIP_INDEX_URL}" -r requirements-ocr.txt && \
      pip install --timeout="${PIP_TIMEOUT}" --retries="${PIP_RETRIES}" --user \
        -i "${PIP_INDEX_URL}" --no-deps paddleocr; \
    else \
      echo "Skipping optional OCR dependencies (INSTALL_OCR=$INSTALL_OCR)"; \
    fi

# Stage 2: Runtime
FROM python:3.11-slim

RUN groupadd -r app && useradd -r -g app app

RUN sed -i 's|deb.debian.org|mirrors.aliyun.com|g' /etc/apt/sources.list 2>/dev/null; \
    sed -i 's|deb.debian.org|mirrors.aliyun.com|g' /etc/apt/sources.list.d/debian.sources 2>/dev/null; \
    sed -i 's|http://|https://|g' /etc/apt/sources.list.d/debian.sources 2>/dev/null; \
    apt-get update && apt-get install -y --no-install-recommends \
    libpq5 \
    libglib2.0-0 \
    libgomp1 \
    fonts-wqy-zenhei \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY --from=builder /root/.local /home/app/.local
COPY --chown=app:app . .

ENV PATH=/home/app/.local/bin:$PATH
ENV PYTHONUNBUFFERED=1
# matplotlib 缓存写入可写目录（app 用户无 /home/app/.config 写权限）
ENV MPLCONFIGDIR=/tmp/matplotlib

# Pre-create staging dir for durable task files (Docker volume mount point)
RUN mkdir -p /app/staging && chown app:app /app/staging && chmod 700 /app/staging
# Pre-create export dir for local export file persistence
RUN mkdir -p /app/exports && chown app:app /app/exports && chmod 700 /app/exports
# fontconfig 缓存目录（app 无写权限 → "No writable cache directories"，字体仍可用但无缓存）
RUN mkdir -p /home/app/.cache && chown app:app /home/app/.cache
# 静态资源持久化（static/ 被 gitignore；预建各命名卷挂载目录，保证首挂继承 app 属主）
RUN mkdir -p /app/static/avatars /app/static/question-assets /app/static/formulas /app/static/notification-images && \
    chown app:app /app/static/avatars /app/static/question-assets /app/static/formulas /app/static/notification-images && \
    chmod 755 /app/static/avatars /app/static/question-assets /app/static/formulas /app/static/notification-images

USER app

EXPOSE 8000

# Use GUNICORN_WORKERS env var. Production defaults to 4 in compose because
# local PaddleOCR is not installed in the production image; tune with the DB
# connection-pool budget in mind.
#
# --forwarded-allow-ips restricts which peer may set X-Forwarded-For. Only the
# Compose edge Nginx (a container on a private bridge network) talks to this
# process, so the RFC1918 ranges plus loopback are enough and a caller from a
# public address can no longer rewrite request.client.host. Set
# FORWARDED_ALLOW_IPS explicitly if the edge runs on an unusual address (for
# example a CDN or a host-network proxy).
CMD gunicorn app.main:app \
    -k uvicorn_worker.UvicornWorker \
    -w ${GUNICORN_WORKERS:-4} \
    --bind 0.0.0.0:8000 \
    --forwarded-allow-ips=${FORWARDED_ALLOW_IPS:-127.0.0.1/32,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16} \
    --access-logfile - \
    --error-logfile -
