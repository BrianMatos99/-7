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

    batch.set(doc(db, 'shops', shopId, 'staff', 'staff_montador'), {
      ownerId: uid,
      name: 'Técnico de Laboratório',
      role: 'montador',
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
      birthDate: `1988-${today.slice(5, 7)}-18`,
      email: '',
      address: 'Rua das Acácias, 145 - Centro',
      convenio: 'Unimed',
      storeId: storeMatriz,
      allergies: 'Sensível a níquel — preferir acetato ou titânio',
      preferences: 'Armações leves tartaruga ou dourado fosco',
      notes: 'Usa computador 8h/dia.',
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
      address: 'Av. Brasil, 890 - Apto 42',
      convenio: '',
      storeId: storeMatriz,
      allergies: 'Nenhuma informada',
      preferences: 'Multifocal com campo amplo para dirigir',
      notes: 'Receita vencida há mais de 12 meses — chamar no WhatsApp.',
      lastExamDate: addDaysISO(-410),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'shops', shopId, 'customers', 'cust_3'), {
      ownerId: uid,
      name: 'Mariana Costa Souza',
      cpf: '428.910.335-89',
      phone: '(11) 99441-7712',
      birthDate: `1993-${today.slice(5, 7)}-24`,
      email: '',
      address: 'Rua Voluntários, 310',
      convenio: 'Bradesco Saúde',
      storeId: storeMatriz,
      allergies: '',
      preferences: 'Gosta de óculos solares polarizados',
      notes: 'Aguardando conferência óptica da OS-1002.',
      lastExamDate: addDaysISO(-14),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'prescriptions', 'rx_1'), {
      ownerId: uid,
      customerId: 'cust_1',
      customerName: 'Fernanda Oliveira',
      origin: 'otica_optometrista',
      professionalName: 'Dr. Henrique Vasconcelos',
      professionalCrm: 'CRM-SP 148290',
      examDate: today,
      expiryDate: addDaysISO(365),
      lensType: 'visao_simples',
      odEsf: '-1,75',
      odCil: '-0,50',
      odEixo: '175°',
      odAdd: '',
      odDnp: '31,5 mm',
      odDnpPerto: '29,5 mm',
      odAltura: '18 mm',
      oeEsf: '-2,00',
      oeCil: '-0,75',
      oeEixo: '10°',
      oeAdd: '',
      oeDnp: '31,0 mm',
      oeDnpPerto: '29,0 mm',
      oeAltura: '18 mm',
      dpTotal: '62,5 mm',
      prisma: '',
      prismaBase: '',
      medidaAro: '52-18-140',
      queixa: 'Cansaço visual no computador',
      notes: 'Indicado antirreflexo filtro azul.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'prescriptions', 'rx_2'), {
      ownerId: uid,
      customerId: 'cust_2',
      customerName: 'Carlos Eduardo Lima',
      origin: 'receita_externa',
      professionalName: 'Dra. Beatriz Nogueira',
      professionalCrm: 'CRM-SP 112405',
      examDate: addDaysISO(-410),
      expiryDate: addDaysISO(-45),
      lensType: 'multifocal',
      odEsf: '+1,25',
      odCil: '-0,75',
      odEixo: '90°',
      odAdd: '+2,00',
      odDnp: '32,0 mm',
      odDnpPerto: '30,0 mm',
      odAltura: '20 mm',
      oeEsf: '+1,50',
      oeCil: '-0,50',
      oeEixo: '85°',
      oeAdd: '+2,00',
      oeDnp: '32,5 mm',
      oeDnpPerto: '30,5 mm',
      oeAltura: '20 mm',
      dpTotal: '64,5 mm',
      prisma: '',
      prismaBase: '',
      medidaAro: '54-17-140',
      queixa: 'Dificuldade para leitura de perto',
      notes: 'Receita vencida — sugerir renovação antes de fechar multifocal.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'prescriptions', 'rx_3'), {
      ownerId: uid,
      customerId: 'cust_3',
      customerName: 'Mariana Costa Souza',
      origin: 'otica_optometrista',
      professionalName: 'Dr. Henrique Vasconcelos',
      professionalCrm: 'CRM-SP 148290',
      examDate: addDaysISO(-14),
      expiryDate: addDaysISO(351),
      lensType: 'visao_simples',
      odEsf: '-3,25',
      odCil: '-1,00',
      odEixo: '180°',
      odAdd: '',
      odDnp: '30,5 mm',
      odDnpPerto: '28,5 mm',
      odAltura: '17 mm',
      oeEsf: '-3,00',
      oeCil: '-0,75',
      oeEixo: '5°',
      oeAdd: '',
      oeDnp: '30,5 mm',
      oeDnpPerto: '28,5 mm',
      oeAltura: '17 mm',
      dpTotal: '61,0 mm',
      prisma: '',
      prismaBase: '',
      medidaAro: '54-17-140',
      queixa: 'Desfoque para longe ao dirigir à noite',
      notes: 'Recomendada lente alto índice 1.67 AR.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'products', 'prod_1'), {
      ownerId: uid,
      sku: 'ARM-TOR-01',
      barcode: '7891001000011',
      name: 'Armação Acetato Tartaruga',
      brand: 'Coleção Ideal',
      modelRef: 'ID-5201',
      color: 'Tartaruga',
      frameSize: '52-18-140',
      frameMaterial: 'acetato',
      lensOriginType: '',
      category: 'armacao_grau',
      storeId: storeMatriz,
      costPrice: 140,
      salePrice: 420,
      stockQty: 5,
      reservedQty: 1,
      minStock: 2,
      supplier: 'Distribuidora Paulista',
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
      modelRef: 'SOL-880',
      color: 'Preto Fosco',
      frameSize: '55-17-142',
      frameMaterial: 'tr90',
      lensOriginType: '',
      category: 'solar',
      storeId: storeMatriz,
      costPrice: 160,
      salePrice: 490,
      stockQty: 4,
      reservedQty: 0,
      minStock: 2,
      supplier: 'Distribuidora Paulista',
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
      modelRef: '',
      color: '',
      frameSize: '',
      frameMaterial: '',
      lensOriginType: '',
      category: 'servico',
      storeId: storeMatriz,
      costPrice: 0,
      salePrice: 45,
      stockQty: 99,
      reservedQty: 0,
      minStock: 0,
      supplier: '',
      imageKey: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'shops', shopId, 'products', 'prod_4'), {
      ownerId: uid,
      sku: 'ARM-TIT-04',
      barcode: '7891001000042',
      name: 'Armação Titânio Executivo Dourado',
      brand: 'Linha Signature',
      modelRef: 'SG-6489',
      color: 'Dourado Escovado',
      frameSize: '54-17-140',
      frameMaterial: 'titanio',
      lensOriginType: '',
      category: 'armacao_grau',
      storeId: storeMatriz,
      costPrice: 220,
      salePrice: 680,
      stockQty: 2,
      reservedQty: 0,
      minStock: 2,
      supplier: 'Óptica Sul Fornecedora',
      imageKey: 'titanium',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'shops', shopId, 'products', 'prod_5'), {
      ownerId: uid,
      sku: 'LNT-167-05',
      barcode: '7891001000059',
      name: 'Par Lente Alto Índice 1.67 AR',
      brand: 'Lab Precision',
      modelRef: 'DIG-167',
      color: 'Incolor AR',
      frameSize: '',
      frameMaterial: '',
      lensOriginType: 'surfacada',
      category: 'lente_oftalmica',
      storeId: storeMatriz,
      costPrice: 190,
      salePrice: 540,
      stockQty: 6,
      reservedQty: 0,
      minStock: 2,
      supplier: 'Lab Precision Óptica',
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
      isSolarNoRx: false,
      isCustomerFrame: false,
      frameDamageChecklist: '',
      sellerId: 'staff_vendedor',
      sellerName: 'Vendedor(a)',
      assemblerName: 'Técnico de Laboratório',
      frameDescription: 'Armação Acetato Tartaruga (52-18-140)',
      frameProductId: 'prod_1',
      frameReserved: true,
      lensDescription: 'Visão Simples 1.56 Antirreflexo',
      treatments: 'Antirreflexo, Filtro Azul',
      assemblyType: 'montagem_propria',
      labName: 'Oficina Própria',
      labOrderCode: 'OF-1001',
      dueDate: addDaysISO(2),
      status: 'montagem',
      stageHistory: JSON.stringify([
        { stage: 'aprovado', at: `${today} 09:15`, by: 'Vendedor(a)', note: 'Entrada paga' },
        { stage: 'montagem', at: `${today} 10:40`, by: 'Técnico de Laboratório', note: 'Em corte/montagem' },
      ]),
      lensometryChecked: false,
      lensometrySummary: '',
      lensometryCheckedBy: '',
      totalAmount: 780,
      discountAmount: 0,
      discountPercent: 0,
      depositAmount: 300,
      paymentMethod: 'pix',
      installmentsCount: 1,
      paymentRecorded: true,
      paidSaleId: 'sale_demo_1',
      stockDeducted: true,
      commissionRecorded: true,
      whatsappNotified: false,
      notes: 'Montagem interna na loja.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'serviceOrders', 'os_2'), {
      ownerId: uid,
      orderNumber: 'OS-1002',
      storeId: storeMatriz,
      customerId: 'cust_3',
      customerName: 'Mariana Costa Souza',
      customerPhone: '(11) 99441-7712',
      prescriptionId: 'rx_3',
      prescriptionSummary: 'OD -3,25 -1,00 180° | OE -3,00 -0,75 5°',
      isSolarNoRx: false,
      isCustomerFrame: false,
      frameDamageChecklist: '',
      sellerId: 'staff_vendedor',
      sellerName: 'Vendedor(a)',
      assemblerName: 'Técnico de Laboratório',
      frameDescription: 'Armação Titânio Executivo Dourado (54-17-140)',
      frameProductId: 'prod_4',
      frameReserved: false,
      lensDescription: 'Lente Alto Índice 1.67 Digital',
      treatments: 'Antirreflexo, Alto Índice',
      assemblyType: 'lab_externo',
      labName: 'Lab Precision Óptica',
      labOrderCode: 'LP-49201',
      dueDate: addDaysISO(-1),
      status: 'conferencia',
      stageHistory: JSON.stringify([
        { stage: 'aprovado', at: `${addDaysISO(-3)} 14:10`, by: 'Vendedor(a)' },
        { stage: 'montagem', at: `${addDaysISO(-2)} 11:00`, by: 'Lab Precision Óptica' },
        { stage: 'conferencia', at: `${today} 09:05`, by: 'Técnico de Laboratório', note: 'Aguardando lensômetro' },
      ]),
      lensometryChecked: false,
      lensometrySummary: '',
      lensometryCheckedBy: '',
      totalAmount: 1220,
      discountAmount: 0,
      discountPercent: 0,
      depositAmount: 600,
      paymentMethod: 'credito',
      installmentsCount: 3,
      paymentRecorded: true,
      paidSaleId: 'sale_demo_2',
      stockDeducted: true,
      commissionRecorded: true,
      whatsappNotified: false,
      notes: 'Pronta para conferência no lensômetro.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'serviceOrders', 'os_3'), {
      ownerId: uid,
      orderNumber: 'ORC-1003',
      storeId: storeMatriz,
      customerId: 'cust_2',
      customerName: 'Carlos Eduardo Lima',
      customerPhone: '(11) 98765-2201',
      prescriptionId: 'rx_2',
      prescriptionSummary: 'OD +1,25 -0,75 90° ADD +2,00 | OE +1,50 -0,50 85°',
      isSolarNoRx: false,
      isCustomerFrame: true,
      frameDamageChecklist: 'Aro íntegro, haste esquerda com leve folga na charneira.',
      sellerId: 'staff_vendedor',
      sellerName: 'Vendedor(a)',
      assemblerName: 'Técnico de Laboratório',
      frameDescription: 'Armação do Cliente — Metal Retangular',
      frameProductId: '',
      frameReserved: false,
      lensDescription: 'Multifocal Digital 1.60 Fotossensível',
      treatments: 'Antirreflexo, Fotossensível',
      assemblyType: 'lab_externo',
      labName: 'Lab Precision Óptica',
      labOrderCode: '',
      dueDate: addDaysISO(5),
      status: 'orcamento',
      stageHistory: JSON.stringify([
        { stage: 'orcamento', at: `${today} 11:20`, by: 'Vendedor(a)', note: 'Orçamento salvo no balcão' },
      ]),
      lensometryChecked: false,
      lensometrySummary: '',
      lensometryCheckedBy: '',
      totalAmount: 1450,
      discountAmount: 70,
      discountPercent: 4.83,
      depositAmount: 0,
      paymentMethod: 'crediario',
      installmentsCount: 6,
      paymentRecorded: false,
      paidSaleId: '',
      stockDeducted: false,
      commissionRecorded: false,
      whatsappNotified: false,
      notes: 'Cliente avaliando troca de receita antes de converter em O.S.',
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
      itemsSummary: 'Entrada OS-1001 · Armação Acetato Tartaruga + Visão Simples 1.56 Antirreflexo',
      status: 'pago',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'sales', 'sale_demo_2'), {
      ownerId: uid,
      saleNumber: 'VND-1002',
      storeId: storeMatriz,
      customerId: 'cust_3',
      customerName: 'Mariana Costa Souza',
      serviceOrderId: 'os_2',
      sellerId: 'staff_vendedor',
      sellerName: 'Vendedor(a)',
      commissionRate: 5,
      commissionAmount: 30,
      paymentMethod: 'credito',
      installmentsCount: 3,
      totalAmount: 600,
      discountAmount: 0,
      fiscalStatus: 'nao_solicitada',
      fiscalType: 'nenhuma',
      itemsSummary: 'Entrada OS-1002 · Armação Titânio Executivo + Lente Alto Índice 1.67 AR',
      status: 'pago',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'cashRegisters', 'cash_demo_1'), {
      ownerId: uid,
      storeId: storeMatriz,
      operatorId: 'staff_caixa',
      operatorName: 'Caixa',
      openedAtISO: `${today} 08:30`,
      closedAtISO: '',
      openingBalance: 250,
      cashSalesTotal: 0,
      pixCardTotal: 900,
      countedBalance: 0,
      differenceAmount: 0,
      status: 'aberto',
      notes: 'Turno da manhã aberto com fundo de troco.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'shops', shopId, 'payables', 'pay_1'), {
      ownerId: uid,
      storeId: storeMatriz,
      description: 'Pedido Surfaçagem Digital #LP-49201',
      supplierName: 'Lab Precision Óptica',
      category: 'laboratorio',
      dueDate: addDaysISO(5),
      amount: 380,
      status: 'aberto',
      paidDate: '',
      notes: 'Lentes alto índice 1.67 + tratamento AR.',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'shops', shopId, 'payables', 'pay_2'), {
      ownerId: uid,
      storeId: storeMatriz,
      description: 'Reposição Coleção Acetato & Titânio',
      supplierName: 'Distribuidora Paulista',
      category: 'armacao',
      dueDate: addDaysISO(12),
      amount: 1240,
      status: 'aberto',
      paidDate: '',
      notes: 'Fatura 30 dias.',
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
