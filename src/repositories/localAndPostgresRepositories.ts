import {
  getSyncQueueState,
  recordSyncSuccess,
  removeQueuedOperation,
  updateQueuedOperationStatus,
} from '../lib/syncQueue';
import type { Customer, Sale, ServiceOrder } from '../types/optical';
import { FirestoreOpticalRepository } from './firestoreOpticalRepository';
import type {
  CloseSaleTransactionInput,
  CloseSaleTransactionOutput,
  EmitFiscalInput,
  OpticalRepository,
  RepositoryMode,
  RepositoryMutationOptions,
  RepositoryResult,
  SaveOrderTransactionInput,
  SaveOrderTransactionOutput,
  StaffMutationInput,
  StoreMutationInput,
} from './opticalRepository';

const REPO_MODE_STORAGE_KEY = 'ideal_otica_repo_mode_v1';
const LOCAL_REPO_STORAGE_KEY = 'ideal_otica_local_repo_data_v1';

export function getRepositoryMode(): RepositoryMode {
  if (typeof window === 'undefined') return 'firestore';
  try {
    const saved = window.localStorage.getItem(REPO_MODE_STORAGE_KEY);
    if (saved === 'firestore' || saved === 'local' || saved === 'postgres') {
      return saved;
    }
  } catch {
    // fallback firestore
  }
  return 'firestore';
}

export function setRepositoryMode(mode: RepositoryMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REPO_MODE_STORAGE_KEY, mode);
  } catch {
    // ignore storage quota errors
  }
}

interface LocalRepoStore {
  orders: ServiceOrder[];
  sales: Sale[];
  customers: Customer[];
  staff: Record<string, unknown>[];
  stores: Record<string, unknown>[];
}

function readLocalStore(): LocalRepoStore {
  if (typeof window === 'undefined') {
    return { orders: [], sales: [], customers: [], staff: [], stores: [] };
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_REPO_STORAGE_KEY);
    if (!raw) return { orders: [], sales: [], customers: [], staff: [], stores: [] };
    const parsed = JSON.parse(raw) as Partial<LocalRepoStore>;
    return {
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      sales: Array.isArray(parsed.sales) ? parsed.sales : [],
      customers: Array.isArray(parsed.customers) ? parsed.customers : [],
      staff: Array.isArray(parsed.staff) ? parsed.staff : [],
      stores: Array.isArray(parsed.stores) ? parsed.stores : [],
    };
  } catch {
    return { orders: [], sales: [], customers: [], staff: [], stores: [] };
  }
}

function writeLocalStore(next: LocalRepoStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_REPO_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
}

/**
 * Adaptador local em localStorage para testes offline sem depender do Firestore.
 */
export class LocalResilientRepository implements OpticalRepository {
  readonly mode = 'local' as const;

  async saveOrderTransaction(
    input: SaveOrderTransactionInput
  ): Promise<RepositoryResult<SaveOrderTransactionOutput>> {
    const store = readLocalStore();
    const order: ServiceOrder = {
      id: input.orderId,
      ownerId: input.uid,
      orderNumber: input.orderNumber,
      storeId: input.storeId,
      customerId: input.customerId,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      prescriptionId: input.prescriptionData?.rxId || input.matchedSavedRxId || '',
      prescriptionSummary: input.isSolarNoRx ? 'Óculos Solar sem Grau' : '',
      isSolarNoRx: input.isSolarNoRx,
      isCustomerFrame: input.isCustomerFrame,
      frameDamageChecklist: input.frameDamageChecklist,
      sellerId: input.sellerId,
      sellerName: input.sellerName,
      assemblerName: input.assemblyType === 'montagem_propria' ? 'Oficina Própria' : '',
      frameDescription: input.frameDescription,
      frameProductId: input.frameProductId,
      frameReserved: input.shouldReserveFrame,
      lensDescription: input.lensDescription,
      treatments: input.treatments,
      assemblyType: input.assemblyType,
      labName: input.labName,
      labOrderCode: input.labOrderCode,
      dueDate: input.dueDate,
      status: input.resolvedOsStatus,
      stageHistory: input.stageHistory,
      totalAmount: input.osNetTotal,
      discountAmount: input.osDiscountShare,
      discountPercent: input.discountPercent,
      depositAmount: input.depositAmount,
      paymentMethod: input.paymentMethod,
      installmentsCount: input.installmentsCount,
      paymentRecorded: input.isCloseSale,
      paidSaleId: input.sale?.saleId,
      stockDeducted: input.isCloseSale,
      commissionRecorded: input.isCloseSale,
      whatsappNotified: false,
      notes: input.notes,
    };

    store.orders = [order, ...store.orders.filter((o) => o.id !== order.id)];

    let sale: Sale | undefined;
    if (input.isCloseSale && input.sale) {
      sale = {
        id: input.sale.saleId,
        ownerId: input.uid,
        saleNumber: input.sale.saleNumber,
        storeId: input.storeId,
        customerId: input.customerId,
        customerName: input.customerName,
        serviceOrderId: input.orderId,
        sellerId: input.sellerId,
        sellerName: input.sellerName || 'Balcão',
        commissionRate: input.sale.commissionRate,
        commissionAmount: input.sale.commissionAmount,
        paymentMethod: input.paymentMethod,
        installmentsCount: input.installmentsCount,
        totalAmount: input.sale.amountChargedNow,
        discountAmount: input.sale.discountTotal,
        fiscalStatus: input.sale.fiscalType === 'nenhuma' ? 'nao_solicitada' : 'pendente',
        fiscalType: input.sale.fiscalType,
        fiscalNumber: '',
        itemsSummary: input.sale.itemsSummary,
        status:
          input.paymentMethod === 'crediario' || input.paymentMethod === 'boleto'
            ? 'crediario'
            : 'pago',
      };
      store.sales = [sale, ...store.sales.filter((s) => s.id !== sale!.id)];
    }

    writeLocalStore(store);
    recordSyncSuccess();
    return { ok: true, data: { order, ...(sale ? { sale } : {}) } };
  }

