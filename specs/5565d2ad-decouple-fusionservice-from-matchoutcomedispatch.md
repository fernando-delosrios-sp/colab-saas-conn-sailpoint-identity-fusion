# Decouple FusionService from MatchOutcomeDispatcher, remove forwarding facades and mirrored collaborators, and wire ServiceRegistry linearly with no late property assignment.

Run `5565d2ad-6478-48b8-811b-eb7c494a6f0e` · workflow `adw_plan_build_test_2x`

## Request

Ticket #4: Decouple FusionService from MatchOutcomeDispatcher and remove circular wiring in ServiceRegistry

Impact: High | Risk: Medium | Estimated blast radius: ~6 files (`src/services/serviceRegistry.ts`, `src/services/fusionService/fusionService.ts`, `src/operations/helpers/accountListPhases.ts`, `decisionProcessor.ts`, `src/services/fusionService/__tests__/fusionService.testFixtures.ts`)

Problem:
`FusionService` (1900+ lines) mirrors 10 public collaborators already present on `ServiceRegistry` (`config`, `log`, `identities`, `sources`, `forms`, `schemas`, `run`). Because `FusionService` owns `decisionProcessor` and `accountAssembly`, while `MatchOutcomeDispatcher` needs them and `FusionService` delegates `processManagedAccount` / `analyzeUncorrelatedAccounts` back to `MatchOutcomeDispatcher`, `ServiceRegistry` requires late mutation (`this.fusion.matchOutcomeDispatcher = this.matchOutcomeDispatcher`) and `FusionService` declares `public matchOutcomeDispatcher!: MatchOutcomeDispatcher`. Methods like `processIdentities`, `processFusionIdentityDecisions`, and `generateReport` are 1-line facades delegating to `IdentityProcessor`, `DecisionProcessor`, and `FusionReportBuilder`.

Locations:
- `src/services/serviceRegistry.ts:198-210`
- `src/services/fusionService/fusionService.ts:101-118`
- `src/services/fusionService/fusionService.ts:851-890`
- `src/services/fusionService/fusionService.ts:1835-1880`
- `src/services/fusionService/__tests__/fusionService.testFixtures.ts:188`

Change to make:
1. Update callers in `accountListPhases.ts` (and any other callers) to invoke `IdentityProcessor`, `DecisionProcessor`, and `MatchOutcomeDispatcher` directly from `ServiceRegistry`.
2. Remove the forwarding methods and `matchOutcomeDispatcher!` property from `FusionService`.
3. Make service instantiation in `ServiceRegistry` linear with no late property assignment.
4. Update `fusionService.testFixtures.ts` and affected unit tests.

Preserve existing contracts:
- `connector-spec.json` (commands, input attributes, config schemas, customizer interfaces)
- `createOperationHandler` wrapping in `src/index.ts`
- `ConnectorError` with standard `ConnectorErrorType`
- Recording/replay adapter layering (`RecordingApiAdapter`, `ReplayApiAdapter`, `DryRunApiAdapter`) and NDJSON storage
- Canonical domain terminology (`openspec/specs/ubiquitous-language/spec.md`)
- Verification: `npm run ci:quality` passes (do not commit internal Artifactory URLs in `package-lock.json`)

Origin: Ticket #1 code simplification review (scout run `9932ae00-420d-4d5a-81b1-369adae042d4`).

## Steps

