# Remove duplicate FusionAccount accessor aliases and their displayName fallback helper, replace FusionLayers callback trampolines with direct return values and trimmed parameters, and pass FusionConfig explicitly to FusionAccount factories instead of mutable static state.

Run `13bfcbb2-90e0-4c7d-844b-8e48b0ae8673` · workflow `adw_plan_build_test_2x`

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

1. In src/model/fusionAccount.ts, remove redundant accessor aliases (managedKeyOrUndefined, managedAccountId, displayName, setDisplayName, identityIdAttribute, currentAttributes) and unused sourceAttributeMapCache/sourceAttributeMap, keeping canonical managedKey, name/setName, identityId, attributes, and identityDisplayName; in src/model/fusionAccountUtils.ts, remove resolveFusionAccountNameOrDisplayName.
2. In src/model/fusionLayers.ts and src/model/fusionAccount.ts, remove the setEmail and setIdentityInfo callbacks from FusionLayers.addIdentityLayer so it returns { email, identityInfo } for FusionAccount.addIdentityLayer to apply directly, and remove the four unused parameters (iscAccountId, setIscAccountId, setSourceName, invalidateSourceCache) from FusionLayers.addManagedAccountLayer and its call in FusionAccount.
3. In src/model/fusionAccount.ts and src/model/fusionAccountFactories.ts, remove mutable static config state (config, managedSourceNamesValue, recordSourceNamesValue, configure, managedSourceNames, recordSourceNames, includeRecordSources, configuredSourceType, ensureConfig); require config: FusionConfig on FusionAccount.createForFactory and all static factories (fromFusionAccount, fromIdentity, fromManagedAccount, fromFusionDecision), memoizing per-FusionConfig ReadonlySet instances (managedSourceNames, recordSourceNames) and source-type lookup via a WeakMap<FusionConfig, ...> that defaults config.sources ?? [] so sparse test configs never throw and instances constructed with the same config share sets without global mutation.
4. Update production callers to pass explicit config to FusionAccount factories and drop static configuration calls: remove FusionAccount.configure(config) from src/services/fusionService/fusionService.ts, remove FusionAccount.includeRecordSources and its unused import from src/services/sourceService/sourceDiscovery.ts (Internal Record sources are already present in config.sources with sourceType Record), and pass config in fusionService.ts, identityProcessor.ts, decisionProcessor.ts, accountAssembly.ts, and definitionService.ts.
5. Update all remaining production callers of removed FusionAccount aliases to use canonical managedKey and name: in src/model/fusionRun.ts, replace managedAccountId and managedKeyOrUndefined with managedKey, drop the resolveFusionAccountNameOrDisplayName import, and inline existingAccount.name || existingKey, newAccount.name || incomingKey, and fa.name || 'unknown' at lines 833-834 and 852; update src/services/fusionService/reportAccountResolver.ts, src/services/fusionService/helpers.ts, src/services/matchingService/matchingService.ts, src/services/matchingService/matchOutcomeDispatcher.ts, src/services/formService/formBuilder.ts, src/services/formService/formHtml.ts, src/services/formService/formService.ts, and src/services/formService/helpers.ts.
6. Update unit tests and scenario harnesses to remove FusionAccount.configure/includeRecordSources calls, pass explicit config to FusionAccount factory calls (including passing { sources: [] } as unknown as FusionConfig to new DecisionProcessor and FusionAccount.fromManagedAccount in src/services/fusionService/__tests__/decisionProcessor.test.ts), assert on FusionLayers.addIdentityLayer's returned update object, replace assertions and mock FusionAccount fixtures using removed aliases (managedAccountId, managedKeyOrUndefined, displayName, identityIdAttribute) with canonical managedKey, name, and identityId, remove the resolveFusionAccountNameOrDisplayName import and test block from src/model/__tests__/fusionAccount.test.ts, and verify per-config ReadonlySet sharing and cross-config isolation in src/model/__tests__/fusionAccount.test.ts and Internal Record non-contributing behavior in src/services/sourceService/__tests__/internalRecordSource.test.ts.

## Files

