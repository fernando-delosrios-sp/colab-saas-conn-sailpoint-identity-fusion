import { ConnectorError, ConnectorErrorType } from '@sailpoint/connector-sdk'
import type { Mock } from 'vitest'
import { executeSingleAccountOperation } from '../executeSingleAccountOperation'
import { rebuildFusionAccount } from '../rebuildFusionAccount'
import { refreshBlankUniqueAttributes } from '../refreshBlankUniqueAttributes'
import { ATTR_OPS_REFRESH } from '../../../services/definitionService/types'
import { createTestRegistry } from '../../__tests__/harness/testRegistry'

vi.mock('../rebuildFusionAccount', () => ({
    rebuildFusionAccount: vi.fn(),
}))

vi.mock('../refreshBlankUniqueAttributes', () => ({
    refreshBlankUniqueAttributes: vi.fn(),
}))

function createHarness() {
    const registry = createTestRegistry({
        sourceConfigs: [{ name: 'fusion', correlationMode: 'none' }],
    })

    const sources = registry.sources as any
    sources.fetchAllSources = vi.fn().mockResolvedValue(undefined)

    const schemas = registry.schemas as any
    schemas.setFusionAccountSchema = vi.fn().mockResolvedValue(undefined)

    const fusion = registry.fusion as any
    const decisionProcessor = registry.decisionProcessor as any
    decisionProcessor.normalizePendingFormStateForOutput = vi.fn().mockResolvedValue(undefined)
    fusion.getISCAccount = vi.fn().mockResolvedValue({ id: 'isc-1' })

    const timerEnd = vi.fn()
    const log = registry.log as any
    log.detail = vi.fn()
    log.debug = vi.fn()
    log.stepStart = vi.fn()
    log.stepEnd = vi.fn()
    log.crash = vi.fn()
    log.timer = vi.fn(() => ({ end: timerEnd }))

    return { registry, timerEnd }
}

