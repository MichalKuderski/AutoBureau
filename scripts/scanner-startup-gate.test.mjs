import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkScannerStartup, runStartupGate, STARTUP_REFUSED, STARTUP_GATE_MAX_CVD_AGE_MS } from './scanner-startup-gate.mjs';
import { clamavScannerPort } from './scanner-clamav.mjs';
import { SANDBOX_LIMITS } from './scanner-sandbox.mjs';

const release = { image: `sha256:${'a'.repeat(64)}`, engine: `sha256:${'b'.repeat(64)}`, signatures: `sha256:${'c'.repeat(64)}` };
const nonce = '00000000-0000-4000-8000-000000000001';
const upstream = { repository: 'docker.io/clamav/clamav', version: '1.4.6', platform: 'linux/amd64',
  engine: release.engine, signatures: release.signatures, dailyVersion: 28164, dailyTimestamp: '2026-10-25T06:24:12Z' };
// 2026-10-30: the candidate CVD (built 2026-10-25) is 4.7 days old — fresh.
const freshNow = Date.parse('2026-10-30T00:00:00Z');
const input = { release, nonce, socket: 'unix:///var/run/docker.sock', binary: '/usr/local/bin/docker',
  imageId: release.image, upstream, now: freshNow };

const assertRefused = (fn) => {
  let error;
  try { fn(); } catch (e) { error = e; }
  assert.ok(error instanceof Error, 'expected a refusal');
  assert.equal(error.message, STARTUP_REFUSED);
  assert.equal(JSON.stringify(error.message).includes('docker.sock'), false);
  assert.equal(JSON.stringify(error.message).includes(release.image), false);
  assert.equal(JSON.stringify(error.message).includes('2026-10-25'), false);
};

// --- Happy path ---

test('startup gate passes when every pre-start check holds', () => {
  const evidence = checkScannerStartup(input);
  assert.ok(Object.isFrozen(evidence));
  assert.deepEqual(evidence.checks, ['release', 'socket', 'binary', 'image', 'upstream', 'signatures']);
  // Evidence names checks only: no digest, socket, binary or timestamp escapes.
  assert.equal(JSON.stringify(evidence).includes(release.image), false);
  assert.equal(JSON.stringify(evidence).includes('docker.sock'), false);
  assert.equal(JSON.stringify(evidence).includes('2026-10-25'), false);
});
test('startup gate accepts the second allowlisted docker binary', () => {
  assert.doesNotThrow(() => checkScannerStartup({ ...input, binary: '/usr/bin/docker' }));
});
test('startup gate accepts a CVD built exactly 14 days ago (inclusive bound)', () => {
  const built = Date.parse(upstream.dailyTimestamp);
  assert.doesNotThrow(() => checkScannerStartup({ ...input, now: built + STARTUP_GATE_MAX_CVD_AGE_MS }));
});
test('startup gate accepts a CVD built just now (age zero)', () => {
  assert.doesNotThrow(() => checkScannerStartup({ ...input, now: Date.parse(upstream.dailyTimestamp) }));
});

// --- Release / nonce failures: each individually refuses, closed error only ---

test('startup gate refuses a non-digest image pin', () => {
  assertRefused(() => checkScannerStartup({ ...input, release: { ...release, image: 'scanner:latest' } }));
});
test('startup gate refuses an extra release key', () => {
  assertRefused(() => checkScannerStartup({ ...input, release: { ...release, credentials: 'canary' } }));
});
test('startup gate refuses a missing signatures digest', () => {
  const { signatures, ...rest } = release;
  assertRefused(() => checkScannerStartup({ ...input, release: rest }));
});
test('startup gate refuses a malformed nonce', () => {
  assertRefused(() => checkScannerStartup({ ...input, nonce: 'not-a-uuid' }));
});
test('startup gate refuses a missing release', () => {
  assertRefused(() => checkScannerStartup({ ...input, release: undefined, imageId: undefined }));
});
test('startup gate refuses a non-finite gate time', () => {
  assertRefused(() => checkScannerStartup({ ...input, now: Number.NaN }));
});