1. Add assertManagedAccountProcessingInitialized() to FusionRun in src/model/fusionRun.ts (next to startManagedAccountProcessing and resetManagedAccountProcessing) throwing 'initializeManagedAccountProcessing must be called before managed account processing' when managedAccountProcessingState !== 'initialized', so both FusionService and MatchOutcomeDispatcher share the single guard without duplication.
2. Extract pure buildFusionBlend, buildFusionReportState, and generateFusionReport helpers into src/services/fusionService/fusionReportBuilder.ts (matching existing tracker fusionBlends copying and clearTracker behavior).
3. Move the four managed-account Match sweep orchestration methods (processCorrelatedManagedAccounts with private runCorrelatedAccountSweep, processUncorrelatedManagedAccounts, processManagedAccount, and analyzeUncorrelatedAccounts) from FusionService onto MatchOutcomeDispatcher in src/services/matchingService/matchOutcomeDispatcher.ts; these methods use only config, log, and run already present on MatchOutcomeDispatcherDeps (no deps interface change), call this.deps.run.assertManagedAccountProcessingInitialized() on the correlated/uncorrelated sweeps, preserve chunked sweep streaming, analysis recording, and linked-account index cleanup.
4. Keep initializeManagedAccountProcessing, processRecordUniqueRegistration, and their private helpers (validateManagedSourceReviewers and buildLinkedAccountKeyIndex) owned by FusionService in src/services/fusionService/fusionService.ts, replacing private ensureManagedAccountProcessingInitialized() with this.run.assertManagedAccountProcessingInitialized() inside processRecordUniqueRegistration.
5. Remove matchOutcomeDispatcher!, private get dispatcher(), decisionProcessor ownership, mirrored public collaborator fields (narrowing config, log, identities, sources, forms, matchingService, schemas, run, accountAssembly, correlationManager, and identityProcessor to private), and forwarding/moved methods (processIdentities, processIdentity, processFusionIdentityDecisions, processFusionIdentityDecision, reconcilePendingFormState, normalizePendingFormStateForOutput, processManagedAccounts, processCorrelatedManagedAccounts, processUncorrelatedManagedAccounts, processManagedAccount, analyzeUncorrelatedAccounts, generateReport, buildMatchingResultsSnapshot, buildFusionBlend, preProcessManagedAccount, fusionIdentitiesExcluding) from src/services/fusionService/fusionService.ts; accept shared accountAssembly, correlationManager, identityProcessor, and configSourceNames on FusionServiceDeps and invoke this.identityProcessor.processIdentity directly in resolveGlobalReviewerFusionAccount.
6. Update src/services/reportService.ts to accept FusionConfig instead of FusionService (removing the unused fusion field on FusionReviewDecisionResolver) and call generateFusionReport from fusionReportBuilder.ts at all five report generation call sites.
7. Make instantiation in src/services/serviceRegistry.ts strictly linear with no late mutation: create shared configSourceNames and urlContext, construct and expose accountAssembly, correlationManager, identityProcessor, decisionProcessor, and matchOutcomeDispatcher before FusionService, pass the shared collaborators into FusionService, pass config into ReportService, and delete this.fusion.matchOutcomeDispatcher = this.matchOutcomeDispatcher.
8. Update src/operations/helpers/accountListPhases.ts to invoke identityProcessor.processIdentities() (followed by fusion.initializeSourceReviewers() inside the process-identities step so sourcesByName and global reviewers remain populated before decisions), decisionProcessor.processFusionIdentityDecisions(), matchOutcomeDispatcher.processCorrelatedManagedAccounts(), matchOutcomeDispatcher.processUncorrelatedManagedAccounts(), decisionProcessor.reconcilePendingFormState(), and buildMatchingResultsSnapshot(buildFusionReportState(...)) directly from ServiceRegistry, while keeping fusion.initializeManagedAccountProcessing() (managed-account-init, track 'FusionService.initializeManagedAccountProcessing') and fusion.processRecordUniqueRegistration() (record-unique-registration, track 'FusionService.processRecordUniqueRegistration') on fusion and reading run from ServiceRegistry instead of fusion.run with all existing metric track names preserved.
9. Update single-account operations (src/operations/accountCreate.ts, src/operations/accountRead.ts, src/operations/accountEnable.ts, src/operations/accountDisable.ts) to call serviceRegistry.identityProcessor.processIdentity and serviceRegistry.decisionProcessor.normalizePendingFormStateForOutput directly.
10. Update test fixtures and harnesses (src/services/fusionService/__tests__/fusionService.testFixtures.ts, src/operations/__tests__/harness/operationTestRegistry.ts, src/operations/__tests__/scenario/harness/ReplayAdapter.ts) to wire and expose identityProcessor, decisionProcessor, matchOutcomeDispatcher, accountAssembly, and correlationManager linearly without late fusionService.matchOutcomeDispatcher assignment.
11. Update affected unit tests (fusionService.aggregation.test.ts, fusionService.decisions.test.ts, fusionService.report.test.ts, reportService.test.ts, reportService.recording.test.ts, accountCreate.test.ts, accountRead.test.ts, accountEnable.test.ts, accountDisable.test.ts, accountUpdate.test.ts, accountList.test.ts, reportPipeline.test.ts, accountListPhaseInstrumentation.test.ts, accountListPhases.test.ts) to target the direct collaborators and helpers, and add a ServiceRegistry wiring test in src/services/__tests__/serviceRegistry.test.ts confirming linear exposure and absence of fusion.matchOutcomeDispatcher.

