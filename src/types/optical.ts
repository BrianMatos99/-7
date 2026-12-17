import type { Timestamp } from 'firebase/firestore';

export type StaffRole = 'gerente' | 'vendedor' | 'caixa' | 'montador' | 'optometrista';

export type PrescriptionOrigin = 'otica_optometrista' | 'receita_externa';

export type LensType = 'visao_simples' | 'multifocal' | 'bifocal' | 'ocupacional' | 'contato';

export type AssemblyType = 'montagem_propria' | 'lab_externo';

export type ServiceOrderStatus =
  | 'orcamento'
  | 'aprovado'
  | 'laboratorio'
  | 'lente_chegou'
  | 'montagem'
  | 'conferencia'
  | 'pronto'
  | 'entregue'
  | 'garantia'
  | 'cancelado';

export type ProductCategory =
  | 'armacao_grau'
  | 'solar'
  | 'lente_oftalmica'
  | 'lente_contato'
  | 'acessorio'
  | 'servico';

export type FrameMaterial = 'acetato' | 'metal' | 'titanio' | 'tr90' | 'misto' | '';
export type LensOriginType = 'pronta' | 'surfacada' | '';

export type PaymentMethod =
  | 'pix'
  | 'dinheiro'
  | 'debito'
  | 'credito'
  | 'crediario'
  | 'convenio'
  | 'link_pagamento'
  | 'transferencia'
  | 'boleto';

export type FiscalStatus = 'nao_solicitada' | 'pendente' | 'emitida';

export type FiscalType = 'nenhuma' | 'nfce' | 'nfe';

export type SaleStatus = 'pago' | 'crediario' | 'cancelado';

export type InstallmentStatus = 'aberto' | 'pago' | 'atrasado';

export type BillingTriggerMode = 'relative_due' | 'day_of_month' | 'specific_date';

export type BillingTargetScope = 'all_open' | 'overdue_only' | 'upcoming_only';

export type CashRegisterStatus = 'aberto' | 'fechado';

export type PayableCategory = 'armacao' | 'laboratorio' | 'despesa_fixa' | 'outro';

export type PayableStatus = 'aberto' | 'pago';

export type AuditActionType =
  | 'alteracao_preco'
  | 'desconto_acima_limite'
  | 'cancelamento_os'
  | 'exclusao_os'
  | 'estorno_venda'
  | 'ajuste_estoque';

