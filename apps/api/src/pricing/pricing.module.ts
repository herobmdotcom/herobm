import { Module } from '@nestjs/common';
import { DiscountControlService } from './discount-control.service';
import { DiscountMatrixController } from './discount-matrix.controller';
import { DiscountMatrixService } from './discount-matrix.service';

@Module({
  controllers: [DiscountMatrixController],
  providers: [DiscountMatrixService, DiscountControlService],
  exports: [DiscountMatrixService, DiscountControlService],
})
export class PricingModule {}
