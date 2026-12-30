# syntax=docker/dockerfile:1
FROM python:3.15-slim@sha256:0f67aa500f18586fe4e9bb124c4431661e28e5254fddab76027fc8b8fc751b8a AS build
RUN pip install --no-cache-dir "uv>=0.11,<0.12"
WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --no-install-project
COPY src ./src
RUN uv sync --frozen --no-dev

FROM python:3.15-slim@sha256:0f67aa500f18586fe4e9bb124c4431661e28e5254fddab76027fc8b8fc751b8a
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --home /app qalaair
WORKDIR /app
COPY --from=build --chown=qalaair /app /app
COPY --chown=qalaair alembic.ini ./
COPY --chown=qalaair migrations ./migrations
# Create the artifacts mount point owned by the app user, so a fresh named volume inherits it.
RUN mkdir -p /app/artifacts && chown qalaair /app/artifacts
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1 QALAAIR_ARTIFACTS_DIR=/app/artifacts
USER qalaair
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health')"
# X-Forwarded-For is trusted only from the compose network, where the web service relays browser
# downloads with the visitor's address. Trusting it from anyone would let a caller pick the IP the
# rate limiter sees.
CMD ["uvicorn", "qalaair.api.app:app", "--host", "0.0.0.0", "--port", "8000", "--forwarded-allow-ips", "172.28.0.0/24"]
