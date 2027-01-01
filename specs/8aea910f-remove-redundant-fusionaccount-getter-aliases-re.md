# Remove redundant FusionAccount getter aliases, replace FusionLayers callback trampolines with direct return values, and pass explicit config to FusionAccount factories instead of mutable static state.

Run `8aea910f-2ffc-44b3-967a-dca4780d0f81` · workflow `adw_plan_build_test_2x`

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

1. Refactor src/model/fusionLayers.ts so addIdentityLayer(identity, attributeBag, identityInfo, modified?) computes and returns { email, identityInfo } instead of accepting setEmail/setIdentityInfo callbacks, and drop the four unused parameters (iscAccountId, setIscAccountId, setSourceName, invalidateSourceCache) from addManagedAccountLayer.
2. Update src/model/fusionAccount.ts to remove redundant aliases (managedKeyOrUndefined, managedAccountId, displayName, setDisplayName, identityIdAttribute, currentAttributes) and unused sourceAttributeMapCache/sourceAttributeMap, and update addIdentityLayer and addManagedAccountLayer to use the refactored FusionLayers signatures directly without callback closures.
3. Replace mutable static state on FusionAccount (config, managedSourceNamesValue, recordSourceNamesValue, configure, managedSourceNames, recordSourceNames, includeRecordSources, configuredSourceType, ensureConfig) with an exported FusionAccountConfig parameter passed into constructor/createForFactory and static factory methods (fromFusionAccount, fromIdentity, fromManagedAccount, fromFusionDecision), memoizing precomputed ReadonlySet source-name lookups and sourceType maps per config.sources array via a WeakMap so accounts sharing a config reuse sets without cross-test static coupling.
4. Update src/model/fusionAccountFactories.ts so buildFromFusionAccount, buildFromIdentity, buildFromManagedAccount, buildFromFusionDecision, and correlatedAuthoritativeIdentityAlias accept config: FusionAccountConfig and resolve configured source types from it instead of FusionAccount.configuredSourceType.
5. Update production factory and config callers: remove FusionAccount.configure(config) from src/services/fusionService/fusionService.ts, remove FusionAccount.includeRecordSources and its unused import from src/services/sourceService/sourceDiscovery.ts (Internal Record sources are already in config.sources with sourceType Record), and pass config to FusionAccount.from* in src/services/fusionService/fusionService.ts, src/services/fusionService/identityProcessor.ts, src/services/fusionService/decisionProcessor.ts, src/services/definitionService/definitionService.ts, and src/services/accountAssembly/accountAssembly.ts.
6. Update all production callers of removed FusionAccount aliases to canonical managedKey and name in src/model/fusionRun.ts, src/services/matchingService/matchingService.ts, src/services/matchingService/matchOutcomeDispatcher.ts, src/services/fusionService/helpers.ts, src/services/fusionService/reportAccountResolver.ts, src/services/formService/formBuilder.ts, src/services/formService/formHtml.ts, src/services/formService/helpers.ts, and src/services/formService/formService.ts.
7. Update unit tests and scenario harnesses: remove all FusionAccount.configure and FusionAccount.includeRecordSources calls, pass config explicitly to FusionAccount.from* and createForFactory, update src/model/__tests__/fusionLayers.test.ts to assert the return value of addIdentityLayer, update alias assertions and mock FusionAccount objects to managedKey/name/identityId, update src/model/__tests__/fusionAccount.test.ts to verify per-config source-set reuse and isolation across distinct configs, and update src/services/sourceService/__tests__/internalRecordSource.test.ts to verify Internal Record non-contributing behavior via config-scoped FusionAccount construction.

## Files

- src/model/fusionAccount.ts
- src/model/fusionAccountFactories.ts
- src/model/fusionLayers.ts
- src/model/fusionRun.ts
- src/services/accountAssembly/accountAssembly.ts
- src/services/definitionService/definitionService.ts
- src/services/formService/formBuilder.ts
- src/services/formService/formHtml.ts
- src/services/formService/formService.ts
- src/services/formService/helpers.ts
- src/services/fusionService/decisionProcessor.ts
- src/services/fusionService/fusionService.ts
- src/services/fusionService/helpers.ts
- src/services/fusionService/identityProcessor.ts
- src/services/fusionService/reportAccountResolver.ts
- src/services/matchingService/matchOutcomeDispatcher.ts
- src/services/matchingService/matchingService.ts
- src/services/sourceService/sourceDiscovery.ts
- src/model/__tests__/claimOnlyThenMerge.test.ts
- src/model/__tests__/fusionAccount.test.ts
- src/model/__tests__/fusionLayers.refreshLookup.test.ts
- src/model/__tests__/fusionLayers.test.ts
- src/model/__tests__/fusionRun.test.ts
- src/model/__tests__/managedAccountLink.test.ts
- src/operations/__tests__/scenario/harness/ReplayAdapter.ts
- src/operations/__tests__/scenario/harness/fernandoMatchingReplay.ts
- src/operations/helpers/__tests__/hydrateCorrelatedManagedAccountIdentities.test.ts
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

## Acceptance

- FusionAccount exposes only canonical accessors (managedKey, name, identityId, attributes) and no longer defines managedKeyOrUndefined, managedAccountId, displayName, setDisplayName, identityIdAttribute, currentAttributes, or sourceAttributeMap.
- No file under src/ calls FusionAccount.configure, FusionAccount.includeRecordSources, FusionAccount.managedSourceNames, FusionAccount.recordSourceNames, FusionAccount.configuredSourceType, or any removed getter/setter alias on FusionAccount.
- FusionLayers.addIdentityLayer returns { email, identityInfo } with no setter callback parameters, and FusionLayers.addManagedAccountLayer accepts only (workQueue, attributeBag, identityInfo, modified?, options?) with no setter or cache-invalidation callbacks; FusionAccount.addIdentityLayer still updates email and preserves existing identityAlias when the identity document name is blank.
- Constructing Fusion accounts with two different configs isolates managedSourceNames, recordSourceNames, and correlated authoritative alias resolution between them without static state leakage, while multiple Fusion accounts created with the same config share the same precomputed source-name ReadonlySet instance.
- Internal Record sources configured in config.sources with sourceType Record are treated as non-contributing Record sources in orphan detection without requiring any static includeRecordSources call.
- connector-spec.json, createOperationHandler wrapping in src/index.ts, ConnectorError types, and recording/replay/dry-run API adapters remain unchanged.
- npm run ci:quality (typecheck, vitest unit suite, eslint/connector-spec/changelog/knip lint, and ncc build) and npm run typecheck:tests pass with zero errors.
