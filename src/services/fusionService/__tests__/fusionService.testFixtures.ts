import type { Mocked } from 'vitest'
import { FusionService } from '../fusionService'
import { IdentityProcessor } from '../identityProcessor'
import { DecisionProcessor } from '../decisionProcessor'
import { buildFusionBlend } from '../fusionReportBuilder'
import { AccountAssembly } from '../../accountAssembly'
import { CorrelationManager } from '../../correlationManager'
import { AggregationTracker } from '../../../model/aggregationTracker'
import { MatchOutcomeDispatcher } from '../../matchingService/matchOutcomeDispatcher'
import { LogService } from '../../logService'
import { IdentityService } from '../../identityService'
import { SourceService } from '../../sourceService'
import { FormService } from '../../formService'
import { MappingService } from '../../mappingService'
import { DefinitionService } from '../../definitionService'
import { MatchingService } from '../../matchingService'
import { SchemaService } from '../../schemaService'
import { ServiceRegistry } from '../../serviceRegistry'
import { FusionConfig } from '../../../model/config'
import { FusionAccount } from '../../../model/account'
import { FusionRun, toManagedAccountInfo } from '../../../model/fusionRun'
import { StandardCommand } from '@sailpoint/connector-sdk'
import { AccountV2025 as Account } from 'sailpoint-api-client'
import { hasValue, trimStr } from '../../../utils/safeRead'
import { createUrlContext } from '../../../utils/url'

vi.mock('../../logService')
vi.mock('../../identityService')
vi.mock('../../sourceService')
vi.mock('../../formService')
vi.mock('../../mappingService')
vi.mock('../../definitionService')
vi.mock('../../matchingService')
vi.mock('../../schemaService')

export function seedRunInventory(run: FusionRun, accounts: Map<string, Account>): void {
    run.managedAccountInventory.clear()
    for (const [key, account] of accounts.entries()) {
        run.managedAccountInventory.set(key, toManagedAccountInfo(account))
    }
}

type MockedSourceService = Mocked<SourceService> & {
    readonly managedAccountsById: Map<string, Account>
    readonly managedAccountsByIdentityId: Map<string, Set<string>>
}

interface WiredFusionPipeline {
    fusionService: FusionService
    accountAssembly: AccountAssembly
    correlationManager: CorrelationManager
    identityProcessor: IdentityProcessor
    decisionProcessor: DecisionProcessor
    matchOutcomeDispatcher: MatchOutcomeDispatcher
}

export interface FusionServiceTestContext extends WiredFusionPipeline {
    FUSION_SOURCE_ID: string
    run: FusionRun
    mockLog: Mocked<LogService>
    mockIdentities: Mocked<IdentityService>
    mockSources: MockedSourceService
    mockForms: Mocked<FormService>
    mockMappingService: Mocked<MappingService>
    mockDefinitionService: Mocked<DefinitionService>
    mockMatchingService: Mocked<MatchingService>
    mockSchemas: Mocked<SchemaService>
    mockConfig: FusionConfig
    createWiredPipeline: (options?: {
        commandType?: StandardCommand
        shouldCaptureReportData?: boolean
        isAggregationMode?: boolean
    }) => WiredFusionPipeline
}

