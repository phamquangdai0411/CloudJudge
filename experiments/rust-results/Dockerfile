FROM rust:1.93-slim-bookworm AS build
ENV CARGO_BUILD_JOBS=2
RUN rustup component add rustfmt clippy
WORKDIR /work/experiments/rust-results
COPY experiments/rust-results/Cargo.* ./
COPY experiments/rust-results/src ./src
COPY contracts /work/contracts
RUN test -f Cargo.lock || cargo generate-lockfile
RUN --mount=type=cache,target=/work/experiments/rust-results/target --mount=type=cache,target=/usr/local/cargo/registry cargo fmt --check && cargo test --locked && cargo clippy --locked --all-targets -- -D warnings && cargo build --release --locked && cp target/release/cloudjudge-rust-results /tmp/consumer
FROM debian:bookworm-slim AS runtime
RUN useradd --uid 10001 --create-home consumer
COPY --from=build /tmp/consumer /usr/local/bin/cloudjudge-rust-results
USER consumer
ENTRYPOINT ["/usr/local/bin/cloudjudge-rust-results"]
