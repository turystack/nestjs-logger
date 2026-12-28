import { Injectable, Module } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { describe, expect, it, vi } from 'vitest'

import { LoggerModule } from '@/logger.module.js'
import { LoggerService } from '@/logger.service.js'

vi.mock('pino', () => ({
	default: vi.fn(() => ({})),
}))

@Injectable()
class DomainService {
	constructor(public readonly loggerService: LoggerService) {}
}

@Module({
	providers: [
		DomainService,
	],
})
class DomainLibModule {}

describe('LoggerModule (integration)', () => {
	it('should share the app-wide LoggerService with domain libs', async () => {
		const moduleRef = await Test.createTestingModule({
			imports: [
				LoggerModule.register({
					adapter: 'elasticsearch',
					elasticsearch: {
						node: 'http://localhost:9200',
					},
				}),
				DomainLibModule,
			],
		}).compile()

		const domainService = moduleRef.get(DomainService)
		expect(domainService.loggerService).toBeInstanceOf(LoggerService)
		expect(domainService.loggerService).toBe(moduleRef.get(LoggerService))
	})
})
