# Stage 1: Build Vue 3 + TypeScript client
FROM node:22-slim AS client-builder
WORKDIR /build/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# Stage 2: Python 3.12 + OpenCV + MediaPipe Hand Landmarker server
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    CLIENT_DIST_DIR=/app/client-dist

RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 \
    libgl1 \
    libgomp1 \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

COPY server/pyproject.toml ./
RUN uv venv /app/.venv --python 3.12 && \
    uv pip install --python /app/.venv/bin/python -r pyproject.toml

COPY server/download_model.py ./
COPY server/app ./app
COPY --from=client-builder /build/client/dist /app/client-dist

# Pre-download MediaPipe hand_landmarker.task during build
RUN /app/.venv/bin/python download_model.py

EXPOSE 8765
CMD ["/app/.venv/bin/uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8765", "--ws-per-message-deflate", "false"]
