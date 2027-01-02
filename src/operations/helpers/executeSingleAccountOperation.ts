import {
    ConnectorError,
    StdAccountDisableInput,
    StdAccountEnableInput,
    StdAccountReadInput,
} from '@sailpoint/connector-sdk'
import { ServiceRegistry } from '../../services/serviceRegistry'
import { rebuildFusionAccount } from './rebuildFusionAccount'
import { refreshBlankUniqueAttributes } from './refreshBlankUniqueAttributes'
import { assert } from '../../utils/assert'
import { ATTR_OPS_REFRESH } from '../../services/definitionService/types'

type SingleAccountAction = 'read' | 'enable' | 'disable'

type SingleAccountInput = StdAccountReadInput | StdAccountEnableInput | StdAccountDisableInput

interface SingleAccountOperationOptions {
    action: SingleAccountAction
}

interface SingleAccountActionConfig {
    detailAction: string
    triggerCascadeAggregation: boolean
    registerTenantUniqueValues: boolean
}

const ACTION_CONFIG: Record<SingleAccountAction, SingleAccountActionConfig> = {
    read: {
        detailAction: 'reading account',
        triggerCascadeAggregation: true,
        registerTenantUniqueValues: true,
    },
    enable: {
        detailAction: 'enabling account',
        triggerCascadeAggregation: false,
        registerTenantUniqueValues: false,
    },
    disable: {
        detailAction: 'disabling account',
        triggerCascadeAggregation: false,
        registerTenantUniqueValues: false,
    },
}

/**
 * Executes the shared single-account orchestration for read, enable, and disable operations.
 *
 * Loads sources and schema, rebuilds the Fusion account with refreshed attributes,
 * populates blank unique attributes, optionally toggles the account state, and sends
 * the resulting ISC account to the connector response stream.
 *
 * @param serviceRegistry - Service registry providing access to all connector services
 * @param input - SDK input containing the account identity and schema
 * @param options - Action configuration controlling per-operation behavior
 */
export const executeSingleAccountOperation = async (
    serviceRegistry: ServiceRegistry,
    input: SingleAccountInput,
    options: SingleAccountOperationOptions
): Promise<void> => {
    const { log, fusion, decisionProcessor, schemas, sources, definition, res, identities } = serviceRegistry
    const { action } = options
    const config = ACTION_CONFIG[action]

    try {
        log.detail({ identity: input.identity, action: config.detailAction })
        assert(input.identity, 'Account identity is required')
        const timer = log.timer()

        log.stepStart('load-sources-schema')
        await sources.fetchAllSources()
        await schemas.setFusionAccountSchema(input.schema)
        log.stepEnd('load-sources-schema')

        log.stepStart('rebuild-fusion-account')
        const rebuildServices = {
            fusion,
            identities,
            sources,
            log,
        }
        const fusionAccount = config.triggerCascadeAggregation
            ? await rebuildFusionAccount(input.identity, ATTR_OPS_REFRESH, rebuildServices, true)
            : await rebuildFusionAccount(input.identity, ATTR_OPS_REFRESH, rebuildServices)
        assert(fusionAccount, `Fusion account not found for identity: ${input.identity}`)
        log.debug(`Found fusion account: ${fusionAccount.name || fusionAccount.managedKey}`)
        log.stepEnd('rebuild-fusion-account')

        log.stepStart('refresh-unique-attributes')
        await refreshBlankUniqueAttributes(
            fusionAccount,
            { definition, sources, log },
            config.registerTenantUniqueValues
        )
        log.stepEnd('refresh-unique-attributes')

        if (action === 'enable') {
            log.stepStart('enable-fusion-account')
            fusionAccount.enable()
            log.stepEnd('enable-fusion-account')
        } else if (action === 'disable') {
            log.stepStart('disable-fusion-account')
            fusionAccount.disable()
            log.stepEnd('disable-fusion-account')
        }

        log.stepStart('generate-account')
        await decisionProcessor.normalizePendingFormStateForOutput()
        const iscAccount = await fusion.getISCAccount(fusionAccount)
        assert(iscAccount, 'Failed to generate ISC account from fusion account')
        log.stepEnd('generate-account')

        res.send(iscAccount)
        timer.end(`✓ Account ${action} completed for ${input.identity}`)
    } catch (error) {
        if (error instanceof ConnectorError) throw error
        log.crash(`Failed to ${action} account ${input.identity}`, error)
    }
}
