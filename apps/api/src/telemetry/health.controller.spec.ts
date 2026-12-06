import { Test, TestingModule } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import 'reflect-metadata';
import { HealthResponseDto } from './dto';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  let controller: HealthController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }])],
      controllers: [HealthController],
    }).compile();

    controller = module.get<HealthController>(HealthController);
  });

  it('should return ok status, numeric uptime, and valid ISO timestamp', () => {
    const res = controller.getHealth();
    expect(res.status).toBe('ok');
    expect(typeof res.uptime).toBe('number');
    expect(res.uptime).toBeGreaterThanOrEqual(0);
    expect(Number.isNaN(Date.parse(res.timestamp))).toBe(false);
  });

  it('should expose Swagger @ApiProperty metadata on HealthResponseDto', () => {
    const props = Reflect.getMetadata(
      'swagger/apiModelPropertiesArray',
      HealthResponseDto.prototype,
    ) as string[] | undefined;
    expect(props).toBeDefined();
    expect(props).toEqual(
      expect.arrayContaining([':status', ':uptime', ':timestamp']),
    );
  });
});
