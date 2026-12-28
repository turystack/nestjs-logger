import { afterEach, describe, expect, it } from 'vitest'

import {
	CALLER_FIELDS_KEY,
	LOG_CONTEXT_KEYS,
	registerLogContext,
	withLogContext,
} from '@/logger.context.js'

afterEach(() => {
	registerLogContext(undefined)
})

describe('withLogContext', () => {
	it('leaves metadata untouched when nothing is registered', () => {
		expect(
			withLogContext({
				order_id: 'o1',
			}),
		).toEqual({
			order_id: 'o1',
		})
	})

	it('attaches the ambient fields', () => {
		registerLogContext(() => ({
			request_id: 'req-1',
		}))

		expect(
			withLogContext({
				order_id: 'o1',
			}),
		).toEqual({
			order_id: 'o1',
			request_id: 'req-1',
		})
	})

	it('produces the ambient fields when the caller passed none', () => {
		registerLogContext(() => ({
			request_id: 'req-1',
		}))

		expect(withLogContext()).toEqual({
			request_id: 'req-1',
		})
	})

	it('keeps the ambient fields when the payload clashes, nesting the caller values', () => {
		registerLogContext(() => ({
			organization_id: 'org-real',
			request_id: 'req-real',
		}))

		expect(
			withLogContext({
				order_id: 'o1',
				organization_id: 'org-forged',
				request_id: 'req-forged',
			}),
		).toEqual({
			[CALLER_FIELDS_KEY]: {
				organization_id: 'org-forged',
				request_id: 'req-forged',
			},
			order_id: 'o1',
			organization_id: 'org-real',
			request_id: 'req-real',
		})
	})

	it('adds no nesting key when nothing clashes', () => {
		registerLogContext(() => ({
			request_id: 'req-1',
		}))

		expect(
			withLogContext({
				order_id: 'o1',
			}),
		).not.toHaveProperty(CALLER_FIELDS_KEY)
	})

	it('nests a payload key named like the nesting key instead of losing it', () => {
		registerLogContext(() => ({
			request_id: 'req-real',
		}))

		expect(
			withLogContext({
				[CALLER_FIELDS_KEY]: 'mine',
				request_id: 'req-forged',
			}),
		).toEqual({
			[CALLER_FIELDS_KEY]: {
				[CALLER_FIELDS_KEY]: 'mine',
				request_id: 'req-forged',
			},
			request_id: 'req-real',
		})
	})

	it('merges what a payload toJSON returns', () => {
		registerLogContext(() => ({
			request_id: 'req-1',
		}))

		class Money {
			toJSON() {
				return {
					amount: '49.90',
				}
			}
		}

		expect(withLogContext(new Money())).toEqual({
			amount: '49.90',
			request_id: 'req-1',
		})
	})

	it('keeps a Map payload whole under value', () => {
		registerLogContext(() => ({
			request_id: 'req-1',
		}))
		const map = new Map([
			[
				'a',
				1,
			],
		])

		expect(withLogContext(map)).toEqual({
			request_id: 'req-1',
			value: map,
		})
	})

	it('keeps a non-object argument instead of dropping it', () => {
		registerLogContext(() => ({
			request_id: 'req-1',
		}))

		expect(withLogContext('plain string')).toEqual({
			request_id: 'req-1',
			value: 'plain string',
		})
	})

	it('keeps an array argument instead of spreading it', () => {
		registerLogContext(() => ({
			request_id: 'req-1',
		}))

		expect(
			withLogContext([
				1,
				2,
			]),
		).toEqual({
			request_id: 'req-1',
			value: [
				1,
				2,
			],
		})
	})

	it('leaves metadata untouched outside an operation', () => {
		registerLogContext(() => undefined)

		expect(
			withLogContext({
				order_id: 'o1',
			}),
		).toEqual({
			order_id: 'o1',
		})
	})

	it('leaves metadata untouched when the context is empty', () => {
		registerLogContext(() => ({}))

		expect(
			withLogContext({
				order_id: 'o1',
			}),
		).toEqual({
			order_id: 'o1',
		})
	})
})

describe('withLogContext: the contract keys belong to the context', () => {
	it.each([
		'RequestId',
		'request_id',
		'requestId',
		'requestID',
		'request-id',
		'organization_id',
		'organizationId',
		'ActorId',
		'actorId',
		'TRACE_ID',
		'traceId',
	])(
		'moves %s under caller_fields, the top level keeping the real value',
		(key) => {
			registerLogContext(() => ({
				request_id: 'REAL',
			}))

			expect(
				withLogContext({
					[key]: 'FORGED',
					order_id: 'o1',
				}),
			).toEqual({
				[CALLER_FIELDS_KEY]: {
					[key]: 'FORGED',
				},
				order_id: 'o1',
				request_id: 'REAL',
			})
		},
	)

	it.each(LOG_CONTEXT_KEYS)(
		'moves %s even when the context lacks it',
		(key) => {
			registerLogContext(() => ({
				request_id: 'REAL',
			}))
			const line = withLogContext({
				[key]: 'FORGED',
			}) as Record<string, unknown>

			expect(line[CALLER_FIELDS_KEY]).toEqual({
				[key]: 'FORGED',
			})
			expect(line[key]).toBe(key === 'request_id' ? 'REAL' : undefined)
		},
	)

	it.each([
		[
			'nothing registered',
			undefined,
		],
		[
			'a reader outside any operation',
			() => undefined,
		],
	] as const)('moves them with %s', (_, reader) => {
		registerLogContext(reader)

		expect(
			withLogContext({
				order_id: 'o1',
				organization_id: 'FORGED_ORG',
				request_id: 'FORGED',
			}),
		).toEqual({
			[CALLER_FIELDS_KEY]: {
				organization_id: 'FORGED_ORG',
				request_id: 'FORGED',
			},
			order_id: 'o1',
		})
	})

	it('merges the clashes into a caller_fields the payload already carries', () => {
		registerLogContext(() => ({
			request_id: 'REAL',
		}))

		expect(
			withLogContext({
				[CALLER_FIELDS_KEY]: {
					earlier: 1,
				},
				request_id: 'FORGED',
			}),
		).toEqual({
			[CALLER_FIELDS_KEY]: {
				earlier: 1,
				request_id: 'FORGED',
			},
			request_id: 'REAL',
		})
	})

	it('takes a callerFields of the payload, in any spelling, as the nesting key', () => {
		registerLogContext(() => ({
			request_id: 'REAL',
		}))

		expect(
			withLogContext({
				callerFields: {
					earlier: 1,
				},
				request_id: 'FORGED',
			}),
		).toEqual({
			[CALLER_FIELDS_KEY]: {
				earlier: 1,
				request_id: 'FORGED',
			},
			request_id: 'REAL',
		})
	})

	it('nests a caller_fields that is not a record under itself', () => {
		expect(
			withLogContext({
				[CALLER_FIELDS_KEY]: 'x',
				request_id: 'FORGED',
			}),
		).toEqual({
			[CALLER_FIELDS_KEY]: {
				[CALLER_FIELDS_KEY]: 'x',
				request_id: 'FORGED',
			},
		})
	})
})
