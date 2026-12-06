import type { HeroEventPayloadMap } from '@herobm/shared';
import type { SdkConfig } from '../config';
import type { SdkRequestInit } from '../mutator';
import {
  apiKeysControllerCreate,
  apiKeysControllerFindOne,
  apiKeysControllerList,
  apiKeysControllerRevoke,
  apiKeysControllerUpdate,
  customersControllerArchive,
  customersControllerBulkUpdate,
  customersControllerCreate,
  customersControllerEmailDocument,
  customersControllerFindAll,
  customersControllerFindOne,
  customersControllerGetAgedBalances,
  customersControllerGetCreditAssessment,
  customersControllerUnarchive,
  customersControllerUpdate,
  inventoryControllerAdjustStock,
  inventoryControllerFindAll,
  inventoryControllerFindAllLocations,
  inventoryControllerFindBins,
  inventoryControllerFindBinsByLocation,
  inventoryControllerFindByProductIds,
  inventoryControllerFindByProductIdsBulk,
  inventoryControllerGetEntryDetails,
  inventoryControllerGetLedger,
  inventoryControllerGetMovement,
  inventoryControllerGetPendingPutaway,
  inventoryControllerGetPutawayContext,
  inventoryControllerGetRestock,
  inventoryControllerGetTopography,
  inventoryControllerMoveStock,
  inventoryControllerPutaway,
  inventoryControllerQuarantineMove,
  invoiceDetailControllerAddInvoiceLine,
  invoiceDetailControllerAdminMarkPurchaseInvoicePaid,
  invoiceDetailControllerAdminMarkSalesInvoicePaid,
  invoiceDetailControllerAutoMatchPurchaseOrder,
  invoiceDetailControllerChangeInvoiceState,
  invoiceDetailControllerChangeSalesInvoiceState,
  invoiceDetailControllerCreateDraftInvoice,
  invoiceDetailControllerGetPurchaseBillDetails,
  invoiceDetailControllerGetPurchaseInvoicesGlobal,
  invoiceDetailControllerGetSalesInvoiceDetails,
  invoiceDetailControllerGetSalesInvoiceLines,
  invoiceDetailControllerGetSalesInvoicesGlobal,
  invoiceDetailControllerPostInvoice,
  invoiceDetailControllerRemoveInvoiceLine,
  invoiceDetailControllerResolveInvoiceLine,
  invoiceDetailControllerUnresolveInvoiceLine,
  invoiceDetailControllerUpdateInvoice,
  invoiceDetailControllerUpdateInvoiceLine,
  locationsControllerGetLocation,
  ordersControllerAddLine,
  ordersControllerArchive,
  ordersControllerChangeState,
  ordersControllerCreate,
  ordersControllerEmailDocument,
  ordersControllerFindAll,
  ordersControllerFindOne,
  ordersControllerFindOrderLines,
  ordersControllerFulfillDirectOrder,
  ordersControllerOverrideCreditHold,
  ordersControllerRemoveLine,
  ordersControllerReorderLines,
  ordersControllerTriggerTaxCalculation,
  ordersControllerUnarchive,
  ordersControllerUpdate,
  ordersControllerUpdateLine,
  productsControllerAddComponent,
  productsControllerArchive,
  productsControllerBulkUpdate,
  productsControllerCopy,
  productsControllerCreate,
  productsControllerFindAll,
  productsControllerFindOne,
  productsControllerGetComponents,
  productsControllerGetCostSummary,
  productsControllerRemoveComponent,
  productsControllerUnarchive,
  productsControllerUpdate,
  productsControllerUpdateComponent,
  purchaseInvoiceControllerGetPurchaseBills,
  purchaseOrdersControllerAddLine,
  purchaseOrdersControllerArchive,
  purchaseOrdersControllerChangeState,
  purchaseOrdersControllerCreate,
  purchaseOrdersControllerEmailDocument,
  purchaseOrdersControllerFindAll,
  purchaseOrdersControllerFindOne,
  purchaseOrdersControllerFindPendingLines,
  purchaseOrdersControllerFindReturnableLines,
  purchaseOrdersControllerRemoveLine,
  purchaseOrdersControllerReorderLines,
  purchaseOrdersControllerUnarchive,
  purchaseOrdersControllerUpdate,
  purchaseOrdersControllerUpdateLine,
  salesInvoiceControllerCreateSalesInvoice,
  salesInvoiceControllerGetSalesInvoices,
  webhooksControllerCreate,
  webhooksControllerFindOne,
  webhooksControllerList,
  webhooksControllerListDeliveries,
  webhooksControllerListEvents,
  webhooksControllerRemove,
  webhooksControllerReplayDelivery,
  webhooksControllerRotateSecret,
  webhooksControllerTestWebhook,
  webhooksControllerUpdate,
} from '../endpoints';
import type {
  AddProductComponentDto,
  AdjustStockDto,
  ApiKeysControllerFindOneParams,
  ApiKeysControllerListParams,
  AutoMatchPurchaseOrderDto,
  BulkUpdateCustomersDto,
  BulkUpdateProductsDto,
  ChangeInvoiceStateDto,
  ChangeOrderStateDto,
  ChangeStateDto,
  CopyProductDto,
  CreateApiKeyDto,
  CreateCustomerDto,
  CreateOrderDto,
  CreateOrderLineDto,
  CreateProductDto,
  CreatePurchaseOrderDto,
  CreatePurchaseOrderLineDto,
  CreateSalesInvoiceDto,
  CreateStandaloneInvoiceDto,
  CreateWebhookDto,
  CustomersControllerFindAllParams,
  CustomersControllerFindOneParams,
  CustomersControllerGetAgedBalancesParams,
  CustomersControllerGetCreditAssessmentParams,
  EmailDocumentDto,
  FindByProductIdsBulkDto,
  FulfillDirectOrderDto,
  InventoryControllerFindAllLocationsParams,
  InventoryControllerFindAllParams,
  InventoryControllerFindBinsByLocationParams,
  InventoryControllerFindBinsParams,
  InventoryControllerFindByProductIdsParams,
  InventoryControllerGetEntryDetailsParams,
  InventoryControllerGetLedgerParams,
  InventoryControllerGetMovementParams,
  InventoryControllerGetPendingPutawayParams,
  InventoryControllerGetPutawayContextParams,
  InventoryControllerGetRestockParams,
  InventoryControllerGetTopographyParams,
  InvoiceDetailControllerGetPurchaseBillDetailsParams,
  InvoiceDetailControllerGetPurchaseInvoicesGlobalParams,
  InvoiceDetailControllerGetSalesInvoiceDetailsParams,
  InvoiceDetailControllerGetSalesInvoiceLinesParams,
  InvoiceDetailControllerGetSalesInvoicesGlobalParams,
  LocationsControllerGetLocationParams,
  MoveStockDto,
  OrdersControllerFindAllParams,
  OrdersControllerFindOneParams,
  OrdersControllerFindOrderLinesParams,
  OverrideCreditHoldDto,
  ProductsControllerFindAllParams,
  ProductsControllerFindOneParams,
  ProductsControllerGetComponentsParams,
  ProductsControllerGetCostSummaryParams,
  PurchaseInvoiceControllerGetPurchaseBillsParams,
  PurchaseOrdersControllerFindAllParams,
  PurchaseOrdersControllerFindOneParams,
  PurchaseOrdersControllerFindPendingLinesParams,
  PurchaseOrdersControllerFindReturnableLinesParams,
  PutawayBulkDto,
  QuarantineMoveDto,
  ReorderOrderLinesDto,
  ReorderPurchaseOrderLinesDto,
  ReplayWebhookDeliveryDto,
  ResolveInvoiceLineDto,
  RotateWebhookSecretDto,
  SalesInvoiceControllerGetSalesInvoicesParams,
  TestWebhookDto,
  UpdateApiKeyDto,
  UpdateCustomerDto,
  UpdateInvoiceLineDto,
  UpdateOrderDto,
  UpdateOrderLineDto,
  UpdateProductComponentDto,
  UpdateProductDto,
  UpdatePurchaseInvoiceDto,
  UpdatePurchaseOrderDto,
  UpdatePurchaseOrderLineDto,
  UpdateWebhookDto,
  WebhooksControllerFindOneParams,
  WebhooksControllerListDeliveriesParams,
  WebhooksControllerListEventsParams,
  WebhooksControllerListParams,
} from '../model';
import { Handler, WebhookReceiver } from './WebhookReceiver';

