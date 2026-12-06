import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { SKIP_CASBIN } from '../auth/casbin.guard';
import { IS_PUBLIC_KEY } from '../auth/public.decorator';
import { LlmsTxtController } from './llms-txt.controller';

describe('LlmsTxtController', () => {
  let controller: LlmsTxtController;
  let reflector: Reflector;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }])],
      controllers: [LlmsTxtController],
    }).compile();

    controller = module.get<LlmsTxtController>(LlmsTxtController);
    reflector = module.get<Reflector>(Reflector);
  });

  it('should return a concise plain-text integration guide under 2 KB', () => {
    const text = controller.getLlmsTxt();
    expect(typeof text).toBe('string');
    expect(Buffer.byteLength(text, 'utf8')).toBeLessThan(2048);
    expect(text).toContain('/api/openapi.json');
    expect(text).toContain('x-api-key');
    expect(text).toContain('Bearer');
    expect(text).toContain('cursor');
    expect(text).toContain('fields');
    expect(text).toContain('Idempotency-Key');
    expect(text.toLowerCase()).toContain('webhook');
  });

  it('should be marked @Public() and @SkipCasbin()', () => {
    const handler = Object.getOwnPropertyDescriptor(
      LlmsTxtController.prototype,
      'getLlmsTxt',
    )?.value as (...args: never[]) => unknown;
    const isPublic = reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      handler,
      LlmsTxtController,
    ]);
    const skipCasbin = reflector.getAllAndOverride<boolean>(SKIP_CASBIN, [
      handler,
      LlmsTxtController,
    ]);

    expect(isPublic).toBe(true);
    expect(skipCasbin).toBe(true);
  });
});
