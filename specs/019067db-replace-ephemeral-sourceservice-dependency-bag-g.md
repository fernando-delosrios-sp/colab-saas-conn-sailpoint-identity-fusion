# Replace ephemeral SourceService dependency-bag getters with focused context interfaces implemented directly by SourceService and passed via this.

Run `019067db-1356-47d6-afa9-b8dd8772b660` · workflow `adw_plan_build_test_2x`

## Request

Ticket #6: Replace ephemeral dependency-bag getters in SourceService with focused context or direct service passing

Impact: Medium | Risk: Low | Estimated blast radius: ~5 files (`src/services/sourceService/sourceService.ts`, `sourceDiscovery.ts`, `managedAccountFetcher.ts`, `sourceAggregator.ts`, `reverseCorrelationArtifacts.ts`)

Problem:
`SourceService` defines 4 large getter properties (`discoveryDeps`, `managedAccountFetcherDeps`, `aggregatorDeps`, `reverseCorrelationDeps`) that allocate and assemble 8-17 fields, bound methods, and nested state objects on every call, creating unnecessary allocation and maintenance churn whenever a helper needs another method or field.

Locations:
- `src/services/sourceService/sourceService.ts:1150-1230`
- `src/services/sourceService/sourceDiscovery.ts:15-35`
- `src/services/sourceService/managedAccountFetcher.ts:20-40`
- `src/services/sourceService/sourceAggregator.ts:15-25`
- `src/services/sourceService/reverseCorrelationArtifacts.ts:25-50`

Change to make:
1. Replace the synthetic dependency-bag getters with focused context interfaces or direct `SourceService` passing to `sourceDiscovery`, `managedAccountFetcher`, `sourceAggregator`, and `reverseCorrelationArtifacts`.
2. Remove the 4 ephemeral getter methods from `SourceService`.
3. Keep helper unit tests updated and clear.

Preserve existing contracts:
- `connector-spec.json` (commands, input attributes, config schemas, customizer interfaces)
- `createOperationHandler` wrapping in `src/index.ts`
- `ConnectorError` with standard `ConnectorErrorType`
- Recording/replay adapter layering (`RecordingApiAdapter`, `ReplayApiAdapter`, `DryRunApiAdapter`) and NDJSON storage
- Canonical domain terminology (`openspec/specs/ubiquitous-language/spec.md`)
- Verification: `npm run ci:quality` passes (do not commit internal Artifactory URLs in `package-lock.json`)

Origin: Ticket #1 code simplification review (scout run `9932ae00-420d-4d5a-81b1-369adae042d4`).

## Steps

