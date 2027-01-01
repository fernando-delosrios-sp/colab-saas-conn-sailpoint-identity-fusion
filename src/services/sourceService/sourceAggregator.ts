import {
    Search,
    SearchApiSearchPostRequest,
    SourcesV2025ApiImportAccountsRequest,
    TaskManagementV2025ApiGetTaskStatusRequest,
} from 'sailpoint-api-client'
import { assert } from '../../utils/assert'
import { getDateFromISOString } from '../../utils/date'
import { coerceBoolean } from '../../utils/safeRead'
import { ClientService, QueuePriority } from '../clientService'
import { LogService } from '../logService'
import { SourceInfo } from './types'

interface SourceAggregationTaskContext {
    log: LogService
    client: ClientService
    getSourceById(id: string): SourceInfo | undefined
}

export interface SourceAggregatorContext extends SourceAggregationTaskContext {
    fusionSourceId: string
    managedSources: SourceInfo[]
    aggregationDateCache: Map<string, Promise<Date>>
}

/**
 * Get latest aggregation date for a source (only for managed sources)
 */
export async function getLatestAggregationDate(context: SourceAggregatorContext, sourceId: string): Promise<Date> {
    const { aggregationDateCache, client } = context
    const cached = aggregationDateCache.get(sourceId)
    if (cached) {
        return cached
    }

    const fetchPromise = (async () => {
        const source = context.getSourceById(sourceId)
        assert(source, 'Source not found')
        const sourceName = source.name

        const search: Search = {
            indices: ['events'],
            query: {
                query: `operation:AGGREGATE AND status:PASSED AND objects:ACCOUNT AND target.name.exact:/${sourceName} \\[source.*\\]/`,
            },
            sort: ['-created'],
        }

        const requestParameters: SearchApiSearchPostRequest = { search, limit: 1 }
        const aggregations = await client.call(
            (api) => api.search.searchPost(requestParameters).then((r) => r.data ?? []),
            { priority: QueuePriority.HIGH, context: 'SourceService>getLatestAggregationDate' }
        )

        return getDateFromISOString(aggregations?.[0]?.created)
    })()

    aggregationDateCache.set(sourceId, fetchPromise)
    fetchPromise.catch(() => aggregationDateCache.delete(sourceId))

    return fetchPromise
}

/**
 * Aggregate managed sources configured with `aggregationMode: 'before'`.
 * Sources with `'delayed'` or `'none'` modes are skipped here.
 */
export async function aggregateManagedSources(context: SourceAggregatorContext): Promise<void> {
    const { log, managedSources } = context
    log.debug(`Checking aggregation control for ${managedSources.length} managed source(s)`)

    const fusionLatestAggregationDate = await getLatestAggregationDate(context, context.fusionSourceId)

    const aggregationChecks = await Promise.all(
        managedSources.map(async (source) => {
            if (source.internalProvenance) {
                log.debug(`Source ${source.name}: internal record source, skipping pre-processing aggregation`)
                return { source, shouldAggregate: false }
            }
            const mode = source.config?.aggregationMode ?? 'none'

            if (mode !== 'before') {
                log.debug(`Source ${source.name}: aggregationMode=${mode}, skipping pre-processing aggregation`)
                return { source, shouldAggregate: false }
            }

            assert(source.isManaged, 'Only managed sources can be aggregated')
            const latestSourceDate = await getLatestAggregationDate(context, source.id)
            const shouldAggregate = fusionLatestAggregationDate > latestSourceDate

            return { source, shouldAggregate }
        })
    )

    const disableOptimization = (source: SourceInfo) => coerceBoolean(source.config?.optimizedAggregation) === false

    await Promise.all(
        aggregationChecks
            .filter(({ shouldAggregate }) => shouldAggregate)
            .map(({ source }) => {
                log.info(`Aggregating source before processing: ${source.name}`)
                return aggregateManagedSource(context, source.id, disableOptimization(source))
            })
    )
    log.debug('Pre-processing source aggregation completed')
}

/**
 * Aggregate sources configured with `aggregationMode: 'delayed'`.
 * Each source is scheduled via the provided callback and runs out-of-band.
 */
