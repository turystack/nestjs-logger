import { describe, expect, it } from 'vitest'

import { CALLER_FIELDS_KEY } from '@/logger.context.js'
import { snakeCaseLine, toSnakeCase } from '@/logger.keys.js'

import { createRedactor, REDACTED } from '@/redact/index.js'

describe('toSnakeCase', () => {
	it.each([
		[
			'durationMs',
			'duration_ms',
		],
		[
			'retryAfterMs',
			'retry_after_ms',
		],
		[
			'requestID',
			'request_id',
		],
		[
			'HTTPStatus',
			'http_status',
		],
		[
			'sha256Hash',
			'sha256_hash',
		],
		[
			'already_snake',
			'already_snake',
		],
		[
			'x-request-id',
			'x-request-id',
		],
	])('%s → %s', (key, expected) => {
		expect(toSnakeCase(key)).toBe(expected)
	})
})

describe('snakeCaseLine', () => {
	it('renames the top level, keeping the values', () => {
		expect(
			snakeCaseLine(
				{
					durationMs: 3,
					request_id: 'r1',
				},
				{},
			),
		).toEqual({
			duration_ms: 3,
			request_id: 'r1',
		})
	})

	it('lets the key already spelled snake_case win a clash', () => {
		expect(
			snakeCaseLine(
				{
					order_id: 'snake',
					orderId: 'camel',
				},
				{},
			),
		).toEqual({
			order_id: 'snake',
		})
	})

	it('renames the keys under caller_fields', () => {
		expect(
			snakeCaseLine(
				{
					[CALLER_FIELDS_KEY]: {
						requestId: 'forged',
					},
				},
				{},
			),
		).toEqual({
			[CALLER_FIELDS_KEY]: {
				request_id: 'forged',
			},
		})
	})

	it('renames an Error’s own fields and its cause chain, not deeper data', () => {
		const cause = Object.assign(new Error('socket'), {
			errorCode: 'ECONNRESET',
		})
		const error = Object.assign(
			new Error('busy', {
				cause,
			}),
			{
				lockKey: 'k1',
				requestConfig: {
					baseURL: 'https://x',
				},
				statusCode: 409,
			},
		)
		const line = {
			error,
		}

		expect(snakeCaseLine(createRedactor()(line), line)).toEqual({
			error: {
				cause: expect.objectContaining({
					error_code: 'ECONNRESET',
					message: 'socket',
				}),
				lock_key: 'k1',
				message: 'busy',
				name: 'Error',
				request_config: {
					baseURL: 'https://x',
				},
				stack: error.stack,
				status_code: 409,
			},
		})
	})

	it('leaves the nested data of a plain value as it is', () => {
		expect(
			snakeCaseLine(
				{
					event: {
						'detail-type': 'OrderPaid',
						Records: [],
					},
				},
				{},
			),
		).toEqual({
			event: {
				'detail-type': 'OrderPaid',
				Records: [],
			},
		})
	})

	it('passes a non-record through', () => {
		expect(snakeCaseLine('text', 'text')).toBe('text')
		expect(snakeCaseLine(undefined, undefined)).toBeUndefined()
	})

	it('cannot unmask: a value masked under its camelCase key stays masked', () => {
		const line = {
			accessToken: 't',
			apiKey: 'k',
			cardNumber: '4111',
			userEmail: 'ana@example.com',
		}

		expect(snakeCaseLine(createRedactor()(line), line)).toEqual({
			access_token: REDACTED,
			api_key: REDACTED,
			card_number: REDACTED,
			user_email: 'ana@example.com',
		})
	})

	it('copies an own __proto__ key without swapping the prototype', () => {
		const line = JSON.parse('{"__proto__":{"polluted":true},"orderId":"o1"}')
		const renamed = snakeCaseLine(line, line) as Record<string, unknown>

		expect(Object.getPrototypeOf(renamed)).toBe(Object.prototype)
		expect(Object.hasOwn(renamed, '__proto__')).toBe(true)
		expect(renamed.order_id).toBe('o1')
	})
})
