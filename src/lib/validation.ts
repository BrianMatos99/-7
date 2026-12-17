import { z } from 'zod';
import { ROLE_DISCOUNT_LIMITS, StaffRole } from '../types/optical';

export const customerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Informe o nome completo do cliente.')
    .max(100, 'Nome pode ter no máximo 100 caracteres.'),
  phone: z
    .string()
    .trim()
    .refine((val) => {
      const digits = val.replace(/\D/g, '');
      return digits.length >= 10 && digits.length <= 15;
    }, 'Informe um WhatsApp válido com DDD (10 a 15 dígitos).'),
  birthDate: z
    .string()
    .trim()
    .min(8, 'Informe a data de nascimento do cliente.'),
  cpf: z.string().trim().max(20).optional().default(''),
  address: z.string().trim().max(160).optional().default(''),
  allergies: z.string().trim().max(200).optional().default(''),
  preferences: z.string().trim().max(200).optional().default(''),
});

const axisSchema = z
  .string()
  .trim()
  .refine((val) => {
    if (!val) return true;
    const n = Number(val.replace(/[°º\s]/g, '').trim());
    return Number.isFinite(n) && n >= 0 && n <= 180;
  }, 'O eixo deve ficar entre 0° e 180°.');

export const prescriptionSchema = z.object({
  examDate: z.string().trim().min(8, 'Informe a data do exame.'),
  odEsf: z.string().trim().min(1, 'Informe o esférico OD.'),
  odCil: z.string().trim().min(1, 'Informe o cilíndrico OD.'),
  odEixo: axisSchema.optional().default(''),
  oeEsf: z.string().trim().min(1, 'Informe o esférico OE.'),
  oeCil: z.string().trim().min(1, 'Informe o cilíndrico OE.'),
  oeEixo: axisSchema.optional().default(''),
});

export const serviceOrderBusinessSchema = z
  .object({
    frameDescription: z
      .string()
      .trim()
      .min(2, 'Informe a armação ou produto principal.')
      .max(120),
    lensDescription: z
      .string()
      .trim()
      .min(2, 'Informe o par de lentes ou serviço.')
      .max(160),
    totalAmount: z.number().min(0, 'O valor total não pode ser negativo.'),
    depositAmount: z.number().min(0, 'A entrada não pode ser negativa.'),
    isSolarNoRx: z.boolean(),
    hasValidPrescription: z.boolean(),
    isCustomerFrame: z.boolean(),
    frameDamageChecklist: z.string().trim(),
  })
  .superRefine((data, ctx) => {
    if (data.totalAmount > 0 && data.depositAmount > data.totalAmount) {
      ctx.addIssue({
        code: 'custom',
        message: 'A entrada não pode ser maior que o valor total.',
      });
    }
    if (!data.isSolarNoRx && !data.hasValidPrescription) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Regra obrigatória: vincule ou preencha uma receita válida (ou marque "Óculos Solar sem Grau").',
      });
    }
    if (data.isCustomerFrame && data.frameDamageChecklist.length < 4) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Armação do cliente exige preenchimento do checklist/termo de estado da peça.',
      });
    }
  });

export const productSchema = z.object({
  sku: z.string().trim().min(1, 'Informe o SKU.').max(32),
  barcode: z.string().trim().min(1, 'Informe o código de barras.').max(32),
  name: z.string().trim().min(2, 'Informe o nome do produto.').max(100),
  costPrice: z.number().min(0),
  salePrice: z.number().min(0),
  stockQty: z.number().min(0),
  minStock: z.number().min(0),
});

export const payableSchema = z.object({
  description: z.string().trim().min(2, 'Informe a descrição da conta.').max(120),
  supplierName: z.string().trim().min(2, 'Informe o fornecedor / laboratório.').max(80),
  dueDate: z.string().trim().min(8, 'Informe a data de vencimento.'),
  amount: z.number().positive('O valor deve ser maior que zero.'),
});

export function validateDiscountByRole(params: {
  subtotal: number;
  discountAmount: number;
  role?: StaffRole;
  managerAuthorized?: boolean;
}): {
  ok: boolean;
  percent: number;
  maxAllowedPercent: number;
  reason?: string;
} {
  const role: StaffRole = params.role || 'vendedor';
  const maxAllowedPercent = ROLE_DISCOUNT_LIMITS[role] ?? 10;
  if (params.subtotal <= 0 || params.discountAmount <= 0) {
    return { ok: true, percent: 0, maxAllowedPercent };
  }
  const percent = Number(((params.discountAmount / params.subtotal) * 100).toFixed(2));
  if (percent > maxAllowedPercent && !params.managerAuthorized) {
    return {
      ok: false,
      percent,
      maxAllowedPercent,
      reason: `Desconto de ${percent.toFixed(1)}% excede o limite de ${maxAllowedPercent}% para ${role}. Solicite liberação do Gerente.`,
    };
  }
  return { ok: true, percent, maxAllowedPercent };
}
