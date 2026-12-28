import type { LoggerAdapter } from '@/logger.adapter.interface.js'
import type { CloudWatchLoggerOptions } from '@/logger.types.js'

import { CloudWatchAdapter } from '@/cloudwatch/cloudwatch.adapter.js'

/**
 * Builds the CloudWatch adapter. Only `stdout` exists: a direct
 * `PutLogEvents` client waits for a target with no log driver. The log group,
 * its retention and any subscription belong to the infra, never to this lib.
 */
export class CloudWatchModule {
	static createAdapter(options: CloudWatchLoggerOptions): LoggerAdapter {
		return new CloudWatchAdapter(options)
	}
}
