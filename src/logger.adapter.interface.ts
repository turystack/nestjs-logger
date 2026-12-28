export interface LoggerAdapter {
	/**
	 * Set when the adapter's own output is stdout. `LoggerService` then skips
	 * the Nest console echo, which would put a second, non-JSON line beside
	 * every log.
	 */
	readonly writesStdout?: boolean
	debug(message: string, metadata?: unknown): void
	error(message: string, metadata?: unknown): void
	/**
	 * Optional: an adapter that can mark a line as fatal implements it.
	 * Without it, `LoggerService.fatal` falls back to {@link error}.
	 */
	fatal?(message: string, metadata?: unknown): void
	info(message: string, metadata?: unknown): void
	warn(message: string, metadata?: unknown): void
}
