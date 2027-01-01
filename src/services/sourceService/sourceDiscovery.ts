import { OwnerDto } from 'sailpoint-api-client'
import { BaseConfig, FusionConfig, SourceConfig, SourceType } from '../../model/config'
import { FusionAccount } from '../../model/fusionAccount'
import { FusionRun } from '../../model/fusionRun'
import { assert } from '../../utils/assert'
import { wrapConnectorError } from '../../utils/error'
import { readPathString } from '../../utils/safeRead'
import { ClientService, QueuePriority } from '../clientService'
import { LogService } from '../logService'
import { CompiledAccountJmespathFilter } from './accountFilters'
import {
    InternalRecordFormatError,
    findInternalRecordSource,
    internalPackageMessage,
    internalRecordSourceId,
    loadInternalRecordManifest,
    loadPackagedInternalRecordConfiguration,
} from './internalRecordFormat'
import { getCompiledAccountJmespathFilter } from './managedAccountFetcher'
import { SourceInfo } from './types'

export interface SourceDiscoveryContext {
    log: LogService
    client: ClientService
    run: FusionRun
    config: Pick<FusionConfig, 'sources' | 'spConnectorInstanceId'>
    /** Packaged Internal Record directory. Absent when the customizer shipped no configuration. */
    internalRecordsDir?: string
}

interface SourceDiscoveryResult {
    allSources: SourceInfo[]
    sourcesById: Map<string, SourceInfo>
    fusionSourceId?: string
    fusionSourceOwner?: OwnerDto
    fusionSourceManagementWorkgroupId?: string
}

export interface FetchAllSourcesOptions {
    /**
     * When `false` and no customizer package directory is attached (for example
     * `std:account:discover-schema`, which has no SDK customizer hook), skip configured
     * Internal Record sources instead of failing before Fetch. Defaults to `true`.
     */
    requireInternalRecordsPackage?: boolean
}

/**
 * Resolve configured enabled Record sources with `internal: true` from the packaged
 * Internal Record configuration and manifest. Packaged entries without a matching
 * enabled `Record` + `internal: true` source in Source Settings are ignored.
 */
function resolveInternalRecordSources(
    context: SourceDiscoveryContext,
    internalConfigs: SourceConfig[],
    resolvedSources: SourceInfo[],
    requireInternalRecordsPackage = true
): void {
    if (internalConfigs.length === 0) return
    const directory = context.internalRecordsDir
    if (!directory && !requireInternalRecordsPackage) {
        context.log.debug(
            `Skipping ${internalConfigs.length} Internal Record source(s) because no customizer package directory is attached for this operation`
        )
        return
    }
    const configuration = directory ? loadPackagedInternalRecordConfiguration(directory) : undefined
    const manifest = directory ? loadInternalRecordManifest(directory) : undefined
    const entriesByName = new Map((configuration?.sources ?? []).map((entry) => [entry.sourceName, entry]))

    for (const sourceConfig of internalConfigs) {
        const entry = entriesByName.get(sourceConfig.name)
        if (!entry) {
            throw new InternalRecordFormatError(
                `Internal Record source "${sourceConfig.name}" has no packaged Internal Record configuration`
            )
        }
        if (!manifest || !findInternalRecordSource(manifest, entry.fileName)) {
            throw new InternalRecordFormatError(internalPackageMessage(entry.fileName))
        }
        const filter = (sourceConfig.accountJmespathFilter ?? entry.accountJmespathFilter ?? '').trim()
        resolvedSources.push({
            id: internalRecordSourceId(entry.fileName),
            name: sourceConfig.name,
            isManaged: true,
            sourceType: SourceType.Record,
            internalProvenance: true,
            internalRecord: entry,
            config: {
                ...sourceConfig,
                sourceType: SourceType.Record,
                ...(filter.length > 0 ? { accountJmespathFilter: filter } : {}),
            },
        })
    }
    FusionAccount.includeRecordSources(internalConfigs.map((source) => source.name))
}

/**
 * Fetch all sources (managed and fusion) and cache them
 */
