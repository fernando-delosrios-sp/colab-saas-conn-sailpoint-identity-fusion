import { StdAccountDisableInput } from '@sailpoint/connector-sdk'
import { ServiceRegistry } from '../services/serviceRegistry'
import { executeSingleAccountOperation } from './helpers/executeSingleAccountOperation'

/**
 * Account disable operation - Disables a fusion account.
 *
 * Disabling does **not** reset unique attribute definitions (`resetDefinition: false`).
 * Existing unique values are preserved during disable. A subsequent enable operation
 * will set `resetDefinition: true`, triggering a full unique attribute regeneration
 * to ensure collision-free values after re-enabling.
 *
 * Processing Flow:
 * 1. SETUP: Load sources and schema
 * 2. REBUILD: Reconstruct the fusion account with refreshed mapped and generated attributes
 * 3. UNIQUE: Calculate blank unique attributes without resetting populated values
 * 4. DISABLE: Mark the fusion account as disabled
 * 5. OUTPUT: Generate and return the updated ISC account representation
 *
 * @param serviceRegistry - Service registry providing access to all connector services
 * @param input - SDK input containing the account identity to disable
 */
export const accountDisable = async (serviceRegistry: ServiceRegistry, input: StdAccountDisableInput) => {
    await executeSingleAccountOperation(serviceRegistry, input, { action: 'disable' })
}
