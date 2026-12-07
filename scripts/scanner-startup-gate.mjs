/** Scanner startup safeguard: a single fail-closed pre-start gate.
 *
 * Runs BEFORE any scanner container is created, on both entry paths:
 *  - host broker: clamavScannerPort().scan (and its exposed prestart())
 *  - app side: scanQuarantinedSnapshot() via the ScannerPort prestart() seam
 *
 * The gate re-checks, before start, the host prerequisites that the existing
 * code otherwise enforces late or not at all:
 *  1. release digest pinning (exactly {engine, image, signatures} sha256
 *     digests + UUID nonce) — scannerSpec's exact validation, reused.
 *  2. Docker socket must match unix://....sock (localDockerRuntime's rule).
 *  3. Docker binary must be on the allowlist (/usr/local/bin/docker,
 *     /usr/bin/docker).
 *  4. pinned image inspect: the live `docker image inspect` Id must equal
 *     the release image digest (probe-local.mjs did this proof-only).
 *  5. upstream record binds to the release (repository, platform, engine and
 *     signatures digests must match the reviewed upstream.json record).
 *  6. signature freshness: the CVD build timestamp in the upstream record
 *     must be at most 14 days old, never from the future. The in-container
 *     wrapper enforces this only once the container is already running
 *     (--fail-if-cvd-older-than=14); the gate enforces it before start.
 *     A pin therefore becomes unusable without a reviewed update, by design
 *     (ADR-018: "This pin deliberately becomes unusable without a reviewed
 *     update").
 *
 * Refusal semantics: ANY failing check throws exactly one closed error,
 * `scanner startup refused`. The error carries no host detail — no socket
 * path, binary path, digest, timestamp or Docker output — so it is safe to
 * surface in logs and audit records. A refusal means no container is created
 * and no scan runs. Verdict handling (CLEAN/REJECTED/ERROR) is untouched:
 * the gate only decides whether the scanner may start.
 *
 * The gate is pure except for the live image inspect, which the caller
 * injects (runStartupGate). Tests inject a stub; production passes the
 * runtime's imageInspect. This workspace has no Docker daemon, so all runs
 * here are simulated/mocked — see EVIDENCE.md. No real ClamAV run is claimed.
 */
import { scannerSpec } from './scanner-sandbox.mjs';

export const STARTUP_GATE_MAX_CVD_AGE_MS = 14 * 24 * 60 * 60 * 1000;
export const STARTUP_REFUSED = 'scanner startup refused';
const BINARY_ALLOWLIST = Object.freeze(['/usr/local/bin/docker', '/usr/bin/docker']);
const SOCKET_PATTERN = /^unix:\/\/[A-Za-z0-9_./-]+\.sock$/;

const refused = () => new Error(STARTUP_REFUSED);

/** Synchronous, pure pre-start check over already-observed host evidence.
 * `input.imageId` is the observed `docker image inspect` Id for the release
 * image; `input.upstream` is the parsed upstream.json record for the release.
 * Returns a frozen evidence object naming only the checks that passed — never
 * a digest, socket, timestamp or any other host value. Throws the single
 * closed error on any failure. */
export function checkScannerStartup(input) {
  const { release, nonce, socket, binary, imageId, upstream } = input ?? {};
  const now = input?.now ?? Date.now();
  if (typeof now !== 'number' || !Number.isFinite(now)) throw refused();
  // 1. Release digest pinning + UUID nonce (scannerSpec's exact validation).
  try { scannerSpec(release, nonce); } catch { throw refused(); }
  // 2. Local Docker socket only.
  if (typeof socket !== 'string' || !SOCKET_PATTERN.test(socket)) throw refused();
  // 3. Docker binary allowlist.
  if (!BINARY_ALLOWLIST.includes(binary)) throw refused();
  // 4. Pinned image inspect must equal the release image digest.
  if (typeof imageId !== 'string' || imageId !== release.image) throw refused();
  // 5. Upstream record must bind to this exact release.
  if (!upstream || upstream.repository !== 'docker.io/clamav/clamav'
    || upstream.platform !== 'linux/amd64'
    || upstream.engine !== release.engine || upstream.signatures !== release.signatures
    || !Number.isInteger(upstream.dailyVersion) || upstream.dailyVersion <= 0) throw refused();
  // 6. Signature freshness: CVD age at most 14 days, never from the future.
  const built = Date.parse(upstream.dailyTimestamp);
  if (!Number.isFinite(built)) throw refused();
  const ageMs = now - built;
  if (ageMs < 0 || ageMs > STARTUP_GATE_MAX_CVD_AGE_MS) throw refused();
  return Object.freeze({ checks: Object.freeze(['release', 'socket', 'binary', 'image', 'upstream', 'signatures']) });
}

/** Async gate: performs the live pinned-image inspect, then the pure check.
 * `inspectImage(imageDigest, signal)` returns the observed image Id, either
 * as a string or as a parsed `docker image inspect` object with an `Id`
 * field. A daemon failure, a refused inspect or any check failure throws the
 * single closed error. `signal` bounds the probe; it defaults to a 15s
 * timeout so a hung daemon cannot hang startup. */
export async function runStartupGate(inspectImage, input, signal = AbortSignal.timeout(15000)) {
  let observed;
  try { observed = await inspectImage(input?.release?.image, signal); }
  catch { throw refused(); }
  const imageId = typeof observed === 'string' ? observed : observed?.Id;
  return checkScannerStartup({ ...input, imageId });
}