export async function fetchAllSources(
    context: SourceDiscoveryContext,
    requireFusionSource = true,
    options?: FetchAllSourcesOptions
): Promise<SourceDiscoveryResult> {
    const { log, client, run, config } = context
    log.debug('Fetching all sources')

    const apiSources = await wrapConnectorError(
        () =>
            client.call<any>((api: any, params: any) => api.sources.listSources(params), {
                paginate: { mode: 'sequential', baseParams: {} },
                priority: QueuePriority.HIGH,
                context: 'SourceService>fetchAllSources listSources',
            }),
        'Failed to fetch sources from ISC. Please verify your connector configuration and API credentials'
    )
    assert(
        apiSources.length > 0,
        'No sources found in ISC. Please verify that the configured sources exist and the connector has access to them.'
    )

    const apiSourcesByName = new Map(apiSources.map((s) => [s.name!, s]))
    const resolvedSources: SourceInfo[] = []
    const internalConfigs: SourceConfig[] = []

    for (const sourceConfig of config.sources) {
        if (sourceConfig.sourceType === SourceType.Record && sourceConfig.internal === true) {
            internalConfigs.push(sourceConfig)
            continue
        }
        const apiSource = apiSourcesByName.get(sourceConfig.name)
        assert(
            apiSource,
            `Unable to find managed source "${sourceConfig.name}" in ISC. Please verify the source name is correct in the connector configuration.`
        )
        resolvedSources.push({
            id: apiSource.id!,
            name: apiSource.name!,
            isManaged: true,
            sourceType: sourceConfig.sourceType ?? SourceType.Authoritative,
            config: sourceConfig,
        })
    }

    resolveInternalRecordSources(
        context,
        internalConfigs,
        resolvedSources,
        options?.requireInternalRecordsPackage ?? true
    )

    let fusionSourceId: string | undefined
    let fusionSourceOwner: OwnerDto | undefined
    let fusionSourceManagementWorkgroupId: string | undefined

    const fusionSource = apiSources.find(
        (x) => (x.connectorAttributes as BaseConfig).spConnectorInstanceId === config.spConnectorInstanceId
    )
    if (fusionSource) {
        assert(
            fusionSource.owner,
            'Fusion source owner not found. The fusion source must have an owner configured in ISC.'
        )
        fusionSourceId = fusionSource.id!
        fusionSourceOwner = {
            id: fusionSource.owner.id!,
            type: (fusionSource.owner.type ?? 'IDENTITY') as OwnerDto['type'],
        }
        fusionSourceManagementWorkgroupId = readPathString(fusionSource, ['managementWorkgroup', 'id'])

        resolvedSources.push({
            id: fusionSource.id!,
            name: fusionSource.name!,
            isManaged: false,
            sourceType: SourceType.Authoritative,
            config: undefined,
            owner: fusionSourceOwner,
        })
    } else if (requireFusionSource) {
        assert(
            fusionSource,
            'Fusion source not found. The connector instance could not locate its own source in ISC. Verify the connector is properly deployed.'
        )
    } else {
        log.warn('Fusion source not found for this run. Continuing with managed sources only (custom report mode).')
    }

    const sourcesById = new Map(resolvedSources.filter((source) => !source.internalProvenance).map((x) => [x.id, x]))
    run.sourcesByName.clear()
    for (const source of resolvedSources) {
        run.sourcesByName.set(source.name, source)
    }

    const managedCount = resolvedSources.filter((s) => s.isManaged).length
    if (fusionSource) {
        log.debug(`Found ${managedCount} managed source(s) and fusion source: ${fusionSource.name}`)
    } else {
        log.debug(`Found ${managedCount} managed source(s); no fusion source resolved`)
    }

    return {
        allSources: resolvedSources,
        sourcesById,
        fusionSourceId,
        fusionSourceOwner,
        fusionSourceManagementWorkgroupId,
    }
}

/**
 * Compile/validate configured Accounts JMESPath filters for managed sources.
 * Throws ConnectorError when any expression is invalid.
 */
export function validateAccountJmespathFilters(
    managedSources: SourceInfo[],
    accountJmespathFiltersBySourceName: Map<string, CompiledAccountJmespathFilter>
): void {
    for (const source of managedSources) {
        getCompiledAccountJmespathFilter(source, accountJmespathFiltersBySourceName)
    }
}
