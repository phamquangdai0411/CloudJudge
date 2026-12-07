# syntax=docker/dockerfile:1
# Build từ thư mục gốc repo:
#   docker build -f grading-worker/Dockerfile --target runtime -t cloudjudge-worker .
#   docker build -f grading-worker/Dockerfile --target test -t cloudjudge-worker-test .   # có pytest
#
# Sandbox: Isolate (chế độ không cgroup) chạy bên trong Pod gVisor — ADR-04,
# research/spike-gvisor-isolate.md. Runner cần root/privileged trong gVisor; queue worker non-root.
# nhưng "privileged" chỉ có hiệu lực bên trong kernel giả của gVisor.

ARG PYTHON_IMAGE=python:3.13-slim
ARG ISOLATE_VERSION=v2.7

# ---------- Biên dịch Isolate (cùng base với runtime để khớp glibc) ----------
FROM ${PYTHON_IMAGE} AS isolate-build
ARG ISOLATE_VERSION
RUN apt-get update \
 && apt-get install -y --no-install-recommends gcc make libc6-dev libcap-dev libseccomp-dev git ca-certificates \
 && rm -rf /var/lib/apt/lists/*
RUN git clone --quiet --depth 1 --branch "${ISOLATE_VERSION}" https://github.com/ioi/isolate.git /src \
 && make -C /src isolate

COPY grading-worker/native/no_processes.c /tmp/no_processes.c
RUN gcc -O2 -std=c11 -Wall -Wextra -Werror -static /tmp/no_processes.c -o /usr/local/bin/cj-run

# ---------- Runtime ----------
FROM ${PYTHON_IMAGE} AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    CONTRACTS_DIR=/app/contracts \
    WORKER_EXECUTION_ENABLED=false

# gcc/g++/libc6-dev: biên dịch bài C/C++ trong sandbox. libcap2/libseccomp2: thư viện của Isolate.
# Làm gọn image: lệnh biên dịch cố định (grader.py: -O2, không -flto/-fsanitize/-static) nên bỏ
# lto1, thư viện sanitizer, thư viện C++ tĩnh, gprofng và tài liệu — không bao giờ được dùng.
# `apt-get upgrade`: lấy bản vá bảo mật của Debian lúc build (tiêu chí 7.4, infrastructure/security/scan-images.sh).
RUN apt-get update \
 && apt-get upgrade -y --no-install-recommends \
 && apt-get install -y --no-install-recommends gcc g++ libc6-dev libcap2 libseccomp2 \
 && rm -rf /var/lib/apt/lists/* /var/cache/apt/* /var/log/* /usr/share/doc /usr/share/man /usr/share/info \
 && GCC_LIB=$(dirname "$(gcc -print-libgcc-file-name)") GCC_EXEC=$(dirname "$(gcc -print-prog-name=cc1)") \
 && rm -f "$GCC_EXEC/lto1" \
          "$GCC_LIB"/lib*san*.a "$GCC_LIB"/lib*san*_preinit.o "$GCC_LIB"/libstdc++*.a "$GCC_LIB"/libsupc++.a \
          /usr/lib/x86_64-linux-gnu/lib*san.so* /usr/lib/x86_64-linux-gnu/libgprofng.so* /usr/bin/gprofng* \
 && useradd --create-home --uid 10001 worker \
 && mkdir -p /usr/local/etc /var/local/lib/isolate /run/isolate

COPY --from=isolate-build /src/isolate /usr/local/bin/isolate
COPY --from=isolate-build /usr/local/bin/cj-run /usr/local/bin/cj-run
RUN chmod 4755 /usr/local/bin/isolate
COPY grading-worker/isolate.cf /usr/local/etc/isolate
COPY --chmod=755 grading-worker/entrypoint.sh /usr/local/bin/worker-entrypoint
COPY --chmod=755 grading-worker/runner-entrypoint.sh /usr/local/bin/runner-entrypoint

WORKDIR /app
COPY contracts/*.schema.json /app/contracts/
COPY grading-worker/pyproject.toml grading-worker/README.md /app/grading-worker/
COPY grading-worker/src /app/grading-worker/src
# Image python gốc không kèm .pyc của thư viện chuẩn; rootfs chỉ đọc => mỗi lần khởi động phải biên
# dịch lại asyncio, zipfile... (đo trong gVisor: import redis ~0,9–2,2 s). Biên dịch sẵn để giảm cold start.
# pip chỉ cần lúc build -> gỡ khỏi runtime (stage test cài lại bằng ensurepip).
RUN pip install /app/grading-worker && rm -rf /app/grading-worker \
 && pip uninstall -y -q pip \
 && python -m compileall -q -j 0 "$(python -c 'import sysconfig; print(sysconfig.get_path("stdlib"))')"

# Mặc định user thường (chế độ khung). Trên cụm, Pod gVisor chạy root của kernel giả để Isolate
# hoạt động — xem infrastructure/kubernetes/base/worker/deployment.yaml.
USER worker
ENTRYPOINT ["/usr/local/bin/worker-entrypoint"]

# ---------- Test: chạy pytest (kể cả test sandbox) trong container privileged ----------
FROM runtime AS test
USER root
COPY grading-worker/pyproject.toml grading-worker/README.md /app/grading-worker/
COPY grading-worker/src /app/grading-worker/src
COPY grading-worker/tests /app/grading-worker/tests
COPY contracts /app/contracts
RUN python -m ensurepip && python -m pip install '/app/grading-worker[dev]'
WORKDIR /app/grading-worker
USER worker
ENV CJ_SANDBOX_TESTS=1
ENTRYPOINT []
CMD ["pytest", "-q", "-p", "no:cacheprovider"]
