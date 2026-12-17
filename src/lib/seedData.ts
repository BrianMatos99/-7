import { doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { addDaysISO, todayISO } from '../types/optical';

export async function createEmptyShop(params: {
  uid: string;
  shopName: string;
  storeName: string;
  city: string;
  phone: string;
  sellerName?: string;
  managerName?: string;
  cashierName?: string;
}): Promise<string> {
  const shopId = `shop_${params.uid.slice(0, 16)}`;
  const storeId = 'store_matriz';

  try {
    await setDoc(doc(db, 'shops', shopId), {
      ownerId: params.uid,
      name: params.shopName.trim().slice(0, 80) || 'IDEAL ÓTICA',
      cnpj: '',
      phone: params.phone.trim().slice(0, 24),
      whatsappTemplateReady:
        'Olá, {cliente}! Seus óculos da OS {os} já estão prontos na {loja}. Saldo pendente: {saldo}.',
      whatsappTemplateBirthday:
        'Parabéns, {cliente}! A {otica} deseja um feliz aniversário! Passe na loja para conferir nossas condições especiais de aniversário.',
      whatsappTemplateRenewal:
        'Olá, {cliente}! Já faz 1 ano desde a sua última avaliação visual na {otica}. Que tal agendar sua revisão anual?',
      activeStoreId: storeId,
      seededDemo: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `shops/${shopId}`);
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'shops', shopId, 'stores', storeId), {
      ownerId: params.uid,
      name: params.storeName.trim().slice(0, 80) || 'IDEAL ÓTICA — Loja Única',
      city: params.city.trim().slice(0, 80),
      address: '',
      phone: params.phone.trim().slice(0, 24),
      isMatrix: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // 3 funções informadas: 1 Gerente, 1 Vendedor, 1 Caixa
    batch.set(doc(db, 'shops', shopId, 'staff', 'staff_gerente'), {
      ownerId: params.uid,
      name: (params.managerName || 'Gerente').trim().slice(0, 80),
      role: 'gerente',
      storeId,
      commissionRate: 0,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'shops', shopId, 'staff', 'staff_vendedor'), {
      ownerId: params.uid,
      name: (params.sellerName || 'Vendedor(a)').trim().slice(0, 80),
      role: 'vendedor',
      storeId,
      commissionRate: 5,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'shops', shopId, 'staff', 'staff_caixa'), {
      ownerId: params.uid,
      name: (params.cashierName || 'Caixa').trim().slice(0, 80),
      role: 'caixa',
      storeId,
      commissionRate: 0,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'billingRules', 'rule_pre_vencimento'), {
      ownerId: params.uid,
      title: 'Lembrete prévio (2 dias antes)',
      triggerMode: 'relative_due',
      dayOffset: -2,
      dayOfMonth: 10,
      specificDate: '',
      sendTime: '09:00',
      channel: 'whatsapp',
      targetScope: 'upcoming_only',
      template:
        'Olá, {cliente}! Passando para lembrar que a parcela {parcela} ({valor}) na {otica} vence em {vencimento}. Qualquer dúvida estamos à disposição!',
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'billingRules', 'rule_dia_vencimento'), {
      ownerId: params.uid,
      title: 'Aviso no dia do vencimento',
      triggerMode: 'relative_due',
      dayOffset: 0,
      dayOfMonth: 10,
      specificDate: '',
      sendTime: '09:30',
      channel: 'whatsapp',
      targetScope: 'upcoming_only',
      template:
        'Olá, {cliente}! Hoje ({vencimento}) vence sua parcela {parcela} no valor de {valor} na {otica}. Podemos enviar a chave Pix para facilitar?',
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'billingRules', 'rule_dia_10'), {
      ownerId: params.uid,
      title: 'Mutirão mensal todo dia 10 (Vencidas)',
      triggerMode: 'day_of_month',
      dayOffset: 0,
      dayOfMonth: 10,
      specificDate: '',
      sendTime: '10:00',
      channel: 'whatsapp',
      targetScope: 'overdue_only',
      template:
        'Olá, {cliente}! Consta em aberto na {otica} a parcela {parcela} ({valor}), vencida em {vencimento}. Vamos regularizar hoje pelo Pix?',
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `shops/${shopId}/stores`);
  }

  return shopId;
}

export async function createDemoShop(uid: string): Promise<string> {
  const shopId = `shop_${uid.slice(0, 16)}`;
  const storeMatriz = 'store_matriz';

  try {
    await setDoc(doc(db, 'shops', shopId), {
      ownerId: uid,
      name: 'IDEAL ÓTICA',
      cnpj: '',
      phone: '',
      whatsappTemplateReady:
        'Olá, {cliente}! Seus óculos da OS {os} estão prontos na {loja}. Saldo: {saldo}.',
      whatsappTemplateBirthday:
        'Parabéns, {cliente}! A {otica} deseja um feliz aniversário com um benefício especial para você neste mês.',
      whatsappTemplateRenewal:
        'Olá, {cliente}! Sua receita completou 1 ano. Agende sua revisão anual de vista na {otica}.',
      activeStoreId: storeMatriz,
      seededDemo: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `shops/${shopId}`);
  }

  const today = todayISO();

  try {
    const batch = writeBatch(db);

    batch.set(doc(db, 'shops', shopId, 'stores', storeMatriz), {
      ownerId: uid,
      name: 'IDEAL ÓTICA — Loja Única',
      city: '',
      address: 'Loja Principal',
      phone: '',
      isMatrix: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'staff', 'staff_gerente'), {
      ownerId: uid,
      name: 'Gerente',
      role: 'gerente',
      storeId: storeMatriz,
      commissionRate: 0,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'shops', shopId, 'staff', 'staff_vendedor'), {
      ownerId: uid,
      name: 'Vendedor(a)',
      role: 'vendedor',
      storeId: storeMatriz,
      commissionRate: 5,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'shops', shopId, 'staff', 'staff_caixa'), {
      ownerId: uid,
      name: 'Caixa',
      role: 'caixa',
      storeId: storeMatriz,
      commissionRate: 0,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'customers', 'cust_1'), {
      ownerId: uid,
      name: 'Fernanda Oliveira',
      cpf: '312.489.720-11',
      phone: '(11) 99123-4488',
      birthDate: '1988-12-18',
      email: '',
      convenio: 'Unimed',
      storeId: storeMatriz,
      notes: 'Prefere armações leves.',
      lastExamDate: today,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'shops', shopId, 'customers', 'cust_2'), {
      ownerId: uid,
      name: 'Carlos Eduardo Lima',
      cpf: '194.205.811-04',
      phone: '(11) 98765-2201',
      birthDate: '1972-04-09',
      email: '',
      convenio: '',
      storeId: storeMatriz,
      notes: 'Revisão anual vencida — chamar no WhatsApp.',
      lastExamDate: '2025-10-10',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'prescriptions', 'rx_1'), {
      ownerId: uid,
      customerId: 'cust_1',
      customerName: 'Fernanda Oliveira',
      origin: 'otica_optometrista',
      professionalName: 'Optometrista Parceiro',
      professionalCrm: '',
      examDate: today,
      expiryDate: addDaysISO(365),
      lensType: 'visao_simples',
      odEsf: '-1,75',
      odCil: '-0,50',
      odEixo: '175°',
      odAdd: '',
      odDnp: '31,5 mm',
      odAltura: '18 mm',
      oeEsf: '-2,00',
      oeCil: '-0,75',
      oeEixo: '10°',
      oeAdd: '',
      oeDnp: '31,0 mm',
      oeAltura: '18 mm',
      dpTotal: '62,5 mm',
      prisma: '',
      medidaAro: '52-18-140',
      queixa: 'Cansaço visual no computador',
      notes: 'Indicado antirreflexo filtro azul.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'products', 'prod_1'), {
      ownerId: uid,
      sku: 'ARM-TOR-01',
      barcode: '7891001000011',
      name: 'Armação Acetato Tartaruga',
      brand: 'Coleção Ideal',
      category: 'armacao_grau',
      storeId: storeMatriz,
      costPrice: 140,
      salePrice: 420,
      stockQty: 5,
      minStock: 2,
      supplier: '',
      imageKey: 'tortoise',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'shops', shopId, 'products', 'prod_2'), {
      ownerId: uid,
      sku: 'SOL-POL-02',
      barcode: '7891001000035',
      name: 'Óculos Solar Polarizado Preto',
      brand: 'Coleção Ideal',
      category: 'solar',
      storeId: storeMatriz,
      costPrice: 160,
      salePrice: 490,
      stockQty: 4,
      minStock: 2,
      supplier: '',
      imageKey: 'sunglasses',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'shops', shopId, 'products', 'prod_3'), {
      ownerId: uid,
      sku: 'SRV-SLD-03',
      barcode: '7891001000073',
      name: 'Solda / Troca de Plaquetas / Ajuste',
      brand: 'Oficina Própria',
      category: 'servico',
      storeId: storeMatriz,
      costPrice: 0,
      salePrice: 45,
      stockQty: 99,
      minStock: 0,
      supplier: '',
      imageKey: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'serviceOrders', 'os_1'), {
      ownerId: uid,
      orderNumber: 'OS-1001',
      storeId: storeMatriz,
      customerId: 'cust_1',
      customerName: 'Fernanda Oliveira',
      customerPhone: '(11) 99123-4488',
      prescriptionId: 'rx_1',
      prescriptionSummary: 'OD -1,75 -0,50 175° | OE -2,00 -0,75 10°',
      sellerId: 'staff_vendedor',
      sellerName: 'Vendedor(a)',
      assemblerName: 'Montagem Própria',
      frameDescription: 'Armação Acetato Tartaruga',
      frameProductId: 'prod_1',
      lensDescription: 'Visão Simples 1.56 Antirreflexo',
      treatments: 'Antirreflexo + Filtro Azul',
      assemblyType: 'montagem_propria',
      labName: 'Oficina Própria',
      labOrderCode: '',
      dueDate: addDaysISO(2),
      status: 'montagem',
      totalAmount: 780,
      depositAmount: 300,
      paymentRecorded: true,
      paidSaleId: 'sale_demo_1',
      stockDeducted: true,
      commissionRecorded: true,
      whatsappNotified: false,
      notes: 'Montagem interna na loja.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'sales', 'sale_demo_1'), {
      ownerId: uid,
      saleNumber: 'VND-1001',
      storeId: storeMatriz,
      customerId: 'cust_1',
      customerName: 'Fernanda Oliveira',
      serviceOrderId: 'os_1',
      sellerId: 'staff_vendedor',
      sellerName: 'Vendedor(a)',
      commissionRate: 5,
      commissionAmount: 15,
      paymentMethod: 'pix',
      installmentsCount: 1,
      totalAmount: 300,
      discountAmount: 0,
      fiscalStatus: 'nao_solicitada',
      fiscalType: 'nenhuma',
      itemsSummary: 'Sinal OS-1001 · Armação Acetato Tartaruga + Visão Simples 1.56 Antirreflexo',
      status: 'pago',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'billingRules', 'rule_pre_vencimento'), {
      ownerId: uid,
      title: 'Lembrete prévio (2 dias antes)',
      triggerMode: 'relative_due',
      dayOffset: -2,
      dayOfMonth: 10,
      specificDate: '',
      sendTime: '09:00',
      channel: 'whatsapp',
      targetScope: 'upcoming_only',
      template:
        'Olá, {cliente}! Passando para lembrar que a parcela {parcela} ({valor}) na {otica} vence em {vencimento}. Qualquer dúvida estamos à disposição!',
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'billingRules', 'rule_dia_vencimento'), {
      ownerId: uid,
      title: 'Aviso no dia do vencimento',
      triggerMode: 'relative_due',
      dayOffset: 0,
      dayOfMonth: 10,
      specificDate: '',
      sendTime: '09:30',
      channel: 'whatsapp',
      targetScope: 'upcoming_only',
      template:
        'Olá, {cliente}! Hoje ({vencimento}) vence sua parcela {parcela} no valor de {valor} na {otica}. Podemos enviar a chave Pix para facilitar?',
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'billingRules', 'rule_dia_10'), {
      ownerId: uid,
      title: 'Cobrança fixa todo dia 10 (Vencidas)',
      triggerMode: 'day_of_month',
      dayOffset: 0,
      dayOfMonth: 10,
      specificDate: '',
      sendTime: '10:00',
      channel: 'whatsapp',
      targetScope: 'overdue_only',
      template:
        'Olá, {cliente}! Consta em aberto na {otica} a parcela {parcela} ({valor}), vencida em {vencimento}. Vamos regularizar hoje pelo Pix?',
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const nowDate = new Date();
    const monthKey = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`;

    batch.set(doc(db, 'shops', shopId, 'promotions', 'promo_1'), {
      ownerId: uid,
      title: 'Semana Visão Renovada (10% OFF)',
      description: 'Desconto especial para armações de grau selecionadas na troca anual.',
      discountType: 'percent',
      discountValue: 10,
      categoryScope: 'armacao_grau',
      startDate: today,
      endDate: addDaysISO(30),
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'appointments', 'appt_1'), {
      ownerId: uid,
      storeId: storeMatriz,
      customerId: 'cust_2',
      customerName: 'Carlos Eduardo Lima',
      customerPhone: '(11) 98765-2201',
      staffId: 'staff_vendedor',
      staffName: 'Vendedor(a)',
      serviceType: 'exame_vista',
      date: today,
      time: '14:30',
      status: 'agendado',
      notes: 'Retorno para revisão anual de grau.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'salesGoals', `goal_${storeMatriz}_${monthKey}`), {
      ownerId: uid,
      storeId: storeMatriz,
      monthKey,
      storeTarget: 30000,
      splitEqually: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'staffGoals', `sgoal_${storeMatriz}_${monthKey}_staff_vendedor`), {
      ownerId: uid,
      storeId: storeMatriz,
      monthKey,
      staffId: 'staff_vendedor',
      staffName: 'Vendedor(a)',
      participating: true,
      targetAmount: 15000,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'staffGoals', `sgoal_${storeMatriz}_${monthKey}_staff_gerente`), {
      ownerId: uid,
      storeId: storeMatriz,
      monthKey,
      staffId: 'staff_gerente',
      staffName: 'Gerente',
      participating: true,
      targetAmount: 15000,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'postSales', 'ps_1'), {
      ownerId: uid,
      storeId: storeMatriz,
      customerId: 'cust_1',
      customerName: 'Fernanda Oliveira',
      customerPhone: '(11) 99123-4488',
      serviceOrderId: 'os_1',
      orderNumber: 'OS-1001',
      reason: 'adaptacao_lente',
      dueDate: addDaysISO(7),
      status: 'pendente',
      rating: 0,
      notes: 'Confirmar conforto com antirreflexo filtro azul após entrega.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `shops/${shopId}/demo_seed`);
  }

  return shopId;
}
