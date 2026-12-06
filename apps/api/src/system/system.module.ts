import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { MetaController } from './meta.controller';
import { SystemController } from './system.controller';

@Module({
  imports: [AuthModule],
  controllers: [SystemController, MetaController],
})
export class SystemModule {}
