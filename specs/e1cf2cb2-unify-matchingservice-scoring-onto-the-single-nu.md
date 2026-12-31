# Unify MatchingService scoring onto the single numeric pass (evaluateCombinedScorePass -> evaluateCombinedScoreRuleAtIndex -> materializeScoreReportsFromNumeric), delete duplicate ScoreReport scoring paths and scoringHelpers wrappers, and update matching unit tests.

Run `e1cf2cb2-c596-475f-a61a-bfce9d2bd166` · workflow `adw_plan_build_test_2x`

## Request

Ticket #2: Refactor MatchingService to unify dual-path scoring on the numeric pass

Impact: High | Risk: Low | Estimated blast radius: 2-3 files (`src/services/matchingService/matchingService.ts`, `src/services/matchingService/scoringHelpers.ts`, matching helper tests)

Problem:
`MatchingService.compareFusionAccounts` branches on `useFullBreakdown`. When false, it runs `evaluateCombinedScorePass` -> `evaluateCombinedScoreRuleAtIndex` -> `evaluateRuleTotals` -> `dispatchRuleScoreNumeric` -> `scoreAttributeNumeric`. When true, lines 626-687 duplicate the same logic inline (`effectiveSkipMatchIfMissing`, LIG3 upper bounds, score dispatch, weighted sums, mandatory rule failures, `maxAchievableCombinedScore` early-break, and `Combined score` row). Every algorithm in `scoringHelpers.ts` is also duplicated as `scoreX`/`scoreXNumeric`, where `scoreX` merely calls `reportFromNumeric(matching, scoreXNumeric(...))`. `materializeScoreReportsFromNumeric` (lines 83-138) already converts `RuleScoreNumeric[]` into `ScoreReport[]`.

Locations:

- `src/services/matchingService/matchingService.ts:610-725`
- `src/services/matchingService/matchingService.ts:745-833`
- `src/services/matchingService/matchingService.ts:805-870`
- `src/services/matchingService/scoringHelpers.ts:64-340`

Change to make:

1. Unify evaluation on the numeric pass (`evaluateCombinedScoreRuleAtIndex`).
2. When `useFullBreakdown` is true (or when identity candidates pass the threshold), call `materializeScoreReportsFromNumeric` to reconstruct `ScoreReport[]`.
3. Remove `dispatchRuleScore`, `scoreAttribute`, `scoreRulePair`, and the redundant loop in `compareFusionAccounts`.
4. Remove duplicate `scoreX` wrapper functions in `scoringHelpers.ts` (update any remaining callers/tests).
5. Verify against existing scoring oracles and replay tests (`exhaustiveScoringOracle.ts`, `fernandoRecordingReplay.test.ts`).

Preserve existing contracts:

- `connector-spec.json` (commands, input attributes, config schemas, customizer interfaces)
- `createOperationHandler` wrapping in `src/index.ts`
- `ConnectorError` with standard `ConnectorErrorType`
- Recording/replay adapter layering (`RecordingApiAdapter`, `ReplayApiAdapter`, `DryRunApiAdapter`) and NDJSON storage
- Canonical domain terminology (`openspec/specs/ubiquitous-language/spec.md`)
- Verification: `npm run ci:quality` passes (do not commit internal Artifactory URLs in `package-lock.json`)

Origin: Ticket #1 code simplification review (scout run `9932ae00-420d-4d5a-81b1-369adae042d4`).

## Steps

