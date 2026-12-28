import type { Logger } from 'pino'

import type { LoggerAdapter } from '@/logger.adapter.interface.js'
import { withCallerFields } from '@/logger.context.js'

/**
 * Pino's own keys: `level`, `time` and `msg`, and the `pid` and `hostname` of
 * its default `base`. Pino writes them first and then the payload as it is, so
 * a payload field of the same name would put the key twice on the line — and a
 * JSON reader keeps the last one, the payload's.
 */
const ENVELOPE_KEYS: ReadonlySet<string> = new Set([
	'hostname',
	'level',
	'msg',
	'pid',
	'time',
])

const isRecord = (value: unknown): value is Record<string, unknown> => {
	if (typeof value !== 'object' || value === null) {
		return false
	}

	const isArray = Array.isArray(value)

	return !isArray
}

/**
 * Hands the masked, enriched line to Pino. Pino's own keys belong to it: a
 * payload field of the same name moves under `caller_fields`, as the CloudWatch
 * adapter does with its envelope, rather than overwriting the real one.
 */
export class PinoEsAdapter implements LoggerAdapter {
	private readonly _logger: Logger

	constructor(logger: Logger) {
		this._logger = logger
	}

	debug(message: string, metadata?: unknown): void {
		this._logger.debug(this._fields(metadata), message)
	}

	error(message: string, metadata?: unknown): void {
		this._logger.error(this._fields(metadata), message)
	}

	/** Pino has a native `fatal` level (60), above `error`. */
	fatal(message: string, metadata?: unknown): void {
		this._logger.fatal(this._fields(metadata), message)
	}

	info(message: string, metadata?: unknown): void {
		this._logger.info(this._fields(metadata), message)
	}

	warn(message: string, metadata?: unknown): void {
		this._logger.warn(this._fields(metadata), message)
	}

	private _fields(metadata: unknown): Record<string, unknown> {
		const metadataIsRecord = isRecord(metadata)
		const fields = metadataIsRecord
			? metadata
			: metadata === undefined
				? {}
				: {
						value: metadata,
					}
		const rest: Record<string, unknown> = {}
		const clashing: Record<string, unknown> = {}

		for (const [key, value] of Object.entries(fields)) {
			// Defined rather than assigned: an own `__proto__` key would swap the
			// prototype.
			const clashes = ENVELOPE_KEYS.has(key)

			Object.defineProperty(clashes ? clashing : rest, key, {
				configurable: true,
				enumerable: true,
				value,
				writable: true,
			})
		}

		return withCallerFields(rest, clashing)
	}
}
