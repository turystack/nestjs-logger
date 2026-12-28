export interface LogMetadata {
	[key: string]: unknown
}

/** Every transport this module can write to. */
export type LoggerAdapterName = 'cloudwatch' | 'elasticsearch'

export type LoggerLevel = 'debug' | 'error' | 'info' | 'warn'

/** What every adapter shares: the threshold and the keys masked in every line. */
type LoggerBaseOptions = {
	level?: LoggerLevel
	/**
	 * Keys masked on top of the defaults — `DEFAULT_REDACT_FRAGMENTS` matched
	 * inside any key (`password`, `token`, `secret`, `apikey`, …) and
	 * `DEFAULT_REDACT_KEYS` matched whole (`jwt`, `cvv`, `pin`, …). These match
	 * whole: a bare key at any depth, a dotted path (`*.card_number`) from the
	 * root, `*` standing for one key.
	 */
	redact?: string[]
}

export type CloudWatchLoggerOptions = LoggerBaseOptions & {
	adapter: 'cloudwatch'
	cloudwatch: {
		/** Lambda and ECS (awslogs) ship stdout to the log group. */
		mode: 'stdout'
		/** Written to every line as `service`. */
		service?: string
		/** Written to every line as `stage`. */
		stage?: string
	}
}

export type ElasticsearchLoggerOptions = LoggerBaseOptions & {
	adapter: 'elasticsearch'
	elasticsearch: {
		apiKey?: string
		cloudId?: string
		node?: string
		password?: string
		username?: string
	}
}

/**
 * Options for {@link LoggerModule.register}.
 *
 * A union discriminated on `adapter`: each transport brings its own block, so
 * choosing one and configuring the other does not compile.
 */
export type LoggerModuleOptions =
	| CloudWatchLoggerOptions
	| ElasticsearchLoggerOptions