export interface HeroBMConfig {
  apiKey?: string;
  baseUrl?: string;
  webhookSecret?: string;
  webhookPreviousSecret?: string;
  webhookToleranceSeconds?: number;
  webhookRequireTimestamp?: boolean;
}

export interface HeroBMEventsClient {
  on<K extends keyof HeroEventPayloadMap>(
    eventType: K,
    handler: Handler<HeroEventPayloadMap[K]>,
  ): void;
  on<T = unknown>(eventType: string, handler: Handler<T>): void;
  publish(type: string, payload: unknown): Promise<unknown>;
}

export interface HeroBMCustomersClient {
  list(params?: CustomersControllerFindAllParams, options?: SdkRequestInit): ReturnType<typeof customersControllerFindAll>;
  get(id: string, params?: CustomersControllerFindOneParams, options?: SdkRequestInit): ReturnType<typeof customersControllerFindOne>;
  create(dto: CreateCustomerDto, options?: SdkRequestInit): ReturnType<typeof customersControllerCreate>;
  update(id: string, dto: UpdateCustomerDto, options?: SdkRequestInit): ReturnType<typeof customersControllerUpdate>;
  bulkUpdate(dto: BulkUpdateCustomersDto, options?: SdkRequestInit): ReturnType<typeof customersControllerBulkUpdate>;
  archive(id: string, options?: SdkRequestInit): ReturnType<typeof customersControllerArchive>;
  unarchive(id: string, options?: SdkRequestInit): ReturnType<typeof customersControllerUnarchive>;
  getAgedBalances(params?: CustomersControllerGetAgedBalancesParams, options?: SdkRequestInit): ReturnType<typeof customersControllerGetAgedBalances>;
  getCreditAssessment(id: string, params?: CustomersControllerGetCreditAssessmentParams, options?: SdkRequestInit): ReturnType<typeof customersControllerGetCreditAssessment>;
  emailDocument(id: string, dto: EmailDocumentDto, options?: SdkRequestInit): ReturnType<typeof customersControllerEmailDocument>;
}

