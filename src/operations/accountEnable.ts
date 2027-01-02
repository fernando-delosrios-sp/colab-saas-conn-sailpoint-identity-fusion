import { StdAccountEnableInput } from '@sailpoint/connector-sdk'
import { ServiceRegistry } from '../services/serviceRegistry'
import { executeSingleAccountOperation } from './helpers/executeSingleAccountOperation'

/**
 * Account enable operation - Re-enables a previously disabled fusion account.
 *
 * Enabling does **not** reset unique attribute definitions (`resetDefinition: false`).
 * Existing unique values are preserved during enable; only blank unique attributes
 * are calculated. Full unique attribute regeneration is triggered explicitly via the
 * `reset` action entitlement.
 *
 * Processing Flow:
 * 1. SETUP: Load sources and schema
 * 2. REBUILD: Reconstruct the target fusion account with refreshed mapped and generated attributes
 * 3. UNIQUE: Calculate blank unique attributes without resetting populated values
 * 4. ENABLE: Mark the fusion account as enabled
 * 5. OUTPUT: Generate and return the updated ISC account representation
 *
 * @param serviceRegistry - Service registry providing access to all connector services
 * @param input - SDK input containing the account identity to enable
 */
export const accountEnable = async (serviceRegistry: ServiceRegistry, input: StdAccountEnableInput) => {
    await executeSingleAccountOperation(serviceRegistry, input, { action: 'enable' })
}
