# Official Cisco/Talos ClamAV 1.4.6 LTS, linux/amd64, resolved 2026-11-01 (signatures refreshed; daily 28164).
# Copying the pinned filesystem into scratch drops upstream entrypoint/env/ports.
# No updater, daemon, network, package installation or host mount in this build.
FROM clamav/clamav@sha256:6ba4e78b29853b2fc7e3c111389596e2cad5ec4ed5f0fd2cb663d29ab6b0e6a3 AS upstream
FROM scratch
COPY --from=upstream / /
COPY --chmod=0555 scan /scanner/scan
USER 65532:65532
ENTRYPOINT ["/scanner/scan"]
LABEL pellum.scanner.engine="sha256:68791dcfb6b7822a70578b3b797b84227142f0018460fed22c7c818f5f26d54b"
LABEL pellum.scanner.signatures="sha256:0871e5ecf9f3abde169713448ca210922923688fbd9680f8b40820093dedb488"
