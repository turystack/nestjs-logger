import { ConsoleLogger } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { registerLogContext } from '@/logger.context.js'
import { LoggerModule } from '@/logger.module.js'
import { LoggerService, setSharedLoggerAdapter } from '@/logger.service.js'
import type { LoggerModuleOptions } from '@/logger.types.js'

import { REDACTED } from '@/redact/index.js'

const pinoLogger = vi.hoisted(() => ({
	debug: vi.fn(),
	error: vi.fn(),
	fatal: vi.fn(),
	info: vi.fn(),
	warn: vi.fn(),
}))

vi.mock('pino', () => ({
	default: vi.fn(() => pinoLogger),
}))

const createLogger = async (options: LoggerModuleOptions) => {
	const moduleRef = await Test.createTestingModule({
		imports: [
			LoggerModule.register(options),
		],
	}).compile()

	return moduleRef.get(LoggerService)
}

const payload = () => ({
	headers: {
		Authorization: 'Bearer abc',
	},
	orderId: 'o1',
	payment: {
		webhookKey: 'whk_live_8f3a2c',
	},
	user: {
		password: 'hunter2',
	},
})

const masked = {
	headers: {
		Authorization: REDACTED,
	},
	order_id: 'o1',
	payment: {
		webhookKey: REDACTED,
	},
	user: {
		password: REDACTED,
	},
}

