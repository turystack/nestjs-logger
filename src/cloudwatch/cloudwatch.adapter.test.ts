import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CloudWatchLoggerOptions } from '@/logger.types.js'

import { CloudWatchAdapter } from '@/cloudwatch/cloudwatch.adapter.js'

const options = (
	overrides: Partial<CloudWatchLoggerOptions> = {},
): CloudWatchLoggerOptions => ({
	adapter: 'cloudwatch',
	cloudwatch: {
		mode: 'stdout',
		service: 'api',
		stage: 'prd',
	},
	...overrides,
})

describe('CloudWatchAdapter', () => {
	let written: string[]

	beforeEach(() => {
		written = []
		vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
			written.push(String(chunk))

			return true
		})
	})

	afterEach(() => {
		vi.restoreAllMocks()
	})

	const lines = () =>
		written
			.join('')
			.split('\n')
			.filter(Boolean)
			.map((line) => JSON.parse(line) as Record<string, unknown>)

	it('writes one JSON line per log, terminated by a newline', () => {
		const adapter = new CloudWatchAdapter(options())

		adapter.info('order paid', {
			amountCents: 4990,
			orderId: 'o1',
		})
		adapter.warn('slow')

		expect(written).toHaveLength(2)
		expect(written.every((chunk) => chunk.endsWith('}\n'))).toBe(true)
		expect(lines()).toHaveLength(2)
	})

	it('puts the envelope and the fields at the top level, in camelCase', () => {
		vi.useFakeTimers({
			now: new Date('2026-10-23T18:40:12.031Z'),
		})
		const adapter = new CloudWatchAdapter(options())

		adapter.info('order paid', {
			actor_id: 'a1',
			amountCents: 4990,
			orderId: 'o1',
			organization_id: 'org1',
			request_id: 'r1',
			trace_id: 't1',
		})
		vi.useRealTimers()

		const [line] = lines()
		expect(line).toEqual({
			actor_id: 'a1',
			amountCents: 4990,
			level: 'info',
			message: 'order paid',
			orderId: 'o1',
			organization_id: 'org1',
			request_id: 'r1',
			service: 'api',
			stage: 'prd',
			timestamp: '2026-10-23T18:40:12.031Z',
			trace_id: 't1',
		})
		expect(Object.keys(line).slice(0, 5)).toEqual([
			'level',
			'message',
			'timestamp',
			'service',
			'stage',
		])
	})

	it.each([
		'debug',
		'info',
		'warn',
		'error',
	] as const)('writes %s with its own level', (level) => {
		const adapter = new CloudWatchAdapter(
			options({
				level: 'debug',
			}),
		)

		adapter[level]('m')

		expect(lines()[0]?.level).toBe(level)
	})

	it('writes fatal as its own level, above every threshold', () => {
		new CloudWatchAdapter(
			options({
				level: 'error',
			}),
		).fatal('out of memory')

		expect(lines()[0]?.level).toBe('fatal')
	})

	it('drops what is below the level, info by default', () => {
		new CloudWatchAdapter(options()).debug('hidden')
		new CloudWatchAdapter(
			options({
				level: 'error',
			}),
		).warn('hidden')

		expect(written).toEqual([])
	})

	it('keeps its own fields and moves the payload’s clashes under caller_fields', () => {
		vi.useFakeTimers({
			now: new Date('2026-10-23T18:40:12.031Z'),
		})
		new CloudWatchAdapter(options()).info('real', {
			level: 'fake',
			message: 'fake',
			orderId: 'o1',
			service: 'fake',
			stage: 'payment-step',
			timestamp: '2020',
		})
		vi.useRealTimers()

		expect(lines()[0]).toEqual({
			caller_fields: {
				level: 'fake',
				message: 'fake',
				service: 'fake',
				stage: 'payment-step',
				timestamp: '2020',
			},
			level: 'info',
			message: 'real',
			orderId: 'o1',
			service: 'api',
			stage: 'prd',
			timestamp: '2026-10-23T18:40:12.031Z',
		})
	})

	it('merges the envelope clashes into the caller_fields already there', () => {
		new CloudWatchAdapter(options()).info('real', {
			caller_fields: {
				request_id: 'forged',
			},
			stage: 'payment-step',
		})

		expect(lines()[0]?.caller_fields).toEqual({
			request_id: 'forged',
			stage: 'payment-step',
		})
	})

	it('moves a payload’s service even when none is configured', () => {
		new CloudWatchAdapter({
			adapter: 'cloudwatch',
			cloudwatch: {
				mode: 'stdout',
			},
		}).info('m', {
			service: 'billing',
		})

		expect(lines()[0]).not.toHaveProperty('service')
		expect(lines()[0]?.caller_fields).toEqual({
			service: 'billing',
		})
	})

	it('leaves service and stage out when they are not configured', () => {
		new CloudWatchAdapter({
			adapter: 'cloudwatch',
			cloudwatch: {
				mode: 'stdout',
			},
		}).info('m')

		expect(lines()[0]).not.toHaveProperty('service')
		expect(lines()[0]).not.toHaveProperty('stage')
	})

	it('wraps a payload that is not an object under value', () => {
		const adapter = new CloudWatchAdapter(options())

		adapter.info('m', 'plain')
		adapter.info(
			'm',
			[
				1,
				2,
			],
		)

		expect(lines().map((line) => line.value)).toEqual([
			'plain',
			[
				1,
				2,
			],
		])
	})

	it('writes a bigint as a string instead of throwing', () => {
		new CloudWatchAdapter(options()).info('m', {
			big: 10n,
		})

		expect(lines()[0]?.big).toBe('10')
	})

	it('still writes the envelope when a field cannot be serialized', () => {
		new CloudWatchAdapter(options()).error('m', {
			broken: {
				toJSON: () => {
					throw new Error('nope')
				},
			},
		})

		expect(lines()[0]).toMatchObject({
			level: 'error',
			log_error: 'unserializable fields dropped',
			message: 'm',
			service: 'api',
		})
	})

	it('declares that it owns stdout', () => {
		expect(new CloudWatchAdapter(options()).writesStdout).toBe(true)
	})
})
