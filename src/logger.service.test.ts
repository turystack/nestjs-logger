import { ConsoleLogger } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LoggerAdapter } from '@/logger.adapter.interface.js'
import { LOGGER_ADAPTER } from '@/logger.constants.js'
import { LoggerService, setSharedLoggerAdapter } from '@/logger.service.js'

import { REDACTED } from '@/redact/index.js'

const createMockAdapter = (): LoggerAdapter => ({
	debug: vi.fn(),
	error: vi.fn(),
	info: vi.fn(),
	warn: vi.fn(),
})

describe('LoggerService', () => {
	describe('with injected adapter', () => {
		let logger: LoggerService
		let adapter: LoggerAdapter

		beforeEach(async () => {
			const mockAdapter = createMockAdapter()

			const module = await Test.createTestingModule({
				providers: [
					LoggerService,
					{
						provide: LOGGER_ADAPTER,
						useValue: mockAdapter,
					},
				],
			}).compile()

			logger = module.get(LoggerService)
			adapter = module.get(LOGGER_ADAPTER)
		})

		it('should delegate info to adapter', () => {
			logger.info('hello', {
				key: 'value',
			})

			expect(adapter.info).toHaveBeenCalledWith('hello', {
				key: 'value',
			})
		})

		it('should delegate log to adapter as info', () => {
			logger.log('hello', {
				key: 'value',
			})

			expect(adapter.info).toHaveBeenCalledWith('hello', {
				key: 'value',
			})
		})

		it('should delegate debug to adapter', () => {
			logger.debug('debug msg', {
				foo: 'bar',
			})

			expect(adapter.debug).toHaveBeenCalledWith('debug msg', {
				foo: 'bar',
			})
		})

		it('should delegate warn to adapter', () => {
			logger.warn('watch out', {
				remaining: 5,
			})

			expect(adapter.warn).toHaveBeenCalledWith('watch out', {
				remaining: 5,
			})
		})

		it('should delegate error to adapter', () => {
			logger.error('broken', {
				code: 'ERR',
			})

			expect(adapter.error).toHaveBeenCalledWith('broken', {
				code: 'ERR',
			})
		})

		it('should pass undefined metadata to adapter', () => {
			logger.info('no metadata')

			expect(adapter.info).toHaveBeenCalledWith('no metadata', undefined)
		})

		it('should send verbose to the adapter as debug, masked', () => {
			logger.verbose('cache miss', {
				key: 'k1',
				password: 'p',
			})

			expect(adapter.debug).toHaveBeenCalledWith('cache miss', {
				key: 'k1',
				password: REDACTED,
			})
		})

		it('should fall back to error for fatal when the adapter has no fatal', () => {
			logger.fatal('shutting down', {
				token: 't',
			})

			expect(adapter.error).toHaveBeenCalledWith('shutting down', {
				token: REDACTED,
			})
		})
	})

	describe('with an adapter that implements fatal', () => {
		it('should send fatal to it, masked, and not to error', () => {
			const adapter = {
				...createMockAdapter(),
				fatal: vi.fn(),
			}
			const logger = new LoggerService(adapter)
			const echo = vi
				.spyOn(ConsoleLogger.prototype, 'fatal')
				.mockImplementation(() => undefined)

			logger.fatal('out of memory', {
				secret: 's',
			})

			expect(adapter.fatal).toHaveBeenCalledWith('out of memory', {
				secret: REDACTED,
			})
			expect(adapter.error).not.toHaveBeenCalled()
			expect(echo).toHaveBeenCalledWith('out of memory', {
				secret: REDACTED,
			})
			echo.mockRestore()
		})
	})

	describe('extends ConsoleLogger', () => {
		it('should be an instance of ConsoleLogger', async () => {
			const { ConsoleLogger } = await import('@nestjs/common')
			const logger = new LoggerService()

			expect(logger).toBeInstanceOf(ConsoleLogger)
		})

		it('should accept context string for ConsoleLogger', () => {
			const logger = new LoggerService('MyContext')

			expect(logger).toBeDefined()
		})
	})

	describe('without adapter (fallback)', () => {
		it('should work without adapter', () => {
			const logger = new LoggerService()

			expect(() => logger.info('test')).not.toThrow()
		})

		it('should work with string context', () => {
			const logger = new LoggerService('Consumer')

			expect(() => logger.info('test')).not.toThrow()
		})

		it('should echo verbose through the console, masked', () => {
			const echo = vi
				.spyOn(ConsoleLogger.prototype, 'verbose')
				.mockImplementation(() => undefined)

			new LoggerService().verbose('m', {
				authorization: 'Bearer x',
			})

			expect(echo).toHaveBeenCalledWith('m', {
				authorization: REDACTED,
			})
			echo.mockRestore()
		})

		it('should not echo an omitted argument as a line of its own', async () => {
			const { ConsoleLogger } = await import('@nestjs/common')
			const echo = vi
				.spyOn(ConsoleLogger.prototype, 'log')
				.mockImplementation(() => undefined)

			new LoggerService().info('no metadata')

			expect(echo).toHaveBeenCalledWith('no metadata')
			echo.mockRestore()
		})
	})
})