1. In src/services/sourceService/sourceDiscovery.ts, replace SourceDiscoveryDeps and its nested state object with a focused SourceDiscoveryContext (log, client, run, config: Pick<FusionConfig, 'sources' | 'spConnectorInstanceId'>, internalRecordsDir?) so fetchAllSources returns a module-private discovery result object (allSources, sourcesById, fusionSourceId, fusionSourceOwner, fusionSourceManagementWorkgroupId) while keeping run.sourcesByName populated, and simplify validateAccountJmespathFilters to take (managedSources, accountJmespathFiltersBySourceName) directly.
2. In src/services/sourceService/managedAccountFetcher.ts, rename ManagedAccountFetcherDeps to ManagedAccountFetcherContext, invoke context.fetchAccountsBySourceIdGenerator(...) as a method without destructuring so this-binding and spies stay intact, read live batchCumulativeCount/batchWatermarkTimestamp/referencedAttributeSet/internalRecordsDir from context, and pass context directly to collectAccountsFromBatch without a per-page slice wrapper.
3. In src/services/sourceService/sourceAggregator.ts, replace SourceAggregationTaskDeps with SourceAggregationTaskContext (log, client, getSourceById(id)) and SourceAggregatorDeps with SourceAggregatorContext extending SourceAggregationTaskContext with fusionSourceId, managedSources, and aggregationDateCache; call context.getSourceById(...) as a method without destructuring. Dropping the incidental eager fusionSourceId read on aggregateDelayedSources and getLatestAggregationDate is intentional because neither function uses fusionSourceId, while aggregateManagedSources still reads context.fusionSourceId, aggregateDelayedSources still reads context.managedSources, and getLatestAggregationDate still checks context.getSourceById(sourceId).
4. In src/services/sourceService/reverseCorrelationArtifacts.ts, replace ReverseCorrelationDeps with ReverseCorrelationContext (log, client, config, run, fusionSourceId, getFusionSource(), listSourceSchemas(), invalidateSourceSchemasCache(), reverseCorrelationReadinessBySourceName, waitForIdentityProfileMapping()); invoke every method on context without destructuring (removing destructuring of invalidateSourceSchemasCache in ensureFusionSchemaAttribute) and read context.fusionSourceId lazily only at the four sites that require the Fusion source ID.
5. In src/services/sourceService/sourceService.ts, have SourceService implement SourceDiscoveryContext, ManagedAccountFetcherContext, SourceAggregatorContext, and ReverseCorrelationContext; expose the required context members cleanly (readonly config/log/client/accountJmespathFiltersBySourceName/batchLimitedSourceNames/aggregationDateCache/reverseCorrelationReadinessBySourceName, batchCumulativeCount/batchWatermarkTimestamp, invalidateSourceSchemasCache(sourceId), and waitForIdentityProfileMapping) while keeping internal fields like sourcesById, allSourcesValue, fusionSourceIdValue, sourceSchemasCache, and workgroupMemberIdsByWorkgroupId private; pass this directly at all helper call sites (and pass this.managedSources, this.accountJmespathFiltersBySourceName to validateAccountJmespathFilters), assign fetchAllSources result fields plus clear workgroupMemberIdsByWorkgroupId in SourceService.fetchAllSources, and delete the module dependency builder getters (aggregationTaskDeps, discoveryDeps, managedAccountFetcherDeps, aggregatorDeps, reverseCorrelationCoreDeps, reverseCorrelationDeps).
6. Update helper unit tests in src/services/sourceService/__tests__/attributePruning.test.ts (use ManagedAccountFetcherContext) and src/services/sourceService/__tests__/internalRecordSource.test.ts (pass SourceDiscoveryContext with config instead of nested discoveryState), and verify or add targeted coverage in src/services/sourceService/__tests__/sourceService.test.ts for SourceService delegation (including batch reset followed by fetchManagedAccounts, schema cache invalidation via ensureFusionSchemaAttribute, and existing method spies). Keep exported context interfaces aligned with knip so no unused exported types remain.

## Files

- src/services/sourceService/sourceDiscovery.ts
- src/services/sourceService/managedAccountFetcher.ts
- src/services/sourceService/sourceAggregator.ts
- src/services/sourceService/reverseCorrelationArtifacts.ts
- src/services/sourceService/sourceService.ts
- src/services/sourceService/__tests__/attributePruning.test.ts
- src/services/sourceService/__tests__/internalRecordSource.test.ts
- src/services/sourceService/__tests__/sourceService.test.ts

## Acceptance

- SourceService no longer defines discoveryDeps, managedAccountFetcherDeps, aggregatorDeps, aggregationTaskDeps, reverseCorrelationCoreDeps, or reverseCorrelationDeps getters.
- SourceService declares and satisfies implements SourceDiscoveryContext, ManagedAccountFetcherContext, SourceAggregatorContext, ReverseCorrelationContext under TypeScript strict mode; every SourceService call site to sourceDiscovery, managedAccountFetcher, sourceAggregator, and reverseCorrelationArtifacts passes this directly (or passes this.managedSources and this.accountJmespathFiltersBySourceName to validateAccountJmespathFilters), with no .bind(this) calls and no synthetic *Deps object literals remaining in those call paths.
- All helper method calls on context preserve this-binding (fetchAccountsBySourceIdGenerator, getSourceById, getFusionSource, listSourceSchemas, invalidateSourceSchemasCache, waitForIdentityProfileMapping); lazy fusionSourceId reads do not throw in reverse-correlation operations where the Fusion source is unset, aggregateManagedSources still asserts the Fusion source via context.fusionSourceId, aggregateDelayedSources still asserts loaded sources via context.managedSources, and getLatestAggregationDate still asserts the target source via context.getSourceById(sourceId) without the incidental eager fusionSourceId check.
- State updates and resets (fetchAllSources, workgroupMemberIdsByWorkgroupId clear, setReferencedAttributeSet, internalRecordsDir assignment, resetBatchCumulativeCount/resetBatchWatermarkTimestamp, clearReverseCorrelationReadinessCache, invalidateSourceSchemasCache) are observed consistently by subsequent helper calls without stale references.
- All unit tests in attributePruning.test.ts, internalRecordSource.test.ts, and sourceService.test.ts (including method spies) remain clear and pass, existing connector contracts are preserved, and npm run ci:quality (typecheck, test, lint including knip, and build) passes with no internal Artifactory URLs in package-lock.json.
