/** What a masked value is replaced with. */
export const REDACTED = '[REDACTED]'

/** What a reference back to an enclosing object is replaced with. */
export const CIRCULAR = '[Circular]'

/** What a value nested deeper than {@link MAX_DEPTH} is replaced with. */
export const DEPTH = '[Depth]'

/**
 * How many levels the redactor walks. A log line has no business nesting
 * deeper, and an unbounded walk overflows the stack around 5000 levels.
 */
export const MAX_DEPTH = 50

/**
 * Always masked, by word: a key is split into words — camelCase humps, `_`,
 * `-`, `.`, space — and is masked when one of these appears in it: as a whole
 * run of words (`apiKey`, `x-session-id`, `signingKey`), or inside one word
 * (`accesstoken`, `newpassword`). A plural counts: `credentials`, `secrets`.
 *
 * A run of words must end on a word: `sessionIdleTimeout` does not hold
 * `sessionid`. A key written without boundaries is one word and is matched by
 * substring — the safe side: `tokenizer` and `secretary` stay masked.
 *
 * Unless what follows the fragment is one of {@link REDACT_KEPT_SUFFIXES}: a
 * field that describes a secret without holding it (`tokenCount`, `apiKeyId`,
 * `passwordPolicy`) stays readable. An LLM counter (`promptTokens`,
 * `maxTokens`) is kept too — see {@link REDACT_TOKEN_COUNTERS}.
 */
export const DEFAULT_REDACT_FRAGMENTS = [
	'apikey',
	'authorization',
	'cardnumber',
	'clientassertion',
	'codeverifier',
	'connectionstring',
	'cookie',
	'credential',
	'databaseurl',
	'encryptionkey',
	'hmackey',
	'passphrase',
	'passwd',
	'password',
	'privatekey',
	'secret',
	'sessionid',
	'signature',
	'signingkey',
	'token',
] as const

/**
 * Always masked, matched whole: too short to match as a fragment without
 * hiding `passengerId`, `pinned`, `spinner`, `otpEnabled`, `company` or
 * `basalt`. So `sentryDsn` is not masked: an app that logs it adds it.
 */
export const DEFAULT_REDACT_KEYS = [
	'bearer',
	'cvc',
	'cvv',
	'dsn',
	'jwt',
	'mfacode',
	'otp',
	'otpcode',
	'pan',
	'pass',
	'passcode',
	'pin',
	'pincode',
	'pinnumber',
	'pwd',
	'salt',
] as const

/**
 * What may follow a fragment and keep the key readable: the whole tail, words
 * joined. Any other tail — `Hash`, `Key`, `Code`, `Confirmation`, a plural `s`
 * — is still masked: `tokenCount` is kept, `tokenHash` and
 * `authorizationCode` are not (an OAuth code is a short-lived credential: it is
 * exchanged for tokens).
 *
 * `status`, `url`, `uri`, `endpoint`, `policy` and `consent` describe a flow or
 * a setting, never carry its secret: `authorizationStatus`, `tokenEndpoint`,
 * `passwordPolicy`, `cookieConsent`. `algorithm` names how a secret is made,
 * not the secret: `signatureAlgorithm`, `tokenAlgorithm`.
 */
export const REDACT_KEPT_SUFFIXES = [
	'algorithm',
	'arn',
	'consent',
	'count',
	'endpoint',
	'expiresat',
	'expiresin',
	'id',
	'ids',
	'name',
	'policy',
	'status',
	'type',
	'uri',
	'url',
] as const

/**
 * The word before a final `Tokens` that makes it an LLM counter, not a list of
 * tokens: `promptTokens`, `completion_tokens`, `maxTokens` stay readable;
 * `refreshTokens`, `accessTokens` and a bare `tokens` are masked. The rule is
 * that narrow on purpose — `tokensUsed` is masked, log it as `usedTokens`.
 */
export const REDACT_TOKEN_COUNTERS = [
	'cached',
	'completion',
	'input',
	'max',
	'min',
	'output',
	'prompt',
	'reasoning',
	'remaining',
	'total',
	'used',
] as const

/** Masks a log payload, returning a copy: the caller's object is never touched. */
export type Redactor = (value: unknown) => unknown

type Entry = [
	string,
	unknown,
]

type Rules = {
	keys: Set<string>
	paths: string[][]
}

