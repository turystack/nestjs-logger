<div align="center">
  <a href="https://tury.dev"><img src="https://tury.dev/logo.svg" alt="Turystack" width="88" height="88" /></a>
  <h1>@turystack/nestjs-logger</h1>
  <p>Structured logs for NestJS, to CloudWatch or Elasticsearch, with secrets masked.</p>
  <p>
    <a href="https://www.npmjs.com/package/@turystack/nestjs-logger"><img src="https://img.shields.io/npm/v/@turystack/nestjs-logger" alt="npm version" /></a>
    <a href="https://github.com/turystack/nestjs-logger/actions/workflows/typecheck.yml"><img src="https://github.com/turystack/nestjs-logger/actions/workflows/typecheck.yml/badge.svg?branch=main" alt="Typecheck and Lint" /></a>
    <a href="https://github.com/turystack/nestjs-logger/actions/workflows/tests.yml"><img src="https://github.com/turystack/nestjs-logger/actions/workflows/tests.yml/badge.svg?branch=main" alt="Tests" /></a>
    <a href="https://github.com/turystack/nestjs-logger/actions/workflows/build.yml"><img src="https://github.com/turystack/nestjs-logger/actions/workflows/build.yml/badge.svg?branch=main" alt="Build" /></a>
    <a href="https://github.com/turystack/nestjs-logger/actions/workflows/tests.yml"><img src="https://img.shields.io/badge/coverage-%E2%89%A585%25%20per%20file-brightgreen" alt="Coverage of at least 85% in every file" /></a>
    <a href="https://www.typescriptlang.org"><img src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&amp;logoColor=white" alt="TypeScript" /></a>
    <a href="https://github.com/turystack/nestjs-logger/blob/main/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license" /></a>
  </p>
  <p>
    <a href="https://tury.dev/libs/nestjs-logger">Documentation</a> ·
    <a href="https://www.npmjs.com/package/@turystack/nestjs-logger">npm</a> ·
    <a href="https://github.com/turystack/nestjs-logger/issues">Issues</a>
  </p>
</div>

## What it solves

Structured logging for NestJS with pluggable transport adapters and global redact. Elasticsearch (Pino) and CloudWatch (stdout) built-in.

- **One line, one object:** a message and its fields, never a sentence to parse.
- **Secrets masked by key** at any depth, before the line leaves the process.
- **Two adapters:** `cloudwatch` writes to stdout, `elasticsearch` ships through Pino.

## Installation

```bash
pnpm add @turystack/nestjs-logger
```

### Peer dependencies

The host application provides these:

```bash
pnpm add @nestjs/common @nestjs/core @turystack/nestjs-config reflect-metadata
```

## Example

```ts
import { Injectable, Module } from '@nestjs/common'
import { LoggerModule, LoggerService } from '@turystack/nestjs-logger'

@Injectable()
export class PaymentService {
  constructor(private readonly loggerService: LoggerService) {}

  charge(order_id: string) {
    this.loggerService.info('order paid', { amount_cents: 4990, order_id })
  }
}

@Module({
  imports: [
    LoggerModule.register({
      adapter: 'cloudwatch',
      cloudwatch: { mode: 'stdout', service: 'api' },
      level: 'info',
    }),
  ],
  providers: [PaymentService],
})
export class AppModule {}
```

## Documentation

Options, API reference and examples:

**https://tury.dev/libs/nestjs-logger**

## Development

```bash
pnpm install
pnpm typecheck
pnpm check
pnpm test
pnpm build
```

## License

[MIT](https://github.com/turystack/nestjs-logger/blob/main/LICENSE) © Turystack
