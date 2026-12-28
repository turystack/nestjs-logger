/** Supplies fields to attach to every log line of the operation in flight. */
export type LogContextReader = () => Record<string, unknown> | undefined

let reader: LogContextReader | undefined

/**
 * Registers the source of per-operation log fields — a correlation id, the
 * acting principal, the tenant.
 *
 * Inverted on purpose: the logger knows nothing about
 * `@turystack/nestjs-context`, and the context package pushes the reader in.
 * A direct dependency either way would be a cycle, and an optional peer would
 * have to be imported asynchronously — which these synchronous methods cannot
 * await.
 */
export function registerLogContext(next: LogContextReader | undefined): void {
	reader = next
}

/**
 * What a serializer would write: a payload's `toJSON`, own or inherited, runs
 * before its keys are merged, or a spread would drop it.
 */
const serializable = (value: unknown): unknown => {
	const toJSON =
		typeof value === 'object' && value !== null
			? (
					value as {
						toJSON?: unknown
					}
				).toJSON
			: undefined

	return typeof toJSON === 'function' ? toJSON.call(value) : value
}

/** A payload whose keys can be merged; anything else goes under `value`. */
const isRecord = (value: unknown): value is Record<string, unknown> => {
	if (typeof value !== 'object' || value === null) {
		return false
	}

	const isArray = Array.isArray(value)

	return !isArray && !(value instanceof Map) && !(value instanceof Set)
}

/**
 * Where a caller's value for a context key goes. The ambient fields are what
 * Logs Insights filters on, so a payload cannot overwrite them; the value is
 * kept, nested, instead of dropped.
 */
export const CALLER_FIELDS_KEY = 'caller_fields'

/**
 * The log contract's context fields (roadmap 08, snake_case). Only the context
 * may write them at the top level: a payload's `request_id` — or `requestId`,
 * `RequestId`, `request-id` — goes under {@link CALLER_FIELDS_KEY} even when
 * the operation has no context, so a line never carries a forged id that
 * Logs Insights would match.
 */
export const LOG_CONTEXT_KEYS = [
	'request_id',
	'trace_id',
	'organization_id',
	'actor_id',
] as const

/** Case, `_` and `-` ignored: `requestId` and `RequestID` are `request_id`. */
const normalize = (key: string): string =>
	key.toLowerCase().replace(/[-_]/g, '')

const RESERVED: ReadonlySet<string> = new Set(LOG_CONTEXT_KEYS.map(normalize))

const NESTING = normalize(CALLER_FIELDS_KEY)

/**
 * Copies by definition rather than assignment: a parsed body can carry an own
 * `__proto__` key, and assigning it would swap the target's prototype.
 */
const assign = (
	target: Record<string, unknown>,
	source: Record<string, unknown>,
): Record<string, unknown> => {
	for (const [key, value] of Object.entries(source)) {
		Object.defineProperty(target, key, {
			configurable: true,
			enumerable: true,
			value,
			writable: true,
		})
	}

	return target
}

/**
 * Adds `fields` to the record under {@link CALLER_FIELDS_KEY}, keeping it flat:
 * a record already there is merged, anything else is nested under the key
 * itself. Shared with the adapters, which move their envelope clashes there.
 */
export function withCallerFields(
	line: Record<string, unknown>,
	fields: Record<string, unknown>,
): Record<string, unknown> {
	const fieldCount = Object.keys(fields).length

	if (fieldCount === 0) {
		return line
	}

	const existing = line[CALLER_FIELDS_KEY]
	const existingIsRecord = isRecord(existing)
	const base =
		existing === undefined
			? {}
			: existingIsRecord
				? existing
				: {
						[CALLER_FIELDS_KEY]: existing,
					}

	return {
		...line,
		[CALLER_FIELDS_KEY]: assign(assign({}, base), fields),
	}
}

/**
 * Merges the ambient fields into the caller's payload. The top level holds
 * only the real context: a payload key that names a context field — one of
 * {@link LOG_CONTEXT_KEYS} in any case or separator, or a key the reader
 * supplies — goes under {@link CALLER_FIELDS_KEY}, whether or not the context
 * has that field. A forged `request_id` or `organization_id` would otherwise
 * hide a line from the operation it belongs to.
 */
export function withLogContext(metadata?: unknown): unknown {
	const ambient = reader?.() ?? {}

	if (metadata === undefined) {
		const hasAmbient = Object.keys(ambient).length > 0

		return hasAmbient ? ambient : undefined
	}

	const payload = serializable(metadata)
	const payloadIsRecord = isRecord(payload)

	if (!payloadIsRecord) {
		const hasAmbient = Object.keys(ambient).length > 0

		return hasAmbient
			? {
					...ambient,
					value: payload,
				}
			: payload
	}

	const taken = new Set([
		...RESERVED,
		...Object.keys(ambient).map(normalize),
	])
	const own: Record<string, unknown> = {}
	const clashing: Record<string, unknown> = {}
	let nested: Record<string, unknown> = {}

	for (const [key, value] of Object.entries(payload)) {
		// The payload's own nesting key, in any spelling (`callerFields` too: the
		// line is renamed snake_case later, and two keys would meet on one name):
		// the clashes are merged into it rather than overwrite it.
		const normalizedKey = normalize(key)

		if (normalizedKey === NESTING) {
			const valueIsRecord = isRecord(value)

			nested = valueIsRecord
				? assign(assign({}, nested), value)
				: assign(assign({}, nested), {
						[key]: value,
					})
			continue
		}

		const clashes = taken.has(normalizedKey)

		assign(clashes ? clashing : own, {
			[key]: value,
		})
	}

	// `own` holds no context key, so the order is only the line's layout: the
	// context leads, as in every other line.
	const hasNested = Object.keys(nested).length > 0

	return withCallerFields(
		{
			...ambient,
			...own,
			...(hasNested && {
				[CALLER_FIELDS_KEY]: nested,
			}),
		},
		clashing,
	)
}