const KEPT_SUFFIXES: ReadonlySet<string> = new Set(REDACT_KEPT_SUFFIXES)
const TOKEN_COUNTERS: ReadonlySet<string> = new Set(REDACT_TOKEN_COUNTERS)

/**
 * Case and separator are ignored, so `card_number` also masks `cardNumber`,
 * `Card-Number`, `card.number` and `card number`: models are snake_case, log
 * fields camelCase, headers kebab.
 */
const normalize = (key: string): string =>
	key.toLowerCase().replace(/[-_.\s]/g, '')

/**
 * The key's words, lowercase: `x-amz-security-token` → `x amz security token`,
 * `requestID` → `request id`, `XMLHttpRequest` → `xml http request`. Anything
 * that is not a letter or a digit separates two words.
 */
const WORD =
	/\p{Lu}+(?=\p{Lu}\p{Ll})|\p{Lu}?[\p{Ll}\p{Lo}\p{Lm}]+|\p{Lu}+|\p{N}+/gu

const wordsOf = (key: string): string[] =>
	(key.match(WORD) ?? []).map((word) => word.toLowerCase())

/** `promptTokens`, `max_tokens`: a final `tokens` after a counter word. */
const isTokenCounter = (words: string[]): boolean => {
	if (words.length < 2) {
		return false
	}

	const lastWord = words.at(-1)

	if (lastWord !== 'tokens') {
		return false
	}

	const counterWord = words.at(-2) as string

	return TOKEN_COUNTERS.has(counterWord)
}

/**
 * A default fragment in the key, on the rules of
 * {@link DEFAULT_REDACT_FRAGMENTS}, unless only a kept suffix follows.
 */
const holdsDefaultSecret = (key: string): boolean => {
	const words = wordsOf(key)
	const tokenCounter = isTokenCounter(words)

	if (tokenCounter) {
		return false
	}

	const joined = words.join('')
	// Offsets in `joined` where a word ends, ascending.
	const ends: number[] = []

	for (const word of words) {
		ends.push((ends.at(-1) ?? 0) + word.length)
	}

	return DEFAULT_REDACT_FRAGMENTS.some((fragment) => {
		for (
			let at = joined.indexOf(fragment);
			at !== -1;
			at = joined.indexOf(fragment, at + 1)
		) {
			const end = at + fragment.length
			// The end of the word the fragment starts in.
			const wordEnd = ends.find((offset) => offset > at) ?? joined.length
			// Across words, the fragment must end on a word — a plural `s` may
			// close it: `apiKeys`.
			const crossesWords = end > wordEnd
			let endsOnWord = ends.includes(end)

			if (!endsOnWord && joined[end] === 's') {
				endsOnWord = ends.includes(end + 1)
			}

			if (crossesWords && !endsOnWord) {
				continue
			}

			const keptSuffix = KEPT_SUFFIXES.has(joined.slice(end))

			if (!keptSuffix) {
				return true
			}
		}

		return false
	})
}

/** Values copied as they are: walking them would yield `{}` or nothing to mask. */
const isLeaf = (value: object): boolean => {
	const builtInLeaf =
		value instanceof Date ||
		value instanceof RegExp ||
		value instanceof Promise ||
		value instanceof ArrayBuffer

	if (builtInLeaf) {
		return true
	}

	return ArrayBuffer.isView(value)
}

const matchesPath = (path: string[], pattern: string[]): boolean => {
	if (path.length !== pattern.length) {
		return false
	}

	return pattern.every(
		(segment, index) => segment === '*' || segment === path[index],
	)
}

/**
 * An `Error` keeps `name`, `message` and `stack` off its enumerable keys, so a
 * spread or `JSON.stringify` loses them. They are copied out explicitly.
 */
const entriesOf = (value: object): Entry[] => {
	const entries = Object.entries(value)

	if (!(value instanceof Error)) {
		return entries
	}

	return [
		[
			'name',
			value.name,
		],
		[
			'message',
			value.message,
		],
		[
			'stack',
			value.stack,
		],
		...('cause' in value
			? [
					[
						'cause',
						value.cause,
					] as Entry,
				]
			: []),
		...entries,
	]
}

