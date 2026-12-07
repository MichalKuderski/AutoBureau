# Official Cisco/Talos ClamAV 1.4.7 LTS, linux/amd64, resolved 2026-12-07 (signatures refreshed; daily 28203).
# Copying the pinned filesystem into scratch drops upstream entrypoint/env/ports.
# No updater, daemon, network, package installation or host mount in this build.
FROM clamav/clamav@sha256:2b4667d7b084196782f276cf2a5a0177bd16bb0eb1ba22b2ad8128004d06a5dc AS upstream
FROM scratch
COPY --from=upstream / /
COPY --chmod=0555 scan /scanner/scan
USER 65532:65532
ENTRYPOINT ["/scanner/scan"]
LABEL pellum.scanner.engine="sha256:b32280da1835181cc8173c03d4b6de3e25bfffe9960123c362dae9229ed5192b"
LABEL pellum.scanner.signatures="sha256:b37ca461a7ac45db42366b78a0bb8a5f61ae380bb951c6a3c238e1eb7af6d82c"