export async function aggregateDelayedSources(
    context: SourceAggregatorContext,
    scheduleAggregation: (args: {
        sourceId: string
        delayMinutes: number
        disableOptimization: boolean
    }) => Promise<void>
): Promise<void> {
    const { log, managedSources } = context
    assert(scheduleAggregation, 'Delayed aggregation scheduler is required')
    const delayedSources = managedSources.filter(
        (s) => s.config?.aggregationMode === 'delayed' && !s.internalProvenance
    )

    if (delayedSources.length === 0) {
        return
    }

    log.info(`Scheduling delayed aggregation for ${delayedSources.length} source(s)`)

    await Promise.all(
        delayedSources.map(async (source) => {
            const delayMinutes = source.config?.aggregationDelay ?? 5
            const disableOpt = coerceBoolean(source.config?.optimizedAggregation) === false

            log.info(
                `Source ${source.name}: scheduling delayed aggregation in ${delayMinutes} minute(s), disableOptimization=${disableOpt}`
            )

            try {
                await scheduleAggregation({
                    sourceId: source.id,
                    delayMinutes,
                    disableOptimization: disableOpt,
                })
            } catch (err) {
                log.error(
                    `Failed to schedule delayed aggregation for source ${source.name}: ${
                        err instanceof Error ? err.message : String(err)
                    }`
                )
            }
        })
    )
}

/**
 * Aggregate managed source
 */
export async function aggregateManagedSource(
    context: SourceAggregationTaskContext,
    id: string,
    disableOptimization?: boolean,
    awaitTaskStatus: boolean = true
): Promise<void> {
    const { log, client } = context
    let completed = false
    const sourceInfo = context.getSourceById(id)
    const sourceName = sourceInfo?.name ?? id
    const requestParameters: SourcesV2025ApiImportAccountsRequest = {
        id,
        disableOptimization: disableOptimization ? 'true' : undefined,
    }
    const loadAccountsTask = await client.call(
        (api) => api.sources.importAccounts(requestParameters).then((r) => r.data),
        { priority: QueuePriority.HIGH, context: 'SourceService>aggregateManagedSource executeImportAccounts' }
    )
    if (!loadAccountsTask) {
        log.warn(
            `Failed to trigger account aggregation for source ${sourceName} (${id}). The API call returned no data.`
        )
        return
    }

    if (!awaitTaskStatus) {
        const taskId = loadAccountsTask?.task?.id ?? 'unknown'
        log.info(
            `Triggered managed source aggregation for ${sourceName} (${id}) with taskId=${taskId} (status polling skipped)`
        )
        return
    }

    const timeoutMinutes = sourceInfo?.config?.aggregationTimeout ?? 10
    const pollIntervalMs = 30_000
    const deadlineMs = Date.now() + timeoutMinutes * 60_000
    const taskId = loadAccountsTask?.task?.id
    let pollsExecuted = 0
    let lastTaskStatus: any = undefined

    if (!taskId) {
        log.warn(`Aggregation task ID not found for source ${sourceName} (${id})`)
    }

    let firstPoll = true
    while (!completed && taskId && (firstPoll || Date.now() < deadlineMs)) {
        firstPoll = false
        const taskStatusRequestParameters: TaskManagementV2025ApiGetTaskStatusRequest = {
            id: taskId,
        }
        const taskStatus = await client.call(
            (api) => api.taskManagement.getTaskStatus(taskStatusRequestParameters).then((r) => r.data),
            { priority: QueuePriority.HIGH, context: 'SourceService>aggregateManagedSource executeGetTaskStatus' }
        )
        pollsExecuted++
        lastTaskStatus = taskStatus

        if (taskStatus?.completed) {
            completed = true
            break
        }
        const remainingMs = deadlineMs - Date.now()
        if (remainingMs <= 0) {
            break
        }
        await new Promise((resolve) => setTimeout(resolve, Math.min(pollIntervalMs, remainingMs)))
    }
    if (!completed) {
        const lastStatusSummary = lastTaskStatus
            ? JSON.stringify({
                  completed: lastTaskStatus.completed,
                  completionStatus: lastTaskStatus.completionStatus,
                  type: lastTaskStatus.type,
                  description: lastTaskStatus.description,
                  messages: lastTaskStatus.messages,
              })
            : 'none'
        log.warn(
            `Failed to aggregate managed accounts for source ${sourceName} (${id}). taskId=${taskId ?? 'unknown'}, timeoutMinutes=${timeoutMinutes}, pollIntervalMs=${pollIntervalMs}, pollsExecuted=${pollsExecuted}, lastTaskStatus=${lastStatusSummary}`
        )
    }
}
