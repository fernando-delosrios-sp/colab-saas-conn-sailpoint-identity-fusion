# Inline the four pre-score, identity-match, deferred-match, and automatic-merge resolution helpers directly onto MatchOutcomeDispatcher as private methods and delete the four callback interfaces, callback factory methods, and three indirection modules.

Run `17fac047-0d3b-4c63-ae66-2a68b67d983c` · workflow `adw_plan_build_test_2x`

## Request

Ticket #3: Remove callback ping-pong indirection in MatchOutcomeDispatcher

Impact: High | Risk: Low-Medium | Estimated blast radius: 4 files (`src/services/matchingService/matchOutcomeDispatcher.ts`, `preScoreGate.ts`, `identityMatchResolution.ts`, `deferredMatchResolution.ts`)

Problem:
`MatchOutcomeDispatcher` builds four callback bag interfaces (`PreScoreGateCallbacks`, `AutoMergeCallbacks`, `IdentityMatchResolutionCallbacks`, `DeferredMatchResolutionCallbacks`) and instantiates anonymous wrapper objects on every batch/managed account via `preScoreCallbacks()`, `autoMergeCallbacks()`, `identityResolutionCallbacks()`, and `deferredResolutionCallbacks()`. The free functions (`resolveAccountBeforeScoring`, `resolveIdentityMatchOutcome`, `resolveLiveDeferredMatchOutcome`, `tryAutoMergeFromMatches`) only branch and call right back into private methods of `MatchOutcomeDispatcher` (`handleExactMatch`, `handlePartialMatch`, `handleAuthoritativeNonMatch`, `handleDeferredMatch`, `tryAutoMergeIntoDeferredAnchor`, `scorePersistedAnchorsForAutoMerge`).

Locations:
- `src/services/matchingService/matchOutcomeDispatcher.ts:388-444`
- `src/services/matchingService/preScoreGate.ts:10-23`
- `src/services/matchingService/identityMatchResolution.ts:9-46`
- `src/services/matchingService/deferredMatchResolution.ts:13-98`

Change to make:
1. Move the resolution logic directly onto `MatchOutcomeDispatcher` as private methods (or pass `this` directly into the sub-modules without intermediary callback interfaces).
2. Remove the four callback interfaces and callback factory methods.
3. Preserve exact outcome decisions and event telemetry.

Preserve existing contracts:
- `connector-spec.json` (commands, input attributes, config schemas, customizer interfaces)
- `createOperationHandler` wrapping in `src/index.ts`
- `ConnectorError` with standard `ConnectorErrorType`
- Recording/replay adapter layering (`RecordingApiAdapter`, `ReplayApiAdapter`, `DryRunApiAdapter`) and NDJSON storage
- Canonical domain terminology (`openspec/specs/ubiquitous-language/spec.md`)
- Verification: `npm run ci:quality` passes (do not commit internal Artifactory URLs in `package-lock.json`)

Origin: Ticket #1 code simplification review (scout run `9932ae00-420d-4d5a-81b1-369adae042d4`).

## Steps

1. In src/services/matchingService/matchOutcomeDispatcher.ts, import isOwnershipModeSource from ../sourceService/managedAccountFetcher and sourceManualReviewPathAvailable from ./reviewerAvailability, and remove all value and type imports from ./preScoreGate, ./identityMatchResolution, and ./deferredMatchResolution.
2. In src/services/matchingService/matchOutcomeDispatcher.ts, remove the export keyword from PreScoreOutcome and DeferredMatchDrainContext so they stay module-private for knip, and remove the four callback factory methods: preScoreCallbacks, autoMergeCallbacks, identityResolutionCallbacks, and deferredResolutionCallbacks.
3. Add private methods resolveAccountBeforeScoring, tryAutoMergeFromMatches, resolveIdentityMatchOutcome, and resolveLiveDeferredMatchOutcome directly on MatchOutcomeDispatcher using this.deps and direct private method calls; pass optional serializeExactMatch into resolveIdentityMatchOutcome and tryAutoMergeFromMatches to keep exact-match handleExactMatch execution single-flight, and evaluate sourceManualReviewPathAvailable(this.deps.config, sourceInfo, this.deps.run) directly in resolveLiveDeferredMatchOutcome.
4. Update call sites inside MatchOutcomeDispatcher (runMatchSweep, runDeferredDrainForSource, dispatchScoredOutcome, and tryAutoMergeIntoDeferredAnchor) to call the new private methods directly while preserving every outcome branch, debug-level log guard, work-queue claim, deferred exact-match identityId lookup, and telemetry event.
5. Delete src/services/matchingService/preScoreGate.ts, src/services/matchingService/identityMatchResolution.ts, and src/services/matchingService/deferredMatchResolution.ts so no orphaned modules or callback interfaces remain.

## Files

- src/services/matchingService/matchOutcomeDispatcher.ts
- src/services/matchingService/preScoreGate.ts
- src/services/matchingService/identityMatchResolution.ts
- src/services/matchingService/deferredMatchResolution.ts

## Acceptance

- PreScoreGateCallbacks, AutoMergeCallbacks, IdentityMatchResolutionCallbacks, DeferredMatchResolutionCallbacks, and the callback factories preScoreCallbacks, autoMergeCallbacks, identityResolutionCallbacks, and deferredResolutionCallbacks are removed, and preScoreGate.ts, identityMatchResolution.ts, and deferredMatchResolution.ts are deleted.
- MatchOutcomeDispatcher exposes only runMatchSweep as its public method and executes pre-score gating, identity-match resolution, deferred-match resolution, and automatic-merge evaluation via direct private method calls without allocating per-account callback wrapper objects.
- Managed source account pre-score gating (ownership-eligible enqueue, ownership-mode skip, already-linked skip without INFO logging, no-reviewer non-match, and correlated-orphan identity-layer non-match), identity-match dispatch (persisted anchor scoring, rank-1 automatic merge with single-flight serialization, partial-match form creation, and manual-review-unavailable authoritative non-match), and deferred-candidate drain (deferred auto-merge, pending peer promotion, and deferred claim) produce identical MatchSweepResult counts, resolved outcomes, and LogService events (autoMerged, formsQueued, nonMatch, match).
- Existing contracts (connector-spec.json, createOperationHandler wrapping in src/index.ts, ConnectorError usage, recording/replay adapters, and package-lock.json) remain unchanged, and npm run ci:quality passes including typecheck, Vitest unit tests, ESLint, knip, and ncc build.
