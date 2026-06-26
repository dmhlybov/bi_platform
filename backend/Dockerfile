# Backend (FastAPI) image. Build from repo root: docker build -f backend/Dockerfile .
FROM python:3.10-slim

WORKDIR /app

# System deps (libpq + gosu для entrypoint)
RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq5 \
    gosu \
    && rm -rf /var/lib/apt/lists/*

# Dependencies (requirements.txt in repo root)
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Application (backend + migration for alembic)
COPY backend ./backend
COPY migration ./migration
COPY alembic.ini .

# Пользователь app; контейнер стартует от root, entrypoint сделает chown и запустит приложение как app
RUN useradd -m -u 1000 app && chown -R app:app /app
RUN chmod +x /app/backend/entrypoint.sh

ENV PYTHONUNBUFFERED=1
ENV PORT=8002

EXPOSE 8002

ENTRYPOINT ["/app/backend/entrypoint.sh"]
CMD ["python", "-m", "backend.main"]
