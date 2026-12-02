# Multi-stage Dockerfile for WrappedButVibed (free-tier Render / Docker)
# Stage 1: Build React + TypeScript SPA
FROM node:22-slim AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: Python 3.13 + FastAPI serving /api, /ws, and built SPA
FROM python:3.13-slim AS runtime
WORKDIR /app/backend

COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

# Cache third-party Python dependencies independently from backend/src edits
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY backend/src ./src
COPY backend/alembic.ini ./alembic.ini
COPY backend/alembic ./alembic
RUN uv sync --frozen --no-dev

COPY --from=frontend-builder /app/frontend/dist /app/frontend/dist

ENV PORT=8000
ENV STATIC_DIR=/app/frontend/dist
EXPOSE 8000

CMD ["sh", "-c", "uv run --no-sync uvicorn wrapped_quiz.presentation.app:app --host 0.0.0.0 --port ${PORT:-8000}"]
