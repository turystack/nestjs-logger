# Logger

Structured logging module with pluggable transport adapters — Elasticsearch (Pino) and CloudWatch (stdout) are built in. `LoggerService` extends the NestJS `ConsoleLogger`: every log goes to the console and to the configured transport, except with CloudWatch, whose stdout line replaces the console echo.

Every line is masked before it reaches the console or any adapter — see [Redact](#redact).

## Setup

Register once in the app root — the module is global, so domain services in monorepo libs just inject `LoggerService` without importing anything.

```ts
import { ConfigModule, defineConfigSchema, envSchema } from '@turystack/nestjs-config'
import { LoggerModule } from '@turystack/nestjs-logger'

export const configSchema = defineConfigSchema({
  ...envSchema('ELASTICSEARCH_API_KEY', 'ELASTICSEARCH_NODE'),
})

declare module '@turystack/nestjs-config' {
  interface ConfigSchemaRegistry {
    schema: typeof configSchema
  }
}

@Module({
  imports: [
    ConfigModule.register({ schema: configSchema }),
    LoggerModule.register((config) => ({
      adapter: 'elasticsearch',
      elasticsearch: {
        apiKey: config.get('ELASTICSEARCH_API_KEY'),
        node: config.get('ELASTICSEARCH_NODE'),
      },
      level: 'info',
    })),
  ],
})
class AppModule {}
```

`register` also accepts a plain options object; the `(config) => options` form injects the `ConfigService` from `@turystack/nestjs-config` at boot.

Each adapter is imported only when chosen: a CloudWatch app never loads `pino-elasticsearch`.

With Elasticsearch, Pino writes `level`, `time`, `msg`, `pid` and `hostname` itself: a payload field of the same name moves under `caller_fields`, so the line never carries a key twice.

## CloudWatch

Writes one JSON line per log to stdout. Lambda and ECS (awslogs) carry stdout to the log group, so there is no SDK and no network call. The lib creates no infra: the log group, its retention and any subscription belong to the infra stack — without it, Lambda creates the group with no retention.

```ts
LoggerModule.register((config) => ({
  adapter: 'cloudwatch',
  cloudwatch: {
    mode: 'stdout',
    service: 'api',
    stage: config.get('STAGE'),
  },
  level: config.get('LOG_LEVEL'),
  redact: ['*.webhookKey'],
}))

this.loggerService.info('order paid', { order_id: order.order_id, amount_cents: 4990 })
```

```json
{"level":"info","message":"order paid","timestamp":"2026-10-23T18:40:12.031Z","service":"api","stage":"prd","request_id":"01J…","trace_id":"1-6718…","organization_id":"01J…","actor_id":"01J…","order_id":"01J…","amount_cents":4990}
```

- Fields sit at the top level, in snake_case — the log contract, like the API body (roadmap 08). `LoggerService` renames every top-level key, the keys under `caller_fields` and those of an `Error` at the top level (its `cause` chain too): `{ orderId }` is written `order_id`, an error's `statusCode` `status_code`. Deeper values are data and keep their keys (a raw event, a header map). When two keys meet on one name (`orderId`, `order_id`), the one already snake_case wins. The rename runs after the redact, so it cannot unmask anything.
- `level`, `message`, `timestamp`, `service` and `stage` belong to the adapter: a payload field of the same name moves under `caller_fields`, never dropped — `service` too when none is configured.
- The context fields come from whatever `registerLogContext` supplies. `@turystack/nestjs-context` registers `request_id`, `trace_id`, `organization_id` and `actor_id`, and leaves out any it does not have.
- Only the context writes `request_id`, `trace_id`, `organization_id` and `actor_id` (`LOG_CONTEXT_KEYS`) at the top level. A payload key naming one — in any case or separator: `requestId`, `RequestId`, `request-id` — moves under `caller_fields` (`CALLER_FIELDS_KEY`), even when the operation has no context. A payload cannot forge an id Logs Insights would match.
- `caller_fields` stays flat: a payload that already carries one — in any spelling, `callerFields` too — gets the clashes merged into it.
- `level` is `debug`, `info`, `warn`, `error` or `fatal`. `verbose` is written as `debug`. `fatal` is never dropped by `level`.
- `service` and `stage` are options, not read from the environment: the lib only sees what the app's config schema declares. Omitted, they are left out of the line.
- An `Error` argument is logged under `error`, with `name`, `message` and `stack`.
- An `Error` given as the message — as Nest's own `Logger` does — is logged with its `message` as the line's message and the error under `error`, masked like any field.
- An object given as the message — `new Logger('Orders').log({ event })` — is the payload, masked, not `"[object Object]"`. The line's message is its string `message` key, else its class name (`Object` for a literal); its contents never go into the message, which is not masked.
- Through `@turystack/nestjs-server`, Nest's context goes in `context`; a payload's own `context` moves under `caller_fields`.
- A log call never throws. A payload that cannot be masked (a throwing getter or `toJSON`) is dropped: the line keeps the context fields and gets `log_error: 'fields dropped: <ErrorName>'`. If the transport itself throws, one JSON line goes to stderr instead.
- A non-object argument is logged under `value`.

Logs Insights:

```
fields @timestamp, message, request_id | filter level in ["error", "fatal"] and organization_id = "01J…"
```

## Redact

`LoggerService` masks the line once, before the console and every adapter, so all transports receive the same masked copy. The caller's object is never mutated.

- Always on, by word (`DEFAULT_REDACT_FRAGMENTS`): `password`, `passwd`, `passphrase`, `secret`, `token`, `apikey`, `cookie`, `authorization`, `credential`, `privatekey`, `sessionid`, `codeverifier`, `signingkey`, `encryptionkey`, `hmackey`, `clientassertion`, `signature`, `connectionstring`, `databaseurl`, `cardnumber`. The key is split into words — camelCase humps, `_`, `-`, `.`, space — and is masked when a fragment is a run of whole words (`apiKey`, `x-session-id`, `signingKey`) or sits inside one word (`accesstoken`, `newpassword`). A plural counts: `credentials`, `apiKeys`. So `newPassword`, `password_confirmation`, `x-auth-token`, `set-cookie`, `stripeSecretKey`, `x-hub-signature-256`, `DATABASE_URL` and `creditCardNumber` are masked.
- A run of words must end on a word: `sessionIdleTimeout` stays readable, `sessionId` is masked. A key written without boundaries is one word, matched by substring — the safe side: `tokenizer`, `secretary` and `sessionidletimeout` stay masked.
- A fragment followed only by a kept suffix (`REDACT_KEPT_SUFFIXES`: `count`, `id`, `ids`, `type`, `name`, `arn`, `expiresAt`, `expiresIn`, `status`, `url`, `uri`, `endpoint`, `policy`, `consent`, `algorithm`) stays readable: `tokenCount`, `apiKeyId`, `secretName`, `authorizationStatus`, `authorizationUrl`, `tokenEndpoint`, `passwordPolicy`, `cookieConsent`, `signatureAlgorithm`, `signatureType`. The tail is whole: `passwordPolicyId`, `tokenHash` and `signatureValid` are masked.
- `authorizationCode` is masked: an OAuth code is a short-lived credential, exchanged for tokens.
- An LLM counter stays readable: a final `Tokens` after one of `REDACT_TOKEN_COUNTERS` (`prompt`, `completion`, `input`, `output`, `total`, `max`, `min`, `cached`, `reasoning`, `remaining`, `used`) — `promptTokens`, `max_tokens`. `refreshTokens`, `accessTokens`, a bare `tokens` and `tokensUsed` are masked.
- Always on, whole (`DEFAULT_REDACT_KEYS`): `jwt`, `cvv`, `cvc`, `pass`, `pin`, `bearer`, `pwd`, `otp`, `otpCode`, `mfaCode`, `pinCode`, `pinNumber`, `passcode`, `dsn`, `salt`, `pan`. Too short to match as fragments: `passengerId`, `pinned`, `otpEnabled`, `company` and `saltRounds` stay readable — and so does `sentryDsn`.
- `redact` adds keys; it never replaces the defaults. Added keys match whole, not as fragments.
- A bare key matches at any depth, inside arrays too. A dotted path matches from the root, `*` standing for one key: `*.webhookKey` masks `stripe.webhookKey`, not `webhookKey` nor `billing.stripe.webhookKey`. Array indexes do not count as keys.
- Matching ignores case, `-`, `_`, `.` and spaces: `sentry_dsn` also masks `sentryDsn`, `Sentry-Dsn` and `sentry dsn`.
- The value is replaced whole with `'[REDACTED]'`; a cycle becomes `'[Circular]'`.
- A `Map` is masked by key and its values walked; a `Set`'s values are walked. Both stay a `Map`/`Set`, so the console echo prints them masked. A bare string inside a Set or an array has no key and is not masked.
- A `toJSON` — own or inherited — runs first, and its result is what is masked and logged: a `Decimal` or `Money` logs its value, not its internals.
- Objects nested deeper than `MAX_DEPTH` (50) become `'[Depth]'`.
- Only keys are matched: a secret inside a string value (an error message, a URL) is not found.
- The defaults cover secrets only. Contact and other personal fields are logged as given: `email`, `userEmail`, `phone`, `phoneNumber`, `ssn`, `cpf` stay readable.
- Any other key the app wants masked goes in `redact` — a third-party key the defaults do not catch, like `sentryDsn`, `webhookKey` or `licenseKey`.

`REDACTED`, `CIRCULAR`, `DEPTH`, `MAX_DEPTH`, `DEFAULT_REDACT_FRAGMENTS`, `DEFAULT_REDACT_KEYS`, `REDACT_KEPT_SUFFIXES` and `REDACT_TOKEN_COUNTERS` are exported for assertions in tests. `createRedactor(extra?)` builds the same masking pass outside `LoggerService` — `@turystack/nestjs-server` uses it for Nest's console lines when `LoggerModule` is not registered.

## LoggerService

Injectable service available after module registration.

`@turystack/nestjs-server` hands it to `app.useLogger` when `LoggerModule` is registered, so Nest's own lines — bootstrap, the server's access line (`http access`, one per request) and the errors its exception filter logs — come out the same way, with Nest's context as `context`. The filter's line of an `AppError` is `code`, `status_code`, `name`, the error's plain fields (snake_case) and its `metadata` whole under `metadata`, masked by the same redact (secrets only); the access line adds the client's `ip_address` and `user_agent`. See the server's error logging and access log. The buffered bootstrap lines are flushed right away, and a boot that fails — a port in use, a throwing `onModuleInit` — leaves a `fatal` line `Server failed to start` with the error. Without `LoggerModule`, Nest keeps its console logger.

```ts
import { LoggerService } from '@turystack/nestjs-logger'

class PaymentsService {
  constructor(private readonly loggerService: LoggerService) {}

  async charge(userId: string) {
    this.loggerService.info('charging user', { user_id: userId })
  }
}
```

### Methods

All of them, `verbose` and `fatal` included, are masked and reach the adapter. `message` is `LogMessage` — `string | Error`.

| Method | Signature | Description |
|---|---|---|
| `debug` | `debug(message: LogMessage, metadata?: unknown): void` | Debug-level log |
| `error` | `error(message: LogMessage, metadata?: unknown): void` | Error-level log |
| `fatal` | `fatal(message: LogMessage, metadata?: unknown): void` | Fatal log; the adapter's `fatal` when it has one, else `error` |
| `info` | `info(message: LogMessage, metadata?: unknown): void` | Info-level log (alias of `log`) |
| `log` | `log(message: LogMessage, metadata?: unknown): void` | Info-level log |
| `verbose` | `verbose(message: LogMessage, metadata?: unknown): void` | Written as debug |
| `warn` | `warn(message: LogMessage, metadata?: unknown): void` | Warn-level log |

## Types

```ts
type LoggerModuleOptions = CloudWatchLoggerOptions | ElasticsearchLoggerOptions

type CloudWatchLoggerOptions = {
  adapter: 'cloudwatch'
  cloudwatch: {
    mode: 'stdout'
    service?: string  // Written as `service`
    stage?: string    // Written as `stage`
  }
  level?: LoggerLevel
  redact?: string[]   // Added to the defaults
}

type ElasticsearchLoggerOptions = {
  adapter: 'elasticsearch'
  elasticsearch: {
    apiKey?: string   // Wins over username/password
    cloudId?: string
    node?: string     // Elasticsearch node URL
    password?: string
    username?: string
  }
  level?: LoggerLevel
  redact?: string[]
}

type LoggerLevel = 'debug' | 'error' | 'info' | 'warn' // Default: 'info'

interface LogMetadata {
  [key: string]: unknown
}
```