// --- Socket / binary failures ---

test('startup gate refuses a TCP docker socket', () => {
  assertRefused(() => checkScannerStartup({ ...input, socket: 'tcp://example.test:2375' }));
});
test('startup gate refuses a socket path without a .sock suffix', () => {
  assertRefused(() => checkScannerStartup({ ...input, socket: 'unix:///var/run/docker' }));
});
test('startup gate refuses a docker binary outside the allowlist', () => {
  assertRefused(() => checkScannerStartup({ ...input, binary: '/tmp/input-executable' }));
});
test('startup gate refuses a missing docker binary', () => {
  assertRefused(() => checkScannerStartup({ ...input, binary: undefined }));
});

// --- Pinned image inspect failures ---

test('startup gate refuses when the inspected image differs from the release pin', () => {
  assertRefused(() => checkScannerStartup({ ...input, imageId: `sha256:${'f'.repeat(64)}` }));
});
test('startup gate refuses when no image was inspected', () => {
  assertRefused(() => checkScannerStartup({ ...input, imageId: undefined }));
});

// --- Upstream record failures ---

test('startup gate refuses when the upstream engine does not match the release', () => {
  assertRefused(() => checkScannerStartup({ ...input, upstream: { ...upstream, engine: release.image } }));
});
test('startup gate refuses when the upstream signatures do not match the release', () => {
  assertRefused(() => checkScannerStartup({ ...input, upstream: { ...upstream, signatures: release.engine } }));
});
test('startup gate refuses an upstream record from another repository', () => {
  assertRefused(() => checkScannerStartup({ ...input, upstream: { ...upstream, repository: 'docker.io/library/clamav' } }));
});
test('startup gate refuses an upstream record for another platform', () => {
  assertRefused(() => checkScannerStartup({ ...input, upstream: { ...upstream, platform: 'linux/arm64' } }));
});
test('startup gate refuses an upstream record without a daily version', () => {
  const { dailyVersion, ...rest } = upstream;
  assertRefused(() => checkScannerStartup({ ...input, upstream: rest }));
});
test('startup gate refuses a missing upstream record', () => {
  assertRefused(() => checkScannerStartup({ ...input, upstream: undefined }));
});

// --- Signature freshness failures ---

test('startup gate refuses a CVD older than 14 days', () => {
  // 2026-11-09: the candidate CVD (built 2026-10-25) is 15 days old.
  assertRefused(() => checkScannerStartup({ ...input, now: Date.parse('2026-11-09T00:00:00Z') }));
});
test('startup gate refuses a CVD timestamp from the future', () => {
  assertRefused(() => checkScannerStartup({ ...input, now: Date.parse('2026-10-20T00:00:00Z') }));
});
test('startup gate refuses an unparseable CVD timestamp', () => {
  assertRefused(() => checkScannerStartup({ ...input, upstream: { ...upstream, dailyTimestamp: 'not-a-date' } }));
});

// --- Async gate with a live (mocked) image inspect ---

test('async gate inspects the release image once and passes on a match', async () => {
  const seen = [];
  const inspectImage = async (image) => { seen.push(image); return release.image; };
  const evidence = await runStartupGate(inspectImage, { ...input, imageId: undefined });
  assert.deepEqual(seen, [release.image]);
  assert.deepEqual(evidence.checks, ['release', 'socket', 'binary', 'image', 'upstream', 'signatures']);
});
test('async gate accepts an inspect object with an Id field', async () => {
  const evidence = await runStartupGate(async () => ({ Id: release.image }), { ...input, imageId: undefined });
  assert.equal(evidence.checks.includes('image'), true);
});
test('async gate refuses with the closed error when the daemon inspect fails', async () => {
  await assert.rejects(
    runStartupGate(async () => { throw new Error('connect ENOENT /var/run/docker.sock'); }, { ...input, imageId: undefined }),
    (e) => { assert.equal(e.message, STARTUP_REFUSED); assert.equal(e.message.includes('docker.sock'), false); return true; });
});
test('async gate refuses with the closed error when the inspected image differs', async () => {
  await assert.rejects(
    runStartupGate(async () => `sha256:${'f'.repeat(64)}`, { ...input, imageId: undefined }),
    (e) => { assert.equal(e.message, STARTUP_REFUSED); return true; });
});

