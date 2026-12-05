# syntax=docker/dockerfile:1
# Build từ thư mục gốc repo:  docker build -f grading-worker/Dockerfile -t cloudjudge-worker .
# Giai đoạn 1: image khung, chưa cài Isolate và chưa thực thi mã người dùng.

FROM python:3.13-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    CONTRACTS_DIR=/app/contracts \
    WORKER_EXECUTION_ENABLED=false

RUN useradd --create-home --uid 10001 worker
WORKDIR /app
COPY contracts/*.schema.json /app/contracts/
COPY grading-worker/pyproject.toml grading-worker/README.md /app/grading-worker/
COPY grading-worker/src /app/grading-worker/src
RUN pip install /app/grading-worker && rm -rf /app/grading-worker

USER worker
CMD ["cloudjudge-worker"]