describe('executeSingleAccountOperation', () => {
    afterEach(() => {
        vi.restoreAllMocks()
        vi.clearAllMocks()
    })

    it('executes read with cascade aggregation, tenant unique registration, and no toggle step', async () => {
        const { registry, timerEnd } = createHarness()
        const fusionAccount = { managedKey: 'fusion-1', name: 'Fusion User', enable: vi.fn(), disable: vi.fn() }
        ;(rebuildFusionAccount as Mock).mockResolvedValue(fusionAccount)
        ;(refreshBlankUniqueAttributes as Mock).mockResolvedValue(undefined)
        const schema = { attributes: [] }

        await executeSingleAccountOperation(registry, { identity: 'fusion-1', schema } as any, { action: 'read' })

        expect(registry.log.detail).toHaveBeenCalledWith({ identity: 'fusion-1', action: 'reading account' })
        expect(registry.sources.fetchAllSources).toHaveBeenCalledTimes(1)
        expect(registry.schemas.setFusionAccountSchema).toHaveBeenCalledWith(schema)

        expect(rebuildFusionAccount).toHaveBeenCalledTimes(1)
        expect((rebuildFusionAccount as Mock).mock.calls[0]).toHaveLength(4)
        expect(rebuildFusionAccount).toHaveBeenCalledWith(
            'fusion-1',
            ATTR_OPS_REFRESH,
            {
                fusion: registry.fusion,
                identities: registry.identities,
                sources: registry.sources,
                log: registry.log,
            },
            true
        )

        expect(registry.log.debug).toHaveBeenCalledWith('Found fusion account: Fusion User')
        expect(refreshBlankUniqueAttributes).toHaveBeenCalledWith(
            fusionAccount,
            { definition: registry.definition, sources: registry.sources, log: registry.log },
            true
        )
        expect(fusionAccount.enable).not.toHaveBeenCalled()
        expect(fusionAccount.disable).not.toHaveBeenCalled()
        expect(registry.decisionProcessor.normalizePendingFormStateForOutput).toHaveBeenCalledTimes(1)
        expect(registry.fusion.getISCAccount).toHaveBeenCalledWith(fusionAccount)
        expect(registry.res.send).toHaveBeenCalledWith({ id: 'isc-1' })
        expect(timerEnd).toHaveBeenCalledWith('✓ Account read completed for fusion-1')

        expect((registry.log.stepStart as Mock).mock.calls.map((c) => c[0])).toEqual([
            'load-sources-schema',
            'rebuild-fusion-account',
            'refresh-unique-attributes',
            'generate-account',
        ])
        expect((registry.log.stepEnd as Mock).mock.calls.map((c) => c[0])).toEqual([
            'load-sources-schema',
            'rebuild-fusion-account',
            'refresh-unique-attributes',
            'generate-account',
        ])
    })

    it('executes enable with 3-arg rebuild, registerTenantUniqueValues=false, and enable step', async () => {
        const { registry, timerEnd } = createHarness()
        const fusionAccount = { managedKey: 'fusion-2', enable: vi.fn(), disable: vi.fn() }
        ;(rebuildFusionAccount as Mock).mockResolvedValue(fusionAccount)
        ;(refreshBlankUniqueAttributes as Mock).mockResolvedValue(undefined)

        await executeSingleAccountOperation(registry, { identity: 'fusion-2', schema: { attributes: [] } } as any, {
            action: 'enable',
        })

        expect(registry.log.detail).toHaveBeenCalledWith({ identity: 'fusion-2', action: 'enabling account' })
        expect((rebuildFusionAccount as Mock).mock.calls[0]).toHaveLength(3)
        expect(rebuildFusionAccount).toHaveBeenCalledWith('fusion-2', ATTR_OPS_REFRESH, {
            fusion: registry.fusion,
            identities: registry.identities,
            sources: registry.sources,
            log: registry.log,
        })
        expect(registry.log.debug).toHaveBeenCalledWith('Found fusion account: fusion-2')
        expect(refreshBlankUniqueAttributes).toHaveBeenCalledWith(
            fusionAccount,
            { definition: registry.definition, sources: registry.sources, log: registry.log },
            false
        )
        expect(fusionAccount.enable).toHaveBeenCalledTimes(1)
        expect(fusionAccount.disable).not.toHaveBeenCalled()
        expect(registry.res.send).toHaveBeenCalledWith({ id: 'isc-1' })
        expect(timerEnd).toHaveBeenCalledWith('✓ Account enable completed for fusion-2')

        expect((registry.log.stepStart as Mock).mock.calls.map((c) => c[0])).toEqual([
            'load-sources-schema',
            'rebuild-fusion-account',
            'refresh-unique-attributes',
            'enable-fusion-account',
            'generate-account',
        ])
        expect((registry.log.stepEnd as Mock).mock.calls.map((c) => c[0])).toEqual([
            'load-sources-schema',
            'rebuild-fusion-account',
            'refresh-unique-attributes',
            'enable-fusion-account',
            'generate-account',
        ])
    })

    it('executes disable with 3-arg rebuild, registerTenantUniqueValues=false, and disable step', async () => {
        const { registry, timerEnd } = createHarness()
        const fusionAccount = { managedKey: 'fusion-3', name: 'Disabled User', enable: vi.fn(), disable: vi.fn() }
        ;(rebuildFusionAccount as Mock).mockResolvedValue(fusionAccount)
        ;(refreshBlankUniqueAttributes as Mock).mockResolvedValue(undefined)

        await executeSingleAccountOperation(registry, { identity: 'fusion-3', schema: { attributes: [] } } as any, {
            action: 'disable',
        })

        expect(registry.log.detail).toHaveBeenCalledWith({ identity: 'fusion-3', action: 'disabling account' })
        expect((rebuildFusionAccount as Mock).mock.calls[0]).toHaveLength(3)
        expect(rebuildFusionAccount).toHaveBeenCalledWith('fusion-3', ATTR_OPS_REFRESH, {
            fusion: registry.fusion,
            identities: registry.identities,
            sources: registry.sources,
            log: registry.log,
        })
        expect(refreshBlankUniqueAttributes).toHaveBeenCalledWith(
            fusionAccount,
            { definition: registry.definition, sources: registry.sources, log: registry.log },
            false
        )
        expect(fusionAccount.disable).toHaveBeenCalledTimes(1)
        expect(fusionAccount.enable).not.toHaveBeenCalled()
        expect(registry.res.send).toHaveBeenCalledWith({ id: 'isc-1' })
        expect(timerEnd).toHaveBeenCalledWith('✓ Account disable completed for fusion-3')

        expect((registry.log.stepStart as Mock).mock.calls.map((c) => c[0])).toEqual([
            'load-sources-schema',
            'rebuild-fusion-account',
            'refresh-unique-attributes',
            'disable-fusion-account',
            'generate-account',
        ])
        expect((registry.log.stepEnd as Mock).mock.calls.map((c) => c[0])).toEqual([
            'load-sources-schema',
            'rebuild-fusion-account',
            'refresh-unique-attributes',
            'disable-fusion-account',
            'generate-account',
        ])
    })

    it('rejects when identity is missing', async () => {
        const { registry } = createHarness()

        await expect(executeSingleAccountOperation(registry, {} as any, { action: 'read' })).rejects.toMatchObject({
            message: 'Account identity is required',
        })
        expect(registry.sources.fetchAllSources).not.toHaveBeenCalled()
        expect(registry.res.send).not.toHaveBeenCalled()
    })

    it('rejects when Fusion account is not found', async () => {
        const { registry } = createHarness()
        ;(rebuildFusionAccount as Mock).mockResolvedValue(undefined)

        await expect(
            executeSingleAccountOperation(registry, { identity: 'missing-id', schema: { attributes: [] } } as any, {
                action: 'enable',
            })
        ).rejects.toMatchObject({
            message: 'Fusion account not found for identity: missing-id',
        })
        expect(refreshBlankUniqueAttributes).not.toHaveBeenCalled()
        expect(registry.res.send).not.toHaveBeenCalled()
    })

    it('rejects when ISC account generation returns undefined', async () => {
        const { registry } = createHarness()
        const fusionAccount = { managedKey: 'fusion-4', name: 'User 4', enable: vi.fn(), disable: vi.fn() }
        ;(rebuildFusionAccount as Mock).mockResolvedValue(fusionAccount)
        ;(refreshBlankUniqueAttributes as Mock).mockResolvedValue(undefined)
        ;(registry.fusion.getISCAccount as Mock).mockResolvedValue(undefined)

        await expect(
            executeSingleAccountOperation(registry, { identity: 'fusion-4', schema: { attributes: [] } } as any, {
                action: 'disable',
            })
        ).rejects.toMatchObject({
            message: 'Failed to generate ISC account from fusion account',
        })
        expect(registry.res.send).not.toHaveBeenCalled()
    })

    it('re-throws ConnectorError without calling log.crash', async () => {
        const { registry } = createHarness()
        const error = new ConnectorError('Account lookup failed', ConnectorErrorType.NotFound)
        ;(registry.sources.fetchAllSources as Mock).mockRejectedValue(error)

        await expect(
            executeSingleAccountOperation(registry, { identity: 'fusion-1', schema: { attributes: [] } } as any, {
                action: 'read',
            })
        ).rejects.toThrow(error)
        expect(registry.log.crash).not.toHaveBeenCalled()
    })

    it.each(['read', 'enable', 'disable'] as const)(
        'calls log.crash with action-specific message on unexpected error for %s',
        async (action) => {
            const { registry } = createHarness()
            const error = new Error('Boom')
            ;(registry.sources.fetchAllSources as Mock).mockRejectedValue(error)

            await executeSingleAccountOperation(registry, { identity: 'fusion-9', schema: { attributes: [] } } as any, {
                action,
            })

            expect(registry.log.crash).toHaveBeenCalledWith(`Failed to ${action} account fusion-9`, error)
            expect(registry.res.send).not.toHaveBeenCalled()
        }
    )
})
