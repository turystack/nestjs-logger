import { type DynamicModule, Global, Module } from '@nestjs/common'
import { ConfigService } from '@turystack/nestjs-config'

import type { LoggerAdapter } from '@/logger.adapter.interface.js'
import { LOGGER_ADAPTER, LOGGER_MODULE_OPTIONS } from '@/logger.constants.js'
import { LoggerService, setSharedLoggerAdapter } from '@/logger.service.js'
import type { LoggerAdapterName, LoggerModuleOptions } from '@/logger.types.js'

/**
 * The transport registry.
 *
 * A record keyed by adapter rather than a `switch`, so a new transport is an
 * entry instead of an edit to the branch that already serves the others. The
 * mapped type is what narrows the options per key: the CloudWatch factory
 * cannot be handed the Elasticsearch block by accident.
 */
type AdapterFactories = {
	[AdapterName in LoggerAdapterName]: (
		options: Extract<
			LoggerModuleOptions,
			{
				adapter: AdapterName
			}
		>,
	) => Promise<LoggerAdapter>
}

/**
 * Each entry imports its own transport, and only when it is the one chosen: a
 * static import would load `pino-elasticsearch` into an app that only writes
 * to stdout.
 */
const ADAPTERS: AdapterFactories = {
	cloudwatch: async (options) => {
		const { CloudWatchModule } = await import(
			'@/cloudwatch/cloudwatch.module.js'
		)

		return CloudWatchModule.createAdapter(options)
	},
	elasticsearch: async (options) => {
		const { PinoElasticsearchModule } = await import(
			'@/pino-es/pino-es.module.js'
		)

		return PinoElasticsearchModule.createAdapter(options)
	},
}

@Global()
@Module({
	exports: [
		LoggerService,
	],
	providers: [
		LoggerService,
	],
})
export class LoggerModule {
	static register(
		options:
			| LoggerModuleOptions
			| ((config: ConfigService) => LoggerModuleOptions),
	): DynamicModule {
		return {
			exports: [
				LoggerService,
			],
			global: true,
			module: LoggerModule,
			providers: [
				{
					inject: [
						{
							optional: true,
							token: ConfigService,
						},
					],
					provide: LOGGER_MODULE_OPTIONS,
					useFactory: (config?: ConfigService) =>
						LoggerModule._resolveOptions(options, config),
				},
				{
					inject: [
						LOGGER_MODULE_OPTIONS,
					],
					provide: LOGGER_ADAPTER,
					useFactory: async (resolved: LoggerModuleOptions) => {
						const adapter = await LoggerModule._createAdapter(resolved)

						// The loggers a class names for itself reach it too.
						setSharedLoggerAdapter(adapter)

						return adapter
					},
				},
				LoggerService,
			],
		}
	}

	private static async _createAdapter(
		options: LoggerModuleOptions,
	): Promise<LoggerAdapter> {
		// Indexing the record with a union gives a function whose parameter is
		// the intersection of every arm, which is `never`. The cast is confined to
		// this line; what protects the arms is the mapped type on ADAPTERS.
		const factory = ADAPTERS[options.adapter] as
			| ((options: LoggerModuleOptions) => Promise<LoggerAdapter>)
			| undefined

		if (!factory) {
			throw new Error(
				`[LoggerModule] unknown adapter "${options.adapter}" — known adapters: ${Object.keys(ADAPTERS).join(', ')}`,
			)
		}

		return factory(options)
	}

	private static _resolveOptions(
		options:
			| LoggerModuleOptions
			| ((config: ConfigService) => LoggerModuleOptions),
		config?: ConfigService,
	): LoggerModuleOptions {
		if (typeof options !== 'function') {
			return options
		}

		if (!config) {
			throw new Error(
				'[LoggerModule] register((config) => ...) requires ConfigModule (@turystack/nestjs-config) to be registered',
			)
		}

		return options(config)
	}
}