  async closeSaleTransaction(
    input: CloseSaleTransactionInput
  ): Promise<RepositoryResult<CloseSaleTransactionOutput>> {
    const store = readLocalStore();
    const sale: Sale = {
      id: input.saleId,
      ownerId: input.uid,
      saleNumber: input.saleNumber,
      storeId: input.storeId,
      customerId: input.customerId,
      customerName: input.customerName || 'Consumidor Balcão',
      serviceOrderId: input.linkedOS?.id || '',
      sellerId: input.sellerId,
      sellerName: input.sellerName || 'Balcão',
      commissionRate: input.commissionRate,
      commissionAmount: input.commissionAmount,
      paymentMethod: input.paymentMethod,
      installmentsCount: input.installmentsCount,
      totalAmount: input.totalAmount,
      discountAmount: input.discountAmount,
      fiscalStatus: input.fiscalType === 'nenhuma' ? 'nao_solicitada' : 'pendente',
      fiscalType: input.fiscalType,
      fiscalNumber: '',
      itemsSummary: input.itemsSummary,
      status:
        input.paymentMethod === 'crediario' || input.paymentMethod === 'boleto'
          ? 'crediario'
          : 'pago',
    };
    store.sales = [sale, ...store.sales.filter((s) => s.id !== sale.id)];
    writeLocalStore(store);
    recordSyncSuccess();
    return { ok: true, data: { sale } };
  }

  async emitFiscal(input: EmitFiscalInput): Promise<RepositoryResult<{ fiscalNumber: string }>> {
    const store = readLocalStore();
    store.sales = store.sales.map((s) =>
      s.id === input.saleId
        ? { ...s, fiscalStatus: 'emitida', fiscalType: input.fiscalType, fiscalNumber: input.fiscalNumber }
        : s
    );
    writeLocalStore(store);
    recordSyncSuccess();
    return { ok: true, data: { fiscalNumber: input.fiscalNumber } };
  }

  async mutateStaff(input: StaffMutationInput): Promise<RepositoryResult<{ staffId: string }>> {
    const store = readLocalStore();
    if (input.action === 'delete') {
      store.staff = store.staff.filter((s) => s.id !== input.staffId);
    } else {
      const rest = store.staff.filter((s) => s.id !== input.staffId);
      store.staff = [{ id: input.staffId, ...input.data }, ...rest];
    }
    writeLocalStore(store);
    recordSyncSuccess();
    return { ok: true, data: { staffId: input.staffId } };
  }

  async mutateStore(input: StoreMutationInput): Promise<RepositoryResult<{ storeId: string }>> {
    const store = readLocalStore();
    if (input.action === 'delete') {
      store.stores = store.stores.filter((s) => s.id !== input.storeId);
    } else {
      const rest = store.stores.filter((s) => s.id !== input.storeId);
      store.stores = [{ id: input.storeId, ...input.data }, ...rest];
    }
    writeLocalStore(store);
    recordSyncSuccess();
    return { ok: true, data: { storeId: input.storeId } };
  }

  async retryQueuedOperation(opId: string): Promise<RepositoryResult<unknown>> {
    const op = getSyncQueueState().queue.find((q) => q.id === opId);
    if (!op) return { ok: false, errorMessage: 'Operação não encontrada na fila local.' };
    removeQueuedOperation(opId);
    return { ok: true, data: op };
  }

  async syncAllQueuedOperations(): Promise<{ synced: number; failed: number }> {
    const snapshot = [...getSyncQueueState().queue];
    snapshot.forEach((op) => removeQueuedOperation(op.id));
    return { synced: snapshot.length, failed: 0 };
  }
}

/**
 * Adaptador REST/SQL ACID pronto para migração gradual ou direta para Supabase / PostgreSQL.
 */