// --- Broker wiring: gate runs before any container is created ---

function inspected(spec) {
  return { Image: spec.image, Name: `/${spec.name}`, State: { Running: false }, Mounts: [],
    Config: { Labels: { 'pellum.scanner.engine': spec.engine, 'pellum.scanner.signatures': spec.signatures }, Image: spec.image, User: '65532:65532', Entrypoint: ['/scanner/scan'], Cmd: [], Env: ['LANG=C', 'PATH=/usr/bin:/bin', 'HOME=/nonexistent'], Healthcheck: { Test: ['NONE'] } },
    HostConfig: { NetworkMode: 'none', ReadonlyRootfs: true, Privileged: false, CapDrop: ['ALL'], SecurityOpt: ['no-new-privileges=true'],
      Memory: SANDBOX_LIMITS.memory, MemorySwap: SANDBOX_LIMITS.memory, NanoCpus: SANDBOX_LIMITS.nanoCpus, PidsLimit: 16,
      IpcMode: 'none', LogConfig: { Type: 'none' }, RestartPolicy: { Name: 'no' },
      Tmpfs: { '/tmp': 'rw,noexec,nosuid,nodev,size=67108864,mode=700,uid=65532,gid=65532' },
      Ulimits: [{ Name: 'nofile', Hard: 64, Soft: 64 }, { Name: 'core', Hard: 0, Soft: 0 }] } };
}
function fakeRuntime(overrides = {}) {
  const calls = [];
  return { calls,
    create: async () => { calls.push('create'); },
    inspect: async (s) => { calls.push('inspect'); return inspected(s); },
    run: async () => { calls.push('run'); return Buffer.from('CLEAN\n'); },
    destroy: async () => { calls.push('destroy'); },
    imageInspect: async () => { calls.push('imageInspect'); return release.image; },
    ...overrides };
}
// The broker only keeps a CLEAN verdict when the bytes pass the real
// canonical-PDF check (services/ai/dist/canonical-pdf.js): a byte-exact
// canonical deadline PDF, 500-4096 bytes, exactly one (Due: YYYY-MM-DD).
// This fixture is the exact output of canonicalDeadlinePdf('2030-06-15'),
// embedded as base64 so the test never depends on the build artifact.
const pdfBytes = Buffer.from('JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvUmVzb3VyY2VzIDw8IC9Gb250IDw8IC9GMSA0IDAgUiA+PiA+PiAvQ29udGVudHMgNSAwIFIgPj4KZW5kb2JqCjQgMCBvYmoKPDwgL1R5cGUgL0ZvbnQgL1N1YnR5cGUgL1R5cGUxIC9CYXNlRm9udCAvSGVsdmV0aWNhID4+CmVuZG9iago1IDAgb2JqCjw8IC9MZW5ndGggOTEgPj4Kc3RyZWFtCkJUCi9GMSAxMiBUZgo3MiA3MjAgVGQKKFBFTExVTSBQVUJMSUMgREVBRExJTkUgTk9USUNFKSBUagowIC0yNCBUZAooRHVlOiAyMDMwLTA2LTE1KSBUagpFVAplbmRzdHJlYW0KZW5kb2JqCnhyZWYKMCA2CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAwOSAwMDAwMCBuIAowMDAwMDAwMDU4IDAwMDAwIG4gCjAwMDAwMDAxMTUgMDAwMDAgbiAKMDAwMDAwMDI0MSAwMDAwMCBuIAowMDAwMDAwMzExIDAwMDAwIG4gCnRyYWlsZXIKPDwgL1NpemUgNiAvUm9vdCAxIDAgUiA+PgpzdGFydHhyZWYKNDUxCiUlRU9GCg==', 'base64');
const request = { version: 2, release: { engine: release.engine.slice(7), signatures: release.signatures.slice(7), sandbox: release.image.slice(7) }, nonce, bytes: pdfBytes };

