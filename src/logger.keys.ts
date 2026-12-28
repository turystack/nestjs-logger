import { CALLER_FIELDS_KEY } from '@/logger.context.js'

/**
 * `durationMilliseconds` → `duration_milliseconds`, `HTTPStatus` → `http_status`, `requestID` →
 * `request_id`; a key already snake_case is left as it is. Only the humps are
 * cut — the same word boundaries the redactor reads — so a key masked before
 * the rename would be masked after it too.
 */
export function toSnakeCase(key: string): string {
	return key
		.replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
		.replace(/([a-z0-9])([A-Z])/g, '$1_$2')
		.toLowerCase()
}

const isPlainRecord = (value: unknown): value is Record<string, unknown> => {
	if (typeof value !== 'object' || value === null) {
		return false
	}

	const isArray = Array.isArray(value)

	if (isArray) {
		return false
	}

	const prototype = Object.getPrototypeOf(value)

	return prototype === Object.prototype
}

/**
 * The keys of `record` in snake_case, one level, as a copy. When two keys meet
 * on one name (`orderId`, `order_id`), the one already spelled snake_case
 * wins. `rename` maps each value, given the key it had.
 */
function renameKeys(
	record: Record<string, unknown>,
	rename: (key: string, value: unknown) => unknown = (_key, value) => value,
): Record<string, unknown> {
	const copy: Record<string, unknown> = {}

	for (const [key, value] of Object.entries(record)) {
		const name = toSnakeCase(key)

		if (name !== key) {
			const snakeCaseKeyTaken = Object.hasOwn(record, name)

			if (snakeCaseKeyTaken) {
				continue
			}
		}

		// Defined rather than assigned: an own `__proto__` key would swap the
		// copy's prototype.
		Object.defineProperty(copy, name, {
			configurable: true,
			enumerable: true,
			value: rename(key, value),
			writable: true,
		})
	}

	return copy
}

/**
 * A masked `Error` record — `name`, `message`, `stack`, the instance's own
 * fields (`statusCode`, `lockKey`) — in snake_case, and its `cause` too
 * when that was an `Error`. `original` is the instance before masking: only
 * it says which nested value was an error.
 */
function renameError(masked: unknown, original: Error): unknown {
	const maskedIsRecord = isPlainRecord(masked)

	if (!maskedIsRecord) {
		return masked
	}

	return renameKeys(masked, (key, value) =>
		key === 'cause' && original.cause instanceof Error
			? renameError(value, original.cause)
			: value,
	)
}

/**
 * The log contract is snake_case (roadmap 08, 2026-10-24): every key the line
 * writes at its top level is renamed — the payload's, the context's — and so
 * are the keys under {@link CALLER_FIELDS_KEY} and those of an `Error` at the
 * top level (with its `cause` chain). Deeper values are data and keep their
 * keys: a raw event, a header map, a metric's dimensions.
 *
 * Runs on the masked line: masking reads the keys the caller wrote, so the
 * rename can never unmask anything. `unmasked` is the same line before
 * masking, read only to find the `Error` values.
 */
export function snakeCaseLine(masked: unknown, unmasked: unknown): unknown {
	const maskedIsRecord = isPlainRecord(masked)

	if (!maskedIsRecord) {
		return masked
	}

	const unmaskedIsRecord = isPlainRecord(unmasked)
	const source = unmaskedIsRecord ? unmasked : {}

	return renameKeys(masked, (key, value) => {
		const original = source[key]

		if (original instanceof Error) {
			return renameError(value, original)
		}

		const isCallerFields = toSnakeCase(key) === CALLER_FIELDS_KEY

		if (isCallerFields) {
			const valueIsRecord = isPlainRecord(value)

			if (valueIsRecord) {
				return renameKeys(value)
			}
		}

		return value
	})
}