1. In src/services/matchingService/matchingService.ts, update materializeScoreReportsFromNumeric to iterate over ruleResults.length (rather than matchingConfigs.length), set hasFailedMandatory whenever matching.mandatory && !numeric.isMatch (covering mandatory LIG3 upper-bound skips as well as failed mandatory rules), and when ruleResults.length < matchingConfigs.length append skipped trailing rules via appendSkippedRemainingRules using MANDATORY_FAIL_SKIP_COMMENT if hasFailedMandatory or THRESHOLD_SKIP_COMMENT otherwise; update appendSkippedRemainingRules to call makeScoreReport(matchingConfigs[r], 0, false, comment, true) and remove makeSkippedReport.
2. In src/services/matchingService/matchingService.ts, unify compareFusionAccounts to always run evaluateCombinedScorePass(fusionAccount, fusionIdentity): return early only when !combinedPasses && !useFullBreakdown, otherwise call materializeScoreReportsFromNumeric(this.ruleNumericScratch, this.matchingConfigs, this.fusionManualReviewScore) and call storeThresholdPassingMatch when combinedPasses is true.
3. In src/services/matchingService/matchingService.ts, remove the redundant full-breakdown loop in compareFusionAccounts along with scoreRulePair, dispatchRuleScore, lig3UpperBoundSkipForPair, scoreAttribute, and their now-unused non-numeric imports from ./scoringHelpers.
4. In src/services/matchingService/scoringHelpers.ts, remove reportFromNumeric, lig3UpperBoundSkipIfUnreachable, and the duplicate ScoreReport wrapper exports (scoreDice, scoreDoubleMetaphone, scoreJaroWinkler, scoreNameMatcher, scoreBinary, scoreNameMatcherNormalized, scoreLIG3Normalized, scoreLIG3, scoreCustomVelocity), keeping makeScoreReport, normalizeLIG3, lig3LengthUpperBound, lig3UpperBound, and all *Numeric scorers.
5. In src/services/matchingService/**tests**/helpers.test.ts, migrate helper tests to the *Numeric exports (using scoreLIG3NormalizedNumeric with normalizeLIG3 for LIG3 cases), remove the lig3UpperBoundSkipIfUnreachable describe block, and update the two non-skipped scoreCustomVelocityNumeric assertions from expect(result.skipped).toBeUndefined() to expect(result.skipped).toBe(false).
6. In src/services/matchingService/**tests**/matchService.test.ts, update the deferred candidate test under 'compareFusionAccounts fast path' to verify that MatchCandidateType.Deferred runs evaluateCombinedScorePass and scoreBinaryNumeric while still materializing ScoreReport entries via makeScoreReport on non-match, and add a test covering deferred non-match early breaks (mandatory failure and threshold unreachable) to confirm materializeScoreReportsFromNumeric handles truncated ruleResults safely.

## Files

- src/services/matchingService/matchingService.ts
- src/services/matchingService/scoringHelpers.ts
- src/services/matchingService/**tests**/helpers.test.ts
- src/services/matchingService/**tests**/matchService.test.ts

## Acceptance

- MatchingService.compareFusionAccounts evaluates both identity and deferred candidates through evaluateCombinedScorePass -> evaluateCombinedScoreRuleAtIndex -> evaluateRuleTotals -> dispatchRuleScoreNumeric -> scoreAttributeNumeric with no duplicate scoring loop.
- Identity-sweep non-matches still allocate zero per-rule ScoreReport objects (makeScoreReport is not called), while identity-sweep passing matches and all deferred candidate comparisons materialize complete ScoreReport[] breakdowns via materializeScoreReportsFromNumeric without re-invoking scorers.
- Deferred candidate non-matches that break early on a mandatory failure (including mandatory LIG3 upper-bound skip) or unreachable combined threshold materialize trailing skipped rules without throwing and store no FusionMatch.
- dispatchRuleScore, scoreAttribute, scoreRulePair, lig3UpperBoundSkipForPair, and makeSkippedReport are removed from src/services/matchingService/matchingService.ts, and reportFromNumeric, lig3UpperBoundSkipIfUnreachable, and all duplicate non-numeric scoreX wrappers are removed from src/services/matchingService/scoringHelpers.ts.
- Existing scoring tests including exhaustiveScoringOracle.test.ts, fernandoRecordingReplay.test.ts, helpers.test.ts, and matchService.test.ts pass with identical match rankings and score breakdowns.
- npm run ci:quality passes (typecheck, vitest unit tests, eslint/connector-spec/changelog/knip checks, and ncc build) with no internal Artifactory URLs added to package-lock.json and all connector contracts preserved.
