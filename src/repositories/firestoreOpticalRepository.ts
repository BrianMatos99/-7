import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  BatchOperationDebugInfo,
  db,
  getFriendlyFirestoreError,
  logFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  enqueueSyncOperation,
  getSyncQueueState,
  QueuedOperation,
  recordSyncSuccess,
  removeQueuedOperation,
  updateQueuedOperationStatus,
} from '../lib/syncQueue';
import {
  appendStageHistory,
  makeSafeId,
  nowTimeBR,
  Sale,
  ServiceOrder,
  todayISO,
} from '../types/optical';
import type {
  CloseSaleTransactionInput,
  CloseSaleTransactionOutput,
  EmitFiscalInput,
  OpticalRepository,
  RepositoryMutationOptions,
  RepositoryResult,
  SaveOrderTransactionInput,
  SaveOrderTransactionOutput,
  StaffMutationInput,
  StoreMutationInput,
} from './opticalRepository';

function buildBatchErrorResult<T>(params: {
  err: unknown;
  operationType: OperationType;
  fallbackPath: string;
  stageLabel: string;
  batchOps: BatchOperationDebugInfo[];
  payloadSummary: Record<string, unknown>;
  queueEntry?: {
    kind: QueuedOperation['kind'];
    label: string;
    shopId: string;
    uid: string;
    payload: Record<string, unknown>;
  };
  skipQueueOnFailure?: boolean;
}): RepositoryResult<T> {
  const {
    err,
    operationType,
    fallbackPath,
    stageLabel,
    batchOps,
    payloadSummary,
    queueEntry,
    skipQueueOnFailure,
  } = params;

  const friendly = getFriendlyFirestoreError(err);
  const collectionsSummary = Array.from(new Set(batchOps.map((b) => b.collection))).join(', ');
  const resolvedPath = collectionsSummary
    ? `${fallbackPath.split('/').slice(0, 2).join('/')}/[${collectionsSummary}]`
    : fallbackPath;

  logFirestoreError(err, operationType, resolvedPath, {
    batchOperations: batchOps,
    payloadSummary,
    stageLabel,
  });

  let queuedOperation: QueuedOperation | undefined;
  if (!skipQueueOnFailure && queueEntry) {
    queuedOperation = enqueueSyncOperation({
      kind: queueEntry.kind,
      label: queueEntry.label,
      shopId: queueEntry.shopId,
      uid: queueEntry.uid,
      status: 'error',
      failedStage: stageLabel,
      lastError: friendly,
      payload: queueEntry.payload,
    });
  }

  return {
    ok: false,
    errorMessage: friendly,
    failedStage: stageLabel,
    queuedOperation,
  };
}

export class FirestoreOpticalRepository implements OpticalRepository {
  readonly mode = 'firestore' as const;

