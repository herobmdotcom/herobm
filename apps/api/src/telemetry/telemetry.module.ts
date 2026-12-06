import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { LlmsTxtController } from './llms-txt.controller';
import { TelemetryController } from './telemetry.controller';

@Module({
  controllers: [TelemetryController, HealthController, LlmsTxtController],
})
export class TelemetryModule {}
