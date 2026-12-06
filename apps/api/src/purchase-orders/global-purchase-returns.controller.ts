import {
  bins,
  organizations,
  procurementEvents,
  products,
  purchaseDebitNotes,
  purchaseOrderLineItems,
  purchaseOrderReturnLines,
  purchaseOrderReturns,
  purchaseOrderReturnShipmentLines,
  purchaseOrderReturnShipments,
  purchaseOrders,
  suppliers,
} from '@herobm/db-schema';
import { DATA_SOURCE_CONTEXT, SystemResource } from '@herobm/shared';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { desc, eq, inArray, or, sql } from 'drizzle-orm';
import { AuthUser, type JwtUser } from '../auth/auth-user.decorator';
import { CasbinAction, CasbinResource } from '../auth/casbin.guard';
import { ApiFieldMask } from '../common/decorators/api-field-mask.decorator';
import { EntityType } from '../common/event-types';
import { ApiPaginatedResponse } from '../common/pagination';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import { DRIZZLE } from '../drizzle/drizzle.module';
import { DocumentDispatchService } from '../notifications/document-dispatch.service';
import {
  EmailDocumentDto,
  GlobalPurchaseReturnDto,
  PurchaseReturnListQueryDto,
} from './dto';
import { PurchaseReturnsService } from './purchase-returns.service';

export { GlobalPurchaseReturnDto };

export class ResolvePurchaseReturnDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  notes?: string;
}

export class GlobalPurchaseReturnsListDto {
  @ApiProperty({ type: [GlobalPurchaseReturnDto] })
  data: GlobalPurchaseReturnDto[];
}

@ApiTags('Purchase Returns')
@CasbinResource(SystemResource.PURCHASE_RETURNS)
@Controller('purchase-returns')
export class GlobalPurchaseReturnsController {
  constructor(
    @Inject(DRIZZLE) private db: DrizzleDB,
    private readonly purchaseReturnsService: PurchaseReturnsService,
    private readonly documentDispatchService: DocumentDispatchService,
  ) {}

  @Get()
  @CasbinAction('read')
  @ApiOperation({
    summary: 'List all purchase returns across all POs',
    description:
      'Retrieve a paginated or filtered list of purchase returns across all purchase orders.',
  })
  @ApiPaginatedResponse(GlobalPurchaseReturnDto)
  @ApiFieldMask()
  async findAll(@Query() query: PurchaseReturnListQueryDto) {
    return this.purchaseReturnsService.findGlobal(query);
  }

