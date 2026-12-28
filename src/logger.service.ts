import { ConsoleLogger, Inject, Injectable, Optional } from '@nestjs/common'

import type { LoggerAdapter } from '@/logger.adapter.interface.js'
import { LOGGER_ADAPTER, LOGGER_MODULE_OPTIONS } from '@/logger.constants.js'
import { withLogContext } from '@/logger.context.js'
import { snakeCaseLine } from '@/logger.keys.js'
import type { LoggerModuleOptions } from '@/logger.types.js'

import { createRedactor, type Redactor } from '@/redact/index.js'

/**
 * What a log call takes as its message. Nest's own `Logger` hands over an
 * `Error` — an unexpected exception, for one — which is logged as its
 * `message`, with the error itself under `error`. It may also hand over an
 * object, which is logged as the payload (see `split`).
 */
export type LogMessage = string | Error

type Level = 'debug' | 'error' | 'fatal' | 'log' | 'verbose' | 'warn'

const ADAPTER_LEVEL: Record<Level, string> = {
	debug: 'debug',
	error: 'error',
	fatal: 'fatal',
	log: 'info',
	verbose: 'debug',
	warn: 'warn',
}

/** Only the name: a thrown message can carry the very value being masked. */
const nameOf = (value: unknown): string =>
	value instanceof Error ? value.name : typeof value

/**
 * Puts the `Error` given as message under `error`, beside what the caller
 * passed: a record keeps its keys, anything else goes under `value`. A caller's
 * own `error` key wins — it is the more specific of the two.
 */
const withError = (metadata: unknown, error: Error): unknown => {
	if (metadata === undefined) {
		return {
			error,
		}
	}

	const metadataIsArray = Array.isArray(metadata)

	if (
		typeof metadata === 'object' &&
		metadata !== null &&
		!metadataIsArray &&
		!(metadata instanceof Error)
	) {
		return {
			error,
			...metadata,
		}
	}

	return {
		error,
		value: metadata,
	}
}

const isRecord = (value: unknown): value is Record<string, unknown> => {
	if (typeof value !== 'object' || value === null) {
		return false
	}

	const isArray = Array.isArray(value)

	return !isArray && !(value instanceof Error)
}

/**
 * What an object given as the message — `new Logger('X').log({ event })`, as
 * Nest's `Logger` allows — is logged as: its own string `message`, else its
 * class name (`Object` for a literal). Never its contents: the message is not
 * masked, the payload is.
 */
const titleOf = (record: Record<string, unknown>): string =>
	typeof record.message === 'string'
		? record.message
		: (Object.getPrototypeOf(record)?.constructor?.name ?? 'Object')

/**
 * Splits a call into the line's message and payload. An `Error` message goes
 * under `error`; an object message becomes the payload — its string `message`
 * key the line's message — with `metadata` merged over it, the more specific of
 * the two, as with an `Error`.
 */
const split = (
	message: unknown,
	metadata: unknown,
): {
	payload: unknown
	text: string
} => {
	if (message instanceof Error) {
		return {
			payload: withError(metadata, message),
			text: message.message,
		}
	}

	const messageIsRecord = isRecord(message)

	if (!messageIsRecord) {
		return {
			payload: metadata,
			text: String(message),
		}
	}

	const { message: title, ...fields } = message
	const body = typeof title === 'string' ? fields : message
	const metadataIsRecord = isRecord(metadata)

	return {
		payload:
			metadata === undefined
				? body
				: {
						...body,
						...(metadataIsRecord
							? metadata
							: {
									value: metadata,
								}),
					},
		text: titleOf(message),
	}
}

/**
 * The adapter `LoggerModule` built, for the loggers a class creates for
 * itself (`new LoggerService('Context')`): they are not injected, so they
 * reach it here once the module registered one. Without it they print
 * through Nest's console, every level — a worker's debug lines and pretty
 * multi-line objects despite `LOG_LEVEL`.
 */
const SHARED_ADAPTER = Symbol.for('@turystack/nestjs-logger/shared-adapter')

/**
 * On `globalThis`, under a registered symbol: a bundle or a workspace can
 * hold more than one copy of this package, and every copy must see the
 * adapter the one `LoggerModule` built.
 */
const shared = globalThis as typeof globalThis & {
	[SHARED_ADAPTER]?: LoggerAdapter
}

/** Set by `LoggerModule` when it builds its adapter; `undefined` forgets it (tests). */
export function setSharedLoggerAdapter(
	adapter: LoggerAdapter | undefined,
): void {
	shared[SHARED_ADAPTER] = adapter
}

@Injectable()
export class LoggerService extends ConsoleLogger {
	private readonly _injectedAdapter?: LoggerAdapter
	private readonly _named: boolean
	private readonly _redact: Redactor

