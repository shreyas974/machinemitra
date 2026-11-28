# Self-hosted MachineMitra: the built site and app, and the optional LLM ticket writer (server/).
FROM node:22-slim AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY vite.config.ts tsconfig.json ./
COPY scripts scripts
COPY web web
COPY api api
COPY vercel.json ./
RUN npm run build

FROM python:3.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends libsndfile1 && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY mm mm
COPY server server
COPY docs docs
COPY --from=web /src/dist dist
ENV PORT=8000
EXPOSE 8000
USER nobody
CMD ["sh", "-c", "uvicorn server.main:app --host 0.0.0.0 --port ${PORT}"]