  @Get(':id')
  @CasbinAction('read')
  @ApiOperation({
    summary: 'Get Purchase Return',
    description: 'Retrieve details for a specific purchase return.',
  })
  @ApiOkResponse({ type: GlobalPurchaseReturnDto })
  async getPurchaseReturnById(@Param('id') id: string) {
    const [ret] = await this.db
      .select({
        returnId: purchaseOrderReturns.returnId,
        returnNumber: purchaseOrderReturns.returnNumber,
        stateCode: purchaseOrderReturns.stateCode,
        notes: purchaseOrderReturns.notes,
        createdBy: purchaseOrderReturns.createdBy,
        createdOn: purchaseOrderReturns.createdOn,
        modifiedOn: purchaseOrderReturns.modifiedOn,
        orderNumber: purchaseOrders.orderNumber,
        purchaseOrderId: purchaseOrders.purchaseOrderId,
        vendorId: suppliers.vendorId,
        vendorCode: suppliers.vendorNumber,
        vendorName: organizations.name,
        currencyCode: purchaseOrders.currencyCode,
        debitNoteId: purchaseDebitNotes.debitNoteId,
        debitNoteNumber: purchaseDebitNotes.debitNoteNumber,
        debitNoteState: purchaseDebitNotes.stateCode,
        debitNoteTotalAmount: sql<
          string | null
        >`(COALESCE(${purchaseDebitNotes.totalAmount}, 0) + COALESCE(${purchaseDebitNotes.taxAmount}, 0) - COALESCE(${purchaseDebitNotes.feeAmount}, 0))::text`,
      })
      .from(purchaseOrderReturns)
      .leftJoin(
        purchaseOrders,
        eq(
          purchaseOrderReturns.purchaseOrderId,
          purchaseOrders.purchaseOrderId,
        ),
      )
      .leftJoin(suppliers, eq(purchaseOrders.vendorId, suppliers.vendorId))
      .leftJoin(
        organizations,
        eq(suppliers.organizationId, organizations.organizationId),
      )
      .leftJoin(
        purchaseDebitNotes,
        eq(purchaseOrderReturns.returnId, purchaseDebitNotes.returnId),
      )
      .where(eq(purchaseOrderReturns.returnId, id))
      .limit(1);

    if (!ret) throw new NotFoundException('Purchase Return not found');

    const lines = await this.db
      .select({
        returnLineId: purchaseOrderReturnLines.returnLineId,
        returnId: purchaseOrderReturnLines.returnId,
        purchaseOrderLineId: purchaseOrderReturnLines.purchaseOrderLineId,
        quantityReturned: purchaseOrderReturnLines.quantityReturned,
        reason: purchaseOrderReturnLines.reason,
        returnFee: purchaseOrderReturnLines.returnFee,
        sourceBinId: purchaseOrderReturnLines.sourceBinId,
        sourceBinNumber: bins.binNumber,
        productId: purchaseOrderLineItems.productId,
        productNumber: products.productNumber,
        productDescription: purchaseOrderLineItems.productDescription,
        pricePerUnit: purchaseOrderLineItems.pricePerUnit,
        tax: purchaseOrderLineItems.tax,
      })
      .from(purchaseOrderReturnLines)
      .leftJoin(
        purchaseOrderLineItems,
        eq(
          purchaseOrderReturnLines.purchaseOrderLineId,
          purchaseOrderLineItems.purchaseOrderLineId,
        ),
      )
      .leftJoin(
        products,
        eq(purchaseOrderLineItems.productId, products.productId),
      )
      .leftJoin(bins, eq(purchaseOrderReturnLines.sourceBinId, bins.binId))
      .where(eq(purchaseOrderReturnLines.returnId, id));

    const shipments = await this.db
      .select()
      .from(purchaseOrderReturnShipments)
      .where(eq(purchaseOrderReturnShipments.returnId, id));

    const shipmentIds = shipments.map((s) => s.shipmentId);
    let shipmentLines: (typeof purchaseOrderReturnShipmentLines.$inferSelect)[] =
      [];
    if (shipmentIds.length > 0) {
      shipmentLines = await this.db
        .select()
        .from(purchaseOrderReturnShipmentLines)
        .where(
          inArray(purchaseOrderReturnShipmentLines.shipmentId, shipmentIds),
        );
    }

    const events = await this.db
      .select()
      .from(procurementEvents)
      .where(
        or(
          eq(procurementEvents.entityId, id),
          sql`${procurementEvents.payload}->>'returnId' = ${id}`,
        ),
      )
      .orderBy(desc(procurementEvents.createdOn));

    const debitNotes = await this.db
      .select({
        debitNoteId: purchaseDebitNotes.debitNoteId,
        debitNoteNumber: purchaseDebitNotes.debitNoteNumber,
        stateCode: purchaseDebitNotes.stateCode,
        createdOn: purchaseDebitNotes.createdOn,
        totalAmount: purchaseDebitNotes.totalAmount,
        taxAmount: purchaseDebitNotes.taxAmount,
        feeAmount: purchaseDebitNotes.feeAmount,
      })
      .from(purchaseDebitNotes)
      .where(eq(purchaseDebitNotes.returnId, id));

    return { ...ret, lines, shipments, shipmentLines, events, debitNotes };
  }

  @Post(':id/mark-resolved')
  @HttpCode(HttpStatus.OK)
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Mark Purchase Return as Resolved',
    description:
      'Marks a purchase return as resolved without issuing a debit note.',
  })
  @ApiOkResponse({ type: GlobalPurchaseReturnDto })
  @ApiBody({ type: ResolvePurchaseReturnDto, required: false })
  async markPurchaseReturnResolved(
    @Param('id') id: string,
    @Body() body?: ResolvePurchaseReturnDto,
  ) {
    return await this.purchaseReturnsService.resolveWithoutDebitNote(
      id,
      body?.notes,
      'finance',
    );
  }

  @Post(':id/email-document')
  @HttpCode(200)
  @CasbinAction('write')
  @ApiOperation({
    summary: 'Email Purchase Return Document',
    description:
      'Generates a PDF using the active purchase return template/hook and queues an email outbox message to the specified recipient.',
  })
  @ApiOkResponse({
    description: 'Email queued successfully.',
    schema: { type: 'object', properties: { success: { type: 'boolean' } } },
  })
  async emailDocument(
    @Param('id') id: string,
    @Body() dto: EmailDocumentDto,
    @AuthUser() user: JwtUser,
  ) {
    const [ret] = await this.db
      .select()
      .from(purchaseOrderReturns)
      .where(eq(purchaseOrderReturns.returnId, id))
      .limit(1);

    if (!ret) {
      throw new NotFoundException('Purchase Return not found');
    }

    const hookSlug = dto.hookSlug || 'purchase-return';

    return this.documentDispatchService.emailDocument(
      {
        targetId: dto.targetId || id,
        hookSlug,
        contextSlug: dto.contextSlug || DATA_SOURCE_CONTEXT.PURCHASE_RETURN,
        entityType: EntityType.PURCHASE_ORDER,
        entityId: ret.purchaseOrderId || id,
        emailAddress: dto.emailAddress,
        subject: dto.subject,
        body: dto.body,
        customPdfText: dto.customPdfText,
        fallbackFileName: `PurchaseReturn-${ret.returnNumber}.pdf`,
      },
      user,
    );
  }
}
