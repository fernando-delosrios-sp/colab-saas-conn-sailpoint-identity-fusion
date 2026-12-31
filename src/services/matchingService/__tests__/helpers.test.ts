import {
    scoreBinaryNumeric,
    scoreCustomVelocityNumeric,
    scoreDiceNumeric,
    scoreDoubleMetaphoneNumeric,
    scoreJaroWinklerNumeric,
    scoreLIG3NormalizedNumeric,
    scoreNameMatcherNumeric,
    normalizeLIG3,
    lig3UpperBound,
} from '../scoringHelpers'

const baseMatching = {
    attribute: 'displayName',
    fusionScore: 80,
}

describe('scoringService helpers', () => {
    describe('scoreDiceNumeric', () => {
        it('should return 100 for identical strings', () => {
            const result = scoreDiceNumeric('hello', 'hello', baseMatching)
            expect(result.score).toBe(100)
            expect(result.isMatch).toBe(true)
        })

        it('should return 0 when both strings are empty', () => {
            const result = scoreDiceNumeric('', '', { ...baseMatching, fusionScore: 100 })
            expect(result.score).toBe(0)
            expect(result.isMatch).toBe(false)
        })

        it('should respect fusionScore threshold', () => {
            const result = scoreDiceNumeric('abc', 'xyz', { ...baseMatching, fusionScore: 80 })
            expect(result.isMatch).toBe(result.score >= 80)
        })
    })

    describe('scoreJaroWinklerNumeric', () => {
        it('should return 100 for identical strings', () => {
            const result = scoreJaroWinklerNumeric('matching', 'matching', baseMatching)
            expect(result.score).toBe(100)
        })

        it('should return 0 when both strings are empty', () => {
            const result = scoreJaroWinklerNumeric('', '', { ...baseMatching, fusionScore: 100 })
            expect(result.score).toBe(0)
            expect(result.isMatch).toBe(false)
        })
    })

    describe('scoreDoubleMetaphoneNumeric', () => {
        it('should return 100 for primary code match', () => {
            const result = scoreDoubleMetaphoneNumeric('Smith', 'Smith', baseMatching)
            expect(result.score).toBe(100)
            expect(result.comment).toContain('Primary')
        })

        it('should handle phonetically similar names', () => {
            const result = scoreDoubleMetaphoneNumeric('Smith', 'Smyth', baseMatching)
            expect(result.score).toBeGreaterThan(0)
        })

        it('should give partial credit for near metaphone codes', () => {
            const result = scoreDoubleMetaphoneNumeric('Alvin', 'Calvin', baseMatching)
            expect(result.score).toBeGreaterThan(0)
        })

        it('should return 0 and comment for no match', () => {
            const result = scoreDoubleMetaphoneNumeric('Apple', 'Banana', baseMatching)
            expect(result.score).toBe(0)
            expect(result.comment).toContain('No phonetic match')
        })
    })

    describe('scoreNameMatcherNumeric', () => {
        it('should return 100 for identical names', () => {
            const result = scoreNameMatcherNumeric('John Smith', 'John Smith', baseMatching)
            expect(result.score).toBe(100)
        })

        it('should handle name order differences', () => {
            const result = scoreNameMatcherNumeric('John Smith', 'Smith John', baseMatching)
            expect(result.score).toBeGreaterThan(80)
        })
    })

    describe('scoreBinaryNumeric', () => {
        const binaryMatching = { ...baseMatching, algorithm: 'binary' as const }

        it('should return 100 for identical strings', () => {
            const result = scoreBinaryNumeric('abc123', 'abc123', { ...binaryMatching, fusionScore: 100 })
            expect(result.score).toBe(100)
            expect(result.isMatch).toBe(true)
        })

        it('should return 0 for different strings', () => {
            const result = scoreBinaryNumeric('abc123', 'xyz789', { ...binaryMatching, fusionScore: 100 })
            expect(result.score).toBe(0)
            expect(result.isMatch).toBe(false)
        })

        it('should be case-sensitive', () => {
            const result = scoreBinaryNumeric('ABC123', 'abc123', { ...binaryMatching, fusionScore: 100 })
            expect(result.score).toBe(0)
            expect(result.isMatch).toBe(false)
        })

        it('should be whitespace-sensitive', () => {
            const result = scoreBinaryNumeric('abc123', ' abc123 ', { ...binaryMatching, fusionScore: 100 })
            expect(result.score).toBe(0)
            expect(result.isMatch).toBe(false)
        })

        it('should return 0 for missing account value', () => {
            const result = scoreBinaryNumeric('', 'abc123', { ...binaryMatching, fusionScore: 100 })
            expect(result.score).toBe(0)
            expect(result.isMatch).toBe(false)
        })

        it('should return 0 for missing identity value', () => {
            const result = scoreBinaryNumeric('abc123', '', { ...binaryMatching, fusionScore: 100 })
            expect(result.score).toBe(0)
            expect(result.isMatch).toBe(false)
        })

        it('should return 0 for both values missing', () => {
            const result = scoreBinaryNumeric('', '', { ...binaryMatching, fusionScore: 100 })
            expect(result.score).toBe(0)
            expect(result.isMatch).toBe(false)
        })

        it('should respect fusionScore threshold', () => {
            const result = scoreBinaryNumeric('abc', 'abc', { ...binaryMatching, fusionScore: 80 })
            expect(result.isMatch).toBe(true)
        })
    })

    describe('lig3UpperBound', () => {
        it('returns 0 when either side is empty', () => {
            expect(lig3UpperBound('', 'abc')).toBe(0)
            expect(lig3UpperBound('abc', '')).toBe(0)
        })

        it('returns length ratio times 100 for non-empty strings', () => {
            expect(lig3UpperBound('abc', 'abcdef')).toBe(50)
        })
    })

    describe('scoreLIG3NormalizedNumeric', () => {
        it('should return 100 for exact match', () => {
            const result = scoreLIG3NormalizedNumeric(
                normalizeLIG3('John Smith'),
                normalizeLIG3('John Smith'),
                baseMatching
            )
            expect(result.score).toBe(100)
            expect(result.comment).toBe('Exact match')
        })

        it('should return 0 for empty comparison', () => {
            const result = scoreLIG3NormalizedNumeric(normalizeLIG3(''), normalizeLIG3('test'), baseMatching)
            expect(result.score).toBe(0)
        })

        it('should return 0 when both sides are empty (not a 100% match)', () => {
            const result = scoreLIG3NormalizedNumeric(normalizeLIG3(''), normalizeLIG3(''), {
                ...baseMatching,
                fusionScore: 100,
            })
            expect(result.score).toBe(0)
            expect(result.isMatch).toBe(false)
        })

        it('should handle typos with moderate score', () => {
            const result = scoreLIG3NormalizedNumeric(normalizeLIG3('John'), normalizeLIG3('Jhon'), baseMatching)
            expect(result.score).toBeGreaterThan(0)
        })

        it('should be case insensitive', () => {
            const result = scoreLIG3NormalizedNumeric(normalizeLIG3('JOHN'), normalizeLIG3('john'), baseMatching)
            expect(result.score).toBe(100)
        })
    })

    describe('scoreCustomVelocityNumeric', () => {
        const customBase = {
            ...baseMatching,
            algorithm: 'custom' as const,
            attribute: 'email',
        }

        it('parses numeric literal output from Velocity', () => {
            const result = scoreCustomVelocityNumeric('x', 'y', {
                ...customBase,
                customVelocityExpression: '77',
                fusionScore: 70,
            })
            expect(result.score).toBe(77)
            expect(result.isMatch).toBe(true)
        })

        it('clamps score to 0–100', () => {
            const hi = scoreCustomVelocityNumeric('a', 'b', {
                ...customBase,
                customVelocityExpression: '150',
                fusionScore: 0,
            })
            expect(hi.score).toBe(100)

            const lo = scoreCustomVelocityNumeric('a', 'b', {
                ...customBase,
                customVelocityExpression: '-40',
                fusionScore: 0,
            })
            expect(lo.score).toBe(0)
        })

        it('exposes $attribute in context', () => {
            const result = scoreCustomVelocityNumeric('x', 'y', {
                ...customBase,
                customVelocityExpression: '$attribute.length',
                fusionScore: 1,
            })
            expect(result.score).toBe(5)
        })

        it('exposes $candidateValue (fusion identity side)', () => {
            const result = scoreCustomVelocityNumeric('a', 'bb', {
                ...customBase,
                customVelocityExpression: '$candidateValue.length',
                fusionScore: 1,
            })
            expect(result.score).toBe(2)
        })

        it('returns 0 with comment when output is not a number', () => {
            const result = scoreCustomVelocityNumeric('a', 'b', {
                ...customBase,
                customVelocityExpression: 'not-a-number',
                fusionScore: 50,
            })
            expect(result.score).toBe(0)
            expect(result.isMatch).toBe(false)
            expect(result.comment).toContain('not a valid number')
        })

        it('marks as skipped when Velocity output is empty and skip behavior is defaulted', () => {
            const result = scoreCustomVelocityNumeric('a', 'b', {
                ...customBase,
                customVelocityExpression: '#if(false)1#end',
                fusionScore: 50,
            })
            expect(result.score).toBe(0)
            expect(result.isMatch).toBe(false)
            expect(result.skipped).toBe(true)
            expect(result.comment).toContain('returned no value')
        })

        it('does not skip when Velocity output is empty and skipMatchIfMissing is false', () => {
            const result = scoreCustomVelocityNumeric('a', 'b', {
                ...customBase,
                customVelocityExpression: '#if(false)1#end',
                fusionScore: 50,
                skipMatchIfMissing: false,
            })
            expect(result.score).toBe(0)
            expect(result.isMatch).toBe(false)
            expect(result.skipped).toBe(false)
            expect(result.comment).toContain('returned no value')
        })

        it('does not skip when Velocity output is empty for mandatory rules', () => {
            const result = scoreCustomVelocityNumeric('a', 'b', {
                ...customBase,
                customVelocityExpression: '#if(false)1#end',
                fusionScore: 50,
                mandatory: true,
            })
            expect(result.score).toBe(0)
            expect(result.isMatch).toBe(false)
            expect(result.skipped).toBe(false)
            expect(result.comment).toContain('returned no value')
        })
    })
})
