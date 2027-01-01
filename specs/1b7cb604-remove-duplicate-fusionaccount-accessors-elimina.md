# Remove duplicate FusionAccount accessors, eliminate FusionLayers callback trampolines, and replace mutable static FusionAccount.config state with a single per-run FusionAccountFactory entry point.

Run `1b7cb604-0876-46bd-a0c9-647815ccb4bc` · workflow `adw_plan_build_test_2x`

## Request

Ticket #7: Consolidate redundant aliases, static config, and callback trampolines in FusionAccount and FusionLayers

Impact: Medium | Risk: Medium | Estimated blast radius: ~8 files across `src/model/` and callers

Problem:
`FusionAccount` defines multiple redundant getter aliases:
- `managedKey`, `managedKeyOrUndefined`, and `managedAccountId` all return `this.managedKeyValue`
- `name` and `displayName` alias `this.nameValue`
- `identityId` and `identityIdAttribute` alias `this.identityInfoValue?.id`
- `attributes` and `currentAttributes` alias `this.attributeBagValue.current`

In addition, `FusionLayers.addIdentityLayer` and `addManagedAccountLayer` take up to 8 callback closures to mutate private `FusionAccount` fields (`emailValue`, `iscAccountIdValue`, etc.), and `FusionAccount.configure(config)` stores mutable static state (`FusionAccount.config`) creating hidden cross-test coupling.

Locations:
- `src/model/fusionAccount.ts:35-80`
- `src/model/fusionAccount.ts:183-195`
- `src/model/fusionAccount.ts:209-223`
- `src/model/fusionAccount.ts:233-241`
- `src/model/fusionAccount.ts:333-341`
- `src/model/fusionAccount.ts:390-440`
- `src/model/fusionLayers.ts:35-120`

Change to make:
1. Standardize on canonical domain accessors (`managedKey`, `name`, `identityId`, `attributes`) and update callers to drop the duplicate aliases.
2. Refactor `FusionLayers` so layer updates do not rely on callback trampolines to mutate private `FusionAccount` fields.
3. Pass configuration via constructor/factory instead of mutable static `FusionAccount.config` state.

Preserve existing contracts:
- `connector-spec.json` (commands, input attributes, config schemas, customizer interfaces)
- `createOperationHandler` wrapping in `src/index.ts`
- `ConnectorError` with standard `ConnectorErrorType`
- Recording/replay adapter layering (`RecordingApiAdapter`, `ReplayApiAdapter`, `DryRunApiAdapter`) and NDJSON storage
- Canonical domain terminology (`openspec/specs/ubiquitous-language/spec.md`)
- Verification: `npm run ci:quality` passes (do not commit internal Artifactory URLs in `package-lock.json`)

Origin: Ticket #1 code simplification review (scout run `9932ae00-420d-4d5a-81b1-369adae042d4`).

## Steps

