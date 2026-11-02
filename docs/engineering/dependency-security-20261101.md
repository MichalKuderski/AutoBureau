# Dependency security candidate — November 1, 2026

**Not release-ready.** This local candidate descends from scanner refresh
`6aa099edd76df5a37a9e7d14b35805c00eb5bd53`; neither it nor its dependency
patches have been published or deployed. Frozen runtime137 and d1 remain intact.

## Narrow patch and actual observations

The first patch pinned web and billing to Next.js **15.5.28**, replacing the lockfile's
15.5.22. The pinned Node22.16.0/pnpm10.34.5 tools resolved the lockfile using
`install --lockfile-only --ignore-scripts`. No node_modules was created and no
package lifecycle script ran. That patch's diff was limited to these two package
specifiers and Next/env/SWC package resolution/integrity/snapshot entries.
No Next16 migration, schema change or application architecture change is made.

A following targeted change pins Next-owned PostCSS8.5.24 and sharp0.35.5,
nanoid major3 at3.3.18, source-map-js1.2.2, and only the already-Zod4 Vercel
cli-config dependency at4.6.6. Next15.5.28 explicitly permits sharp
`^0.34.3 || ^0.35.5`; that patch left the direct Zod3 and Prisma6 lines unchanged.
Manifest/lock consistency checks confirm the intended resolved versions and
overrides, with no node_modules created. These are source/lock observations, not
installed compatibility evidence.

The prepatch registry audit on exact6aa099e reported metadata totals of
3critical/11high/4moderate. The postpatch audit reported **0critical/10high/2moderate**.
The subsequent targeted-transitive audit reports **0critical/2high/0moderate**.
These are separate reports for different source states, not merged test counts.
Counts can include multiple dependency paths for one advisory; they do not count
independent security boundaries. Both audit commands exit1 because findings remain.
Zero reported critical advisories is not a complete security or exploitability proof.

Primary maintainer advisories identify Next15.5.28 as the fix for the SVG image
optimizer issue and Server Actions denial of service:

- <https://github.com/advisories/GHSA-2464-fhr4-w9xw>
- <https://github.com/advisories/GHSA-p3m5-59mp-jv5r>

Earlier Next15.5.24 fixes alone do not cover those later advisories. The separate
Windows-filesystem RCE does not match the recorded macOS/Linux deployment
platforms, but Linux-relevant image advisories cannot be dismissed on that basis.
No assertion of exploitation or absence of exploitation is made.

## Resolution status at the earlier `5fe64fe` checkpoint

| Component | Observed locked version | Advisory minimum | Required review |
|---|---|---|---|
| PostCSS |8.5.24|8.5.23|Advisory no longer reported; build compatibility remains unverified|
| sharp |0.35.5|0.35.5|Advisory no longer reported; native/image compatibility remains unverified|
| nanoid3 |3.3.18|3.3.18|Advisory no longer reported; regression verification pending|
| source-map-js |1.2.2|1.2.2|Advisory no longer reported; regression verification pending|
| deepmerge-ts |7.1.5|8.0.0|Prisma config/CLI dependency and major-version compatibility|
| Zod |3.25.76 and4.6.6|4.6.6|Direct Zod3 remains flagged; scoped existing-Zod4 path updated|

The two high advisories remaining at that checkpoint were direct Zod3 and Prisma-config deepmerge-ts7.
Do not force blanket major-version overrides merely to clear the report. Zod4
applies defaults inside optional properties: current
`ObligationDetailsPatchSchema = createFields.partial()` could have populated omitted
fields under that change. `onboarding.ts` also uses the old one-argument
`z.record(z.unknown())` form. A Zod migration needs explicit patch-no-reset,
onboarding, contract/error and integration tests. Bounded requests and a disabled
provider are not substitutes for documenting/retiring the findings.

### Zod 4 compatibility follow-up (source work; no transferred PASS)

