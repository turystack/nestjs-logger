import type { LoggerAdapter } from '@/logger.adapter.interface.js'
import { withCallerFields } from '@/logger.context.js'
import type { CloudWatchLoggerOptions, LoggerLevel } from '@/logger.types.js'

/**
 * `fatal` is a line level, not a threshold: it ranks above `error`, so no
 * configured `level` ever drops it.
 */
type LineLevel = LoggerLevel | 'fatal'

const SEVERITY: Record<LineLevel, number> = {
	debug: 10,
	error: 40,
	fatal: 50,
	info: 20,
	warn: 30,
}

/** A `bigint` makes `JSON.stringify` throw; logged as its decimal string. */
const replacer = (_key: string, value: unknown): unknown =>
	typeof value === 'bigint' ? value.toString() : value

const isRecord = (value: unknown): value is Record<string, unknown> => {
	if (typeof value !== 'object' || value === null) {
		return false
	}

	const isArray = Array.isArray(value)

	return !isArray
}

/** The adapter's own keys; a payload's field of the same name is moved. */
const ENVELOPE_KEYS: ReadonlySet<string> = new Set([
	'level',
	'message',
	'service',
	'stage',
	'timestamp',
])

/**
 * Writes one JSON line per log to stdout — Lambda and ECS (awslogs) carry it to
 * the log group, so there is no SDK, no network call and no infra here.
 *
 * The line arrives masked and enriched by `LoggerService`; this adapter only
 * adds the envelope. `level`, `message`, `timestamp`, `service` and `stage`
 * are its own: a field of the same name moves under `caller_fields`, like a
 * payload's clash with the context, rather than being dropped.
 */
export class CloudWatchAdapter implements LoggerAdapter {
	readonly writesStdout = true

	private readonly _envelope: Record<string, string>
	private readonly _threshold: number

	constructor(options: CloudWatchLoggerOptions) {
		const { service, stage } = options.cloudwatch

		this._envelope = {
			...(service && {
				service,
			}),
			...(stage && {
				stage,
			}),
		}
		this._threshold = SEVERITY[options.level ?? 'info']
	}

	debug(message: string, metadata?: unknown): void {
		this._write('debug', message, metadata)
	}

	error(message: string, metadata?: unknown): void {
		this._write('error', message, metadata)
	}

	/** Written as `level: 'fatal'`, so Logs Insights can tell it from an error. */
	fatal(message: string, metadata?: unknown): void {
		this._write('fatal', message, metadata)
	}

	info(message: string, metadata?: unknown): void {
		this._write('info', message, metadata)
	}

	warn(message: string, metadata?: unknown): void {
		this._write('warn', message, metadata)
	}

	private _write(level: LineLevel, message: string, metadata?: unknown): void {
		if (SEVERITY[level] < this._threshold) {
			return
		}

		const own = {
			level,
			message,
			timestamp: new Date().toISOString(),
			...this._envelope,
		}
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

		// The envelope leads the line; `rest` holds none of its keys.
		const line = withCallerFields(
			{
				...own,
				...rest,
			},
			clashing,
		)

		process.stdout.write(`${this._serialize(line)}\n`)
	}

	/** A logger never throws: an unserializable line still says what happened. */
	private _serialize(line: Record<string, unknown>): string {
		try {
			return JSON.stringify(line, replacer)
		} catch {
			return JSON.stringify({
				level: line.level,
				message: line.message,
				timestamp: line.timestamp,
				...this._envelope,
				log_error: 'unserializable fields dropped',
			})
		}
	}
}