/**
 * What a serializer would write for `value`: the result of its `toJSON`, own or
 * inherited. Called here rather than at serialise time, so what it returns is
 * masked too and a `Decimal` logs its value instead of its internals.
 */
const serializable = (value: object): unknown => {
	const toJSON = (
		value as {
			toJSON?: unknown
		}
	).toJSON

	return typeof toJSON === 'function' ? toJSON.call(value) : value
}

const walk = (
	value: unknown,
	path: string[],
	ancestors: WeakSet<object>,
	rules: Rules,
	depth: number,
): unknown => {
	if (typeof value !== 'object' || value === null) {
		return value
	}

	const leaf = isLeaf(value)

	if (leaf) {
		return value
	}

	const circular = ancestors.has(value)

	if (circular) {
		return CIRCULAR
	}

	if (depth > MAX_DEPTH) {
		return DEPTH
	}

	const isMasked = (key: string, childPath: string[]): boolean => {
		const namedByRule = rules.keys.has(normalize(key))

		if (namedByRule) {
			return true
		}

		const defaultSecret = holdsDefaultSecret(key)

		if (defaultSecret) {
			return true
		}

		return rules.paths.some((pattern) => matchesPath(childPath, pattern))
	}

	ancestors.add(value)

	try {
		const plain = serializable(value)

		// `toJSON` handed back something else: that is what gets logged, so that
		// is what is walked — and masked.
		if (plain !== value) {
			return walk(plain, path, ancestors, rules, depth + 1)
		}

		// An array index is not a key a rule can name: `items[0].token` is
		// matched as `items.token`.
		const isArray = Array.isArray(value)

		if (isArray) {
			return value.map((item) => walk(item, path, ancestors, rules, depth + 1))
		}

		// Kept as a Set, so the console still prints one; its values are walked.
		if (value instanceof Set) {
			return new Set(
				[
					...value,
				].map((item) => walk(item, path, ancestors, rules, depth + 1)),
			)
		}

		// Kept as a Map; a string key is matched like an object key.
		if (value instanceof Map) {
			return new Map(
				[
					...value,
				].map(([key, field]) => {
					if (typeof key !== 'string') {
						return [
							key,
							walk(field, path, ancestors, rules, depth + 1),
						]
					}

					const childPath = [
						...path,
						normalize(key),
					]

					const masked = isMasked(key, childPath)

					return [
						key,
						masked
							? REDACTED
							: walk(field, childPath, ancestors, rules, depth + 1),
					]
				}),
			)
		}

		const copy: Record<string, unknown> = {}

		for (const [key, field] of entriesOf(value)) {
			const childPath = [
				...path,
				normalize(key),
			]

			const masked = isMasked(key, childPath)

			// Defined rather than assigned: a parsed body can carry an own
			// `__proto__` key, and assigning it would swap the copy's prototype.
			Object.defineProperty(copy, key, {
				configurable: true,
				enumerable: true,
				value: masked
					? REDACTED
					: walk(field, childPath, ancestors, rules, depth + 1),
				writable: true,
			})
		}

		return copy
	} finally {
		// Only the current branch counts: an object referenced twice side by
		// side is not a cycle, and is copied both times.
		ancestors.delete(value)
	}
}

/**
 * Builds the masking pass `LoggerService` runs before any adapter.
 *
 * The defaults always apply: {@link DEFAULT_REDACT_FRAGMENTS} by word,
 * {@link DEFAULT_REDACT_KEYS} whole. The keys added here match whole: a bare
 * key masks that key at any depth, a dotted path (`*.card_number`) matches
 * from the payload's root, `*` standing for exactly one key. The value is
 * replaced whole — an object under `authorization` goes too.
 *
 * Objects nested deeper than {@link MAX_DEPTH} become `'[Depth]'`. A getter or
 * a `toJSON` that throws makes the redactor throw: `LoggerService` catches it.
 */
export function createRedactor(extra: readonly string[] = []): Redactor {
	const rules: Rules = {
		keys: new Set(),
		paths: [],
	}

	for (const rule of [
		...DEFAULT_REDACT_KEYS,
		...extra,
	]) {
		const segments = rule.split('.').map(normalize)

		if (segments.length === 1) {
			rules.keys.add(segments[0])
		} else {
			rules.paths.push(segments)
		}
	}

	return (value) => walk(value, [], new WeakSet(), rules, 0)
}