## Files

- src/model/fusionRun.ts
- src/services/fusionService/fusionReportBuilder.ts
- src/services/matchingService/matchOutcomeDispatcher.ts
- src/services/fusionService/fusionService.ts
- src/services/reportService.ts
- src/services/serviceRegistry.ts
- src/operations/helpers/accountListPhases.ts
- src/operations/accountCreate.ts
- src/operations/accountRead.ts
- src/operations/accountEnable.ts
- src/operations/accountDisable.ts
- src/services/fusionService/__tests__/fusionService.testFixtures.ts
- src/services/fusionService/__tests__/fusionService.aggregation.test.ts
- src/services/fusionService/__tests__/fusionService.decisions.test.ts
- src/services/fusionService/__tests__/fusionService.report.test.ts
- src/services/__tests__/reportService.test.ts
- src/services/__tests__/reportService.recording.test.ts
- src/services/__tests__/serviceRegistry.test.ts
- src/operations/__tests__/harness/operationTestRegistry.ts
- src/operations/__tests__/scenario/harness/ReplayAdapter.ts
- src/operations/__tests__/accountCreate.test.ts
- src/operations/__tests__/accountRead.test.ts
- src/operations/__tests__/accountEnable.test.ts
- src/operations/__tests__/accountDisable.test.ts
- src/operations/__tests__/accountUpdate.test.ts
- src/operations/__tests__/accountList.test.ts
- src/operations/helpers/__tests__/reportPipeline.test.ts
- src/operations/helpers/__tests__/accountListPhaseInstrumentation.test.ts
- src/operations/helpers/__tests__/accountListPhases.test.ts

## Acceptance

- ServiceRegistry constructs AccountAssembly, CorrelationManager, IdentityProcessor, DecisionProcessor, MatchOutcomeDispatcher, FusionService, and ReportService in linear dependency order with zero late property assignment and exposes identityProcessor, decisionProcessor, matchOutcomeDispatcher, accountAssembly, and correlationManager directly.
- FusionService has no import of or reference to MatchOutcomeDispatcher, no matchOutcomeDispatcher! property, no DecisionProcessor ownership, no mirrored public collaborator fields, and none of the removed forwarding facades, while retaining initializeManagedAccountProcessing, processRecordUniqueRegistration, validateManagedSourceReviewers, and buildLinkedAccountKeyIndex.
- FusionRun.assertManagedAccountProcessingInitialized() is enforced by both FusionService.processRecordUniqueRegistration and MatchOutcomeDispatcher.processCorrelatedManagedAccounts / processUncorrelatedManagedAccounts with the existing error message.
- accountListPhases.ts and single-account operations invoke IdentityProcessor, DecisionProcessor, MatchOutcomeDispatcher, and fusionReportBuilder helpers directly from ServiceRegistry while keeping fusion.initializeManagedAccountProcessing() and fusion.processRecordUniqueRegistration() with all metric track labels (including managed-account-init and record-unique-registration), reviewer setup ordering, internal-provenance configSourceNames propagation, and recording snapshot generation preserved.
- Existing contracts remain unchanged: connector-spec.json, createOperationHandler wrapping in src/index.ts, ConnectorError usage, and RecordingApiAdapter/ReplayApiAdapter/DryRunApiAdapter layering.
- npm run ci:quality (typecheck, Vitest unit tests, ESLint/connector-spec/changelog/knip lint checks, and ncc build) and npm run typecheck:tests pass with no unused exports or dead code and no internal Artifactory URLs in package-lock.json.