export class PostgresApiRepository implements OpticalRepository {
  readonly mode = 'postgres' as const;
  private readonly baseUrl: string;

  constructor(baseUrl = (import.meta.env?.VITE_POSTGRES_API_URL as string | undefined) || '/api/optical') {
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  private async postJson<T>(endpoint: string, body: unknown, stageLabel: string): Promise<RepositoryResult<T>> {
    try {
      const res = await fetch(`${this.baseUrl}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const text = await res.text();
        return {
          ok: false,
          failedStage: stageLabel,
          errorMessage: `API PostgreSQL (${res.status}): ${text || res.statusText}`,
        };
      }
      const data = (await res.json()) as T;
      recordSyncSuccess();
      return { ok: true, data };
    } catch (err) {
      return {
        ok: false,
        failedStage: stageLabel,
        errorMessage:
          err instanceof Error
            ? `Endpoint SQL indisponível (${err.message}).`
            : 'Endpoint SQL indisponível.',
      };
    }
  }

  saveOrderTransaction(
    input: SaveOrderTransactionInput,
    _options?: RepositoryMutationOptions
  ): Promise<RepositoryResult<SaveOrderTransactionOutput>> {
    return this.postJson<SaveOrderTransactionOutput>(
      '/orders/transaction',
      input,
      'PostgreSQL ACID · BEGIN/COMMIT service_orders'
    );
  }

  closeSaleTransaction(
    input: CloseSaleTransactionInput,
    _options?: RepositoryMutationOptions
  ): Promise<RepositoryResult<CloseSaleTransactionOutput>> {
    return this.postJson<CloseSaleTransactionOutput>(
      '/sales/transaction',
      input,
      'PostgreSQL ACID · BEGIN/COMMIT sales'
    );
  }

  emitFiscal(
    input: EmitFiscalInput,
    _options?: RepositoryMutationOptions
  ): Promise<RepositoryResult<{ fiscalNumber: string }>> {
    return this.postJson<{ fiscalNumber: string }>(
      `/sales/${encodeURIComponent(input.saleId)}/fiscal`,
      input,
      'PostgreSQL · UPDATE sales fiscal'
    );
  }

  mutateStaff(
    input: StaffMutationInput,
    _options?: RepositoryMutationOptions
  ): Promise<RepositoryResult<{ staffId: string }>> {
    return this.postJson<{ staffId: string }>(
      '/staff',
      input,
      `PostgreSQL · ${input.action.toUpperCase()} staff`
    );
  }

  mutateStore(
    input: StoreMutationInput,
    _options?: RepositoryMutationOptions
  ): Promise<RepositoryResult<{ storeId: string }>> {
    return this.postJson<{ storeId: string }>(
      '/stores',
      input,
      `PostgreSQL · ${input.action.toUpperCase()} stores`
    );
  }

  async retryQueuedOperation(opId: string): Promise<RepositoryResult<unknown>> {
    const op = getSyncQueueState().queue.find((q) => q.id === opId);
    if (!op) return { ok: false, errorMessage: 'Operação não encontrada na fila local.' };

    let res: RepositoryResult<unknown>;
    if (op.kind === 'save_order_transaction') {
      res = await this.saveOrderTransaction(op.payload as unknown as SaveOrderTransactionInput);
    } else if (op.kind === 'close_sale_transaction') {
      res = await this.closeSaleTransaction(op.payload as unknown as CloseSaleTransactionInput);
    } else if (op.kind === 'emit_fiscal') {
      res = await this.emitFiscal(op.payload as unknown as EmitFiscalInput);
    } else if (op.kind === 'staff_mutation') {
      res = await this.mutateStaff(op.payload as unknown as StaffMutationInput);
    } else {
      res = await this.mutateStore(op.payload as unknown as StoreMutationInput);
    }

    if (res.ok) {
      removeQueuedOperation(opId);
    } else {
      updateQueuedOperationStatus(opId, {
        status: 'error',
        attempts: op.attempts + 1,
        failedStage: res.failedStage,
        lastError: res.errorMessage,
      });
    }
    return res;
  }

  async syncAllQueuedOperations(): Promise<{ synced: number; failed: number }> {
    const snapshot = [...getSyncQueueState().queue];
    let synced = 0;
    let failed = 0;
    for (const op of snapshot) {
      const res = await this.retryQueuedOperation(op.id);
      if (res.ok) synced += 1;
      else failed += 1;
    }
    return { synced, failed };
  }
}

const firestoreInstance = new FirestoreOpticalRepository();
const localInstance = new LocalResilientRepository();
const postgresInstance = new PostgresApiRepository();

export function getOpticalRepository(mode: RepositoryMode = getRepositoryMode()): OpticalRepository {
  if (mode === 'local') return localInstance;
  if (mode === 'postgres') return postgresInstance;
  return firestoreInstance;
}
