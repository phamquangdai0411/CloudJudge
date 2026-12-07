FROM debian:trixie-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends gcc make libc6-dev libcap-dev libseccomp-dev pkg-config git ca-certificates && rm -rf /var/lib/apt/lists/*
RUN git clone -q --depth 1 --branch v2.7 https://github.com/ioi/isolate.git /src && cd /src && make isolate

FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends libcap2 libseccomp2 gcc g++ libc6-dev python3 && rm -rf /var/lib/apt/lists/*
COPY --from=build /src/isolate /usr/local/bin/isolate
RUN chmod 4755 /usr/local/bin/isolate && mkdir -p /usr/local/etc /var/local/lib/isolate
COPY isolate.cf /usr/local/etc/isolate
COPY cg-setup.sh /usr/local/bin/cg-setup.sh