1. In openspec/specs/ubiquitous-language/spec.md, define FusionAccountFactory as a Fusion account structural term (in both the Fusion account collaborator requirements near line 528 and the glossary table near line 1110): the run-scoped factory that holds precomputed managedSourceNames, recordSourceNames, sourceTypesByName, and threshold/history settings to construct FusionAccount instances without static global state.
2. In src/model/fusionLayers.ts, refactor addIdentityLayer to return an IdentityLayerResult ({ email, identityInfo }) instead of invoking setEmail/setIdentityInfo callbacks, and remove the four unused parameters (iscAccountId, setIscAccountId, setSourceName, invalidateSourceCache) from addManagedAccountLayer.
3. In src/model/fusionAccountFactories.ts, introduce FusionAccountFactory as the single entry point for constructing FusionAccount instances (fromFusionAccount, fromIdentity, fromManagedAccount, fromFusionDecision) with precomputed shared ReadonlySet sets (managedSourceNames, recordSourceNames), sourceTypesByName lookup (configuredSourceType), instance-scoped includeRecordSources(names), maxHistoryMessages, and fusionAccountRefreshThresholdInSeconds; update correlatedAuthoritativeIdentityAlias and internal builders to take the factory instance instead of reading static FusionAccount state, and re-export FusionAccountFactory from src/model/account.ts.
4. In src/model/fusionAccount.ts, remove all mutable static config/source-set fields and methods (config, managedSourceNamesValue, recordSourceNamesValue, configure, managedSourceNames, recordSourceNames, includeRecordSources, configuredSourceType, ensureConfig) and remove the duplicate static fromFusionAccount/fromIdentity/fromManagedAccount/fromFusionDecision methods so FusionAccountFactory is the sole factory entry point; accept FusionAccountFactory directly in constructor and createForFactory(factory: FusionAccountFactory); remove redundant aliases (managedKeyOrUndefined, managedAccountId, displayName, setDisplayName, identityIdAttribute, currentAttributes) and unused sourceAttributeMapCache/sourceAttributeMap; update addIdentityLayer to apply the returned IdentityLayerResult directly and addManagedAccountLayer to call FusionLayers without unused arguments or callback closures.
5. In src/model/fusionAccountUtils.ts, delete resolveFusionAccountNameOrDisplayName (whose displayName fallback becomes dead once FusionAccount.displayName is removed). In src/model/fusionRun.ts, construct readonly accountFactory = new FusionAccountFactory(config ?? { sources: [] }) in the FusionRun constructor (with no mutator that could overwrite the factory), replace resolveFusionAccountNameOrDisplayName calls at lines 833, 834, and 852 with account.name || fallback, and update removeMatchAccount and conflictTrackingKey to read canonical managedKey.
6. Update production factory, run-wiring, and source-discovery callers: replace FusionAccount.includeRecordSources in src/services/sourceService/sourceDiscovery.ts with deps.run.accountFactory.includeRecordSources (removing the unused FusionAccount import); in src/services/formService/formService.ts change the default parameter to private run: FusionRun = new FusionRun(log, config); in src/services/fusionService/fusionService.ts remove FusionAccount.configure(config) without replacing this.run.accountFactory and call this.run.accountFactory.fromFusionAccount(...); update src/services/fusionService/identityProcessor.ts, src/services/fusionService/decisionProcessor.ts, src/services/accountAssembly/accountAssembly.ts, and src/services/definitionService/definitionService.ts to build Fusion accounts exclusively via run.accountFactory.from*(...).
7. Update production callers of removed FusionAccount aliases to use canonical managedKey and name in src/services/formService/formBuilder.ts, src/services/formService/formHtml.ts, src/services/formService/formService.ts, src/services/formService/helpers.ts, src/services/fusionService/helpers.ts, src/services/fusionService/reportAccountResolver.ts, src/services/matchingService/matchOutcomeDispatcher.ts, and src/services/matchingService/matchingService.ts.
8. Update all unit tests and scenario harnesses (including src/services/mappingService/__tests__/mapService.test.ts) to remove FusionAccount.configure/includeRecordSources static calls, construct FusionAccountFactory (or pass config into new FusionRun(log, config) / mockRun.accountFactory) and call factory.from*(...), update FusionLayers.addIdentityLayer tests to assert on the returned result object, remove the obsolete resolveFusionAccountNameOrDisplayName test and import in src/model/__tests__/fusionAccount.test.ts, replace mock/assert references to managedAccountId/managedKeyOrUndefined/displayName/identityIdAttribute with managedKey/name/identityId, and add a test in src/model/__tests__/fusionAccount.test.ts verifying isolated FusionAccountFactory instances do not share mutable state.

## Files

