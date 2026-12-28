import pino from 'pino'

import type { LoggerAdapter } from '@/logger.adapter.interface.js'
import type { ElasticsearchLoggerOptions } from '@/logger.types.js'

import { PinoEsAdapter } from '@/pino-es/pino-es.adapter.js'

const resolveAuth = (
	elasticsearch: ElasticsearchLoggerOptions['elasticsearch'],
) => {
	if (elasticsearch.apiKey) {
		return {
			apiKey: elasticsearch.apiKey,
		}
	}

	if (elasticsearch.username && elasticsearch.password) {
		return {
			password: elasticsearch.password,
			username: elasticsearch.username,
		}
	}

	return undefined
}

export class PinoElasticsearchModule {
	static createAdapter(options: ElasticsearchLoggerOptions): LoggerAdapter {
		const logger = pino({
			level: options.level ?? 'info',
			transport: {
				targets: [
					{
						level: options.level ?? 'info',
						options: {
							auth: resolveAuth(options.elasticsearch),
							cloud: options.elasticsearch.cloudId
								? {
										id: options.elasticsearch.cloudId,
									}
								: undefined,
							node: options.elasticsearch.node,
						},
						target: 'pino-elasticsearch',
					},
				],
			},
		})

		return new PinoEsAdapter(logger)
	}
}