  async saveOrderTransaction(
    input: SaveOrderTransactionInput,
    options?: RepositoryMutationOptions
  ): Promise<RepositoryResult<SaveOrderTransactionOutput>> {
    const batch = writeBatch(db);
    const batchOps: BatchOperationDebugInfo[] = [];

    const totalStages =
      1 +
      (input.customerMode === 'quick' ? 1 : 0) +
      (!input.isSolarNoRx && input.includePrescription && input.prescriptionData ? 1 : 0) +
      (input.isCloseSale && input.sale ? 1 : 0) +
      (input.isCloseSale && input.sale?.openCashRegister ? 1 : 0) +
      (input.isCloseSale && input.sale && input.sale.installmentDueDates.length > 0 ? 1 : 0);

    let stepIdx = 0;
    let currentStage = `Etapa 1/${Math.max(1, totalStages)} · serviceOrders`;
    const nextStage = (collection: string) => {
      stepIdx += 1;
      currentStage = `Etapa ${stepIdx}/${Math.max(stepIdx, totalStages)} · ${collection}`;
      return currentStage;
    };

    const nonBatchProductUpdates: { id: string; stockQty: number }[] = [];

    try {
      if (input.customerMode === 'quick') {
        nextStage('customers');
        const custPath = `shops/${input.shopId}/customers/${input.customerId}`;
        batchOps.push({ operation: 'create', collection: 'customers', path: custPath });
        batch.set(doc(db, 'shops', input.shopId, 'customers', input.customerId), {
          ownerId: input.uid,
          name: input.customerName.slice(0, 100),
          cpf: '',
          phone: input.customerPhone.slice(0, 24),
          birthDate: input.customerBirthDate.slice(0, 12),
          email: '',
          convenio: input.customerConvenio.slice(0, 60),
          storeId: input.storeId.slice(0, 128),
          allergies: '',
          preferences: '',
          notes: '',
          lastExamDate: !input.isSolarNoRx && input.prescriptionData
            ? input.prescriptionData.examDate.slice(0, 12)
            : '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      let resolvedRxId = (input.matchedSavedRxId || '').slice(0, 128);
      if (!input.isSolarNoRx && input.includePrescription && input.prescriptionData) {
        const rx = input.prescriptionData;
        nextStage('prescriptions');
        resolvedRxId = rx.rxId.slice(0, 128);
        const rxPath = `shops/${input.shopId}/prescriptions/${resolvedRxId}`;
        batchOps.push({ operation: 'create', collection: 'prescriptions', path: rxPath });
        batch.set(doc(db, 'shops', input.shopId, 'prescriptions', resolvedRxId), {
          ownerId: input.uid,
          customerId: input.customerId.slice(0, 128),
          customerName: input.customerName.slice(0, 100),
          origin: rx.origin,
          professionalName: rx.professionalName.slice(0, 80),
          professionalCrm: rx.professionalCrm.slice(0, 30),
          examDate: rx.examDate.slice(0, 12),
          expiryDate: rx.expiryDate.slice(0, 12),
          lensType: rx.lensType,
          odEsf: rx.odEsf.slice(0, 12) || '0,00',
          odCil: rx.odCil.slice(0, 12) || '0,00',
          odEixo: rx.odEixo.slice(0, 8),
          odAdd: rx.odAdd.slice(0, 12),
          odDnp: rx.odDnp.slice(0, 12),
          odAltura: rx.odAltura.slice(0, 12),
          oeEsf: rx.oeEsf.slice(0, 12) || '0,00',
          oeCil: rx.oeCil.slice(0, 12) || '0,00',
          oeEixo: rx.oeEixo.slice(0, 8),
          oeAdd: rx.oeAdd.slice(0, 12),
          oeDnp: rx.oeDnp.slice(0, 12),
          oeAltura: rx.oeAltura.slice(0, 12),
          dpTotal: '',
          prisma: rx.prisma.slice(0, 24),
          medidaAro: rx.medidaAro.slice(0, 24),
          queixa: '',
          notes: rx.notes.slice(0, 400),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      let createdSaleObj: Sale | undefined;

      if (input.isCloseSale && input.sale) {
        const s = input.sale;
        nextStage('sales');
        const salePath = `shops/${input.shopId}/sales/${s.saleId}`;
        batchOps.push({ operation: 'create', collection: 'sales', path: salePath });
        const salePayload = {
          ownerId: input.uid,
          saleNumber: s.saleNumber.slice(0, 24),
          storeId: input.storeId.slice(0, 128),
          customerId: input.customerId.slice(0, 128),
          customerName: input.customerName.slice(0, 100),
          serviceOrderId: input.orderId,
          sellerId: input.sellerId.slice(0, 128),
          sellerName: (input.sellerName || 'Balcão').slice(0, 80),
          commissionRate: s.commissionRate,
          commissionAmount: s.commissionAmount,
          paymentMethod: input.paymentMethod,
          installmentsCount: Math.min(12, Math.max(1, input.installmentsCount)),
          totalAmount: s.amountChargedNow,
          discountAmount: s.discountTotal,
          fiscalStatus: s.fiscalType === 'nenhuma' ? ('nao_solicitada' as const) : ('pendente' as const),
          fiscalType: s.fiscalType,
          fiscalNumber: '',
          itemsSummary: s.itemsSummary.slice(0, 400),
          status:
            input.paymentMethod === 'crediario' || input.paymentMethod === 'boleto'
              ? ('crediario' as const)
              : ('pago' as const),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        batch.set(doc(db, 'shops', input.shopId, 'sales', s.saleId), salePayload);
        createdSaleObj = {
          id: s.saleId,
          ...(salePayload as unknown as Omit<Sale, 'id'>),
        };

        const stockDeductionMap = new Map<string, number>();
        for (const item of s.extraCartItems) {
          if (!item.productId) continue;
          const snap = s.productSnapshots[item.productId];
          if (snap && snap.category !== 'servico') {
            stockDeductionMap.set(snap.id, (stockDeductionMap.get(snap.id) || 0) + item.qty);
          }
        }
        if (
          !input.isCustomerFrame &&
          input.frameProductSnapshot &&
          input.frameProductSnapshot.category !== 'servico'
        ) {
          stockDeductionMap.set(
            input.frameProductSnapshot.id,
            (stockDeductionMap.get(input.frameProductSnapshot.id) || 0) + 1
          );
        }

        stockDeductionMap.forEach((qtyToDeduct, prodId) => {
          const prod =
            s.productSnapshots[prodId] ||
            (input.frameProductSnapshot?.id === prodId ? input.frameProductSnapshot : undefined);
          if (!prod) return;
          const nextStock = Math.max(0, prod.stockQty - qtyToDeduct);
          if (
            prod.ownerId === input.uid &&
            prod.hasTimestamps &&
            prod.barcode &&
            prod.sku &&
            prod.name &&
            prod.category &&
            prod.storeId
          ) {
            nextStage('products');
            const prodPath = `shops/${input.shopId}/products/${prod.id}`;
            batchOps.push({ operation: 'update', collection: 'products', path: prodPath });
            batch.update(doc(db, 'shops', input.shopId, 'products', prod.id), {
              stockQty: nextStock,
              updatedAt: serverTimestamp(),
            });
          } else {
            nonBatchProductUpdates.push({ id: prod.id, stockQty: nextStock });
          }
        });

        if (s.openCashRegister) {
          nextStage('cashRegisters');
          const isCash = input.paymentMethod === 'dinheiro';
          const cxPath = `shops/${input.shopId}/cashRegisters/${s.openCashRegister.id}`;
          batchOps.push({ operation: 'update', collection: 'cashRegisters', path: cxPath });
          batch.update(doc(db, 'shops', input.shopId, 'cashRegisters', s.openCashRegister.id), {
            cashSalesTotal:
              (Number(s.openCashRegister.cashSalesTotal) || 0) + (isCash ? s.amountChargedNow : 0),
            pixCardTotal:
              (Number(s.openCashRegister.pixCardTotal) || 0) + (!isCash ? s.amountChargedNow : 0),
            updatedAt: serverTimestamp(),
          });
        }

        if (
          (input.paymentMethod === 'crediario' || input.paymentMethod === 'boleto') &&
          s.installmentAmounts.length > 0
        ) {
          nextStage('installments');
          const totalInst = s.installmentAmounts.length;
          for (let idx = 0; idx < totalInst; idx++) {
            const instId = makeSafeId(`inst_${idx + 1}`);
            const instPath = `shops/${input.shopId}/installments/${instId}`;
            batchOps.push({ operation: 'create', collection: 'installments', path: instPath });
            batch.set(doc(db, 'shops', input.shopId, 'installments', instId), {
              ownerId: input.uid,
              saleId: s.saleId,
              saleNumber: s.saleNumber,
              customerId: input.customerId.slice(0, 128),
              customerName: input.customerName.slice(0, 100),
              customerPhone: input.customerPhone.slice(0, 24),
              storeId: input.storeId.slice(0, 128),
              installmentNumber: idx + 1,
              totalInstallments: totalInst,
              dueDate: s.installmentDueDates[idx],
              amount: s.installmentAmounts[idx],
              status: 'aberto',
              paidDate: '',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      } else if (
        input.shouldReserveFrame &&
        input.frameProductSnapshot &&
        input.frameProductSnapshot.hasTimestamps &&
        input.frameProductSnapshot.ownerId === input.uid &&
        input.frameProductSnapshot.barcode &&
        input.frameProductSnapshot.sku
      ) {
        nextStage('products');
        const prodPath = `shops/${input.shopId}/products/${input.frameProductSnapshot.id}`;
        batchOps.push({ operation: 'update', collection: 'products', path: prodPath });
        batch.update(doc(db, 'shops', input.shopId, 'products', input.frameProductSnapshot.id), {
          reservedQty: (input.frameProductSnapshot.reservedQty || 0) + 1,
          updatedAt: serverTimestamp(),
        });
      }

      nextStage('serviceOrders');
      const osPayload = {
        ownerId: input.uid,
        orderNumber: input.orderNumber.slice(0, 24),
        storeId: input.storeId.slice(0, 128),
        customerId: input.customerId.slice(0, 128),
        customerName: input.customerName.slice(0, 100),
        customerPhone: input.customerPhone.slice(0, 24),
        prescriptionId: resolvedRxId,
        prescriptionSummary: (input.isSolarNoRx
          ? 'Óculos Solar sem Grau'
          : input.prescriptionData
            ? `OD ${input.prescriptionData.odEsf} ${input.prescriptionData.odCil} ${input.prescriptionData.odEixo} | OE ${input.prescriptionData.oeEsf} ${input.prescriptionData.oeCil} ${input.prescriptionData.oeEixo}`.trim()
            : ''
        ).slice(0, 200),
        isSolarNoRx: input.isSolarNoRx,
        isCustomerFrame: input.isCustomerFrame,
        frameDamageChecklist: input.isCustomerFrame ? input.frameDamageChecklist.slice(0, 300) : '',
        sellerId: input.sellerId.slice(0, 128),
        sellerName: input.sellerName.slice(0, 80),
        assemblerName: input.assemblyType === 'montagem_propria' ? 'Oficina Própria' : '',
        frameDescription: input.frameDescription.slice(0, 120),
        frameProductId: input.isCustomerFrame ? '' : input.frameProductId.slice(0, 128),
        frameReserved: input.isCloseSale ? false : input.shouldReserveFrame,
        lensDescription: input.lensDescription.slice(0, 160),
        treatments: (input.treatments || 'Sem tratamento').slice(0, 120),
        assemblyType: input.assemblyType,
        labName: input.labName.slice(0, 80),
        labOrderCode: input.labOrderCode.slice(0, 40),
        dueDate: input.dueDate.slice(0, 12),
        status: input.resolvedOsStatus,
        stageHistory: input.stageHistory.slice(0, 1200),
        totalAmount: input.osNetTotal,
        discountAmount: input.osDiscountShare,
        discountPercent: Number(Math.min(100, Math.max(0, input.discountPercent || 0)).toFixed(2)),
        depositAmount: input.depositAmount,
        paymentMethod: input.paymentMethod,
        installmentsCount: Math.max(1, Math.min(36, Math.round(input.installmentsCount) || 1)),
        paymentRecorded: input.isCloseSale,
        ...(input.isCloseSale && input.sale ? { paidSaleId: input.sale.saleId } : {}),
        stockDeducted: input.isCloseSale,
        commissionRecorded: input.isCloseSale,
        whatsappNotified: false,
        notes: input.notes.slice(0, 400),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const osPath = `shops/${input.shopId}/serviceOrders/${input.orderId}`;
      batchOps.push({ operation: 'create', collection: 'serviceOrders', path: osPath });
      batch.set(doc(db, 'shops', input.shopId, 'serviceOrders', input.orderId), osPayload);

      await batch.commit();

      // Atualizações secundárias não bloqueantes
      if (
        input.customerMode === 'existing' &&
        (input.createdNewRxForExisting || input.existingCustomerNeedsUpdate)
      ) {
        const custPatch: Record<string, unknown> = {
          updatedAt: serverTimestamp(),
        };
        if (input.createdNewRxForExisting && input.prescriptionData) {
          custPatch.lastExamDate = input.prescriptionData.examDate.slice(0, 12);
        }
        if (input.existingCustomerNeedsUpdate) {
          custPatch.phone = input.customerPhone.slice(0, 24);
          custPatch.birthDate = input.existingCustomerFinalBirth.slice(0, 12);
        }
        updateDoc(doc(db, 'shops', input.shopId, 'customers', input.customerId), custPatch).catch(
          (secErr) =>
            logFirestoreError(
              secErr,
              OperationType.UPDATE,
              `shops/${input.shopId}/customers/${input.customerId}`,
              { stageLabel: 'Atualização secundária · customers' }
            )
        );
      }

      if (
        !input.isCloseSale &&
        input.shouldReserveFrame &&
        input.frameProductSnapshot &&
        !input.frameProductSnapshot.hasTimestamps
      ) {
        const frameSnap = input.frameProductSnapshot;
        updateDoc(doc(db, 'shops', input.shopId, 'products', frameSnap.id), {
          reservedQty: (frameSnap.reservedQty || 0) + 1,
          updatedAt: serverTimestamp(),
        }).catch((secErr) =>
          logFirestoreError(
            secErr,
            OperationType.UPDATE,
            `shops/${input.shopId}/products/${frameSnap.id}`,
            { stageLabel: 'Reserva secundária · products' }
          )
        );
      }

      for (const fallbackUpd of nonBatchProductUpdates) {
        updateDoc(doc(db, 'shops', input.shopId, 'products', fallbackUpd.id), {
          stockQty: fallbackUpd.stockQty,
          updatedAt: serverTimestamp(),
        }).catch((secErr) =>
          logFirestoreError(
            secErr,
            OperationType.UPDATE,
            `shops/${input.shopId}/products/${fallbackUpd.id}`,
            { stageLabel: 'Baixa secundária · products' }
          )
        );
      }

      if (input.audit) {
        const auditId = makeSafeId('aud');
        setDoc(doc(db, 'shops', input.shopId, 'auditLogs', auditId), {
          ownerId: input.uid,
          storeId: input.storeId.slice(0, 128),
          action: input.audit.action,
          actorName: input.actorName.slice(0, 80),
          actorRole: input.actorRole.slice(0, 40),
          targetType: input.audit.targetType.slice(0, 40),
          targetLabel: input.audit.targetLabel.slice(0, 120),
          details: input.audit.details.slice(0, 400),
          createdAtISO: `${todayISO()} ${nowTimeBR()}`,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((secErr) =>
          logFirestoreError(
            secErr,
            OperationType.CREATE,
            `shops/${input.shopId}/auditLogs/${auditId}`,
            { stageLabel: 'Auditoria · auditLogs' }
          )
        );
      }

      recordSyncSuccess();
      const createdOrder: ServiceOrder = {
        id: input.orderId,
        ...(osPayload as unknown as Omit<ServiceOrder, 'id'>),
      };

      return {
        ok: true,
        data: {
          order: createdOrder,
          ...(createdSaleObj ? { sale: createdSaleObj } : {}),
        },
      };
    } catch (err) {
      return buildBatchErrorResult<SaveOrderTransactionOutput>({
        err,
        operationType: OperationType.WRITE,
        fallbackPath: `shops/${input.shopId}/serviceOrders`,
        stageLabel: currentStage,
        batchOps,
        payloadSummary: {
          mode: input.mode,
          isCloseSale: input.isCloseSale,
          orderNumber: input.orderNumber,
          paymentMethod: input.paymentMethod,
          installmentsCount: input.installmentsCount,
          isSolarNoRx: input.isSolarNoRx,
          isCustomerFrame: input.isCustomerFrame,
        },
        queueEntry: {
          kind: 'save_order_transaction',
          label:
            options?.operationLabel ||
            (input.isCloseSale
              ? `Venda ${input.sale?.saleNumber || ''} + ${input.orderNumber} (${input.customerName})`
              : `${input.orderNumber} · ${input.customerName}`),
          shopId: input.shopId,
          uid: input.uid,
          payload: input as unknown as Record<string, unknown>,
        },
        skipQueueOnFailure: options?.skipQueueOnFailure,
      });
    }
  }

  async closeSaleTransaction(
    input: CloseSaleTransactionInput,
    options?: RepositoryMutationOptions
  ): Promise<RepositoryResult<CloseSaleTransactionOutput>> {
    const batch = writeBatch(db);
    const batchOps: BatchOperationDebugInfo[] = [];

    const totalStages =
      1 +
      (Object.keys(input.productSnapshots).length > 0 ? 1 : 0) +
      (input.linkedOS ? 1 : 0) +
      (input.openCashRegister ? 1 : 0) +
      (input.installmentAmounts.length > 0 ? 1 : 0);

    let stepIdx = 0;
    let currentStage = `Etapa 1/${Math.max(1, totalStages)} · sales`;
    const nextStage = (collection: string) => {
      stepIdx += 1;
      currentStage = `Etapa ${stepIdx}/${Math.max(stepIdx, totalStages)} · ${collection}`;
      return currentStage;
    };

    try {
      nextStage('sales');
      const salePayload = {
        ownerId: input.uid,
        saleNumber: input.saleNumber.slice(0, 24),
        storeId: input.storeId.slice(0, 128),
        customerId: input.customerId.slice(0, 128),
        customerName: (input.customerName || 'Consumidor Balcão').slice(0, 100),
        serviceOrderId: input.linkedOS?.id || '',
        sellerId: input.sellerId.slice(0, 128),
        sellerName: (input.sellerName || 'Balcão').slice(0, 80),
        commissionRate: input.commissionRate,
        commissionAmount: input.commissionAmount,
        paymentMethod: input.paymentMethod,
        installmentsCount: Math.max(1, Math.min(12, input.installmentsCount)),
        totalAmount: input.totalAmount,
        discountAmount: input.discountAmount,
        fiscalStatus: input.fiscalType === 'nenhuma' ? ('nao_solicitada' as const) : ('pendente' as const),
        fiscalType: input.fiscalType,
        fiscalNumber: '',
        itemsSummary: input.itemsSummary.slice(0, 400),
        status:
          input.paymentMethod === 'crediario' || input.paymentMethod === 'boleto'
            ? ('crediario' as const)
            : ('pago' as const),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      batchOps.push({
        operation: 'create',
        collection: 'sales',
        path: `shops/${input.shopId}/sales/${input.saleId}`,
      });
      batch.set(doc(db, 'shops', input.shopId, 'sales', input.saleId), salePayload);

      const stockDeductionMap = new Map<string, number>();
      for (const item of input.cartItems) {
        if (!item.productId) continue;
        const prod = input.productSnapshots[item.productId];
        if (prod && prod.category !== 'servico') {
          stockDeductionMap.set(prod.id, (stockDeductionMap.get(prod.id) || 0) + item.qty);
        }
      }

      if (input.linkedOS?.frameProductId && !input.linkedOS.stockDeducted) {
        const frameProd = input.productSnapshots[input.linkedOS.frameProductId];
        if (frameProd && frameProd.category !== 'servico' && !stockDeductionMap.has(frameProd.id)) {
          stockDeductionMap.set(frameProd.id, 1);
        }
      }

      stockDeductionMap.forEach((qtyToDeduct, prodId) => {
        const prod = input.productSnapshots[prodId];
        if (!prod || !prod.hasTimestamps || !prod.barcode || !prod.sku || !prod.storeId) return;
        nextStage('products');
        const releaseReserved =
          input.linkedOS?.frameProductId === prod.id && input.linkedOS.frameReserved ? 1 : 0;
        batchOps.push({
          operation: 'update',
          collection: 'products',
          path: `shops/${input.shopId}/products/${prod.id}`,
        });
        if (releaseReserved > 0) {
          batch.update(doc(db, 'shops', input.shopId, 'products', prod.id), {
            stockQty: Math.max(0, prod.stockQty - qtyToDeduct),
            reservedQty: Math.max(0, (prod.reservedQty || 0) - releaseReserved),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.update(doc(db, 'shops', input.shopId, 'products', prod.id), {
            stockQty: Math.max(0, prod.stockQty - qtyToDeduct),
            updatedAt: serverTimestamp(),
          });
        }
      });

      if (input.linkedOS) {
        nextStage('serviceOrders');
        const nextOrderStatus =
          input.linkedOS.status === 'orcamento' ||
          input.linkedOS.status === 'aprovado' ||
          input.linkedOS.status === 'laboratorio' ||
          input.linkedOS.status === 'lente_chegou'
            ? 'montagem'
            : input.linkedOS.status;
        batchOps.push({
          operation: 'update',
          collection: 'serviceOrders',
          path: `shops/${input.shopId}/serviceOrders/${input.linkedOS.id}`,
        });
        batch.update(doc(db, 'shops', input.shopId, 'serviceOrders', input.linkedOS.id), {
          depositAmount: Math.min(
            input.linkedOS.totalAmount,
            input.linkedOS.depositAmount + input.totalAmount
          ),
          paymentRecorded: true,
          paidSaleId: input.saleId,
          stockDeducted: true,
          commissionRecorded: true,
          status: nextOrderStatus,
          stageHistory: appendStageHistory(input.linkedOS.stageHistory, {
            stage: nextOrderStatus,
            at: `${todayISO()} ${nowTimeBR()}`,
            by: input.sellerName || input.actorName || 'Caixa',
            note: `Recebimento PDV (${input.saleNumber})`,
          }),
          frameReserved: false,
          updatedAt: serverTimestamp(),
        });
      }

      if (input.openCashRegister) {
        nextStage('cashRegisters');
        const isCash = input.paymentMethod === 'dinheiro';
        batchOps.push({
          operation: 'update',
          collection: 'cashRegisters',
          path: `shops/${input.shopId}/cashRegisters/${input.openCashRegister.id}`,
        });
        batch.update(
          doc(db, 'shops', input.shopId, 'cashRegisters', input.openCashRegister.id),
          {
            cashSalesTotal:
              (Number(input.openCashRegister.cashSalesTotal) || 0) +
              (isCash ? input.totalAmount : 0),
            pixCardTotal:
              (Number(input.openCashRegister.pixCardTotal) || 0) +
              (!isCash ? input.totalAmount : 0),
            updatedAt: serverTimestamp(),
          }
        );
      }

      if (
        (input.paymentMethod === 'crediario' || input.paymentMethod === 'boleto') &&
        input.installmentAmounts.length > 0
      ) {
        nextStage('installments');
        const count = input.installmentAmounts.length;
        for (let idx = 0; idx < count; idx++) {
          const instId = makeSafeId(`inst_${idx + 1}`);
          batchOps.push({
            operation: 'create',
            collection: 'installments',
            path: `shops/${input.shopId}/installments/${instId}`,
          });
          batch.set(doc(db, 'shops', input.shopId, 'installments', instId), {
            ownerId: input.uid,
            saleId: input.saleId,
            saleNumber: input.saleNumber,
            customerId: input.customerId.slice(0, 128),
            customerName: (input.customerName || 'Consumidor Balcão').slice(0, 100),
            customerPhone: input.customerPhone.slice(0, 24),
            storeId: input.storeId.slice(0, 128),
            installmentNumber: idx + 1,
            totalInstallments: count,
            dueDate: input.installmentDueDates[idx],
            amount: input.installmentAmounts[idx],
            status: 'aberto',
            paidDate: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();

      if (input.audit) {
        const auditId = makeSafeId('aud');
        setDoc(doc(db, 'shops', input.shopId, 'auditLogs', auditId), {
          ownerId: input.uid,
          storeId: input.storeId.slice(0, 128),
          action: input.audit.action,
          actorName: input.actorName.slice(0, 80),
          actorRole: input.actorRole.slice(0, 40),
          targetType: input.audit.targetType.slice(0, 40),
          targetLabel: input.audit.targetLabel.slice(0, 120),
          details: input.audit.details.slice(0, 400),
          createdAtISO: `${todayISO()} ${nowTimeBR()}`,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((secErr) =>
          logFirestoreError(
            secErr,
            OperationType.CREATE,
            `shops/${input.shopId}/auditLogs/${auditId}`,
            { stageLabel: 'Auditoria · auditLogs' }
          )
        );
      }

      recordSyncSuccess();
      const createdSale: Sale = {
        id: input.saleId,
        ...(salePayload as unknown as Omit<Sale, 'id'>),
      };
      return { ok: true, data: { sale: createdSale } };
    } catch (err) {
      return buildBatchErrorResult<CloseSaleTransactionOutput>({
        err,
        operationType: OperationType.WRITE,
        fallbackPath: `shops/${input.shopId}/sales`,
        stageLabel: currentStage,
        batchOps,
        payloadSummary: {
          saleNumber: input.saleNumber,
          paymentMethod: input.paymentMethod,
          installmentsCount: input.installmentsCount,
          fiscalType: input.fiscalType,
          hasLinkedOS: Boolean(input.linkedOS),
          hasOpenCashRegister: Boolean(input.openCashRegister),
          cartItemsCount: input.cartItems.length,
        },
        queueEntry: {
          kind: 'close_sale_transaction',
          label:
            options?.operationLabel ||
            `Venda ${input.saleNumber} · ${input.customerName || 'Consumidor Balcão'}`,
          shopId: input.shopId,
          uid: input.uid,
          payload: input as unknown as Record<string, unknown>,
        },
        skipQueueOnFailure: options?.skipQueueOnFailure,
      });
    }
  }

  async emitFiscal(
    input: EmitFiscalInput,
    options?: RepositoryMutationOptions
  ): Promise<RepositoryResult<{ fiscalNumber: string }>> {
    const path = `shops/${input.shopId}/sales/${input.saleId}`;
    const stageLabel = 'Etapa 1/1 · sales (fiscal)';
    try {
      await updateDoc(doc(db, 'shops', input.shopId, 'sales', input.saleId), {
        fiscalStatus: 'emitida',
        fiscalType: input.fiscalType,
        fiscalNumber: input.fiscalNumber,
        updatedAt: serverTimestamp(),
      });
      recordSyncSuccess();
      return { ok: true, data: { fiscalNumber: input.fiscalNumber } };
    } catch (err) {
      return buildBatchErrorResult<{ fiscalNumber: string }>({
        err,
        operationType: OperationType.UPDATE,
        fallbackPath: path,
        stageLabel,
        batchOps: [{ operation: 'update', collection: 'sales', path }],
        payloadSummary: {
          saleNumber: input.saleNumber,
          fiscalType: input.fiscalType,
          fiscalNumber: input.fiscalNumber,
        },
        queueEntry: {
          kind: 'emit_fiscal',
          label: `Emissão ${input.fiscalNumber} (${input.saleNumber})`,
          shopId: input.shopId,
          uid: input.uid,
          payload: input as unknown as Record<string, unknown>,
        },
        skipQueueOnFailure: options?.skipQueueOnFailure,
      });
    }
  }

  async mutateStaff(
    input: StaffMutationInput,
    options?: RepositoryMutationOptions
  ): Promise<RepositoryResult<{ staffId: string }>> {
    const path = `shops/${input.shopId}/staff/${input.staffId}`;
    const stageLabel = `Etapa 1/1 · staff (${input.action})`;
    try {
      if (input.action === 'delete') {
        await deleteDoc(doc(db, 'shops', input.shopId, 'staff', input.staffId));
      } else if (input.action === 'create' && input.data) {
        await setDoc(doc(db, 'shops', input.shopId, 'staff', input.staffId), {
          ownerId: input.uid,
          name: (input.data.name || 'Colaborador').trim().slice(0, 80),
          role: input.data.role || 'vendedor',
          storeId: (input.data.storeId || 'store_matriz').slice(0, 128),
          commissionRate: Math.max(0, Math.min(100, Number(input.data.commissionRate) || 0)),
          active: input.data.active !== undefined ? input.data.active : true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (input.action === 'update' && input.data) {
        const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
        if (input.data.name !== undefined) patch.name = input.data.name.trim().slice(0, 80);
        if (input.data.role !== undefined) patch.role = input.data.role;
        if (input.data.storeId !== undefined) patch.storeId = input.data.storeId.slice(0, 128);
        if (input.data.commissionRate !== undefined) {
          patch.commissionRate = Math.max(0, Math.min(100, Number(input.data.commissionRate) || 0));
        }
        if (input.data.active !== undefined) patch.active = Boolean(input.data.active);
        await updateDoc(doc(db, 'shops', input.shopId, 'staff', input.staffId), patch);
      }
      recordSyncSuccess();
      return { ok: true, data: { staffId: input.staffId } };
    } catch (err) {
      return buildBatchErrorResult<{ staffId: string }>({
        err,
        operationType:
          input.action === 'delete'
            ? OperationType.DELETE
            : input.action === 'create'
              ? OperationType.CREATE
              : OperationType.UPDATE,
        fallbackPath: path,
        stageLabel,
        batchOps: [
          {
            operation: input.action === 'delete' ? 'delete' : input.action === 'create' ? 'create' : 'update',
            collection: 'staff',
            path,
          },
        ],
        payloadSummary: {
          action: input.action,
          staffId: input.staffId,
          role: input.data?.role,
        },
        queueEntry: {
          kind: 'staff_mutation',
          label: `Equipe (${input.action}) · ${input.data?.name || input.staffId}`,
          shopId: input.shopId,
          uid: input.uid,
          payload: input as unknown as Record<string, unknown>,
        },
        skipQueueOnFailure: options?.skipQueueOnFailure,
      });
    }
  }

  async mutateStore(
    input: StoreMutationInput,
    options?: RepositoryMutationOptions
  ): Promise<RepositoryResult<{ storeId: string }>> {
    const path = `shops/${input.shopId}/stores/${input.storeId}`;
    const stageLabel = `Etapa 1/1 · stores (${input.action})`;
    try {
      if (input.action === 'delete') {
        await deleteDoc(doc(db, 'shops', input.shopId, 'stores', input.storeId));
      } else if (input.action === 'create' && input.data) {
        await setDoc(doc(db, 'shops', input.shopId, 'stores', input.storeId), {
          ownerId: input.uid,
          name: input.data.name.trim().slice(0, 80),
          city: (input.data.city || '').trim().slice(0, 80),
          address: (input.data.address || '').trim().slice(0, 160),
          phone: (input.data.phone || '').trim().slice(0, 24),
          isMatrix: input.data.isMatrix,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (input.action === 'update' && input.data) {
        await updateDoc(doc(db, 'shops', input.shopId, 'stores', input.storeId), {
          name: input.data.name.trim().slice(0, 80),
          city: (input.data.city || '').trim().slice(0, 80),
          address: (input.data.address || '').trim().slice(0, 160),
          phone: (input.data.phone || '').trim().slice(0, 24),
          isMatrix: input.data.isMatrix,
          updatedAt: serverTimestamp(),
        });
      }
      recordSyncSuccess();
      return { ok: true, data: { storeId: input.storeId } };
    } catch (err) {
      return buildBatchErrorResult<{ storeId: string }>({
        err,
        operationType:
          input.action === 'delete'
            ? OperationType.DELETE
            : input.action === 'create'
              ? OperationType.CREATE
              : OperationType.UPDATE,
        fallbackPath: path,
        stageLabel,
        batchOps: [
          {
            operation: input.action === 'delete' ? 'delete' : input.action === 'create' ? 'create' : 'update',
            collection: 'stores',
            path,
          },
        ],
        payloadSummary: {
          action: input.action,
          storeId: input.storeId,
          name: input.data?.name,
        },
        queueEntry: {
          kind: 'store_mutation',
          label: `Unidade (${input.action}) · ${input.data?.name || input.storeId}`,
          shopId: input.shopId,
          uid: input.uid,
          payload: input as unknown as Record<string, unknown>,
        },
        skipQueueOnFailure: options?.skipQueueOnFailure,
      });
    }
  }

  async retryQueuedOperation(opId: string): Promise<RepositoryResult<unknown>> {
    const state = getSyncQueueState();
    const op = state.queue.find((q) => q.id === opId);
    if (!op) {
      return { ok: false, errorMessage: 'Operação não encontrada na fila local.' };
    }

    let result: RepositoryResult<unknown>;
    if (op.kind === 'save_order_transaction') {
      result = await this.saveOrderTransaction(
        op.payload as unknown as SaveOrderTransactionInput,
        { skipQueueOnFailure: true }
      );
    } else if (op.kind === 'close_sale_transaction') {
      result = await this.closeSaleTransaction(
        op.payload as unknown as CloseSaleTransactionInput,
        { skipQueueOnFailure: true }
      );
    } else if (op.kind === 'emit_fiscal') {
      result = await this.emitFiscal(op.payload as unknown as EmitFiscalInput, {
        skipQueueOnFailure: true,
      });
    } else if (op.kind === 'staff_mutation') {
      result = await this.mutateStaff(op.payload as unknown as StaffMutationInput, {
        skipQueueOnFailure: true,
      });
    } else if (op.kind === 'store_mutation') {
      result = await this.mutateStore(op.payload as unknown as StoreMutationInput, {
        skipQueueOnFailure: true,
      });
    } else {
      return { ok: false, errorMessage: 'Tipo de operação desconhecido.' };
    }

    if (result.ok) {
      removeQueuedOperation(opId);
    } else {
      updateQueuedOperationStatus(opId, {
        status: 'error',
        attempts: op.attempts + 1,
        failedStage: result.failedStage,
        lastError: result.errorMessage,
      });
    }
    return result;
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