test('broker runs the startup gate before creating a container, then scans', async () => {
  const runtime = fakeRuntime();
  const order = [];
  const origCreate = runtime.create;
  runtime.create = async (...a) => { order.push('create'); return origCreate(...a); };
  const port = clamavScannerPort('unix:///var/run/docker.sock', release, { runtime, upstream,
    inspectImage: async (image) => { order.push('gate'); assert.equal(image, release.image); return release.image; },
    now: () => freshNow });
  const result = JSON.parse((await port.scan(request, new AbortController().signal)).toString());
  assert.deepEqual(order, ['gate', 'create']);
  assert.equal(result.verdict, 'clean');
  assert.deepEqual(runtime.calls, ['create', 'inspect', 'run', 'destroy']);
});

test('broker refuses before creating a container when the image inspect mismatches', async () => {
  const runtime = fakeRuntime();
  const port = clamavScannerPort('unix:///var/run/docker.sock', release, { runtime, upstream,
    inspectImage: async () => `sha256:${'f'.repeat(64)}`, now: () => freshNow });
  await assert.rejects(port.scan(request, new AbortController().signal),
    (e) => { assert.equal(e.message, STARTUP_REFUSED); return true; });
  assert.deepEqual(runtime.calls, []);
});

test('broker refuses before creating a container when the daemon inspect fails', async () => {
  const runtime = fakeRuntime();
  const port = clamavScannerPort('unix:///var/run/docker.sock', release, { runtime, upstream,
    inspectImage: async () => { throw new Error('connect ENOENT /var/run/docker.sock'); }, now: () => freshNow });
  await assert.rejects(port.scan(request, new AbortController().signal),
    (e) => { assert.equal(e.message, STARTUP_REFUSED); assert.equal(e.message.includes('docker.sock'), false); return true; });
  assert.deepEqual(runtime.calls, []);
});

test('broker refuses before creating a container when the pinned signatures are stale', async () => {
  // 2026-12-07: the candidate CVD (built 2026-10-25) is 43 days old.
  const runtime = fakeRuntime();
  const port = clamavScannerPort('unix:///var/run/docker.sock', release, { runtime, upstream,
    inspectImage: async () => release.image, now: () => Date.parse('2026-12-07T00:00:00Z') });
  await assert.rejects(port.scan(request, new AbortController().signal),
    (e) => { assert.equal(e.message, STARTUP_REFUSED); return true; });
  assert.deepEqual(runtime.calls, []);
});

test('broker prestart seam runs the gate on demand and scan still enforces it', async () => {
  const runtime = fakeRuntime();
  let inspections = 0;
  const port = clamavScannerPort('unix:///var/run/docker.sock', release, { runtime, upstream,
    inspectImage: async () => { inspections += 1; return release.image; }, now: () => freshNow });
  await port.prestart(nonce, new AbortController().signal);
  assert.equal(inspections, 1);
  const result = JSON.parse((await port.scan(request, new AbortController().signal)).toString());
  assert.equal(result.verdict, 'clean');
  // The app seam and the broker seam each enforce independently, so a scan
  // that was pre-gated is gated again inside scan(); both runs are pure.
  assert.equal(inspections, 2);
  assert.deepEqual(runtime.calls, ['create', 'inspect', 'run', 'destroy']);
});