export interface HeroBMSalesOrdersClient {
  list(params?: OrdersControllerFindAllParams, options?: SdkRequestInit): ReturnType<typeof ordersControllerFindAll>;
  get(id: string, params?: OrdersControllerFindOneParams, options?: SdkRequestInit): ReturnType<typeof ordersControllerFindOne>;
  create(dto: CreateOrderDto, options?: SdkRequestInit): ReturnType<typeof ordersControllerCreate>;
  update(id: string, dto: UpdateOrderDto, options?: SdkRequestInit): ReturnType<typeof ordersControllerUpdate>;
  changeState(id: string, dto: ChangeOrderStateDto, options?: SdkRequestInit): ReturnType<typeof ordersControllerChangeState>;
  archive(id: string, options?: SdkRequestInit): ReturnType<typeof ordersControllerArchive>;
  unarchive(id: string, options?: SdkRequestInit): ReturnType<typeof ordersControllerUnarchive>;
  listLines(params?: OrdersControllerFindOrderLinesParams, options?: SdkRequestInit): ReturnType<typeof ordersControllerFindOrderLines>;
  addLine(id: string, dto: CreateOrderLineDto, options?: SdkRequestInit): ReturnType<typeof ordersControllerAddLine>;
  updateLine(id: string, lineId: string, dto: UpdateOrderLineDto, options?: SdkRequestInit): ReturnType<typeof ordersControllerUpdateLine>;
  removeLine(id: string, lineId: string, options?: SdkRequestInit): ReturnType<typeof ordersControllerRemoveLine>;
  reorderLines(id: string, dto: ReorderOrderLinesDto, options?: SdkRequestInit): ReturnType<typeof ordersControllerReorderLines>;
  fulfillDirect(id: string, dto: FulfillDirectOrderDto, options?: SdkRequestInit): ReturnType<typeof ordersControllerFulfillDirectOrder>;
  overrideCreditHold(id: string, dto: OverrideCreditHoldDto, options?: SdkRequestInit): ReturnType<typeof ordersControllerOverrideCreditHold>;
  triggerTaxCalculation(id: string, options?: SdkRequestInit): ReturnType<typeof ordersControllerTriggerTaxCalculation>;
  emailDocument(id: string, dto: EmailDocumentDto, options?: SdkRequestInit): ReturnType<typeof ordersControllerEmailDocument>;
}

export interface HeroBMPurchaseOrdersClient {
  list(params?: PurchaseOrdersControllerFindAllParams, options?: SdkRequestInit): ReturnType<typeof purchaseOrdersControllerFindAll>;
  get(id: string, params?: PurchaseOrdersControllerFindOneParams, options?: SdkRequestInit): ReturnType<typeof purchaseOrdersControllerFindOne>;
  create(dto: CreatePurchaseOrderDto, options?: SdkRequestInit): ReturnType<typeof purchaseOrdersControllerCreate>;
  update(id: string, dto: UpdatePurchaseOrderDto, options?: SdkRequestInit): ReturnType<typeof purchaseOrdersControllerUpdate>;
  changeState(id: string, dto: ChangeStateDto, options?: SdkRequestInit): ReturnType<typeof purchaseOrdersControllerChangeState>;
  archive(id: string, options?: SdkRequestInit): ReturnType<typeof purchaseOrdersControllerArchive>;
  unarchive(id: string, options?: SdkRequestInit): ReturnType<typeof purchaseOrdersControllerUnarchive>;
  addLine(id: string, dto: CreatePurchaseOrderLineDto, options?: SdkRequestInit): ReturnType<typeof purchaseOrdersControllerAddLine>;
  updateLine(id: string, lineId: string, dto: UpdatePurchaseOrderLineDto, options?: SdkRequestInit): ReturnType<typeof purchaseOrdersControllerUpdateLine>;
  removeLine(id: string, lineId: string, options?: SdkRequestInit): ReturnType<typeof purchaseOrdersControllerRemoveLine>;
  reorderLines(id: string, dto: ReorderPurchaseOrderLinesDto, options?: SdkRequestInit): ReturnType<typeof purchaseOrdersControllerReorderLines>;
  findPendingLines(params?: PurchaseOrdersControllerFindPendingLinesParams, options?: SdkRequestInit): ReturnType<typeof purchaseOrdersControllerFindPendingLines>;
  findReturnableLines(params: PurchaseOrdersControllerFindReturnableLinesParams, options?: SdkRequestInit): ReturnType<typeof purchaseOrdersControllerFindReturnableLines>;
  emailDocument(id: string, dto: EmailDocumentDto, options?: SdkRequestInit): ReturnType<typeof purchaseOrdersControllerEmailDocument>;
}