export function createFusionServiceTestContext(): FusionServiceTestContext {
    const FUSION_SOURCE_ID = 'fusion-src'
    const run = new FusionRun()

    const mockConfig = {
        resetAccounts: false,
        resetForms: false,
        fusionOwnerIsGlobalReviewer: false,
        fusionEnableManualReview: true,
        fusionEnableAutoMerge: false,
        fusionReportOnAggregation: false,
        fusionFormAttributes: ['email', 'firstName', 'lastName'],
        baseurl: 'https://example.identitynow.com',
        k8sCluster: false,
        managedAccountsBatchSize: 50,
        deleteEmpty: false,
        sources: [],
    } as unknown as FusionConfig

    const mockLog = new LogService({ spConnDebugLoggingEnabled: false }) as Mocked<LogService>
    run.log = mockLog
    const mockClient = {} as any
    const mockSources = new SourceService(mockConfig, mockLog, mockClient, run) as MockedSourceService
    ;(mockSources as any).fusionSourceIdValue = FUSION_SOURCE_ID
    Object.defineProperty(mockSources, 'fusionSourceId', {
        get: vi.fn(() => FUSION_SOURCE_ID),
        configurable: true,
    })
    const mockIdentities = new IdentityService(
        mockConfig,
        mockLog,
        mockClient,
        mockSources,
        run
    ) as Mocked<IdentityService>
    const mockForms = new FormService(
        mockConfig,
        mockLog,
        mockClient,
        mockSources,
        mockIdentities,
        undefined,
        run
    ) as Mocked<FormService>
    const mockLocks = {} as any
    const mockSchemas = new SchemaService(mockConfig, mockLog, mockSources, mockClient) as Mocked<SchemaService>
    const mockMappingService = new MappingService(mockConfig, mockLog) as Mocked<MappingService>
    const mockDefinitionService = new DefinitionService(
        mockConfig,
        mockSchemas,
        mockLog,
        mockLocks
    ) as Mocked<DefinitionService>
    const mockMatchingService = new MatchingService(mockConfig, mockLog) as Mocked<MatchingService>

    Object.defineProperty(mockSources, 'managedAccountsById', {
        get: vi.fn(() => new Map()),
        configurable: true,
    })
    Object.defineProperty(mockSources, 'managedAccountsByIdentityId', {
        get: vi.fn(() => new Map()),
        configurable: true,
    })
    Object.defineProperty(run, 'managedAccountsById', {
        get: () => mockSources.managedAccountsById,
        configurable: true,
    })
    Object.defineProperty(run, 'managedAccountsByIdentityId', {
        get: () => mockSources.managedAccountsByIdentityId,
        configurable: true,
    })
    Object.defineProperty(mockSources, 'fusionAccounts', {
        get: vi.fn(() => []),
        configurable: true,
    })
    Object.defineProperty(mockSources, 'fusionAccountCount', {
        get: vi.fn(() => 0),
        configurable: true,
    })
    Object.defineProperty(mockSources, 'managedSources', {
        get: vi.fn(() => []),
        configurable: true,
    })
    Object.defineProperty(mockIdentities, 'identities', {
        get: vi.fn(() => []),
        configurable: true,
    })
    Object.defineProperty(mockSchemas, 'fusionDisplayAttribute', {
        get: vi.fn(() => 'displayName'),
        configurable: true,
    })

    mockSources.resolveIscAccountIdForManagedKey = vi.fn((managedKey: string) => {
        const work = mockSources.managedAccountsById as unknown as Map<string, Account> | undefined
        const acc =
            (work instanceof Map ? work.get(managedKey) : undefined) ??
            (run.getManagedAccountInfo(managedKey) ? { id: run.getManagedAccountInfo(managedKey)!.id } : undefined)
        const raw = acc?.id
        if (hasValue(raw)) return trimStr(raw) ?? ''
        if (!managedKey.includes('::')) return managedKey
        return undefined
    })

    function createWiredPipeline(
        options: {
            commandType?: StandardCommand
            shouldCaptureReportData?: boolean
            isAggregationMode?: boolean
        } = {}
    ): WiredFusionPipeline {
        FusionAccount.configure(mockConfig)
        const configSourceNames = new Set((mockConfig.sources ?? []).map((s) => s.name))
        const urlContext = createUrlContext(mockConfig.baseurl)
        const accountAssembly = new AccountAssembly({
            run,
            sources: mockSources,
            mappingService: mockMappingService,
            definitionService: mockDefinitionService,
            log: mockLog,
            config: mockConfig,
            commandType: options.commandType,
            isAggregationMode: options.isAggregationMode ?? false,
            buildFusionBlend: (fa, account) => buildFusionBlend(fa, account, { urlContext, sources: mockSources, run }),
        })
        const correlationManager = new CorrelationManager(mockConfig, mockLog, mockSources, mockIdentities, () =>
            accountAssembly.isAggregationAccountListMode()
        )
        const identityProcessor = new IdentityProcessor(mockConfig, mockLog, run, {
            identities: mockIdentities,
            configSourceNames,
            accountAssembly,
            correlationManager,
            getTracker: () => run.getTracker(),
        })
        const decisionProcessor = new DecisionProcessor(mockConfig, mockLog, run, {
            forms: mockForms,
            identities: mockIdentities,
            correlationManager,
            definitionService: mockDefinitionService,
            mappingService: mockMappingService,
            accountAssembly,
            sources: mockSources,
        })
        const matchOutcomeDispatcher = new MatchOutcomeDispatcher({
            config: mockConfig,
            log: mockLog,
            run,
            matchingService: mockMatchingService,
            definitionService: mockDefinitionService,
            mappingService: mockMappingService,
            accountAssembly,
            forms: mockForms,
            decisionProcessor,
            commandType: options.commandType,
        })
        const fusionService = new FusionService({
            config: mockConfig,
            log: mockLog,
            identities: mockIdentities,
            sources: mockSources,
            forms: mockForms,
            mappingService: mockMappingService,
            definitionService: mockDefinitionService,
            matchingService: mockMatchingService,
            schemas: mockSchemas,
            run,
            accountAssembly,
            correlationManager,
            identityProcessor,
            configSourceNames,
            urlContext,
            commandType: options.commandType,
            shouldCaptureReportData: options.shouldCaptureReportData,
            isAggregationMode: options.isAggregationMode,
        })
        fusionService.setTracker(new AggregationTracker())

        return {
            fusionService,
            accountAssembly,
            correlationManager,
            identityProcessor,
            decisionProcessor,
            matchOutcomeDispatcher,
        }
    }

    const {
        fusionService,
        accountAssembly,
        correlationManager,
        identityProcessor,
        decisionProcessor,
        matchOutcomeDispatcher,
    } = createWiredPipeline({ commandType: StandardCommand.StdAccountList })

    vi.spyOn(ServiceRegistry, 'getCurrent').mockReturnValue({
        fusion: fusionService,
        accountAssembly,
        correlationManager,
        identityProcessor,
        decisionProcessor,
        matchOutcomeDispatcher,
        run,
        sources: mockSources,
        identities: mockIdentities,
        schemas: mockSchemas,
        forms: mockForms,
        mapping: mockMappingService,
        definition: mockDefinitionService,
        matching: mockMatchingService,
        log: mockLog,
    } as unknown as ServiceRegistry)

    return {
        FUSION_SOURCE_ID,
        fusionService,
        accountAssembly,
        correlationManager,
        identityProcessor,
        decisionProcessor,
        matchOutcomeDispatcher,
        run,
        mockLog,
        mockIdentities,
        mockSources,
        mockForms,
        mockMappingService,
        mockDefinitionService,
        mockMatchingService,
        mockSchemas,
        mockConfig,
        createWiredPipeline,
    }
}