	constructor(
		@Optional()
		@Inject(LOGGER_ADAPTER)
		adapterOrContext?: LoggerAdapter | string,
		@Optional()
		@Inject(LOGGER_MODULE_OPTIONS)
		options?: LoggerModuleOptions,
	) {
		if (typeof adapterOrContext === 'string') {
			super(adapterOrContext)
			this._named = true
		} else {
			super()
			this._named = false
			this._injectedAdapter = adapterOrContext
		}

		// Built even without options: the default keys are masked in every
		// logger, registered or not.
		this._redact = createRedactor(options?.redact)
	}

	debug(message: LogMessage, metadata?: unknown): void {
		this._emit('debug', message, metadata)
	}

	error(message: LogMessage, metadata?: unknown): void {
		this._emit('error', message, metadata)
	}

	/**
	 * Inherited from `ConsoleLogger`, overridden so it is masked and reaches the
	 * adapter like the other levels. Adapters know no fatal threshold, so it
	 * goes to `fatal` when the adapter has one — keeping `level: 'fatal'` in
	 * the line — and to `error` otherwise.
	 */
	fatal(message: LogMessage, metadata?: unknown): void {
		this._emit('fatal', message, metadata)
	}

	info(message: LogMessage, metadata?: unknown): void {
		this.log(message, metadata)
	}

	log(message: LogMessage, metadata?: unknown): void {
		this._emit('log', message, metadata)
	}

	/**
	 * Inherited from `ConsoleLogger`, overridden so it is masked and reaches the
	 * adapter. No adapter has a verbose level: it goes out as `debug`.
	 */
	verbose(message: LogMessage, metadata?: unknown): void {
		this._emit('verbose', message, metadata)
	}

	warn(message: LogMessage, metadata?: unknown): void {
		this._emit('warn', message, metadata)
	}

	/**
	 * A logger never throws: a payload that cannot be masked — a getter or a
	 * `toJSON` that throws — still yields a line saying what happened, and a
	 * transport that fails falls back to one line on stderr.
	 */
	/**
	 * Where the line goes: the injected adapter, or — for a logger named by
	 * its class — the one `LoggerModule` registered, read at each line so a
	 * field initialised before the module still finds it.
	 */
	private get _adapter(): LoggerAdapter | undefined {
		return (
			this._injectedAdapter ??
			(this._named ? shared[SHARED_ADAPTER] : undefined)
		)
	}

	private _emit(level: Level, message: LogMessage, metadata?: unknown): void {
		try {
			const { payload, text } = split(message, metadata)
			// A named logger on the shared adapter keeps its name on the line,
			// as the console prints it.
			const named =
				this._named &&
				!this._injectedAdapter &&
				shared[SHARED_ADAPTER] &&
				this.context
					? {
							context: this.context,
							...(isRecord(payload)
								? payload
								: payload === undefined
									? {}
									: {
											value: payload,
										}),
						}
					: payload
			const line = this._safeLine(named)

			this._echo(level, text, line)
			this._deliver(level, text, line)
		} catch (error) {
			try {
				process.stderr.write(
					`${JSON.stringify({
						level: ADAPTER_LEVEL[level],
						log_error: `log line lost: ${nameOf(error)}`,
						message: typeof message === 'string' ? message : nameOf(message),
					})}\n`,
				)
			} catch {
				// Nothing left to write with.
			}
		}
	}

	private _deliver(level: Level, message: string, line: unknown): void {
		switch (level) {
			case 'debug':
			case 'verbose':
				this._adapter?.debug(message, line)
				return
			case 'error':
				this._adapter?.error(message, line)
				return
			case 'fatal':
				if (this._adapter?.fatal) {
					this._adapter.fatal(message, line)
				} else {
					this._adapter?.error(message, line)
				}
				return
			case 'log':
				this._adapter?.info(message, line)
				return
			case 'warn':
				this._adapter?.warn(message, line)
		}
	}

	/**
	 * Masks once, here, so the console and every adapter receive the same
	 * line. An `Error` goes under `error`: spread at the top, its `message`
	 * would collide with the log message.
	 *
	 * Then the keys go snake_case (`snakeCaseLine`): after masking, so the
	 * redactor reads the keys exactly as the caller wrote them and the rename
	 * cannot unmask a value.
	 */
	private _line(metadata?: unknown): unknown {
		const line = withLogContext(
			metadata instanceof Error
				? {
						error: metadata,
					}
				: metadata,
		)

		return snakeCaseLine(this._redact(line), line)
	}

	/**
	 * The payload is dropped, never the line: what stays is the context — so
	 * the line is still found by `request_id` — and `log_error` naming the
	 * cause.
	 */
	private _safeLine(metadata?: unknown): unknown {
		try {
			return this._line(metadata)
		} catch (error) {
			const logError = `fields dropped: ${nameOf(error)}`

			try {
				const context = this._line()

				return {
					...(typeof context === 'object' && context !== null ? context : {}),
					log_error: logError,
				}
			} catch {
				return {
					log_error: logError,
				}
			}
		}
	}

	private _echo(level: Level, message: string, line: unknown): void {
		if (this._adapter?.writesStdout) {
			return
		}

		// An `undefined` argument would print as a line of its own.
		if (line === undefined) {
			super[level](message)
		} else {
			super[level](message, line)
		}
	}
}