The earlier audit and lock observations above describe the committed patch
candidate `5fe64fe`, before this follow-up. Direct Zod manifests in contracts,
web, billing service and ops now target exactly **4.6.6**. This is an upgrade of
an existing validator, not a new runtime dependency or architecture change.
Compatibility changes follow the maintainer's
[Zod 4 migration guide](https://zod.dev/v4/changelog) and ADR-008/ADR-011:

- Obligation create defaults are applied only to the create schema. PATCH uses
  default-free fields so a title edit or empty body cannot reset saved direction,
  priority, associations or money. New contract cases cover those merge semantics,
  explicit null, amount/currency pairing, strict fields and status mutations.
- Three saved-state record parsers use the explicit string-key/value form:
  onboarding root, onboarding household namespaces and notification preferences.
- Historical local-export subscription projection copies the Stripe decision's
  field shape instead of using the removed `innerType()` effects-wrapper API;
  the projection still excludes provider bindings and retains its versioned shape.
- HTTP validation field paths stringify Zod 4's property-key segments while
  retaining field-addressable paths and the existing problem+json envelope.

No runtime validation success is inferred from these source edits.
Frozen installation, installed-lock comparison, contract/ops/
web/billing tests, typecheck and integration/canonical verification must be
recorded for the resulting exact candidate. Existing Zod 4 changes to UUID/email
validation, safe integers and unknown-valued object keys also require regression
coverage through those suites; do not weaken validators merely to accommodate
invalid fixtures.

### Prisma-scoped deepmerge follow-up and fresh audit scope

The only new override is `@prisma/config>deepmerge-ts: 8.0.0`. Inspection of the
installed Prisma config 6.19.3 source in the unchanged d1 worktree found a dynamic
import of the stable `deepmerge` export, used as c12's merger. This call path does
not use Map merging, `deepmergeInto` or renamed types affected by v8. Remote/RC/
package.json extension and dotenv loading are disabled there. This supports a
scoped compatibility assessment; it is not installed-state proof for this new
candidate. Use the actual new installation's `loadConfigFromFile` path, not only
`defineConfig`, then Prisma validate/generate and fresh migration verification.
The [official v8 release notes](https://github.com/RebeccaStevens/deepmerge-ts/releases/tag/v8.0.0)
describe the breaking changes. No unsafe fast merger is substituted.

Pinned pnpm resolved the new lockfile without installing packages or running
lifecycle scripts. Its SHA256 is
`94d5c9d79cec58b54619453abf34c90d209d61e112daea37deaa11715cd84bdc`.
The production-only audit then exited **0** with **zero advisories**, no muted
entries and no audit exclusions. This is a registry observation of this exact
lockfile, not a full security or compatibility PASS.

An additional full-graph audit exited **1** with metadata totals of **3 critical,
13 high, 11 moderate and 1 low**. It includes Happy DOM, Vitest/mocker/tinypool,
Vite, brace-expansion, js-yaml, minimatch, and the ESLint React Hooks plugin's
remaining Zod3 path. Do not describe the whole repository as advisory-free.
Test tooling migrations must be independently reviewed and verified; blanket
cross-major overrides would compromise the harness used to establish evidence.
The exact reports remain separate in
`.evidence/production-readiness-20261101-02` alongside the host-admission receipt.

Fresh admission observed AC power and an open lid, but only 1,248,575,488 available
memory bytes against the unchanged 2,147,483,648 minimum. No canonical attempt or
installation was started. Status remains **INVALID_ENVIRONMENT — NO TEST VERDICT**
for host admission; the new 17 contract cases are **NOT RUN**.

Lock resolution also reports the inherited `@eslint/js10.0.1` peer expectation
for ESLint10 against ESLint9.39.5. This candidate did not change that pre-existing
tooling relationship; it remains visible for separate review.

## Development-tool migration after `20b7e9e` (source only)

The full-graph findings above are preserved as observations of the earlier
lockfile. The following changes address their dependency paths in this isolated
branch; runtime137 and d1 and their reviewed harnesses remain unchanged.

| Tool/path | Source change | Compatibility review and deferred proof |
|---|---|---|
| All eight Vitest consumers | Exact4.1.12 | Replaces the affected runner/mocker and removes tinypool through the supported runner upgrade, without a cross-major worker override |
| Vitest's Vite | Scoped7.3.7 | Within the runner's declared range; retains the Vite7 line rather than adopting Vite8 |
| Web Happy DOM | Exact21.0.0 | Includes the newer SSRF defaults as well as the VM-evaluation changes; DOM/component compatibility still unexecuted |
| Root ESLint | Exact10.14.0 | Removes the legacy eslintrc/js-yaml/minimatch3 path and aligns the existing `@eslint/js10.0.1` peer relationship |
| Modern minimatch callers | Scoped11.0.1 | ESLint10, config-array>=0.23.5 and TS-ESLint's estree use the available named/class APIs; do not override legacy default-import consumers |
| React Hooks plugin's Zod | Scoped4.6.6 | Plugin7.1.1 already uses `zod/v4` and declares support for Zod4 |

Node remains pinned to22.16.0 and pnpm to10.34.5. The root engine declaration is
narrowed to `^22.13.0 || >=24.0.0` to reflect ESLint10's supported range instead
of implying every Node22 minor works. ESLint's flat config, rule severities,
ignore patterns, React Hooks rules and Next rules are unchanged. The modern
minimatch override is not imposed on old config-array versions. Its brace
dependency resolves to the patched5.x line without forcing brace-expansion1
callers onto a different API.

Vitest4's default excludes no longer protect built `dist` directories. Three
small configs for contracts, AI and Plaid add `**/dist/**` to
`configDefaults.exclude` while retaining ordinary source/test discovery. Other
packages already restrict discovery or do not emit builds. Database tests stay
serialized. Numeric timeouts and the JSON reporter fields used by existing
mutation parsers are retained in the reviewed upstream source, but their
execution compatibility is unverified. Do not reuse frozen d1 manifests as
though these new package and source identities matched.

The Happy DOM environment explicitly retains disabled JavaScript evaluation,
CSS/iframe page loading and image loading. It leaves CORS/TLS enforcement intact.
Vitest executes test modules and React callbacks separately. These settings do
not establish a sandbox or blanket network isolation: explicit fetch and iframe
`srcdoc` still exist. Do not re-enable the resource defaults just to make a test
green or suppress validation failures.

Primary review sources:

- [Vitest4 migration guide](https://v4.vitest.dev/guide/migration.html),
  [exact runner package](https://raw.githubusercontent.com/vitest-dev/vitest/v4.1.12/packages/vitest/package.json),
  [JSON reporter](https://raw.githubusercontent.com/vitest-dev/vitest/v4.1.12/packages/vitest/src/node/reporters/json.ts).
- [Happy DOM21 release](https://github.com/capricorn86/happy-dom/releases/tag/v21.0.0),
  [default settings](https://raw.githubusercontent.com/capricorn86/happy-dom/v21.0.0/packages/happy-dom/src/browser/DefaultBrowserSettings.ts).
- [ESLint10 migration guide](https://eslint.org/docs/latest/use/migrate-to-10.0.0),
  [exact package](https://raw.githubusercontent.com/eslint/eslint/v10.14.0/package.json),
  [TS-ESLint peer contract](https://raw.githubusercontent.com/typescript-eslint/typescript-eslint/v8.65.0/packages/utils/package.json),
  [minimatch11 package](https://raw.githubusercontent.com/isaacs/minimatch/v11.0.1/package.json).

Pinned pnpm completed `install --lockfile-only --ignore-scripts` using registry
metadata. This generated the lockfile without creating node_modules, downloading
package code or running lifecycle scripts. This is source preparation, not an
installation or test verdict. Per the current operator instruction, new audits,
frozen installation, installed-lock comparison, source/secret checks, unit tests,
lint, builds, canonical/mutation/browser runs all wait for unchanged host
admission. No tool vulnerability is marked verified-retired at this stage.
Raw source-preparation receipts remain private in
`.evidence/dev-tool-remediation-20261101`.

The follow-up admission check observed AC power, an open lid and acceptable
load/disk/synchronization conditions, but only 1,497,792,512 available memory
bytes against the unchanged 2,147,483,648 minimum. Admission was refused. No
installation, audit, lint, secret scan, test, build or mutation ran during this
development-tool source follow-up. Preserve **INVALID_ENVIRONMENT — NO TEST
VERDICT** for that admission and **NOT RUN** for the verification stages.

After admission, first check the exact frozen install and installed lock, then
both production and full-graph advisory reports, test discovery after build,
contract/ops/Prisma compatibility, component and mocked-provider tests, the full
lint/ignore scope and React Hooks/Next canaries. Only a valid exact-candidate
canonical baseline admits the applicable mutation suite. Do not combine these
results with old SHA counts, alter assertions to accommodate tool regressions,
or claim old hosted evidence transfers to these changes.

## Verification still required

Only manifest/lock resolution and graph consistency, diff inspection and fresh registry advisory
observations are complete. Frozen installation, installed-lock comparison,
build/typecheck/lint, unit/controls/architecture checks, fresh migrations,
restricted-role DB/HTTP/billing integration, actual refreshed scanner proof,
applicable mutations and hosted browser/provider acceptance remain **NOT RUN on
this candidate**. No prior SHA's PASS transfers.

Raw audit and lock-resolution receipts remain private outside Git under
`.evidence/security-dependencies-20261101` and
`.evidence/production-readiness-20261101-02`. Preserve the newer remote staging
deployment hold, strict TLS, migration phases and restore-admission boundaries
through any eventual source convergence. Production remains closed.
