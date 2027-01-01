# Speech-to-text service (ADR-046). Build context: stt/. Models are mounted, not baked in
# (scripts/fetch_stt_models.sh puts them in the gitignored models/stt/).
# 음성 인식 서비스 (ADR-046). 빌드 컨텍스트: stt/. 모델은 이미지에 넣지 않고 마운트한다
# (scripts/fetch_stt_models.sh가 gitignore된 models/stt/에 둔다).
FROM rust:1-slim-bookworm AS build
RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --release --locked

FROM debian:bookworm-slim
COPY --from=build /src/target/release/dajung-stt /usr/local/bin/dajung-stt
USER 65534:65534
EXPOSE 8080
ENTRYPOINT ["dajung-stt"]
