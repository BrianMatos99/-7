import type { QueuedOperation } from '../lib/syncQueue';
import type {
  AssemblyType,
  AuditActionType,
  CashRegisterSession,
  Customer,
  FiscalType,
  LensType,
  PaymentMethod,
  PrescriptionOrigin,
  Product,
  Sale,
  ServiceOrder,
  ServiceOrderStatus,
  StaffRole,
} from '../types/optical';

export type RepositoryMode = 'firestore' | 'local' | 'postgres';

export interface RepositoryResult<T> {
  ok: boolean;
  data?: T;
  errorMessage?: string;
  failedStage?: string;
  queuedOperation?: QueuedOperation;
}

export interface RepositoryMutationOptions {
  skipQueueOnFailure?: boolean;
  operationLabel?: string;
}

export interface OrderCartExtraItemDTO {
  id: string;
  productId?: string;
  name: string;
  price: number;
  qty: number;
}

export interface SaveOrderTransactionInput {
  uid: string;
  shopId: string;
  storeId: string;
  actorName: string;
  actorRole: string;
  mode: 'standalone' | 'quote' | 'close_sale';
  isCloseSale: boolean;
  customerMode: 'existing' | 'quick';
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerBirthDate: string;
  customerConvenio: string;
  existingCustomerNeedsUpdate: boolean;
  existingCustomerFinalBirth: string;
  isSolarNoRx: boolean;
  includePrescription: boolean;
  matchedSavedRxId?: string;
  createdNewRxForExisting: boolean;
  prescriptionData?: {
    rxId: string;
    origin: PrescriptionOrigin;
    professionalName: string;
    professionalCrm: string;
    examDate: string;
    expiryDate: string;
    lensType: LensType;
    odEsf: string;
    odCil: string;
    odEixo: string;
    odAdd: string;
    odDnp: string;
    odAltura: string;
    oeEsf: string;
    oeCil: string;
    oeEixo: string;
    oeAdd: string;
    oeDnp: string;
    oeAltura: string;
    prisma: string;
    medidaAro: string;
    notes: string;
  };
  orderId: string;
  orderNumber: string;
  isCustomerFrame: boolean;
  frameDamageChecklist: string;
  sellerId: string;
  sellerName: string;
  frameDescription: string;
  frameProductId: string;
  shouldReserveFrame: boolean;
  frameProductSnapshot?: Pick<
    Product,
    | 'id'
    | 'ownerId'
    | 'barcode'
    | 'sku'
    | 'name'
    | 'category'
    | 'storeId'
    | 'costPrice'
    | 'salePrice'
    | 'stockQty'
    | 'reservedQty'
    | 'minStock'
  > & { hasTimestamps?: boolean };
  lensDescription: string;
  treatments: string;
  assemblyType: AssemblyType;
  labName: string;
  labOrderCode: string;
  dueDate: string;
  initialStatus: ServiceOrderStatus;
  resolvedOsStatus: ServiceOrderStatus;
  stageHistory: string;
  osNetTotal: number;
  osDiscountShare: number;
  discountPercent: number;
  depositAmount: number;
  paymentMethod: PaymentMethod;
  installmentsCount: number;
  notes: string;
  sale?: {
    saleId: string;
    saleNumber: string;
    commissionRate: number;
    commissionAmount: number;
    amountChargedNow: number;
    discountTotal: number;
    fiscalType: FiscalType;
    itemsSummary: string;
    extraCartItems: OrderCartExtraItemDTO[];
    productSnapshots: Record<
      string,
      Pick<
        Product,
        | 'id'
        | 'ownerId'
        | 'barcode'
        | 'sku'
        | 'name'
        | 'category'
        | 'storeId'
        | 'stockQty'
        | 'reservedQty'
      > & { hasTimestamps?: boolean }
    >;
    openCashRegister?: Pick<
      CashRegisterSession,
      'id' | 'cashSalesTotal' | 'pixCardTotal'
    >;
    installmentDueDates: string[];
    installmentAmounts: number[];
  };
  audit?: {
    action: AuditActionType;
    targetType: string;
    targetLabel: string;
    details: string;
  };
}

export interface SaveOrderTransactionOutput {
  order: ServiceOrder;
  sale?: Sale;
  createdCustomer?: Customer;
}

export interface CloseSaleTransactionInput {
  uid: string;
  shopId: string;
  storeId: string;
  actorName: string;
  actorRole: string;
  saleId: string;
  saleNumber: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  sellerId: string;
  sellerName: string;
  commissionRate: number;
  commissionAmount: number;
  paymentMethod: PaymentMethod;
  installmentsCount: number;
  totalAmount: number;
  discountAmount: number;
  fiscalType: FiscalType;
  itemsSummary: string;
  cartItems: OrderCartExtraItemDTO[];
  productSnapshots: Record<
    string,
    Pick<
      Product,
      | 'id'
      | 'ownerId'
      | 'barcode'
      | 'sku'
      | 'name'
      | 'category'
      | 'storeId'
      | 'stockQty'
      | 'reservedQty'
    > & { hasTimestamps?: boolean }
  >;
  linkedOS?: {
    id: string;
    orderNumber: string;
    totalAmount: number;
    depositAmount: number;
    status: ServiceOrderStatus;
    stageHistory?: string;
    frameProductId?: string;
    frameReserved?: boolean;
    stockDeducted?: boolean;
  };
  openCashRegister?: Pick<
    CashRegisterSession,
    'id' | 'cashSalesTotal' | 'pixCardTotal'
  >;
  installmentDueDates: string[];
  installmentAmounts: number[];
  audit?: {
    action: AuditActionType;
    targetType: string;
    targetLabel: string;
    details: string;
  };
}

export interface CloseSaleTransactionOutput {
  sale: Sale;
}

export interface EmitFiscalInput {
  uid: string;
  shopId: string;
  saleId: string;
  saleNumber: string;
  fiscalType: 'nfce' | 'nfe';
  fiscalNumber: string;
}

export interface StaffMutationInput {
  uid: string;
  shopId: string;
  action: 'create' | 'update' | 'delete';
  staffId: string;
  data?: {
    name?: string;
    role?: StaffRole;
    storeId?: string;
    commissionRate?: number;
    active?: boolean;
  };
}

export interface StoreMutationInput {
  uid: string;
  shopId: string;
  action: 'create' | 'update' | 'delete';
  storeId: string;
  data?: {
    name: string;
    city?: string;
    address?: string;
    phone?: string;
    isMatrix: boolean;
  };
}

export interface OpticalRepository {
  readonly mode: RepositoryMode;
  saveOrderTransaction(
    input: SaveOrderTransactionInput,
    options?: RepositoryMutationOptions
  ): Promise<RepositoryResult<SaveOrderTransactionOutput>>;
  closeSaleTransaction(
    input: CloseSaleTransactionInput,
    options?: RepositoryMutationOptions
  ): Promise<RepositoryResult<CloseSaleTransactionOutput>>;
  emitFiscal(
    input: EmitFiscalInput,
    options?: RepositoryMutationOptions
  ): Promise<RepositoryResult<{ fiscalNumber: string }>>;
  mutateStaff(
    input: StaffMutationInput,
    options?: RepositoryMutationOptions
  ): Promise<RepositoryResult<{ staffId: string }>>;
  mutateStore(
    input: StoreMutationInput,
    options?: RepositoryMutationOptions
  ): Promise<RepositoryResult<{ storeId: string }>>;
  retryQueuedOperation(opId: string): Promise<RepositoryResult<unknown>>;
  syncAllQueuedOperations(): Promise<{ synced: number; failed: number }>;
}
