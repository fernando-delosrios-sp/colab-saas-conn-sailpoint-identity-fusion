# Extract shared single-account orchestration helper into src/operations/helpers/executeSingleAccountOperation.ts and simplify accountRead, accountEnable, and accountDisable into thin wrappers

Run `796f53c9-c191-4d4b-a0d8-cfec271ea529` · workflow `adw_plan_build_test_2x`

## Request

Ticket #5: Extract shared single-account operation helper for accountRead, accountEnable, and accountDisable

Impact: Medium | Risk: Low | Estimated blast radius: 4 files (`src/operations/accountRead.ts`, `src/operations/accountEnable.ts`, `src/operations/accountDisable.ts`, and a new helper in `src/operations/helpers/`)

Problem:
`accountRead`, `accountEnable`, and `accountDisable` duplicate virtually identical 14-step orchestration sequences (lines 31-72): input assertion, loading all sources, setting schema, calling `rebuildFusionAccount`, verifying account existence, calling `refreshBlankUniqueAttributes`, optionally calling `fusionAccount.enable()` or `fusionAccount.disable()`, normalizing form state, generating the ISC account, sending to `res`, and catching/crashing errors.

Locations:
- `src/operations/accountRead.ts:31-68`
- `src/operations/accountEnable.ts:31-72`
- `src/operations/accountDisable.ts:31-72`

Change to make:
1. Extract `executeSingleAccountOperation(serviceRegistry, input, options: { action: 'read' | 'enable' | 'disable' })` (or equivalent preserving exact `res` behavior and the `refreshBlankUniqueAttributes` boolean flag difference between read=true and enable/disable=false) into `src/operations/helpers/`.
2. Simplify `accountRead.ts`, `accountEnable.ts`, and `accountDisable.ts` to concise wrappers around the shared helper.
3. Preserve all existing error handling, logging, and operation unit tests.

Preserve existing contracts:
- `connector-spec.json` (commands, input attributes, config schemas, customizer interfaces)
- `createOperationHandler` wrapping in `src/index.ts`
- `ConnectorError` with standard `ConnectorErrorType`
- Recording/replay adapter layering (`RecordingApiAdapter`, `ReplayApiAdapter`, `DryRunApiAdapter`) and NDJSON storage
- Canonical domain terminology (`openspec/specs/ubiquitous-language/spec.md`)
- Verification: `npm run ci:quality` passes (do not commit internal Artifactory URLs in `package-lock.json`)

Origin: Ticket #1 code simplification review (scout run `9932ae00-420d-4d5a-81b1-369adae042d4`).

## Steps

1. Create src/operations/helpers/executeSingleAccountOperation.ts exporting executeSingleAccountOperation(serviceRegistry, input, options: { action: 'read' | 'enable' | 'disable' }) accepting StdAccountReadInput | StdAccountEnableInput | StdAccountDisableInput and preserving all per-action behavior: log.detail action wording ('reading account', 'enabling account', 'disabling account'), identity assertion and timer, load-sources-schema step, rebuild-fusion-account step calling rebuildFusionAccount with 4th argument true for 'read' and 3 arguments (omitting the 4th argument) for 'enable' and 'disable', Fusion account existence assertion and debug log, refresh-unique-attributes step passing registerTenantUniqueValues=true for 'read' and false for 'enable'/'disable', optional enable-fusion-account (fusionAccount.enable()) or disable-fusion-account (fusionAccount.disable()) step, generate-account step (normalizePendingFormStateForOutput, getISCAccount, assertion), res.send(iscAccount), timer.end('✓ Account <action> completed for <identity>'), and catch block re-throwing ConnectorError or calling log.crash('Failed to <action> account <identity>', error). Keep internal config/helper types unexported so knip passes.
2. Simplify src/operations/accountRead.ts to delegate directly to executeSingleAccountOperation(serviceRegistry, input, { action: 'read' }) while keeping its exported signature (serviceRegistry: ServiceRegistry, input: StdAccountReadInput) and JSDoc intact.
3. Simplify src/operations/accountEnable.ts to delegate directly to executeSingleAccountOperation(serviceRegistry, input, { action: 'enable' }) while keeping its exported signature (serviceRegistry: ServiceRegistry, input: StdAccountEnableInput) and JSDoc intact.
4. Simplify src/operations/accountDisable.ts to delegate directly to executeSingleAccountOperation(serviceRegistry, input, { action: 'disable' }) while keeping its exported signature (serviceRegistry: ServiceRegistry, input: StdAccountDisableInput) and JSDoc intact.
5. Add unit tests in src/operations/helpers/__tests__/executeSingleAccountOperation.test.ts covering all three actions ('read', 'enable', 'disable'), cascade aggregation arity, blank unique attribute tenant registration flag, Fusion account enable/disable steps, step/detail/timer/crash log messages, missing identity, missing Fusion account, missing ISC account, and ConnectorError passthrough without modifying the existing operation tests.

## Files

- src/operations/helpers/executeSingleAccountOperation.ts
- src/operations/accountRead.ts
- src/operations/accountEnable.ts
- src/operations/accountDisable.ts
- src/operations/helpers/__tests__/executeSingleAccountOperation.test.ts

## Acceptance

- src/operations/accountRead.ts, src/operations/accountEnable.ts, and src/operations/accountDisable.ts are concise wrappers delegating to executeSingleAccountOperation with no duplicated 14-step orchestration.
- For 'read', executeSingleAccountOperation calls rebuildFusionAccount with 4th argument true and refreshBlankUniqueAttributes with registerTenantUniqueValues=true, and invokes neither enable() nor disable().
- For 'enable' and 'disable', executeSingleAccountOperation calls rebuildFusionAccount with 3 arguments (defaulting triggerCascadeAggregation to false), calls refreshBlankUniqueAttributes with registerTenantUniqueValues=false, and executes fusionAccount.enable() under step 'enable-fusion-account' or fusionAccount.disable() under step 'disable-fusion-account'.
- All log.detail, log.stepStart/stepEnd, log.debug, timer.end, res.send, ConnectorError re-throw, and log.crash messages match the prior per-operation behavior.
- Existing unit tests in src/operations/__tests__/accountRead.test.ts, src/operations/__tests__/accountEnable.test.ts, and src/operations/__tests__/accountDisable.test.ts pass unchanged alongside the new helper tests.
- src/index.ts createOperationHandler wiring, connector-spec.json, and recording/replay adapter layering remain unchanged, and npm run ci:quality passes (typecheck, vitest, eslint/connector-spec/changelog/knip, and ncc build).
