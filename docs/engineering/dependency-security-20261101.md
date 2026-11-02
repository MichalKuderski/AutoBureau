# Dependency security candidate — November 1, 2026

**Not release-ready.** This local candidate descends from scanner refresh
`6aa099edd76df5a37a9e7d14b35805c00eb5bd53`; neither it nor its dependency
patches have been published or deployed. Frozen runtime137 and d1 remain intact.

## Narrow patch and actual observations

Both web and billing now pin Next.js **15.5.28**, replacing the lockfile's
15.5.22. The pinned Node22.16.0/pnpm10.34.5 tools resolved the lockfile using
`install --lockfile-only --ignore-scripts`. No node_modules was created and no
package lifecycle script ran. The diff is limited to these two package
specifiers and Next/env/SWC package resolution/integrity/snapshot entries.
No Next16 migration, schema change or application architecture change is made.

A following targeted change pins Next-owned PostCSS8.5.24 and sharp0.35.5,
nanoid major3 at3.3.18, source-map-js1.2.2, and only the already-Zod4 Vercel
cli-config dependency at4.6.6. Next15.5.28 explicitly permits sharp
`^0.34.3 || ^0.35.5`; the direct Zod3 and Prisma6 lines stay unchanged.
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

## Resolution status and findings that remain open

| Component | Observed locked version | Advisory minimum | Required review |
|---|---|---|---|
| PostCSS |8.5.24|8.5.23|Advisory no longer reported; build compatibility remains unverified|
| sharp |0.35.5|0.35.5|Advisory no longer reported; native/image compatibility remains unverified|
| nanoid3 |3.3.18|3.3.18|Advisory no longer reported; regression verification pending|
| source-map-js |1.2.2|1.2.2|Advisory no longer reported; regression verification pending|
| deepmerge-ts |7.1.5|8.0.0|Prisma config/CLI dependency and major-version compatibility|
| Zod |3.25.76 and4.6.6|4.6.6|Direct Zod3 remains flagged; scoped existing-Zod4 path updated|

The two remaining high advisories are direct Zod3 and Prisma-config deepmerge-ts7.
Do not force blanket major-version overrides merely to clear the report. Zod4
applies defaults inside optional properties: current
`ObligationDetailsPatchSchema = createFields.partial()` could populate omitted
fields under that change. `onboarding.ts` also uses the old one-argument
`z.record(z.unknown())` form. A Zod migration needs explicit patch-no-reset,
onboarding, contract/error and integration tests. Bounded requests and a disabled
provider are not substitutes for documenting/retiring the findings.

Lock resolution also reports the inherited `@eslint/js10.0.1` peer expectation
for ESLint10 against ESLint9.39.5. This candidate did not change that pre-existing
tooling relationship; it remains visible for separate review.

## Verification still required

Only manifest/lock resolution and graph consistency, diff inspection and fresh registry advisory
observations are complete. Frozen installation, installed-lock comparison,
build/typecheck/lint, unit/controls/architecture checks, fresh migrations,
restricted-role DB/HTTP/billing integration, actual refreshed scanner proof,
applicable mutations and hosted browser/provider acceptance remain **NOT RUN on
this candidate**. No prior SHA's PASS transfers.

Raw audit and lock-resolution receipts remain private outside Git under
`.evidence/security-dependencies-20261101`. Preserve the newer remote staging
deployment hold, strict TLS, migration phases and restore-admission boundaries
through any eventual source convergence. Production remains closed.