export interface HeroBMInvoicesClient {
  listSales(params?: InvoiceDetailControllerGetSalesInvoicesGlobalParams, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerGetSalesInvoicesGlobal>;
  getSales(id: string, params?: InvoiceDetailControllerGetSalesInvoiceDetailsParams, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerGetSalesInvoiceDetails>;
  listSalesForOrder(orderId: string, params?: SalesInvoiceControllerGetSalesInvoicesParams, options?: SdkRequestInit): ReturnType<typeof salesInvoiceControllerGetSalesInvoices>;
  createFromSalesOrder(orderId: string, dto: CreateSalesInvoiceDto, options?: SdkRequestInit): ReturnType<typeof salesInvoiceControllerCreateSalesInvoice>;
  listSalesLines(params?: InvoiceDetailControllerGetSalesInvoiceLinesParams, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerGetSalesInvoiceLines>;
  changeSalesState(id: string, dto: ChangeInvoiceStateDto, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerChangeSalesInvoiceState>;
  adminMarkSalesPaid(id: string, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerAdminMarkSalesInvoicePaid>;
  listPurchase(params?: InvoiceDetailControllerGetPurchaseInvoicesGlobalParams, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerGetPurchaseInvoicesGlobal>;
  getPurchase(id: string, params?: InvoiceDetailControllerGetPurchaseBillDetailsParams, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerGetPurchaseBillDetails>;
  listPurchaseForOrder(orderId: string, params?: PurchaseInvoiceControllerGetPurchaseBillsParams, options?: SdkRequestInit): ReturnType<typeof purchaseInvoiceControllerGetPurchaseBills>;
  createPurchaseDraft(dto: CreateStandaloneInvoiceDto, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerCreateDraftInvoice>;
  updatePurchase(id: string, dto: UpdatePurchaseInvoiceDto, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerUpdateInvoice>;
  postPurchase(id: string, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerPostInvoice>;
  changePurchaseState(id: string, dto: ChangeInvoiceStateDto, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerChangeInvoiceState>;
  adminMarkPurchasePaid(id: string, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerAdminMarkPurchaseInvoicePaid>;
  addPurchaseLine(id: string, dto: UpdateInvoiceLineDto, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerAddInvoiceLine>;
  updatePurchaseLine(id: string, lineId: string, dto: UpdateInvoiceLineDto, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerUpdateInvoiceLine>;
  removePurchaseLine(id: string, lineId: string, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerRemoveInvoiceLine>;
  resolvePurchaseLine(lineId: string, dto: ResolveInvoiceLineDto, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerResolveInvoiceLine>;
  unresolvePurchaseLine(lineId: string, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerUnresolveInvoiceLine>;
  autoMatchPurchaseOrder(id: string, dto: AutoMatchPurchaseOrderDto, options?: SdkRequestInit): ReturnType<typeof invoiceDetailControllerAutoMatchPurchaseOrder>;
}

export interface HeroBMProductsClient {
  list(params?: ProductsControllerFindAllParams, options?: SdkRequestInit): ReturnType<typeof productsControllerFindAll>;
  get(id: string, params?: ProductsControllerFindOneParams, options?: SdkRequestInit): ReturnType<typeof productsControllerFindOne>;
  create(dto: CreateProductDto, options?: SdkRequestInit): ReturnType<typeof productsControllerCreate>;
  update(id: string, dto: UpdateProductDto, options?: SdkRequestInit): ReturnType<typeof productsControllerUpdate>;
  bulkUpdate(dto: BulkUpdateProductsDto, options?: SdkRequestInit): ReturnType<typeof productsControllerBulkUpdate>;
  copy(id: string, dto?: CopyProductDto, options?: SdkRequestInit): ReturnType<typeof productsControllerCopy>;
  archive(id: string, options?: SdkRequestInit): ReturnType<typeof productsControllerArchive>;
  unarchive(id: string, options?: SdkRequestInit): ReturnType<typeof productsControllerUnarchive>;
  getCostSummary(id: string, params?: ProductsControllerGetCostSummaryParams, options?: SdkRequestInit): ReturnType<typeof productsControllerGetCostSummary>;
  getComponents(id: string, params?: ProductsControllerGetComponentsParams, options?: SdkRequestInit): ReturnType<typeof productsControllerGetComponents>;
  addComponent(id: string, dto: AddProductComponentDto, options?: SdkRequestInit): ReturnType<typeof productsControllerAddComponent>;
  updateComponent(id: string, componentId: string, dto: UpdateProductComponentDto, options?: SdkRequestInit): ReturnType<typeof productsControllerUpdateComponent>;
  removeComponent(id: string, componentId: string, options?: SdkRequestInit): ReturnType<typeof productsControllerRemoveComponent>;
}

export interface HeroBMInventoryClient {
  list(params?: InventoryControllerFindAllParams, options?: SdkRequestInit): ReturnType<typeof inventoryControllerFindAll>;
  findByProductIds(params?: InventoryControllerFindByProductIdsParams, options?: SdkRequestInit): ReturnType<typeof inventoryControllerFindByProductIds>;
  findByProductIdsBulk(dto: FindByProductIdsBulkDto, options?: SdkRequestInit): ReturnType<typeof inventoryControllerFindByProductIdsBulk>;
  listBins(params?: InventoryControllerFindBinsParams, options?: SdkRequestInit): ReturnType<typeof inventoryControllerFindBins>;
  listLocations(params?: InventoryControllerFindAllLocationsParams, options?: SdkRequestInit): ReturnType<typeof inventoryControllerFindAllLocations>;
  getLocation(id: string, params?: LocationsControllerGetLocationParams, options?: SdkRequestInit): ReturnType<typeof locationsControllerGetLocation>;
  listBinsByLocation(id: string, params?: InventoryControllerFindBinsByLocationParams, options?: SdkRequestInit): ReturnType<typeof inventoryControllerFindBinsByLocation>;
  getTopography(params?: InventoryControllerGetTopographyParams, options?: SdkRequestInit): ReturnType<typeof inventoryControllerGetTopography>;
  listLedger(params?: InventoryControllerGetLedgerParams, options?: SdkRequestInit): ReturnType<typeof inventoryControllerGetLedger>;
  getEntryDetails(id: string, params?: InventoryControllerGetEntryDetailsParams, options?: SdkRequestInit): ReturnType<typeof inventoryControllerGetEntryDetails>;
  getRestock(params?: InventoryControllerGetRestockParams, options?: SdkRequestInit): ReturnType<typeof inventoryControllerGetRestock>;
  getMovement(params?: InventoryControllerGetMovementParams, options?: SdkRequestInit): ReturnType<typeof inventoryControllerGetMovement>;
  getPendingPutaway(params?: InventoryControllerGetPendingPutawayParams, options?: SdkRequestInit): ReturnType<typeof inventoryControllerGetPendingPutaway>;
  getPutawayContext(params: InventoryControllerGetPutawayContextParams, options?: SdkRequestInit): ReturnType<typeof inventoryControllerGetPutawayContext>;
  putaway(dto: PutawayBulkDto, options?: SdkRequestInit): ReturnType<typeof inventoryControllerPutaway>;
  moveStock(dto: MoveStockDto, options?: SdkRequestInit): ReturnType<typeof inventoryControllerMoveStock>;
  quarantineMove(dto: QuarantineMoveDto, options?: SdkRequestInit): ReturnType<typeof inventoryControllerQuarantineMove>;
  adjustStock(dto: AdjustStockDto, options?: SdkRequestInit): ReturnType<typeof inventoryControllerAdjustStock>;
}

export interface HeroBMApiKeysClient {
  list(params?: ApiKeysControllerListParams, options?: SdkRequestInit): ReturnType<typeof apiKeysControllerList>;
  get(id: string, params?: ApiKeysControllerFindOneParams, options?: SdkRequestInit): ReturnType<typeof apiKeysControllerFindOne>;
  create(dto: CreateApiKeyDto, options?: SdkRequestInit): ReturnType<typeof apiKeysControllerCreate>;
  update(id: string, dto: UpdateApiKeyDto, options?: SdkRequestInit): ReturnType<typeof apiKeysControllerUpdate>;
  revoke(id: string, options?: SdkRequestInit): ReturnType<typeof apiKeysControllerRevoke>;
}

export type HeroBMWebhooksClient = WebhookReceiver & {
  list(params?: WebhooksControllerListParams, options?: SdkRequestInit): ReturnType<typeof webhooksControllerList>;
  get(id: string, params?: WebhooksControllerFindOneParams, options?: SdkRequestInit): ReturnType<typeof webhooksControllerFindOne>;
  create(dto: CreateWebhookDto, options?: SdkRequestInit): ReturnType<typeof webhooksControllerCreate>;
  update(id: string, dto: UpdateWebhookDto, options?: SdkRequestInit): ReturnType<typeof webhooksControllerUpdate>;
  delete(id: string, options?: SdkRequestInit): ReturnType<typeof webhooksControllerRemove>;
  test(id: string, dto?: TestWebhookDto, options?: SdkRequestInit): ReturnType<typeof webhooksControllerTestWebhook>;
  rotateSecret(id: string, dto?: RotateWebhookSecretDto, options?: SdkRequestInit): ReturnType<typeof webhooksControllerRotateSecret>;
  listDeliveries(id: string, params?: WebhooksControllerListDeliveriesParams, options?: SdkRequestInit): ReturnType<typeof webhooksControllerListDeliveries>;
  replayDelivery(id: string, deliveryId: string, dto?: ReplayWebhookDeliveryDto, options?: SdkRequestInit): ReturnType<typeof webhooksControllerReplayDelivery>;
  listEvents(params?: WebhooksControllerListEventsParams, options?: SdkRequestInit): ReturnType<typeof webhooksControllerListEvents>;
};

export class HeroBM {
  private apiKey?: string;
  private baseUrl: string;
  private readonly clientConfig: SdkConfig;
  public webhooks: HeroBMWebhooksClient;
  public events: HeroBMEventsClient;
  public customers: HeroBMCustomersClient;
  public salesOrders: HeroBMSalesOrdersClient;
  public purchaseOrders: HeroBMPurchaseOrdersClient;
  public invoices: HeroBMInvoicesClient;
  public products: HeroBMProductsClient;
  public inventory: HeroBMInventoryClient;
  public apiKeys: HeroBMApiKeysClient;

  constructor(config: HeroBMConfig) {
    this.apiKey = config.apiKey;
    this.baseUrl = (config.baseUrl || 'http://localhost:3001').replace(/\/+$/, '');
    this.clientConfig = {
      baseUrl: this.baseUrl,
      getToken: () => null,
      getApiKey: () => this.apiKey ?? null,
      onUnauthorized: () => {},
      onError: () => {},
    };

    // Initialize the webhook receiver internally and attach typed Webhook API methods
    const receiver = new WebhookReceiver({
      secret: config.webhookSecret || '',
      previousSecret: config.webhookPreviousSecret,
      toleranceSeconds: config.webhookToleranceSeconds,
      requireTimestamp: config.webhookRequireTimestamp,
    });

    this.webhooks = Object.assign(receiver, {
      list: (params?: WebhooksControllerListParams, options?: SdkRequestInit) =>
        webhooksControllerList(params, this.requestOptions(options)),
      get: (id: string, params?: WebhooksControllerFindOneParams, options?: SdkRequestInit) =>
        webhooksControllerFindOne(id, params, this.requestOptions(options)),
      create: (dto: CreateWebhookDto, options?: SdkRequestInit) =>
        webhooksControllerCreate(dto, this.requestOptions(options)),
      update: (id: string, dto: UpdateWebhookDto, options?: SdkRequestInit) =>
        webhooksControllerUpdate(id, dto, this.requestOptions(options)),
      delete: (id: string, options?: SdkRequestInit) =>
        webhooksControllerRemove(id, this.requestOptions(options)),
      test: (id: string, dto: TestWebhookDto = {}, options?: SdkRequestInit) =>
        webhooksControllerTestWebhook(id, dto, this.requestOptions(options)),
      rotateSecret: (id: string, dto: RotateWebhookSecretDto = {}, options?: SdkRequestInit) =>
        webhooksControllerRotateSecret(id, dto, this.requestOptions(options)),
      listDeliveries: (id: string, params?: WebhooksControllerListDeliveriesParams, options?: SdkRequestInit) =>
        webhooksControllerListDeliveries(id, params, this.requestOptions(options)),
      replayDelivery: (id: string, deliveryId: string, dto: ReplayWebhookDeliveryDto = {}, options?: SdkRequestInit) =>
        webhooksControllerReplayDelivery(id, deliveryId, dto, this.requestOptions(options)),
      listEvents: (params?: WebhooksControllerListEventsParams, options?: SdkRequestInit) =>
        webhooksControllerListEvents(params, this.requestOptions(options)),
    });

    const webhooks = this.webhooks;
    this.events = {
      /**
       * Listen to an incoming webhook event.
       */
      on: <T = unknown>(eventType: string, handler: Handler<T>) => {
        webhooks.on(eventType, handler);
      },

      /**
       * Publishes an event to the backend message queue (via outbox).
       */
      publish: async (type: string, payload: unknown) => {
        if (!this.apiKey) {
          throw new Error('API Key is required to publish events.');
        }
        const publishUrl = this.baseUrl.endsWith('/api')
          ? `${this.baseUrl}/events/publish`
          : `${this.baseUrl}/api/events/publish`;
        const response = await fetch(publishUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': this.apiKey,
          },
          body: JSON.stringify({ type, payload }),
        });

        if (!response.ok) {
          let errorMsg = response.statusText;
          try {
            const body = await response.json();
            if (body.message) errorMsg = body.message;
          } catch {
            // ignore non-json error body
          }
          throw new Error(
            `Failed to publish event: ${response.status} ${errorMsg}`,
          );
        }

        return response.json();
      },
    };

    this.customers = {
      list: (params, options) => customersControllerFindAll(params, this.requestOptions(options)),
      get: (id, params, options) => customersControllerFindOne(id, params, this.requestOptions(options)),
      create: (dto, options) => customersControllerCreate(dto, this.requestOptions(options)),
      update: (id, dto, options) => customersControllerUpdate(id, dto, this.requestOptions(options)),
      bulkUpdate: (dto, options) => customersControllerBulkUpdate(dto, this.requestOptions(options)),
      archive: (id, options) => customersControllerArchive(id, this.requestOptions(options)),
      unarchive: (id, options) => customersControllerUnarchive(id, this.requestOptions(options)),
      getAgedBalances: (params, options) => customersControllerGetAgedBalances(params, this.requestOptions(options)),
      getCreditAssessment: (id, params, options) => customersControllerGetCreditAssessment(id, params, this.requestOptions(options)),
      emailDocument: (id, dto, options) => customersControllerEmailDocument(id, dto, this.requestOptions(options)),
    };

    this.salesOrders = {
      list: (params, options) => ordersControllerFindAll(params, this.requestOptions(options)),
      get: (id, params, options) => ordersControllerFindOne(id, params, this.requestOptions(options)),
      create: (dto, options) => ordersControllerCreate(dto, this.requestOptions(options)),
      update: (id, dto, options) => ordersControllerUpdate(id, dto, this.requestOptions(options)),
      changeState: (id, dto, options) => ordersControllerChangeState(id, dto, this.requestOptions(options)),
      archive: (id, options) => ordersControllerArchive(id, this.requestOptions(options)),
      unarchive: (id, options) => ordersControllerUnarchive(id, this.requestOptions(options)),
      listLines: (params, options) => ordersControllerFindOrderLines(params, this.requestOptions(options)),
      addLine: (id, dto, options) => ordersControllerAddLine(id, dto, this.requestOptions(options)),
      updateLine: (id, lineId, dto, options) => ordersControllerUpdateLine(id, lineId, dto, this.requestOptions(options)),
      removeLine: (id, lineId, options) => ordersControllerRemoveLine(id, lineId, this.requestOptions(options)),
      reorderLines: (id, dto, options) => ordersControllerReorderLines(id, dto, this.requestOptions(options)),
      fulfillDirect: (id, dto, options) => ordersControllerFulfillDirectOrder(id, dto, this.requestOptions(options)),
      overrideCreditHold: (id, dto, options) => ordersControllerOverrideCreditHold(id, dto, this.requestOptions(options)),
      triggerTaxCalculation: (id, options) => ordersControllerTriggerTaxCalculation(id, this.requestOptions(options)),
      emailDocument: (id, dto, options) => ordersControllerEmailDocument(id, dto, this.requestOptions(options)),
    };

    this.purchaseOrders = {
      list: (params, options) => purchaseOrdersControllerFindAll(params, this.requestOptions(options)),
      get: (id, params, options) => purchaseOrdersControllerFindOne(id, params, this.requestOptions(options)),
      create: (dto, options) => purchaseOrdersControllerCreate(dto, this.requestOptions(options)),
      update: (id, dto, options) => purchaseOrdersControllerUpdate(id, dto, this.requestOptions(options)),
      changeState: (id, dto, options) => purchaseOrdersControllerChangeState(id, dto, this.requestOptions(options)),
      archive: (id, options) => purchaseOrdersControllerArchive(id, this.requestOptions(options)),
      unarchive: (id, options) => purchaseOrdersControllerUnarchive(id, this.requestOptions(options)),
      addLine: (id, dto, options) => purchaseOrdersControllerAddLine(id, dto, this.requestOptions(options)),
      updateLine: (id, lineId, dto, options) => purchaseOrdersControllerUpdateLine(id, lineId, dto, this.requestOptions(options)),
      removeLine: (id, lineId, options) => purchaseOrdersControllerRemoveLine(id, lineId, this.requestOptions(options)),
      reorderLines: (id, dto, options) => purchaseOrdersControllerReorderLines(id, dto, this.requestOptions(options)),
      findPendingLines: (params, options) => purchaseOrdersControllerFindPendingLines(params, this.requestOptions(options)),
      findReturnableLines: (params, options) => purchaseOrdersControllerFindReturnableLines(params, this.requestOptions(options)),
      emailDocument: (id, dto, options) => purchaseOrdersControllerEmailDocument(id, dto, this.requestOptions(options)),
    };

    this.invoices = {
      listSales: (params, options) => invoiceDetailControllerGetSalesInvoicesGlobal(params, this.requestOptions(options)),
      getSales: (id, params, options) => invoiceDetailControllerGetSalesInvoiceDetails(id, params, this.requestOptions(options)),
      listSalesForOrder: (orderId, params, options) => salesInvoiceControllerGetSalesInvoices(orderId, params, this.requestOptions(options)),
      createFromSalesOrder: (orderId, dto, options) => salesInvoiceControllerCreateSalesInvoice(orderId, dto, this.requestOptions(options)),
      listSalesLines: (params, options) => invoiceDetailControllerGetSalesInvoiceLines(params, this.requestOptions(options)),
      changeSalesState: (id, dto, options) => invoiceDetailControllerChangeSalesInvoiceState(id, dto, this.requestOptions(options)),
      adminMarkSalesPaid: (id, options) => invoiceDetailControllerAdminMarkSalesInvoicePaid(id, this.requestOptions(options)),
      listPurchase: (params, options) => invoiceDetailControllerGetPurchaseInvoicesGlobal(params, this.requestOptions(options)),
      getPurchase: (id, params, options) => invoiceDetailControllerGetPurchaseBillDetails(id, params, this.requestOptions(options)),
      listPurchaseForOrder: (orderId, params, options) => purchaseInvoiceControllerGetPurchaseBills(orderId, params, this.requestOptions(options)),
      createPurchaseDraft: (dto, options) => invoiceDetailControllerCreateDraftInvoice(dto, this.requestOptions(options)),
      updatePurchase: (id, dto, options) => invoiceDetailControllerUpdateInvoice(id, dto, this.requestOptions(options)),
      postPurchase: (id, options) => invoiceDetailControllerPostInvoice(id, this.requestOptions(options)),
      changePurchaseState: (id, dto, options) => invoiceDetailControllerChangeInvoiceState(id, dto, this.requestOptions(options)),
      adminMarkPurchasePaid: (id, options) => invoiceDetailControllerAdminMarkPurchaseInvoicePaid(id, this.requestOptions(options)),
      addPurchaseLine: (id, dto, options) => invoiceDetailControllerAddInvoiceLine(id, dto, this.requestOptions(options)),
      updatePurchaseLine: (id, lineId, dto, options) => invoiceDetailControllerUpdateInvoiceLine(id, lineId, dto, this.requestOptions(options)),
      removePurchaseLine: (id, lineId, options) => invoiceDetailControllerRemoveInvoiceLine(id, lineId, this.requestOptions(options)),
      resolvePurchaseLine: (lineId, dto, options) => invoiceDetailControllerResolveInvoiceLine(lineId, dto, this.requestOptions(options)),
      unresolvePurchaseLine: (lineId, options) => invoiceDetailControllerUnresolveInvoiceLine(lineId, this.requestOptions(options)),
      autoMatchPurchaseOrder: (id, dto, options) => invoiceDetailControllerAutoMatchPurchaseOrder(id, dto, this.requestOptions(options)),
    };

    this.products = {
      list: (params, options) => productsControllerFindAll(params, this.requestOptions(options)),
      get: (id, params, options) => productsControllerFindOne(id, params, this.requestOptions(options)),
      create: (dto, options) => productsControllerCreate(dto, this.requestOptions(options)),
      update: (id, dto, options) => productsControllerUpdate(id, dto, this.requestOptions(options)),
      bulkUpdate: (dto, options) => productsControllerBulkUpdate(dto, this.requestOptions(options)),
      copy: (id, dto, options) => productsControllerCopy(id, dto, this.requestOptions(options)),
      archive: (id, options) => productsControllerArchive(id, this.requestOptions(options)),
      unarchive: (id, options) => productsControllerUnarchive(id, this.requestOptions(options)),
      getCostSummary: (id, params, options) => productsControllerGetCostSummary(id, params, this.requestOptions(options)),
      getComponents: (id, params, options) => productsControllerGetComponents(id, params, this.requestOptions(options)),
      addComponent: (id, dto, options) => productsControllerAddComponent(id, dto, this.requestOptions(options)),
      updateComponent: (id, componentId, dto, options) => productsControllerUpdateComponent(id, componentId, dto, this.requestOptions(options)),
      removeComponent: (id, componentId, options) => productsControllerRemoveComponent(id, componentId, this.requestOptions(options)),
    };

    this.inventory = {
      list: (params, options) => inventoryControllerFindAll(params, this.requestOptions(options)),
      findByProductIds: (params, options) => inventoryControllerFindByProductIds(params, this.requestOptions(options)),
      findByProductIdsBulk: (dto, options) => inventoryControllerFindByProductIdsBulk(dto, this.requestOptions(options)),
      listBins: (params, options) => inventoryControllerFindBins(params, this.requestOptions(options)),
      listLocations: (params, options) => inventoryControllerFindAllLocations(params, this.requestOptions(options)),
      getLocation: (id, params, options) => locationsControllerGetLocation(id, params, this.requestOptions(options)),
      listBinsByLocation: (id, params, options) => inventoryControllerFindBinsByLocation(id, params, this.requestOptions(options)),
      getTopography: (params, options) => inventoryControllerGetTopography(params, this.requestOptions(options)),
      listLedger: (params, options) => inventoryControllerGetLedger(params, this.requestOptions(options)),
      getEntryDetails: (id, params, options) => inventoryControllerGetEntryDetails(id, params, this.requestOptions(options)),
      getRestock: (params, options) => inventoryControllerGetRestock(params, this.requestOptions(options)),
      getMovement: (params, options) => inventoryControllerGetMovement(params, this.requestOptions(options)),
      getPendingPutaway: (params, options) => inventoryControllerGetPendingPutaway(params, this.requestOptions(options)),
      getPutawayContext: (params, options) => inventoryControllerGetPutawayContext(params, this.requestOptions(options)),
      putaway: (dto, options) => inventoryControllerPutaway(dto, this.requestOptions(options)),
      moveStock: (dto, options) => inventoryControllerMoveStock(dto, this.requestOptions(options)),
      quarantineMove: (dto, options) => inventoryControllerQuarantineMove(dto, this.requestOptions(options)),
      adjustStock: (dto, options) => inventoryControllerAdjustStock(dto, this.requestOptions(options)),
    };

    this.apiKeys = {
      list: (params, options) => apiKeysControllerList(params, this.requestOptions(options)),
      get: (id, params, options) => apiKeysControllerFindOne(id, params, this.requestOptions(options)),
      create: (dto, options) => apiKeysControllerCreate(dto, this.requestOptions(options)),
      update: (id, dto, options) => apiKeysControllerUpdate(id, dto, this.requestOptions(options)),
      revoke: (id, options) => apiKeysControllerRevoke(id, this.requestOptions(options)),
    };
  }

  private requestOptions(options?: SdkRequestInit): SdkRequestInit {
    return {
      ...options,
      sdkConfig: {
        ...this.clientConfig,
        ...options?.sdkConfig,
      },
    };
  }
}