- src/model/fusionAccount.ts
- src/model/fusionAccountFactories.ts
- src/model/fusionAccountUtils.ts
- src/model/fusionLayers.ts
- src/model/fusionRun.ts
- src/services/fusionService/fusionService.ts
- src/services/fusionService/identityProcessor.ts
- src/services/fusionService/decisionProcessor.ts
- src/services/fusionService/reportAccountResolver.ts
- src/services/fusionService/helpers.ts
- src/services/accountAssembly/accountAssembly.ts
- src/services/definitionService/definitionService.ts
- src/services/sourceService/sourceDiscovery.ts
- src/services/matchingService/matchingService.ts
- src/services/matchingService/matchOutcomeDispatcher.ts
- src/services/formService/formBuilder.ts
- src/services/formService/formHtml.ts
- src/services/formService/formService.ts
- src/services/formService/helpers.ts
- src/model/__tests__/fusionAccount.test.ts
- src/model/__tests__/fusionLayers.test.ts
- src/model/__tests__/claimOnlyThenMerge.test.ts
- src/model/__tests__/managedAccountLink.test.ts
- src/model/__tests__/fusionRun.test.ts
- src/model/__tests__/fusionLayers.refreshLookup.test.ts
- src/services/sourceService/__tests__/internalRecordSource.test.ts
- src/services/accountAssembly/__tests__/accountAssembly.test.ts
- src/services/definitionService/__tests__/recordUniqueRegistration.test.ts
- src/services/definitionService/__tests__/defineService.test.ts
- src/services/mappingService/__tests__/mapService.test.ts
- src/services/formService/__tests__/formService.test.ts
- src/services/formService/__tests__/formBuilder.test.ts
- src/services/formService/__tests__/helpers.test.ts
- src/services/fusionService/__tests__/fusionService.aggregation.test.ts
- src/services/fusionService/__tests__/fusionService.decisions.test.ts
- src/services/fusionService/__tests__/fusionService.report.test.ts
- src/services/fusionService/__tests__/fusionReportBuilder.test.ts
- src/services/fusionService/__tests__/fusionReportHelpers.test.ts
- src/services/fusionService/__tests__/decisionProcessor.test.ts
- src/services/fusionService/__tests__/candidateRegistry.test.ts
- src/services/fusionService/__tests__/managedAccountAnalysisRecorder.test.ts
- src/services/fusionService/__tests__/reportAccountResolver.test.ts
- src/services/matchingService/__tests__/matchOutcomeDispatcher.test.ts
- src/services/matchingService/__tests__/reviewerAvailability.test.ts
- src/services/matchingService/__tests__/matchService.test.ts
- src/services/matchingService/__tests__/deferredMatchCap.test.ts
- src/services/matchingService/__tests__/exhaustiveScoringOracle.test.ts
- src/services/matchingService/__tests__/deferredEndToEnd.test.ts
- src/operations/helpers/__tests__/hydrateCorrelatedManagedAccountIdentities.test.ts
- src/operations/__tests__/scenario/harness/ReplayAdapter.ts
- src/operations/__tests__/scenario/harness/fernandoMatchingReplay.ts

## Acceptance

- FusionAccount exposes canonical accessors managedKey, name, identityId, attributes, and identityDisplayName, with managedKeyOrUndefined, managedAccountId, displayName, setDisplayName, identityIdAttribute, currentAttributes, and resolveFusionAccountNameOrDisplayName removed and zero remaining references across src/.
- FusionLayers.addIdentityLayer and FusionLayers.addManagedAccountLayer accept no mutation callback trampolines; addIdentityLayer returns the resolved email and identityInfo applied by FusionAccount, and addManagedAccountLayer drops the unused iscAccountId, setIscAccountId, setSourceName, and invalidateSourceCache parameters.
- FusionAccount holds no mutable static config or source-name sets (configure, includeRecordSources, managedSourceNames, recordSourceNames, configuredSourceType removed); every FusionAccount factory accepts explicit FusionConfig (safely defaulting config.sources ?? []), instances built with the same config share precomputed ReadonlySet instances, and distinct configs are isolated without cross-test coupling.
- Internal Record sources configured in FusionConfig.sources with sourceType Record continue to be recognized as non-contributing Record sources by FusionLayers without calling any static mutator.
- Existing contracts remain unchanged (connector-spec.json, createOperationHandler in src/index.ts, ConnectorError types, Recording/Replay/DryRun adapters, and canonical terminology) and npm run ci:quality plus npm run typecheck:tests pass.
