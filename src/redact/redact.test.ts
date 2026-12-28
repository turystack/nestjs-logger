import { describe, expect, it } from 'vitest'

import * as redactModule from '@/redact/redact.js'
import {
	CIRCULAR,
	createRedactor,
	DEFAULT_REDACT_FRAGMENTS,
	DEFAULT_REDACT_KEYS,
	DEPTH,
	MAX_DEPTH,
	REDACT_TOKEN_COUNTERS,
	REDACTED,
} from '@/redact/redact.js'

describe('createRedactor', () => {
	describe('defaults', () => {
		it.each(DEFAULT_REDACT_KEYS)('masks %s with no configuration', (key) => {
			expect(
				createRedactor()({
					[key]: 'value',
					userId: 'u1',
				}),
			).toEqual({
				[key]: REDACTED,
				userId: 'u1',
			})
		})

		it('keeps the defaults when keys are added', () => {
			expect(
				createRedactor([
					'licenseKey',
				])({
					licenseKey: '123',
					password: 'p',
				}),
			).toEqual({
				licenseKey: REDACTED,
				password: REDACTED,
			})
		})

		it('replaces the whole value, object or array', () => {
			expect(
				createRedactor()({
					cookie: [
						'a=1',
					],
					secret: {
						nested: 'x',
					},
				}),
			).toEqual({
				cookie: REDACTED,
				secret: REDACTED,
			})
		})

		it('masks the credential keys in any case or separator', () => {
			expect(
				createRedactor()({
					'Api-Key': 'k',
					access_token: 'a',
					client_secret: 'c',
					IdToken: 'i',
					private_key: 'p',
					'refresh-token': 'r',
					session_id: 's',
					userId: 'u1',
				}),
			).toEqual({
				'Api-Key': REDACTED,
				access_token: REDACTED,
				client_secret: REDACTED,
				IdToken: REDACTED,
				private_key: REDACTED,
				'refresh-token': REDACTED,
				session_id: REDACTED,
				userId: 'u1',
			})
		})

		it.each(DEFAULT_REDACT_FRAGMENTS)(
			'masks the fragment %s on its own',
			(fragment) => {
				expect(
					createRedactor()({
						[fragment]: 'value',
					}),
				).toEqual({
					[fragment]: REDACTED,
				})
			},
		)

		it.each([
			'newPassword',
			'password_confirmation',
			'passwordHash',
			'db_passwd',
			'auth_token',
			'x-auth-token',
			'csrfToken',
			'x-api-key',
			'set-cookie',
			'stripeSecretKey',
			'AWS_SECRET_ACCESS_KEY',
			'credentials',
			'rsaPrivateKey',
			'x-session-id',
			'proxy-authorization',
		])('masks the compound key %s', (key) => {
			expect(
				createRedactor()({
					[key]: 'S3CR3T',
				}),
			).toEqual({
				[key]: REDACTED,
			})
		})

		it.each([
			'jwt',
			'JWT',
			'cvv',
			'cvc',
			'pass',
			'pin',
			'Bearer',
		])('masks the short key %s whole', (key) => {
			expect(
				createRedactor()({
					[key]: 'S3CR3T',
				}),
			).toEqual({
				[key]: REDACTED,
			})
		})

		it('masks a whole object under a compound key', () => {
			expect(
				createRedactor()({
					credentials: {
						pass: 'S3CR3T',
						user: 'a',
					},
				}),
			).toEqual({
				credentials: REDACTED,
			})
		})

		it.each([
			[
				'tokenCount',
				3,
			],
			[
				'input_token_count',
				12,
			],
			[
				'tokenType',
				'Bearer',
			],
			[
				'tokenExpiresAt',
				'2026-10-23',
			],
			[
				'apiKeyId',
				'ak_1',
			],
			[
				'secretName',
				'prod/db',
			],
			[
				'secretArn',
				'arn:aws:secretsmanager:…',
			],
			[
				'cookieName',
				'sid',
			],
			[
				'credentialIds',
				[
					'c1',
				],
			],
			[
				'passengerId',
				'p1',
			],
			[
				'passport',
				'X1',
			],
			[
				'pinned',
				true,
			],
			[
				'spinner',
				'dots',
			],
			[
				'author',
				'ana',
			],
			[
				'jwtIssuer',
				'iam',
			],
		])('keeps %s readable', (key, value) => {
			expect(
				createRedactor()({
					[key]: value,
				}),
			).toEqual({
				[key]: value,
			})
		})

		it.each([
			'tokenHashId',
			'secretTokenId',
		])('masks %s: the tail is more than a kept suffix', (key) => {
			expect(
				createRedactor()({
					[key]: 'S3CR3T',
				}),
			).toEqual({
				[key]: REDACTED,
			})
		})
	})

	describe('contact data, in clear', () => {
		it.each([
			'email',
			'Email',
			'EMAIL',
			'e-mail',
			'emails',
			'email_address',
			'emailAddress',
			'email-addresses',
			'userEmail',
			'contact_email',
			'phone',
			'phones',
			'phone_number',
			'phoneNumber',
			'PhoneNumbers',
			'mobilePhone',
		])('logs %s in clear with no configuration', (key) => {
			expect(
				createRedactor()({
					[key]: 'maria@example.com',
				}),
			).toEqual({
				[key]: 'maria@example.com',
			})
		})

		it.each([
			'email_verified_at',
			'emailVerifiedAt',
			'emailVerified',
			'phone_verified_at',
			'phoneCountry',
			'emailTemplate',
			'emailId',
			'voicemail',
			'headphone',
			'smartphones',
		])('keeps %s readable', (key) => {
			expect(
				createRedactor()({
					[key]: '2026-10-24T00:00:00.000Z',
				}),
			).toEqual({
				[key]: '2026-10-24T00:00:00.000Z',
			})
		})

		it('logs the contact inside an error metadata in clear, at any depth', () => {
			expect(
				createRedactor()({
					error: {
						metadata: {
							email: 'maria@example.com',
							email_verified_at: '2026-10-24',
						},
					},
				}),
			).toEqual({
				error: {
					metadata: {
						email: 'maria@example.com',
						email_verified_at: '2026-10-24',
					},
				},
			})
		})

		it('still masks a secret beside the contact', () => {
			expect(
				createRedactor()({
					email: 'maria@example.com',
					password: 'p',
					phone: '+55 11 91234-5678',
				}),
			).toEqual({
				email: 'maria@example.com',
				password: REDACTED,
				phone: '+55 11 91234-5678',
			})
		})

		it('exports no contact key list', () => {
			expect(Object.keys(redactModule)).not.toContain(
				'DEFAULT_REDACT_CONTACT_KEYS',
			)
		})
	})

	describe('added keys', () => {
		it('matches an added key whole, not as a fragment', () => {
			expect(
				createRedactor([
					'licenseKey',
				])({
					licenseKey: '123',
					licenseKeyVerified: true,
				}),
			).toEqual({
				licenseKey: REDACTED,
				licenseKeyVerified: true,
			})
		})

		it('masks an added bare key at any depth', () => {
			expect(
				createRedactor([
					'licenseKey',
				])({
					customer: {
						profile: {
							licenseKey: '123',
						},
					},
				}),
			).toEqual({
				customer: {
					profile: {
						licenseKey: REDACTED,
					},
				},
			})
		})
	})

	describe('paths', () => {
		const redact = createRedactor([
			'*.webhookKey',
		])

		it('matches one key under any parent', () => {
			expect(
				redact({
					payment: {
						brand: 'visa',
						webhookKey: 'whk_…',
					},
				}),
			).toEqual({
				payment: {
					brand: 'visa',
					webhookKey: REDACTED,
				},
			})
		})

		it('is anchored at the root: neither the top level nor two levels down', () => {
			const payload = {
				order: {
					payment: {
						webhookKey: 'deep',
					},
				},
				webhookKey: 'top',
			}

			expect(redact(payload)).toEqual(payload)
		})

		it('matches an explicit path segment by segment', () => {
			expect(
				createRedactor([
					'order.payment.webhookKey',
				])({
					order: {
						payment: {
							webhookKey: '123',
						},
					},
					payment: {
						webhookKey: 'other',
					},
				}),
			).toEqual({
				order: {
					payment: {
						webhookKey: REDACTED,
					},
				},
				payment: {
					webhookKey: 'other',
				},
			})
		})
	})

	describe('case and separators', () => {
		it.each([
			'Password',
			'PASSWORD',
			'Authorization',
		])('masks %s', (key) => {
			expect(
				createRedactor()({
					[key]: 'x',
				}),
			).toEqual({
				[key]: REDACTED,
			})
		})

		it('matches a snake_case rule against camelCase and kebab-case keys', () => {
			expect(
				createRedactor([
					'*.sentry_dsn',
				])({
					a: {
						sentryDsn: '1',
					},
					b: {
						'Sentry-Dsn': '2',
					},
				}),
			).toEqual({
				a: {
					sentryDsn: REDACTED,
				},
				b: {
					'Sentry-Dsn': REDACTED,
				},
			})
		})

		it('normalizes the rule as well as the key', () => {
			expect(
				createRedactor([
					'X-Api-Key',
				])({
					headers: {
						'x-api-key': 'k',
					},
				}),
			).toEqual({
				headers: {
					'x-api-key': REDACTED,
				},
			})
		})
	})

	describe('arrays', () => {
		it('masks inside objects held by an array', () => {
			expect(
				createRedactor()({
					users: [
						{
							id: 'u1',
							password: 'a',
						},
						{
							id: 'u2',
							password: 'b',
						},
					],
				}),
			).toEqual({
				users: [
					{
						id: 'u1',
						password: REDACTED,
					},
					{
						id: 'u2',
						password: REDACTED,
					},
				],
			})
		})

		it('treats array indexes as transparent for paths', () => {
			expect(
				createRedactor([
					'*.webhookKey',
				])({
					cards: [
						{
							webhookKey: 'whk_…',
						},
					],
				}),
			).toEqual({
				cards: [
					{
						webhookKey: REDACTED,
					},
				],
			})
		})

		it('walks an array given at the top', () => {
			expect(
				createRedactor()([
					{
						token: 't',
					},
				]),
			).toEqual([
				{
					token: REDACTED,
				},
			])
		})
	})

	describe('cycles', () => {
		it('replaces a reference back to an ancestor', () => {
			const payload: Record<string, unknown> = {
				password: 'p',
			}
			payload.self = payload

			expect(createRedactor()(payload)).toEqual({
				password: REDACTED,
				self: CIRCULAR,
			})
		})

		it('survives a cycle through an array', () => {
			const list: unknown[] = []
			const payload = {
				list,
			}
			list.push(payload)

			expect(createRedactor()(payload)).toEqual({
				list: [
					CIRCULAR,
				],
			})
		})

		it('copies an object referenced twice side by side', () => {
			const shared = {
				token: 't',
			}

			expect(
				createRedactor()({
					a: shared,
					b: shared,
				}),
			).toEqual({
				a: {
					token: REDACTED,
				},
				b: {
					token: REDACTED,
				},
			})
		})
	})

	describe('no mutation', () => {
		it('returns a copy and leaves the caller object as it was', () => {
			const payload = {
				user: {
					password: 'p',
					tags: [
						{
							token: 't',
						},
					],
				},
			}
			const before = structuredClone(payload)

			const masked = createRedactor()(payload)

			expect(payload).toEqual(before)
			expect(masked).not.toBe(payload)
			expect((masked as typeof payload).user).not.toBe(payload.user)
		})
	})

	describe('values', () => {
		it('passes primitives and undefined through', () => {
			const redact = createRedactor()

			expect(redact(undefined)).toBeUndefined()
			expect(redact('text')).toBe('text')
			expect(redact(42)).toBe(42)
			expect(redact(null)).toBeNull()
		})

		it('keeps a Date as it is', () => {
			const at = new Date('2026-10-23T00:00:00.000Z')

			expect(
				createRedactor()({
					at,
				}),
			).toEqual({
				at,
			})
		})

		it('copies an Error out with name, message, stack and cause', () => {
			const cause = new Error('root')
			const error = Object.assign(
				new Error('boom', {
					cause,
				}),
				{
					token: 't',
				},
			)

			expect(createRedactor()(error)).toEqual({
				cause: {
					message: 'root',
					name: 'Error',
					stack: cause.stack,
				},
				message: 'boom',
				name: 'Error',
				stack: error.stack,
				token: REDACTED,
			})
		})

		it('walks a class instance, so a DTO is masked too — its email in clear', () => {
			class LoginDto {
				email = 'a@b.c'
				password = 'p'
				remember = true
			}

			expect(createRedactor()(new LoginDto())).toEqual({
				email: 'a@b.c',
				password: REDACTED,
				remember: true,
			})
		})

		it('does not let a __proto__ key replace the prototype', () => {
			const masked = createRedactor()(
				JSON.parse('{"__proto__":{"polluted":true}}'),
			) as Record<string, unknown>

			expect(Object.getPrototypeOf(masked)).toBe(Object.prototype)
			expect(Object.hasOwn(masked, '__proto__')).toBe(true)
		})
	})

	describe('maps and sets', () => {
		it('masks a Map entry by its key and walks its values', () => {
			const masked = createRedactor()({
				m: new Map<unknown, unknown>([
					[
						'token',
						'S3CR3T',
					],
					[
						'user',
						{
							password: 'S3CR3T',
						},
					],
					[
						1,
						'one',
					],
				]),
			}) as {
				m: Map<unknown, unknown>
			}

			expect(masked.m).toBeInstanceOf(Map)
			expect([
				...masked.m,
			]).toEqual([
				[
					'token',
					REDACTED,
				],
				[
					'user',
					{
						password: REDACTED,
					},
				],
				[
					1,
					'one',
				],
			])
		})

		it('walks the values of a Set', () => {
			const masked = createRedactor()({
				s: new Set([
					{
						token: 'S3CR3T',
					},
					'plain',
				]),
			}) as {
				s: Set<unknown>
			}

			expect(masked.s).toBeInstanceOf(Set)
			expect([
				...masked.s,
			]).toEqual([
				{
					token: REDACTED,
				},
				'plain',
			])
		})

		it('leaves the caller Map untouched', () => {
			const m = new Map([
				[
					'token',
					'S3CR3T',
				],
			])

			createRedactor()({
				m,
			})

			expect(m.get('token')).toBe('S3CR3T')
		})
	})

	describe('depth', () => {
		const nest = (levels: number) => {
			const root: Record<string, unknown> = {}
			let cursor = root

			for (let level = 0; level < levels; level++) {
				const next: Record<string, unknown> = {}
				cursor.n = next
				cursor = next
			}

			return root
		}

		it('replaces what lies deeper than MAX_DEPTH', () => {
			let cursor = createRedactor()(nest(MAX_DEPTH + 5)) as Record<
				string,
				unknown
			>

			for (let level = 0; level < MAX_DEPTH; level++) {
				cursor = cursor.n as Record<string, unknown>
			}

			expect(cursor.n).toBe(DEPTH)
		})

		it('keeps a payload at the limit whole', () => {
			expect(createRedactor()(nest(MAX_DEPTH))).toEqual(nest(MAX_DEPTH))
		})

		it('does not overflow the stack on a very deep payload', () => {
			expect(() => createRedactor()(nest(20_000))).not.toThrow()
		})
	})

	describe('toJSON', () => {
		it('logs what a prototype toJSON returns, not the internals', () => {
			class Money {
				private readonly _cents = 4990

				toJSON() {
					return {
						amount: (this._cents / 100).toFixed(2),
						currency: 'BRL',
					}
				}
			}

			expect(
				createRedactor()({
					price: new Money(),
				}),
			).toEqual({
				price: {
					amount: '49.90',
					currency: 'BRL',
				},
			})
		})

		it('masks what an own toJSON returns', () => {
			const masked = createRedactor()({
				x: {
					toJSON: () => ({
						token: 'S3CR3T',
					}),
				},
			})

			expect(masked).toEqual({
				x: {
					token: REDACTED,
				},
			})
			expect(JSON.stringify(masked)).not.toContain('S3CR3T')
		})

		it('masks what a prototype toJSON returns', () => {
			class Session {
				toJSON() {
					return {
						sessionId: 'S3CR3T',
						userId: 'u1',
					}
				}
			}

			expect(createRedactor()(new Session())).toEqual({
				sessionId: REDACTED,
				userId: 'u1',
			})
		})

		it('keeps a scalar toJSON result', () => {
			class Decimal {
				toJSON() {
					return '12.50'
				}
			}

			expect(
				createRedactor()({
					total: new Decimal(),
				}),
			).toEqual({
				total: '12.50',
			})
		})
	})

	/**
	 * Every key the review probed (roadmap 08, round 3), with its verdict. A row
	 * that flips is a change to the masking rules, not a test to update.
	 * Round 4 flipped six on purpose: `signature`, `salt`, `cardNumber`, `dsn`,
	 * `databaseUrl` and `connectionString` are credentials, masked by default.
	 * `ssn` and `cpf` stay readable: the defaults mask secrets, not personal data.
	 */
	describe('word boundaries: the probed keys', () => {
		it.each<
			[
				string,
				boolean,
			]
		>([
			[
				'passwordMinLength',
				true,
			],
			[
				'passwordUpdatedAt',
				true,
			],
			[
				'passwordChangedAt',
				true,
			],
			[
				'passwordResetRequired',
				true,
			],
			[
				'hasPassword',
				true,
			],
			[
				'tokenizer',
				true,
			],
			[
				'tokenizerModel',
				true,
			],
			[
				'secretary',
				true,
			],
			[
				'secretaryName',
				true,
			],
			[
				'cookiesAccepted',
				true,
			],
			[
				'authorizationCode',
				true,
			],
			[
				'credentialProvider',
				true,
			],
			[
				'credentialsExpired',
				true,
			],
			[
				'tokensUsed',
				true,
			],
			[
				'tokenUsage',
				true,
			],
			[
				'tokenLimit',
				true,
			],
			[
				'tokenTtl',
				true,
			],
			[
				'tokenExpiry',
				true,
			],
			[
				'tokenScope',
				true,
			],
			[
				'tokenScopes',
				true,
			],
			[
				'tokenIssuer',
				true,
			],
			[
				'tokenVersion',
				true,
			],
			[
				'pinCode',
				true,
			],
			[
				'pin_code',
				true,
			],
			[
				'PIN',
				true,
			],
			[
				'Pin',
				true,
			],
			[
				'pinNumber',
				true,
			],
			[
				'passCode',
				true,
			],
			[
				'passcode',
				true,
			],
			[
				'passphrase',
				true,
			],
			[
				'pwd',
				true,
			],
			[
				'otp',
				true,
			],
			[
				'otpCode',
				true,
			],
			[
				'mfaCode',
				true,
			],
			[
				'webhookSecret',
				true,
			],
			[
				'signingKey',
				true,
			],
			[
				'encryptionKey',
				true,
			],
			[
				'hmacKey',
				true,
			],
			[
				'refreshToken',
				true,
			],
			[
				'idToken',
				true,
			],
			[
				'id_token',
				true,
			],
			[
				'awsSecretAccessKey',
				true,
			],
			[
				'sessionToken',
				true,
			],
			[
				'x-amz-security-token',
				true,
			],
			[
				'proxy-authorization',
				true,
			],
			[
				'apiKey',
				true,
			],
			[
				'api key',
				true,
			],
			[
				'api.key',
				true,
			],
			[
				'apikeyHash',
				true,
			],
			[
				'tokenidtoken',
				true,
			],
			[
				'idtoken',
				true,
			],
			[
				'tokens',
				true,
			],
			[
				'secrets',
				true,
			],
			[
				'passwords',
				true,
			],
			[
				'tokenIdHash',
				true,
			],
			[
				'passwordHash',
				true,
			],
			[
				'password_hash',
				true,
			],
			// Exact keys after `.` and spaces are stripped: no word split finds them.
			[
				'pin.code',
				true,
			],
			[
				'otp code',
				true,
			],
			[
				'codeVerifier',
				true,
			],
			[
				'code_verifier',
				true,
			],
			[
				'clientAssertion',
				true,
			],
			[
				'client_assertion',
				true,
			],
			[
				'refreshTokens',
				true,
			],
			[
				'accessTokens',
				true,
			],
			[
				'sessionId',
				true,
			],
			[
				'apiKeys',
				true,
			],
			[
				'x-api-key',
				true,
			],
			[
				'accesstoken',
				true,
			],
			[
				'newpassword',
				true,
			],
			[
				'sessionidletimeout',
				true,
			],
			[
				'maxtokens',
				true,
			],
			[
				'tokens_used',
				true,
			],
			[
				'passwordPolicy',
				false,
			],
			[
				'passwordExpiresAt',
				false,
			],
			[
				'cookieConsent',
				false,
			],
			[
				'cookiePolicy',
				false,
			],
			[
				'authorizationStatus',
				false,
			],
			[
				'authorizationUrl',
				false,
			],
			[
				'authorizationEndpoint',
				false,
			],
			[
				'credentialType',
				false,
			],
			[
				'sessionIdleTimeout',
				false,
			],
			[
				'maxTokens',
				false,
			],
			[
				'promptTokens',
				false,
			],
			[
				'completionTokens',
				false,
			],
			[
				'inputTokens',
				false,
			],
			[
				'outputTokens',
				false,
			],
			[
				'totalTokens',
				false,
			],
			[
				'tokenEndpoint',
				false,
			],
			[
				'tokenUrl',
				false,
			],
			[
				'bypass',
				false,
			],
			[
				'compass',
				false,
			],
			[
				'passenger',
				false,
			],
			[
				'passengerId',
				false,
			],
			[
				'trespass',
				false,
			],
			[
				'spinner',
				false,
			],
			[
				'pinned',
				false,
			],
			[
				'signature',
				true,
			],
			[
				'salt',
				true,
			],
			[
				'ssn',
				false,
			],
			[
				'cpf',
				false,
			],
			[
				'cardNumber',
				true,
			],
			[
				'accessKeyId',
				false,
			],
			[
				'dsn',
				true,
			],
			[
				'databaseUrl',
				true,
			],
			[
				'connectionString',
				true,
			],
			[
				'secretId',
				false,
			],
			[
				'secretName',
				false,
			],
			[
				'secretArn',
				false,
			],
			[
				'secretType',
				false,
			],
			[
				'tokenId',
				false,
			],
			[
				'tokenName',
				false,
			],
			[
				'tokenType',
				false,
			],
			[
				'tokenCount',
				false,
			],
			[
				'passwordType',
				false,
			],
			[
				'passwordId',
				false,
			],
			[
				'apiKeyId',
				false,
			],
			[
				'apiKeyIds',
				false,
			],
			[
				'apiKeyName',
				false,
			],
			[
				'privateKeyId',
				false,
			],
			[
				'cookieName',
				false,
			],
			[
				'sessionIdId',
				false,
			],
			[
				'credentialId',
				false,
			],
			[
				'credentialIds',
				false,
			],
			[
				'token_id',
				false,
			],
			[
				'tokenExpiresIn',
				false,
			],
			[
				'secretExpiresAt',
				false,
			],
			[
				'clientSecretExpiresAt',
				false,
			],
			[
				'Token-Count',
				false,
			],
			[
				'TOKEN_ID',
				false,
			],
			[
				'secretid',
				false,
			],
			[
				'pin_hash',
				false,
			],
			[
				'max_tokens',
				false,
			],
			[
				'prompt_tokens',
				false,
			],
			[
				'completion_tokens',
				false,
			],
			[
				'cachedTokens',
				false,
			],
			[
				'reasoningTokens',
				false,
			],
			[
				'otpEnabled',
				false,
			],
			[
				'pinned_at',
				false,
			],
			[
				'passwordPolicyId',
				true,
			],
		])('%s → masked: %s', (key, masked) => {
			expect(
				(
					createRedactor()({
						[key]: 'S3CR3T',
					}) as Record<string, unknown>
				)[key],
			).toBe(masked ? REDACTED : 'S3CR3T')
		})

		it.each(REDACT_TOKEN_COUNTERS)(
			'keeps %sTokens: a counter before a final Tokens',
			(counter) => {
				const key = `${counter}Tokens`

				expect(
					createRedactor()({
						[key]: 12,
					}),
				).toEqual({
					[key]: 12,
				})
			},
		)

		it('masks a plural Tokens after anything but a counter', () => {
			expect(
				createRedactor()({
					idTokens: [
						'a',
					],
					tokens: [
						'b',
					],
				}),
			).toEqual({
				idTokens: REDACTED,
				tokens: REDACTED,
			})
		})
	})
	/**
	 * The credential defaults of round 4. `signature` is a fragment like the
	 * others, so a describing tail — `Algorithm`, `Type`, `Id` — keeps the key
	 * readable; `dsn`, `salt` and `pan` match whole.
	 */
	describe('credential defaults (roadmap 08, round 4)', () => {
		it.each<
			[
				string,
				boolean,
			]
		>([
			[
				'signature',
				true,
			],
			[
				'x-hub-signature-256',
				true,
			],
			[
				'Stripe-Signature',
				true,
			],
			[
				'webhook_signature',
				true,
			],
			[
				'signatures',
				true,
			],
			[
				'signatureValid',
				true,
			],
			[
				'signatureAlgorithm',
				false,
			],
			[
				'signature_algorithm',
				false,
			],
			[
				'signatureType',
				false,
			],
			[
				'signatureId',
				false,
			],
			[
				'tokenAlgorithm',
				false,
			],
			[
				'designer',
				false,
			],
			[
				'connectionString',
				true,
			],
			[
				'DATABASE_CONNECTION_STRING',
				true,
			],
			[
				'connectionStringName',
				false,
			],
			[
				'connection',
				false,
			],
			[
				'databaseUrl',
				true,
			],
			[
				'DATABASE_URL',
				true,
			],
			[
				'readReplicaDatabaseUrl',
				true,
			],
			[
				'database',
				false,
			],
			[
				'databaseName',
				false,
			],
			[
				'cardNumber',
				true,
			],
			[
				'card_number',
				true,
			],
			[
				'creditCardNumber',
				true,
			],
			[
				'cardNumberType',
				false,
			],
			[
				'cardBrand',
				false,
			],
			[
				'dsn',
				true,
			],
			[
				'DSN',
				true,
			],
			[
				'sentryDsn',
				false,
			],
			[
				'salt',
				true,
			],
			[
				'passwordSalt',
				true,
			],
			[
				'saltRounds',
				false,
			],
			[
				'basalt',
				false,
			],
			[
				'pan',
				true,
			],
			[
				'PAN',
				true,
			],
			[
				'company',
				false,
			],
			[
				'pancake',
				false,
			],
			[
				'span',
				false,
			],
			[
				'ssn',
				false,
			],
			[
				'cpf',
				false,
			],
		])('%s → masked: %s', (key, masked) => {
			expect(
				(
					createRedactor()({
						[key]: 'S3CR3T',
					}) as Record<string, unknown>
				)[key],
			).toBe(masked ? REDACTED : 'S3CR3T')
		})
	})
})