export interface BillingRule {
  id: string;
  ownerId: string;
  title: string;
  triggerMode: BillingTriggerMode;
  dayOffset: number;
  dayOfMonth: number;
  specificDate?: string;
  sendTime: string;
  channel: 'whatsapp';
  targetScope: BillingTargetScope;
  template: string;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Shop {
  id: string;
  ownerId: string;
  name: string;
  cnpj?: string;
  phone?: string;
  whatsappTemplateReady?: string;
  whatsappTemplateBirthday?: string;
  whatsappTemplateRenewal?: string;
  activeStoreId?: string;
  managerLogin?: string;
  managerPassSalt?: string;
  managerPassHash?: string;
  seededDemo: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface StoreUnit {
  id: string;
  ownerId: string;
  name: string;
  city?: string;
  address?: string;
  phone?: string;
  isMatrix: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface StaffMember {
  id: string;
  ownerId: string;
  name: string;
  role: StaffRole;
  storeId: string;
  commissionRate: number;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Customer {
  id: string;
  ownerId: string;
  name: string;
  cpf?: string;
  rg?: string;
  phone: string;
  birthDate?: string;
  email?: string;
  address?: string;
  convenio?: string;
  storeId: string;
  allergies?: string;
  preferences?: string;
  notes?: string;
  lastExamDate?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type CustomerDocumentType =
  | 'receita_medica'
  | 'identidade_cpf'
  | 'comprovante_residencia'
  | 'contrato_crediario'
  | 'convenio'
  | 'termo_garantia'
  | 'outro';

export type CustomerDocumentStatus = 'valido' | 'pendente' | 'vencido';

export interface CustomerDocument {
  id: string;
  ownerId: string;
  customerId: string;
  customerName: string;
  storeId: string;
  title: string;
  docType: CustomerDocumentType;
  docNumber?: string;
  issueDate?: string;
  expiryDate?: string;
  fileName?: string;
  fileUrl?: string;
  status: CustomerDocumentStatus;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Prescription {
  id: string;
  ownerId: string;
  customerId: string;
  customerName: string;
  origin: PrescriptionOrigin;
  professionalName?: string;
  professionalCrm?: string;
  examDate: string;
  expiryDate?: string;
  lensType: LensType;
  odEsf: string;
  odCil: string;
  odEixo?: string;
  odAdd?: string;
  odDnp?: string;
  odDnpPerto?: string;
  odAltura?: string;
  oeEsf: string;
  oeCil: string;
  oeEixo?: string;
  oeAdd?: string;
  oeDnp?: string;
  oeDnpPerto?: string;
  oeAltura?: string;
  dpTotal?: string;
  prisma?: string;
  prismaBase?: string;
  medidaAro?: string;
  queixa?: string;
  fileName?: string;
  fileUrl?: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface StageLogEntry {
  stage: string;
  at: string;
  by: string;
  note?: string;
}

export interface ServiceOrder {
  id: string;
  ownerId: string;
  orderNumber: string;
  storeId: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  prescriptionId?: string;
  prescriptionSummary?: string;
  isSolarNoRx?: boolean;
  isCustomerFrame?: boolean;
  frameDamageChecklist?: string;
  sellerId?: string;
  sellerName?: string;
  assemblerName?: string;
  frameDescription: string;
  frameProductId?: string;
  frameReserved?: boolean;
  lensDescription: string;
  treatments?: string;
  assemblyType: AssemblyType;
  labName?: string;
  labOrderCode?: string;
  dueDate?: string;
  status: ServiceOrderStatus;
  stageHistory?: string;
  lensometryChecked?: boolean;
  lensometrySummary?: string;
  lensometryCheckedBy?: string;
  totalAmount: number;
  discountAmount?: number;
  discountPercent?: number;
  depositAmount: number;
  paymentMethod?: PaymentMethod;
  installmentsCount?: number;
  paymentRecorded?: boolean;
  paidSaleId?: string;
  stockDeducted?: boolean;
  commissionRecorded?: boolean;
  whatsappNotified: boolean;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Product {
  id: string;
  ownerId: string;
  sku: string;
  barcode: string;
  name: string;
  brand?: string;
  modelRef?: string;
  color?: string;
  frameSize?: string;
  frameMaterial?: FrameMaterial;
  lensOriginType?: LensOriginType;
  category: ProductCategory;
  storeId: string;
  costPrice: number;
  salePrice: number;
  stockQty: number;
  reservedQty?: number;
  minStock: number;
  supplier?: string;
  imageKey?: string;
  imageUrl?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ProductMedia {
  id: string;
  ownerId: string;
  productId: string;
  dataUrl: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Sale {
  id: string;
  ownerId: string;
  saleNumber: string;
  storeId: string;
  customerId?: string;
  customerName: string;
  serviceOrderId?: string;
  sellerId?: string;
  sellerName?: string;
  commissionRate: number;
  commissionAmount: number;
  paymentMethod: PaymentMethod;
  installmentsCount: number;
  totalAmount: number;
  discountAmount: number;
  fiscalStatus: FiscalStatus;
  fiscalType: FiscalType;
  fiscalNumber?: string;
  itemsSummary: string;
  status: SaleStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Installment {
  id: string;
  ownerId: string;
  saleId: string;
  saleNumber: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  storeId: string;
  installmentNumber: number;
  totalInstallments: number;
  dueDate: string;
  amount: number;
  status: InstallmentStatus;
  paidDate?: string;
  lastNotifiedAt?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type DiscountType = 'percent' | 'fixed';

export type PromotionScope = 'all' | ProductCategory;

export interface Promotion {
  id: string;
  ownerId: string;
  title: string;
  description?: string;
  discountType: DiscountType;
  discountValue: number;
  categoryScope: PromotionScope;
  startDate?: string;
  endDate?: string;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type AppointmentServiceType =
  | 'exame_vista'
  | 'ajuste_conserto'
  | 'orcamento'
  | 'entrega'
  | 'lente_contato';

export type AppointmentStatus =
  | 'agendado'
  | 'aguardando'
  | 'em_atendimento'
  | 'concluido'
  | 'cancelado';

export interface Appointment {
  id: string;
  ownerId: string;
  storeId: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  staffId?: string;
  staffName?: string;
  serviceType: AppointmentServiceType;
  date: string;
  time: string;
  status: AppointmentStatus;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SalesGoal {
  id: string;
  ownerId: string;
  storeId: string;
  monthKey: string;
  storeTarget: number;
  splitEqually: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface StaffGoal {
  id: string;
  ownerId: string;
  storeId: string;
  monthKey: string;
  staffId: string;
  staffName: string;
  participating: boolean;
  targetAmount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type PostSaleReason =
  | 'adaptacao_lente'
  | 'entrega_recente'
  | 'ajuste_cortesia'
  | 'garantia';

export type PostSaleStatus = 'pendente' | 'contatado' | 'resolvido';

export interface PostSaleFollowup {
  id: string;
  ownerId: string;
  storeId: string;
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  serviceOrderId?: string;
  orderNumber?: string;
  reason: PostSaleReason;
  dueDate: string;
  status: PostSaleStatus;
  rating: number;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CashRegisterSession {
  id: string;
  ownerId: string;
  storeId: string;
  operatorId?: string;
  operatorName: string;
  openedAtISO: string;
  closedAtISO?: string;
  openingBalance: number;
  cashSalesTotal: number;
  pixCardTotal: number;
  countedBalance?: number;
  differenceAmount?: number;
  status: CashRegisterStatus;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PayableBill {
  id: string;
  ownerId: string;
  storeId: string;
  description: string;
  supplierName: string;
  category: PayableCategory;
  dueDate: string;
  amount: number;
  status: PayableStatus;
  paidDate?: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AuditLogEntry {
  id: string;
  ownerId: string;
  storeId: string;
  action: AuditActionType;
  actorName: string;
  actorRole: string;
  targetType: string;
  targetLabel: string;
  details: string;
  createdAtISO: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type CommissionBasis = 'faturamento' | 'margem';
export type CommissionPayoutStatus = 'pendente' | 'pago';

export interface CommissionPayout {
  id: string;
  ownerId: string;
  storeId: string;
  staffId: string;
  staffName: string;
  periodStart: string;
  periodEnd: string;
  basis: CommissionBasis;
  salesCount: number;
  salesTotal: number;
  commissionRate: number;
  commissionAmount: number;
  bonusAmount: number;
  deductionAmount: number;
  netAmount: number;
  status: CommissionPayoutStatus;
  paidDate?: string;
  notes?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export const FIELD_LIMITS = {
  shopName: 80,
  customerName: 100,
  phone: 24,
  rg: 24,
  address: 160,
  notes: 500,
  orderNotes: 400,
  productName: 100,
  sku: 32,
  barcode: 32,
  itemsSummary: 400,
  promoTitle: 80,
  docTitle: 100,
  docNumber: 60,
  docFileName: 120,
  docFileUrl: 300,
  docNotes: 400,
} as const;

export const ROLE_DISCOUNT_LIMITS: Record<StaffRole, number> = {
  gerente: 50,
  vendedor: 10,
  caixa: 5,
  optometrista: 10,
  montador: 5,
};

export const CUSTOMER_DOC_TYPE_LABELS: Record<CustomerDocumentType, string> = {
  receita_medica: 'Receita Médica / Exame',
  identidade_cpf: 'RG / CNH / CPF',
  comprovante_residencia: 'Comprovante de Residência',
  contrato_crediario: 'Contrato / Carnê Crediário',
  convenio: 'Autorização de Convênio',
  termo_garantia: 'Termo de Garantia / Entrega',
  outro: 'Outro Documento',
};

export const CUSTOMER_DOC_STATUS_LABELS: Record<CustomerDocumentStatus, string> = {
  valido: 'Válido',
  pendente: 'Pendente',
  vencido: 'Vencido',
};

export const ROLE_LABELS: Record<StaffRole, string> = {
  gerente: 'Gerente',
  vendedor: 'Vendedor(a)',
  caixa: 'Caixa',
  montador: 'Montador(a)',
  optometrista: 'Optometrista',
};

export const LENS_TYPE_LABELS: Record<LensType, string> = {
  visao_simples: 'Visão Simples',
  multifocal: 'Multifocal',
  bifocal: 'Bifocal',
  ocupacional: 'Ocupacional',
  contato: 'Lente de Contato',
};

export const OS_STATUS_ORDER: ServiceOrderStatus[] = [
  'orcamento',
  'aprovado',
  'montagem',
  'conferencia',
  'pronto',
  'entregue',
];

export const OS_STATUS_LABELS: Record<ServiceOrderStatus, string> = {
  orcamento: 'Orçamento',
  aprovado: 'Aguardando Lab',
  laboratorio: 'Enviada ao Lab',
  lente_chegou: 'Lente Recebida',
  montagem: 'Em Montagem',
  conferencia: 'Conferência Técnica',
  pronto: 'Pronto p/ Retirada',
  entregue: 'Entregue',
  garantia: 'Garantia / Refação',
  cancelado: 'Cancelado',
};

export const CATEGORY_LABELS: Record<ProductCategory, string> = {
  armacao_grau: 'Armações de Grau',
  solar: 'Óculos Solares',
  lente_oftalmica: 'Lentes Oftálmicas',
  lente_contato: 'Lentes de Contato',
  acessorio: 'Acessórios & Soluções',
  servico: 'Serviços e Consertos',
};

export const FRAME_MATERIAL_LABELS: Record<Exclude<FrameMaterial, ''>, string> = {
  acetato: 'Acetato',
  metal: 'Metal',
  titanio: 'Titânio',
  tr90: 'TR-90',
  misto: 'Misto',
};

export const PAYABLE_CATEGORY_LABELS: Record<PayableCategory, string> = {
  armacao: 'Fornecedor de Armações',
  laboratorio: 'Laboratório Óptico',
  despesa_fixa: 'Despesa Fixa (Aluguel / Equipe)',
  outro: 'Outras Despesas',
};

export const AUDIT_ACTION_LABELS: Record<AuditActionType, string> = {
  alteracao_preco: 'Alteração de Preço',
  desconto_acima_limite: 'Desconto Acima do Limite',
  cancelamento_os: 'Cancelamento de O.S.',
  exclusao_os: 'Exclusão de O.S.',
  estorno_venda: 'Estorno / Garantia',
  ajuste_estoque: 'Ajuste Manual de Estoque',
};

export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  pix: 'Pix',
  dinheiro: 'Dinheiro',
  debito: 'Cartão Débito',
  credito: 'Cartão Crédito',
  crediario: 'Crediário / Carnê',
  convenio: 'Convênio',
  link_pagamento: 'Link de Pagamento',
  transferencia: 'Transferência / TED',
  boleto: 'Boleto Bancário',
};

export const FISCAL_STATUS_LABELS: Record<FiscalStatus, string> = {
  nao_solicitada: 'Não solicitada',
  pendente: 'Pendente emissão',
  emitida: 'Emitida',
};

export const PRODUCT_IMAGE_MAP: Record<string, string> = {
  tortoise: '/src/assets/images/frame_acetate_tortoise_1797452197017.jpg',
  titanium: '/src/assets/images/frame_titanium_gold_1797452197470.jpg',
  sunglasses: '/src/assets/images/sunglasses_polarized_1797452197732.jpg',
};

export function resolveProductImageSrc(
  product: Product,
  productMediaMap?: Record<string, string>
): string | undefined {
  if (product.imageKey === 'media') {
    const media = productMediaMap?.[product.id];
    if (media && /^data:image\/(webp|jpeg|png);base64,[a-zA-Z0-9+/=]+$/.test(media)) {
      return media;
    }
  }
  if (product.imageKey === 'url' && product.imageUrl) {
    const trimmed = product.imageUrl.trim();
    if (/^(https?:\/\/|\/)/i.test(trimmed)) {
      return trimmed;
    }
  }
  if (product.imageKey && PRODUCT_IMAGE_MAP[product.imageKey]) {
    return PRODUCT_IMAGE_MAP[product.imageKey];
  }
  if (product.imageUrl && /^(https?:\/\/|\/)/i.test(product.imageUrl.trim())) {
    return product.imageUrl.trim();
  }
  return undefined;
}

export function formatBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number.isFinite(value) ? value : 0);
}

export function formatDateBR(isoDate?: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function nowTimeBR(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function addDaysISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysToISO(baseISO: string, days: number): string {
  const [y, m, day] = baseISO.split('-').map(Number);
  if (!y || !m || !day) return addDaysISO(days);
  const d = new Date(y, m - 1, day);
  d.setDate(d.getDate() + days);
  const ry = d.getFullYear();
  const rm = String(d.getMonth() + 1).padStart(2, '0');
  const rday = String(d.getDate()).padStart(2, '0');
  return `${ry}-${rm}-${rday}`;
}

export function isValidWhatsAppPhone(phone?: string): boolean {
  if (!phone) return false;
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

export function isOrderPaidInFinance(order: ServiceOrder, sales: Sale[]): boolean {
  if (order.paymentRecorded) return true;
  return sales.some((s) => s.serviceOrderId === order.id && s.status !== 'cancelado');
}

export function getAvailableProductQty(product: Product): number {
  if (product.category === 'servico') return 9999;
  return Math.max(0, (product.stockQty || 0) - (product.reservedQty || 0));
}

export function parseStageHistory(raw?: string): StageLogEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendStageHistory(
  raw: string | undefined,
  entry: StageLogEntry
): string {
  const list = [...parseStageHistory(raw), entry].slice(-8);
  const json = JSON.stringify(list);
  return json.slice(0, 1200);
}

export function sanitizePhoneForWhatsApp(phone?: string): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  return digits.startsWith('55') ? digits : `55${digits}`;
}

export function buildWhatsAppHref(phone: string | undefined, message: string): string {
  const num = sanitizePhoneForWhatsApp(phone);
  if (!num) return '#';
  return `https://wa.me/${num}?text=${encodeURIComponent(message)}`;
}

export function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`;
}

export const BILLING_TRIGGER_LABELS: Record<BillingTriggerMode, string> = {
  relative_due: 'Dias em relação ao vencimento',
  day_of_month: 'Dia fixo do mês',
  specific_date: 'Data específica do calendário',
};

export const BILLING_SCOPE_LABELS: Record<BillingTargetScope, string> = {
  all_open: 'Todas as parcelas em aberto',
  overdue_only: 'Somente parcelas vencidas',
  upcoming_only: 'Somente parcelas a vencer / hoje',
};

export function diffDaysISO(fromISO: string, toISO: string): number {
  const [fy, fm, fd] = fromISO.split('-').map(Number);
  const [ty, tm, td] = toISO.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return Number.NaN;
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

export function formatRuleScheduleLabel(rule: BillingRule): string {
  if (rule.triggerMode === 'relative_due') {
    if (rule.dayOffset === 0) return `No dia do vencimento · ${rule.sendTime}`;
    if (rule.dayOffset < 0) {
      const abs = Math.abs(rule.dayOffset);
      return `${abs} ${abs === 1 ? 'dia' : 'dias'} antes do vencimento · ${rule.sendTime}`;
    }
    return `${rule.dayOffset} ${rule.dayOffset === 1 ? 'dia' : 'dias'} após o vencimento · ${rule.sendTime}`;
  }
  if (rule.triggerMode === 'day_of_month') {
    return `Todo dia ${String(rule.dayOfMonth).padStart(2, '0')} do mês · ${rule.sendTime}`;
  }
  return `Data específica ${formatDateBR(rule.specificDate)} · ${rule.sendTime}`;
}

export function doesRuleMatchInstallmentOnDate(
  rule: BillingRule,
  inst: Installment,
  targetDateISO: string
): boolean {
  if (!rule.active || inst.status === 'pago') return false;

  if (rule.targetScope === 'overdue_only' && !(inst.dueDate < targetDateISO)) {
    return false;
  }
  if (rule.targetScope === 'upcoming_only' && !(inst.dueDate >= targetDateISO)) {
    return false;
  }

  if (rule.triggerMode === 'relative_due') {
    return diffDaysISO(inst.dueDate, targetDateISO) === rule.dayOffset;
  }
  if (rule.triggerMode === 'day_of_month') {
    const day = Number(targetDateISO.slice(8, 10));
    return day === rule.dayOfMonth;
  }
  return Boolean(rule.specificDate) && rule.specificDate === targetDateISO;
}

export function renderBillingMessage(
  template: string,
  inst: Installment,
  shopName: string
): string {
  const firstName = inst.customerName.trim().split(' ')[0] || inst.customerName;
  return template
    .replaceAll('{cliente}', firstName)
    .replaceAll('{nome_completo}', inst.customerName)
    .replaceAll('{parcela}', `${inst.installmentNumber}/${inst.totalInstallments}`)
    .replaceAll('{valor}', formatBRL(inst.amount))
    .replaceAll('{vencimento}', formatDateBR(inst.dueDate))
    .replaceAll('{venda}', inst.saleNumber)
    .replaceAll('{otica}', shopName);
}

export const APPOINTMENT_TYPE_LABELS: Record<AppointmentServiceType, string> = {
  exame_vista: 'Exame de Vista / Optometria',
  ajuste_conserto: 'Ajuste / Conserto na Oficina',
  orcamento: 'Escolha de Armação / Orçamento',
  entrega: 'Entrega de Óculos',
  lente_contato: 'Adaptação Lente de Contato',
};

export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  agendado: 'Agendado',
  aguardando: 'Na Recepção',
  em_atendimento: 'Em Atendimento',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
};

export const POST_SALE_REASON_LABELS: Record<PostSaleReason, string> = {
  adaptacao_lente: 'Adaptação de Lente (7 dias)',
  entrega_recente: 'Retorno Pós-Entrega (30 dias)',
  ajuste_cortesia: 'Ajuste Cortesia / Plaquetas',
  garantia: 'Acionamento de Garantia',
};

export const POST_SALE_STATUS_LABELS: Record<PostSaleStatus, string> = {
  pendente: 'Pendente',
  contatado: 'Contatado',
  resolvido: 'Resolvido',
};

export function currentMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthYearLabel(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const months = [
    'Janeiro',
    'Fevereiro',
    'Março',
    'Abril',
    'Maio',
    'Junho',
    'Julho',
    'Agosto',
    'Setembro',
    'Outubro',
    'Novembro',
    'Dezembro',
  ];
  if (!y || !m || m < 1 || m > 12) return monthKey;
  return `${months[m - 1]} / ${y}`;
}

export function getTimestampISODate(ts: unknown): string {
  const obj = ts as { toDate?: () => Date; seconds?: number } | undefined;
  let dt: Date | null = null;
  if (obj && typeof obj.toDate === 'function') {
    dt = obj.toDate();
  } else if (obj && typeof obj.seconds === 'number') {
    dt = new Date(obj.seconds * 1000);
  }
  if (!dt || Number.isNaN(dt.getTime())) return '';
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

export interface BirthdayStatus {
  isValid: boolean;
  isToday: boolean;
  isThisMonth: boolean;
  isUpcoming7Days: boolean;
  daysUntil: number;
  ageTurning: number | null;
  dayMonthLabel: string;
}

export function getBirthdayStatus(
  birthDate?: string,
  referenceISO: string = todayISO()
): BirthdayStatus {
  const invalid: BirthdayStatus = {
    isValid: false,
    isToday: false,
    isThisMonth: false,
    isUpcoming7Days: false,
    daysUntil: 999,
    ageTurning: null,
    dayMonthLabel: '—',
  };
  if (!birthDate) return invalid;
  const parts = birthDate.trim().split('-');
  if (parts.length !== 3) return invalid;
  const by = Number(parts[0]);
  const bm = Number(parts[1]);
  const bd = Number(parts[2]);
  if (!by || !bm || !bd || bm < 1 || bm > 12 || bd < 1 || bd > 31) return invalid;

  const refParts = referenceISO.split('-').map(Number);
  const ry = refParts[0];
  const rm = refParts[1];
  const rd = refParts[2];
  if (!ry || !rm || !rd) return invalid;

  const refUtc = Date.UTC(ry, rm - 1, rd);
  let targetYear = ry;
  let nextUtc = Date.UTC(targetYear, bm - 1, bd);
  if (nextUtc < refUtc) {
    targetYear = ry + 1;
    nextUtc = Date.UTC(targetYear, bm - 1, bd);
  }
  const daysUntil = Math.round((nextUtc - refUtc) / 86_400_000);
  const isToday = bm === rm && bd === rd;
  const isThisMonth = bm === rm;
  const isUpcoming7Days = daysUntil > 0 && daysUntil <= 7;
  const ageTurning = targetYear > by ? targetYear - by : null;
  const dayMonthLabel = `${String(bd).padStart(2, '0')}/${String(bm).padStart(2, '0')}`;

  return {
    isValid: true,
    isToday,
    isThisMonth,
    isUpcoming7Days,
    daysUntil,
    ageTurning,
    dayMonthLabel,
  };
}

