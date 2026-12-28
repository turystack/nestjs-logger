import { hostname } from 'node:os'

import pino, { type Logger } from 'pino'
import { describe, expect, it, vi } from 'vitest'

import { PinoEsAdapter } from '@/pino-es/pino-es.adapter.js'

const createMockLogger = () => ({
	debug: vi.fn(),
	error: vi.fn(),
	fatal: vi.fn(),
	info: vi.fn(),
	warn: vi.fn(),
})

describe('PinoEsAdapter', () => {
	const mockLogger = createMockLogger()
	const adapter = new PinoEsAdapter(mockLogger as unknown as Logger)

	it('should call debug with metadata and message', () => {
		adapter.debug('test message', {
			key: 'value',
		})

		expect(mockLogger.debug).toHaveBeenCalledWith(
			{
				key: 'value',
			},
			'test message',
		)
	})

	it('should call debug with empty object when no metadata', () => {
		adapter.debug('test message')

		expect(mockLogger.debug).toHaveBeenCalledWith({}, 'test message')
	})

	it('should call info with metadata and message', () => {
		adapter.info('info message', {
			data: 123,
		})

		expect(mockLogger.info).toHaveBeenCalledWith(
			{
				data: 123,
			},
			'info message',
		)
	})

	it('should call warn with metadata and message', () => {
		adapter.warn('warn message', {
			remaining: 5,
		})

		expect(mockLogger.warn).toHaveBeenCalledWith(
			{
				remaining: 5,
			},
			'warn message',
		)
	})

	it('should call error with metadata and message', () => {
		adapter.error('error message', {
			code: 'ERR',
		})

		expect(mockLogger.error).toHaveBeenCalledWith(
			{
				code: 'ERR',
			},
			'error message',
		)
	})

	it('should call fatal with metadata and message', () => {
		adapter.fatal('fatal message', {
			code: 'OOM',
		})

		expect(mockLogger.fatal).toHaveBeenCalledWith(
			{
				code: 'OOM',
			},
			'fatal message',
		)
	})

	it('should default metadata to an empty object when omitted', () => {
		adapter.debug('debug message')
		adapter.info('info message')
		adapter.warn('warn message')
		adapter.error('error message')

		expect(mockLogger.debug).toHaveBeenCalledWith({}, 'debug message')
		expect(mockLogger.info).toHaveBeenCalledWith({}, 'info message')
		expect(mockLogger.warn).toHaveBeenCalledWith({}, 'warn message')
		expect(mockLogger.error).toHaveBeenCalledWith({}, 'error message')
	})

	it('moves the payload’s level, msg and time under caller_fields', () => {
		adapter.info('real', {
			level: 'fake',
			msg: 'fake',
			orderId: 'o1',
			time: 1,
		})

		expect(mockLogger.info).toHaveBeenLastCalledWith(
			{
				caller_fields: {
					level: 'fake',
					msg: 'fake',
					time: 1,
				},
				orderId: 'o1',
			},
			'real',
		)
	})

	it('merges the clashes into the caller_fields already there', () => {
		adapter.warn('real', {
			caller_fields: {
				request_id: 'forged',
			},
			pid: 7,
		})

		expect(mockLogger.warn).toHaveBeenLastCalledWith(
			{
				caller_fields: {
					pid: 7,
					request_id: 'forged',
				},
			},
			'real',
		)
	})

	it('logs a non-object argument under value', () => {
		adapter.error('real', 'detail')

		expect(mockLogger.error).toHaveBeenLastCalledWith(
			{
				value: 'detail',
			},
			'real',
		)
	})

	it('leaves pino one level, msg, time, pid and hostname on the line', () => {
		const written: string[] = []
		const real = pino(
			{},
			{
				write: (line: string) => {
					written.push(line)
				},
			},
		)

		new PinoEsAdapter(real).error('real', {
			hostname: 'forged-host',
			level: 'fake',
			msg: 'fake',
			pid: 1,
			time: 2,
		})

		const raw = written.join('')
		const line = JSON.parse(raw) as Record<string, unknown>

		for (const key of [
			'level',
			'msg',
			'time',
			'pid',
			'hostname',
		]) {
			// Once at the top, once under caller_fields: never twice at the top.
			expect(raw.split(`"${key}":`)).toHaveLength(3)
		}
		expect(line).toMatchObject({
			caller_fields: {
				hostname: 'forged-host',
				level: 'fake',
				msg: 'fake',
				pid: 1,
				time: 2,
			},
			hostname: hostname(),
			level: 50,
			msg: 'real',
			pid: process.pid,
		})
		expect(line.time).toBeGreaterThan(2)
	})
})
