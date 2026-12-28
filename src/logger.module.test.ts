import type { Provider } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { ConfigModule } from '@turystack/nestjs-config'
import pino from 'pino'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { LOGGER_ADAPTER, LOGGER_MODULE_OPTIONS } from '@/logger.constants.js'
import { LoggerModule } from '@/logger.module.js'
import { LoggerService } from '@/logger.service.js'
import type { LoggerModuleOptions } from '@/logger.types.js'

import { CloudWatchAdapter } from '@/cloudwatch/cloudwatch.adapter.js'
import { PinoEsAdapter } from '@/pino-es/pino-es.adapter.js'

vi.mock('pino', () => ({
	default: vi.fn(() => ({})),
}))

const findProvider = (providers: Provider[], token: unknown) =>
	providers.find(
		(provider) =>
			typeof provider === 'object' &&
			'provide' in provider &&
			provider.provide === token,
	)

const resolveAdapter = async (options: LoggerModuleOptions) => {
	const moduleRef = await Test.createTestingModule({
		imports: [
			LoggerModule.register(options),
		],
	}).compile()

	return moduleRef.get(LOGGER_ADAPTER)
}

describe('LoggerModule', () => {
	beforeEach(() => {
		vi.clearAllMocks()
	})

	afterEach(() => {
		vi.unstubAllEnvs()
	})

	describe('register', () => {
		it('should expose LoggerService globally and provide the options and adapter', () => {
			const dynamicModule = LoggerModule.register({
				adapter: 'elasticsearch',
				elasticsearch: {
					node: 'http://localhost:9200',
				},
			})

			expect(dynamicModule.module).toBe(LoggerModule)
			expect(dynamicModule.global).toBe(true)
			expect(dynamicModule.exports).toEqual([
				LoggerService,
			])

			const providers = dynamicModule.providers ?? []
			expect(providers).toContain(LoggerService)
			expect(findProvider(providers, LOGGER_MODULE_OPTIONS)).toBeDefined()
			expect(findProvider(providers, LOGGER_ADAPTER)).toBeDefined()
		})

		it('should bind the pino-es adapter and create the pino logger with defaults', async () => {
			const adapter = await resolveAdapter({
				adapter: 'elasticsearch',
				elasticsearch: {
					node: 'http://localhost:9200',
				},
			})

			expect(adapter).toBeInstanceOf(PinoEsAdapter)
			expect(pino).toHaveBeenCalledWith({
				level: 'info',
				transport: {
					targets: [
						{
							level: 'info',
							options: {
								auth: undefined,
								node: 'http://localhost:9200',
							},
							target: 'pino-elasticsearch',
						},
					],
				},
			})
		})

		it('should create the pino logger with a custom level and api key', async () => {
			await resolveAdapter({
				adapter: 'elasticsearch',
				elasticsearch: {
					apiKey: 'secret',
					node: 'http://localhost:9200',
				},
				level: 'debug',
			})

			expect(pino).toHaveBeenCalledWith(
				expect.objectContaining({
					level: 'debug',
					transport: {
						targets: [
							expect.objectContaining({
								level: 'debug',
								options: {
									auth: {
										apiKey: 'secret',
									},
									node: 'http://localhost:9200',
								},
							}),
						],
					},
				}),
			)
		})

		it('should authenticate with username and password and pass the cloud id', async () => {
			await resolveAdapter({
				adapter: 'elasticsearch',
				elasticsearch: {
					cloudId: 'deployment:abc',
					password: 'pw',
					username: 'elastic',
				},
			})

			expect(pino).toHaveBeenCalledWith(
				expect.objectContaining({
					transport: {
						targets: [
							expect.objectContaining({
								options: {
									auth: {
										password: 'pw',
										username: 'elastic',
									},
									cloud: {
										id: 'deployment:abc',
									},
									node: undefined,
								},
							}),
						],
					},
				}),
			)
		})

		it('should bind the cloudwatch adapter without loading pino', async () => {
			const adapter = await resolveAdapter({
				adapter: 'cloudwatch',
				cloudwatch: {
					mode: 'stdout',
				},
			})

			expect(adapter).toBeInstanceOf(CloudWatchAdapter)
			expect(pino).not.toHaveBeenCalled()
		})

		it('should refuse an unknown adapter', async () => {
			await expect(
				resolveAdapter({
					adapter: 'loki',
				} as unknown as LoggerModuleOptions),
			).rejects.toThrow(
				'[LoggerModule] unknown adapter "loki" — known adapters: cloudwatch, elasticsearch',
			)
		})

		it('should resolve options from a config factory', async () => {
			vi.stubEnv('ELASTICSEARCH_NODE', 'http://localhost:9200')

			const moduleRef = await Test.createTestingModule({
				imports: [
					ConfigModule.register({
						envFilePath: false,
						schema: {
							ELASTICSEARCH_NODE: z.string(),
						},
					}),
					LoggerModule.register((config) => ({
						adapter: 'elasticsearch',
						elasticsearch: {
							node: config.get('ELASTICSEARCH_NODE') as string,
						},
					})),
				],
			}).compile()

			expect(moduleRef.get(LoggerService)).toBeInstanceOf(LoggerService)
			expect(pino).toHaveBeenCalledWith(
				expect.objectContaining({
					transport: {
						targets: [
							expect.objectContaining({
								options: {
									auth: undefined,
									node: 'http://localhost:9200',
								},
							}),
						],
					},
				}),
			)
		})

		it('should reject a config factory without ConfigModule', async () => {
			await expect(
				Test.createTestingModule({
					imports: [
						LoggerModule.register((config) => ({
							adapter: 'elasticsearch',
							elasticsearch: {
								node: config.get('ELASTICSEARCH_NODE') as string,
							},
						})),
					],
				}).compile(),
			).rejects.toThrow(
				'requires ConfigModule (@turystack/nestjs-config) to be registered',
			)
		})
	})
})