describe('LoggerService: an object given as the message', () => {
	const make = () => {
		const adapter = createMockAdapter()

		return {
			adapter,
			logger: new LoggerService(adapter),
		}
	}

	it('logs it as the payload, masked, under its class name', () => {
		const { adapter, logger } = make()

		logger.log({
			event: 'order_paid',
			token: 'S3CR3T',
		} as never)

		expect(adapter.info).toHaveBeenCalledWith('Object', {
			event: 'order_paid',
			token: REDACTED,
		})
	})

	it('takes its string message as the line’s message', () => {
		const { adapter, logger } = make()

		logger.warn({
			message: 'slow query',
			ms: 900,
		} as never)

		expect(adapter.warn).toHaveBeenCalledWith('slow query', {
			ms: 900,
		})
	})

	it('names a class instance after its class', () => {
		const { adapter, logger } = make()

		class OrderPaid {
			orderId = 'o1'
		}

		logger.log(new OrderPaid() as never)

		// The class field is written snake_case, like every key of the line.
		expect(adapter.info).toHaveBeenCalledWith('OrderPaid', {
			order_id: 'o1',
		})
	})

	it('merges metadata over it, the more specific of the two', () => {
		const { adapter, logger } = make()

		logger.log(
			{
				a: 1,
				b: 1,
			} as never,
			{
				b: 2,
			},
		)

		expect(adapter.info).toHaveBeenCalledWith('Object', {
			a: 1,
			b: 2,
		})
	})
})

describe('a logger a class names for itself', () => {
	afterEach(() => {
		setSharedLoggerAdapter(undefined)
		vi.restoreAllMocks()
	})

	it('reaches the adapter LoggerModule registered, with its name on the line, and prints nothing of its own when the adapter writes stdout', () => {
		const adapter = {
			...createMockAdapter(),
			writesStdout: true,
		}
		const printed = vi
			.spyOn(ConsoleLogger.prototype, 'log')
			.mockImplementation(() => undefined)
		// Created before the module registers, as a class field is.
		const logger = new LoggerService('AuditTrail')

		setSharedLoggerAdapter(adapter)
		logger.info('Audit event recorded', {
			event: 'iam.user_created',
		})

		expect(adapter.info).toHaveBeenCalledWith(
			'Audit event recorded',
			expect.objectContaining({
				context: 'AuditTrail',
				event: 'iam.user_created',
			}),
		)
		expect(printed).not.toHaveBeenCalled()
	})

	it('leaves the level to the adapter: a debug line goes to its debug, which the threshold drops', () => {
		const adapter = {
			...createMockAdapter(),
			writesStdout: true,
		}
		const printed = vi
			.spyOn(ConsoleLogger.prototype, 'debug')
			.mockImplementation(() => undefined)

		setSharedLoggerAdapter(adapter)
		new LoggerService('AuditTrail').debug('Not an audited fact — skipped')

		expect(adapter.debug).toHaveBeenCalledOnce()
		expect(printed).not.toHaveBeenCalled()
	})

	it('prints through the console while no module registered an adapter', () => {
		const printed = vi
			.spyOn(ConsoleLogger.prototype, 'log')
			.mockImplementation(() => undefined)

		new LoggerService('AuditTrail').info('Audit event recorded')

		expect(printed).toHaveBeenCalledOnce()
	})
})