describe('LoggerService redact, end to end', () => {
	let written: string[]

	beforeEach(() => {
		vi.clearAllMocks()
		written = []
		vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
			written.push(String(chunk))

			return true
		})
	})

	afterEach(() => {
		vi.restoreAllMocks()
		registerLogContext(undefined)
	})

	const lines = () =>
		written
			.join('')
			.split('\n')
			.filter(Boolean)
			.map((line) => JSON.parse(line) as Record<string, unknown>)

	describe('elasticsearch', () => {
		it('hands pino the masked line, and echoes the same to the console', async () => {
			const echo = vi
				.spyOn(ConsoleLogger.prototype, 'log')
				.mockImplementation(() => undefined)
			const logger = await createLogger({
				adapter: 'elasticsearch',
				elasticsearch: {
					node: 'http://localhost:9200',
				},
				redact: [
					'*.webhookKey',
				],
			})
			const input = payload()

			logger.info('order paid', input)

			expect(pinoLogger.info).toHaveBeenCalledWith(masked, 'order paid')
			expect(echo).toHaveBeenCalledWith('order paid', masked)
			expect(input).toEqual(payload())
		})

		it('hands pino verbose as debug and fatal as fatal, masked', async () => {
			vi.spyOn(ConsoleLogger.prototype, 'verbose').mockImplementation(
				() => undefined,
			)
			vi.spyOn(ConsoleLogger.prototype, 'fatal').mockImplementation(
				() => undefined,
			)
			const logger = await createLogger({
				adapter: 'elasticsearch',
				elasticsearch: {
					node: 'http://localhost:9200',
				},
				redact: [
					'*.webhookKey',
				],
			})

			logger.verbose('cache', payload())
			logger.fatal('crash', payload())

			expect(pinoLogger.debug).toHaveBeenCalledWith(masked, 'cache')
			expect(pinoLogger.fatal).toHaveBeenCalledWith(masked, 'crash')
		})
	})

	describe('cloudwatch', () => {
		const cloudwatch: LoggerModuleOptions = {
			adapter: 'cloudwatch',
			cloudwatch: {
				mode: 'stdout',
				service: 'api',
				stage: 'prd',
			},
			level: 'debug',
			redact: [
				'*.webhookKey',
			],
		}

		it('writes the masked line to stdout', async () => {
			const logger = await createLogger(cloudwatch)
			const input = payload()

			logger.info('order paid', input)

			expect(lines()).toEqual([
				expect.objectContaining(masked),
			])
			expect(written.join('')).not.toContain('hunter2')
			expect(written.join('')).not.toContain('DE89370400440532013000')
			expect(input).toEqual(payload())
		})

		it('writes one line per log and skips the console echo', async () => {
			const echo = vi.spyOn(ConsoleLogger.prototype, 'log')
			const logger = await createLogger(cloudwatch)

			logger.debug('a')
			logger.log('b')
			logger.warn('c')
			logger.error('d')

			expect(echo).not.toHaveBeenCalled()
			expect(lines().map((line) => line.message)).toEqual([
				'a',
				'b',
				'c',
				'd',
			])
		})

		it('writes verbose as debug and fatal as fatal, masked, with no plain-text echo', async () => {
			const echoes = [
				vi.spyOn(ConsoleLogger.prototype, 'verbose'),
				vi.spyOn(ConsoleLogger.prototype, 'fatal'),
			]
			const logger = await createLogger(cloudwatch)

			logger.verbose('cache miss', payload())
			logger.fatal('out of memory', payload())

			for (const echo of echoes) {
				expect(echo).not.toHaveBeenCalled()
			}
			expect(lines()).toEqual([
				expect.objectContaining({
					...masked,
					level: 'debug',
					message: 'cache miss',
				}),
				expect.objectContaining({
					...masked,
					level: 'fatal',
					message: 'out of memory',
				}),
			])
			expect(written.join('')).not.toContain('hunter2')
		})

		it('injects the context fields into every line', async () => {
			registerLogContext(() => ({
				actor_id: 'actor-1',
				organization_id: 'org-1',
				request_id: 'req-1',
				trace_id: 'trace-1',
			}))
			const logger = await createLogger(cloudwatch)

			logger.info('order paid', {
				amountCents: 4990,
			})
			logger.warn('no fields')

			for (const line of lines()) {
				expect(line).toMatchObject({
					actor_id: 'actor-1',
					organization_id: 'org-1',
					request_id: 'req-1',
					service: 'api',
					stage: 'prd',
					trace_id: 'trace-1',
				})
			}
			expect(lines()[0]?.amount_cents).toBe(4990)
			expect(lines()[0]).not.toHaveProperty('amountCents')
		})

		it('writes every key snake_case and still masks what the caller spelled camelCase', async () => {
			registerLogContext(() => ({
				request_id: 'req-1',
			}))
			const logger = await createLogger(cloudwatch)
			const failure = Object.assign(new Error('busy'), {
				lockKey: 'k1',
				statusCode: 409,
			})

			logger.warn('lock busy', {
				apiKey: 'S3CR3T',
				durationMs: 12,
				error: failure,
				userEmail: 'ana@example.com',
			})

			const [line] = lines()

			expect(line).toMatchObject({
				api_key: REDACTED,
				duration_ms: 12,
				error: {
					lock_key: 'k1',
					message: 'busy',
					status_code: 409,
				},
				request_id: 'req-1',
				user_email: 'ana@example.com',
			})
			expect(
				Object.keys(line ?? {}).filter((key) => /[A-Z]/.test(key)),
			).toEqual([])
			expect(written.join('')).not.toMatch(
				/"(apiKey|durationMs|userEmail|lockKey|statusCode|requestId)"/,
			)
			expect(written.join('')).not.toContain('S3CR3T')
			expect(written.join('')).toContain('"user_email":"ana@example.com"')
		})

		it('masks a secret the context itself carries', async () => {
			registerLogContext(() => ({
				request_id: 'req-1',
				token: 'leaked',
			}))
			const logger = await createLogger(cloudwatch)

			logger.info('m')

			expect(lines()[0]).toMatchObject({
				request_id: 'req-1',
				token: REDACTED,
			})
		})

		it('logs an Error under error, keeping its message and stack', async () => {
			const logger = await createLogger(cloudwatch)
			const failure = new Error('card declined')

			logger.error('charge failed', failure)

			expect(lines()[0]).toMatchObject({
				error: {
					message: 'card declined',
					name: 'Error',
					stack: failure.stack,
				},
				message: 'charge failed',
			})
		})
		it.each([
			'debug',
			'verbose',
			'log',
			'info',
			'warn',
			'error',
			'fatal',
		] as const)(
			'logs an Error given as the %s message as its text, the error under error',
			async (level) => {
				const logger = await createLogger(cloudwatch)
				const failure = Object.assign(new TypeError('socket hang up'), {
					config: {
						headers: {
							Authorization: 'Bearer S3CR3T',
						},
					},
				})

				logger[level](failure)

				expect(lines()).toEqual([
					expect.objectContaining({
						error: expect.objectContaining({
							config: {
								headers: {
									Authorization: REDACTED,
								},
							},
							message: 'socket hang up',
							name: 'TypeError',
							stack: failure.stack,
						}),
						message: 'socket hang up',
					}),
				])
				expect(written.join('')).not.toContain('S3CR3T')
			},
		)

		it("keeps the caller's metadata beside an Error given as message", async () => {
			const logger = await createLogger(cloudwatch)

			logger.error(new Error('boom'), {
				orderId: 'o1',
			})
			logger.error(new Error('boom'), 'Error: stack\n at x')

			expect(lines()).toEqual([
				expect.objectContaining({
					error: expect.objectContaining({
						message: 'boom',
					}),
					message: 'boom',
					order_id: 'o1',
				}),
				expect.objectContaining({
					message: 'boom',
					value: 'Error: stack\n at x',
				}),
			])
		})

		it('keeps the context fields when the payload carries the same keys', async () => {
			registerLogContext(() => ({
				organization_id: 'org-real',
				request_id: 'req-real',
			}))
			const logger = await createLogger(cloudwatch)

			logger.info('m', {
				organizationId: 'org-forged',
				requestId: 'req-forged',
			})

			expect(lines()[0]).toMatchObject({
				caller_fields: {
					organization_id: 'org-forged',
					request_id: 'req-forged',
				},
				organization_id: 'org-real',
				request_id: 'req-real',
			})
		})

		it('merges a camelCase callerFields of the payload into caller_fields, losing neither', async () => {
			registerLogContext(() => ({
				request_id: 'req-real',
			}))
			const logger = await createLogger(cloudwatch)

			logger.info('m', {
				callerFields: {
					earlierKey: 1,
				},
				requestId: 'req-forged',
			})

			expect(lines()[0]).toMatchObject({
				caller_fields: {
					earlier_key: 1,
					request_id: 'req-forged',
				},
				request_id: 'req-real',
			})
			expect(lines()[0]).not.toHaveProperty('callerFields')
		})

		it('never throws on a throwing getter: the line keeps its context and says why', async () => {
			registerLogContext(() => ({
				request_id: 'req-1',
			}))
			const logger = await createLogger(cloudwatch)
			const hostile = {
				get boom(): string {
					throw new Error('token=S3CR3T')
				},
			}

			expect(() => logger.info('hostile', hostile)).not.toThrow()
			expect(lines()).toEqual([
				expect.objectContaining({
					log_error: 'fields dropped: Error',
					message: 'hostile',
					request_id: 'req-1',
				}),
			])
			expect(written.join('')).not.toContain('S3CR3T')
		})

		it('never throws on a throwing toJSON', async () => {
			const logger = await createLogger(cloudwatch)

			expect(() =>
				logger.warn('hostile', {
					x: {
						toJSON() {
							throw new RangeError('nope')
						},
					},
				}),
			).not.toThrow()
			expect(lines()[0]).toMatchObject({
				log_error: 'fields dropped: RangeError',
			})
		})

		it('never throws on a very deep payload', async () => {
			const logger = await createLogger(cloudwatch)
			const root: Record<string, unknown> = {}
			let cursor = root

			for (let level = 0; level < 20_000; level++) {
				const next: Record<string, unknown> = {}
				cursor.n = next
				cursor = next
			}

			expect(() => logger.info('deep', root)).not.toThrow()
			expect(written.join('')).toContain('[Depth]')
		})
	})

	describe('a transport that throws', () => {
		it('never reaches the caller, and leaves one line on stderr', () => {
			const stderr: string[] = []
			vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
				stderr.push(String(chunk))

				return true
			})
			const logger = new LoggerService({
				debug: vi.fn(),
				error: vi.fn(),
				info: () => {
					throw new Error('socket closed')
				},
				warn: vi.fn(),
				writesStdout: true,
			})

			expect(() => logger.info('m')).not.toThrow()
			expect(JSON.parse(stderr.join(''))).toEqual({
				level: 'info',
				log_error: 'log line lost: Error',
				message: 'm',
			})
		})
	})

	describe('console echo', () => {
		it('masks Map and Set contents before printing them', () => {
			const echo = vi
				.spyOn(ConsoleLogger.prototype, 'log')
				.mockImplementation(() => undefined)

			new LoggerService().log('map', {
				m: new Map([
					[
						'token',
						'S3CR3T',
					],
				]),
				s: new Set([
					{
						password: 'S3CR3T',
					},
				]),
			})

			const printed = echo.mock.calls[0]?.[1] as {
				m: Map<string, unknown>
				s: Set<unknown>
			}

			expect(printed.m.get('token')).toBe(REDACTED)
			expect([
				...printed.s,
			]).toEqual([
				{
					password: REDACTED,
				},
			])
		})
	})

	describe('without the module', () => {
		it('masks the defaults on a logger built by hand', () => {
			// The modules built above registered their adapter for named loggers.
			setSharedLoggerAdapter(undefined)
			const echo = vi
				.spyOn(ConsoleLogger.prototype, 'warn')
				.mockImplementation(() => undefined)

			new LoggerService('Consumer').warn('m', {
				password: 'p',
			})

			expect(echo).toHaveBeenCalledWith('m', {
				password: REDACTED,
			})
		})
	})
})
