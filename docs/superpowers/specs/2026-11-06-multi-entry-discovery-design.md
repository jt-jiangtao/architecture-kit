# Workspace multi-entry discovery

Approved scope: fix the external scanner blocking Action-Driver's Codex component reconstruction. Keep one scan record per opted-in workspace package; retain `entry` as the deterministic primary source for existing consumers and add optional `entries` for all resolved public roots. Existing explicit scan configuration is unchanged.

Resolve root, conditional, subpath and wildcard exports against known package TypeScript sources, retaining the existing reproducible compiler output mapping. Exports present but unresolvable still fail; CSS/JSON exports are not TypeScript roots. Packages without exports use their non-declaration TypeScript sources. Documented asset-only packages retain an empty entries array, with manifest as the display entry; no TypeDoc conversion runs for them. Resolve the nearest existing package/ancestor tsconfig.json or tsconfig.base.json, validating each input through the existing input callback. Do not generate barrels, modify target manifests, or bypass path validation.

TypeDoc and the type catalog must consume every root, deduplicating identical declarations re-exported through multiple roots. Distinct public declarations must not silently overwrite one another. Existing `entry` display fields remain compatible. Deterministic sorted roots and package records are required.

Acceptance: conditional single-root compatibility; subpath-only and wildcard roots; no-exports application; ancestor tsconfig; unresolved exports error; no cross-package/source-symlink inclusion; secondary-root API and type extraction; duplicate re-export deduplication. Run scoped tests and then actual Action-Driver discovery. Successful discovery is not acceptance of the component UI or the whole architecture pipeline.