- openspec/specs/ubiquitous-language/spec.md
- src/model/fusionLayers.ts
- src/model/fusionAccountFactories.ts
- src/model/fusionAccount.ts
- src/model/account.ts
- src/model/fusionAccountUtils.ts
- src/model/fusionRun.ts
- src/services/sourceService/sourceDiscovery.ts
- src/services/fusionService/fusionService.ts
- src/services/fusionService/identityProcessor.ts
- src/services/fusionService/decisionProcessor.ts
- src/services/accountAssembly/accountAssembly.ts
- src/services/definitionService/definitionService.ts
- src/services/formService/formBuilder.ts
- src/services/formService/formHtml.ts
- src/services/formService/formService.ts
- src/services/formService/helpers.ts
- src/services/fusionService/helpers.ts
- src/services/fusionService/reportAccountResolver.ts
- src/services/matchingService/matchOutcomeDispatcher.ts
- src/services/matchingService/matchingService.ts
- src/model/__tests__/fusionAccount.test.ts
- src/model/__tests__/fusionLayers.test.ts
- src/model/__tests__/fusionRun.test.ts
- src/model/__tests__/claimOnlyThenMerge.test.ts
- src/model/__tests__/managedAccountLink.test.ts
- src/model/__tests__/fusionLayers.refreshLookup.test.ts
- src/services/accountAssembly/__tests__/accountAssembly.test.ts
- src/services/definitionService/__tests__/defineService.test.ts
- src/services/definitionService/__tests__/recordUniqueRegistration.test.ts
- src/services/formService/__tests__/formBuilder.test.ts
- src/services/formService/__tests__/formService.test.ts
- src/services/formService/__tests__/helpers.test.ts
- src/services/fusionService/__tests__/candidateRegistry.test.ts
- src/services/fusionService/__tests__/decisionProcessor.test.ts
- src/services/fusionService/__tests__/fusionReportBuilder.test.ts
- src/services/fusionService/__tests__/fusionReportHelpers.test.ts
- src/services/fusionService/__tests__/fusionService.testFixtures.ts
- src/services/fusionService/__tests__/fusionService.aggregation.test.ts
- src/services/fusionService/__tests__/fusionService.decisions.test.ts
- src/services/fusionService/__tests__/fusionService.report.test.ts
- src/services/fusionService/__tests__/managedAccountAnalysisRecorder.test.ts
- src/services/fusionService/__tests__/reportAccountResolver.test.ts
- src/services/mappingService/__tests__/mapService.test.ts
- src/services/matchingService/__tests__/deferredEndToEnd.test.ts
- src/services/matchingService/__tests__/deferredMatchCap.test.ts
- src/services/matchingService/__tests__/exhaustiveScoringOracle.test.ts
- src/services/matchingService/__tests__/matchOutcomeDispatcher.test.ts
- src/services/matchingService/__tests__/matchService.test.ts
- src/services/matchingService/__tests__/reviewerAvailability.test.ts
- src/services/sourceService/__tests__/internalRecordSource.test.ts
- src/operations/helpers/__tests__/hydrateCorrelatedManagedAccountIdentities.test.ts
- src/operations/__tests__/scenario/harness/ReplayAdapter.ts
- src/operations/__tests__/scenario/harness/fernandoMatchingReplay.ts

## Acceptance

- openspec/specs/ubiquitous-language/spec.md defines FusionAccountFactory alongside the Fusion account structural terms and glossary table.
- FusionAccount exposes only canonical accessors (managedKey, name, identityId, attributes), has no duplicate getter/setter aliases (managedKeyOrUndefined, managedAccountId, displayName, setDisplayName, identityIdAttribute, currentAttributes) or unused sourceAttributeMap, and resolveFusionAccountNameOrDisplayName is removed from src/model/fusionAccountUtils.ts.
- FusionLayers.addIdentityLayer and FusionLayers.addManagedAccountLayer take no field-mutation callback closures; FusionAccount.addIdentityLayer applies the returned IdentityLayerResult directly while preserving identity alias fallback and email assignment semantics.
- FusionAccountFactory is the single factory entry point for constructing Fusion accounts (static FusionAccount.from* and static FusionAccount.configure/managedSourceNames/recordSourceNames/includeRecordSources/configuredSourceType are removed); two FusionAccountFactory instances with different configs remain isolated while sharing precomputed ReadonlySet references across accounts built by the same factory.
- FusionRun creates readonly accountFactory in its constructor (including default FormService runs via new FusionRun(log, config)), FusionService never overwrites run.accountFactory, and fetchAllSources registers discovered Internal Record sources onto deps.run.accountFactory without affecting any other FusionRun.
- connector-spec.json, createOperationHandler wrapping in src/index.ts, ConnectorError types, recording/replay/dry-run adapters, and package-lock.json registry URLs remain unchanged.
- npm run ci:quality (typecheck, Vitest unit tests, eslint/connector-spec/changelog/knip lint checks, and ncc build) and npm run typecheck:tests pass.
