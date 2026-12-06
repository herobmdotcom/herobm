import {
  products as coreProducts,
  salesOrderReturnLines,
  salesOrderReturns,
} from '@herobm/db-schema';
import { RETURN_STATE, resolveProductUnitCost } from '@herobm/shared';
import Decimal from 'decimal.js';
import { type SQL, and, eq, sql } from 'drizzle-orm';
import type { DrizzleDB } from '../drizzle/drizzle.module';
import type { ValuationStrategy } from '../inventory/valuation';

export async function generateReturnNumber(db: DrizzleDB): Promise<string> {
  const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const prefix = `RET-${today}-`;
  const result = await db
    .select({ returnNumber: salesOrderReturns.returnNumber })
    .from(salesOrderReturns)
    .where(sql`${salesOrderReturns.returnNumber} LIKE ${prefix + '%'}`)
    .orderBy(sql`${salesOrderReturns.returnNumber} DESC`)
    .limit(1);
  const seq =
    result.length > 0
      ? parseInt(result[0].returnNumber.replace(prefix, ''), 10) + 1
      : 1;
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

export async function getAlreadyReturnedQty(
  db: DrizzleDB,
  salesOrderLineId: string,
  excludeReturnId?: string,
): Promise<number> {
  const query = db
    .select({
      total: sql<string>`COALESCE(SUM(${salesOrderReturnLines.quantityReturned}::numeric), 0)::text`,
    })
    .from(salesOrderReturnLines)
    .innerJoin(
      salesOrderReturns,
      eq(salesOrderReturnLines.returnId, salesOrderReturns.returnId),
    )
    .where(
      and(
        eq(salesOrderReturnLines.salesOrderLineId, salesOrderLineId),
        sql`${salesOrderReturns.stateCode} != ${RETURN_STATE.CANCELLED}`,
        excludeReturnId
          ? sql`${salesOrderReturns.returnId} != ${excludeReturnId}`
          : undefined,
      ),
    );

  const rows = await query;
  return new Decimal(rows[0]?.total ?? '0').toNumber();
}

export async function recalculateSalesReturnWac(
  innerTx: DrizzleDB,
  stockLines: { productId: string; quantity: number; unitCost?: string }[],
  productMap: Map<
    string,
    {
      productId: string;
      standardCost: string | null;
      weightedAverageCost: string | null;
      qoh: number;
    }
  >,
  valuationStrategy: ValuationStrategy,
): Promise<void> {
  for (const line of stockLines) {
    const product = productMap.get(line.productId);
    if (!product) continue;

    const unitCost = line.unitCost || resolveProductUnitCost(product);
    const productData = {
      ...product,
      standardCost: product.standardCost || '0',
      weightedAverageCost: product.weightedAverageCost || '0',
    };

    const valuation = valuationStrategy.onGoodsReceipt(
      productData,
      product.qoh,
      line.quantity,
      unitCost,
    );

    await innerTx
      .update(coreProducts)
      .set({ weightedAverageCost: valuation.newWeightedAverageCost })
      .where(eq(coreProducts.productId, product.productId));

    product.qoh += line.quantity;
    product.weightedAverageCost = valuation.newWeightedAverageCost;
  }
}

export function buildReturnRequiresCreditCondition(): SQL {
  return sql`(
    SELECT COALESCE(SUM(
      ROUND(
        GREATEST(0,
          GREATEST(0,
            COALESCE((
              SELECT SUM(sil.quantity_invoiced::numeric)
              FROM herobm_core.sales_invoice_lines sil
              JOIN herobm_core.sales_invoices si ON si.invoice_id = sil.invoice_id
              WHERE sil.sales_order_line_id = rl.sales_order_line_id
                AND si.sales_order_id = ${salesOrderReturns.salesOrderId}
            ), 0)
            - GREATEST(0,
                GREATEST(
                  COALESCE((
                    SELECT SUM(sl.quantity_shipped::numeric)
                    FROM herobm_core.sales_order_shipment_lines sl
                    JOIN herobm_core.sales_order_shipments s ON s.shipment_id = sl.shipment_id
                    WHERE sl.sales_order_line_id = rl.sales_order_line_id
                      AND s.sales_order_id = ${salesOrderReturns.salesOrderId}
                      AND s.state_code != 'cancelled'
                  ), 0),
                  COALESCE((
                    SELECT SUM(pk.quantity::numeric)
                    FROM herobm_core.sales_order_picks pk
                    WHERE pk.sales_order_line_id = rl.sales_order_line_id
                      AND pk.sales_order_id = ${salesOrderReturns.salesOrderId}
                      AND pk.state_code = 'shipped'
                  ), 0)
                ) - COALESCE(rl.quantity_returned::numeric, 0)
              )
          )
          - COALESCE((
              SELECT SUM(scnl.quantity_credited::numeric)
              FROM herobm_core.sales_credit_note_lines scnl
              JOIN herobm_core.sales_credit_notes scn ON scn.credit_note_id = scnl.credit_note_id
              WHERE scnl.sales_order_line_id = rl.sales_order_line_id
                AND scn.sales_order_id = ${salesOrderReturns.salesOrderId}
            ), 0)
        ) * COALESCE(sol.price_per_unit::numeric, 0) * (1 - LEAST(100, GREATEST(0, COALESCE(sol.discount_percentage::numeric, 0))) / 100),
        2
      )
    ), 0)
    FROM herobm_core.sales_order_return_lines rl
    JOIN herobm_core.sales_order_lines sol ON sol.sales_order_line_id = rl.sales_order_line_id
    WHERE rl.return_id = ${salesOrderReturns.returnId}
      AND rl.resolution = 'refund'
  ) > 0`;
}
