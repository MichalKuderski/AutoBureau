# Local scanner refresh — November 1, 2026

**Full-candidate status: NOT VERIFIED. Production classification: NO-GO.**

This isolated branch descends from `d1fdeab91284487ca00a40765908b95b0efa3001`.
It preserves the frozen runtime137 and d1 worktrees, their historical receipts,
the 48 migration files and dependency lockfile. It is not a published or deployed
release and does not incorporate the newer remote staging-rejection rollout.

The September scanner daily database, version 28129 dated September 20, exceeds
the existing 14-day limit. New exact-d1/137 real-scanner evidence cannot silently
use a different scanner. The refreshed pins therefore belong to this new source
candidate and require its own full baseline and applicable mutations.

## Observed supply chain and changes

- Official `docker.io/clamav/clamav:1.4.6` was used only to discover immutable
  metadata. Captured raw index digest:
  `sha256:982e28f90061d0e66eb03276419f589a47c9fa601e985e472fc2f6c64b497ca0`.
- Exact downloaded `linux/amd64` manifest:
  `sha256:6ba4e78b29853b2fc7e3c111389596e2cad5ec4ed5f0fd2cb663d29ab6b0e6a3`.
  Its captured raw manifest bytes match that digest.
- Actual ClamAV engine remains 1.4.6, binary hash
  `sha256:68791dcfb6b7822a70578b3b797b84227142f0018460fed22c7c818f5f26d54b`.
- Actual daily database: **28164**, October 25, 2026 at 06:24:12 UTC. `sigtool`
  reported `Verification OK`; this is a tool observation, not an independent
  publisher-signature audit or a universal malware-detection guarantee.
- `signatures.sha256` now records the observed three official CVD hashes. Its
  digest is `sha256:0871e5ecf9f3abde169713448ca210922923688fbd9680f8b40820093dedb488`.
- Derived image observed by Docker inspection:
  `sha256:a24749042f84f2af4eea21f92c615cbd725514b1ef87be5980f7c65ea9e26bef`.
  Actual engine, all three databases and `/scanner/scan` hashes were checked in
  the derived image, in addition to the labels and entry configuration.

Only Dockerfile/base metadata, signature manifest and local release image pins
change. The scan wrapper, resource/deadline/cleanup controls, official-database
restriction and `--fail-if-cvd-older-than=14` remain byte-identical. No updater,
networked scan runtime, host mount or provider credential is introduced. No
existing scanner tag was repointed.

The build used the downloaded immutable base, `--pull=false` and
`--network=none`. Docker still contacted the official registry for base metadata;
the execution-network flag is not evidence that the entire builder was offline.
Inspection containers had no network, a read-only root, non-root identity,
no capabilities and bounded CPU/memory/PIDs. These metadata inspections did not
deliver a document to the scanner.

## Checks and limitations

- The existing pinned Node 22.16.0 scanner-sandbox controls passed **33/33**, with
  zero failed, cancelled or skipped checks. They use controlled runtime doubles;
  this is not a real malware or composed document-lifecycle proof.
- Gitleaks 8.30.1 reported no findings in the changed scanner directory.
- Source diff whitespace checks passed. The source lockfile and migration chain
  are unchanged from d1.
- The first draft of an ephemeral pin parser accidentally matched a `sigtool`
  `File:` metadata line as a database hash. Diff review caught it before any build
  or commit. Strict 64-hex hash/exact-name matching corrected the pins; the invalid
  draft receipt is retained and excluded. It is not a product regression or PASS.

Private registry/content/build receipts are retained outside Git at
`.evidence/scanner-refresh-20261101`. No new real clean/EICAR/malformed scan,
full canonical run, mutation run, hosted scanner lifecycle or production approval
is claimed. The September 30 d1 attempt remains invalid as a whole after its
post-scan host-memory refusal; its earlier stages cannot be stitched into a new
candidate PASS.

Before further verification, pass the unchanged host admission, review this new
candidate's exact SHA/tree/tool/installed-lock bindings, and run the canonical
suite plus required auxiliary checks and mutations on that candidate. Recheck
signature age at execution. The newer main staging hold, strict TLS requirements,
rejection-phase ledger reconciliation and separate approvals remain mandatory;
neither this branch nor an old deployment workflow bypasses them.
