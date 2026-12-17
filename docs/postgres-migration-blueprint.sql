-- ============================================================================
-- Ideal Ótica — Blueprint Relacional para Migração PostgreSQL / Supabase (ACID)
-- Espelha integralmente as coleções Firestore em /shops/{shopId}/*
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Redes / Lojas Principais
CREATE TABLE IF NOT EXISTS shops (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  name VARCHAR(80) NOT NULL,
  cnpj VARCHAR(24),
  phone VARCHAR(24),
  whatsapp_template_ready VARCHAR(400),
  whatsapp_template_birthday VARCHAR(400),
  whatsapp_template_renewal VARCHAR(400),
  active_store_id TEXT,
  seeded_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Unidades / Filiais
CREATE TABLE IF NOT EXISTS stores (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  name VARCHAR(80) NOT NULL,
  city VARCHAR(80),
  address VARCHAR(160),
  phone VARCHAR(24),
  is_matrix BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Equipe e Comissões
CREATE TABLE IF NOT EXISTS staff (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  name VARCHAR(80) NOT NULL,
  role VARCHAR(24) NOT NULL CHECK (role IN ('gerente', 'vendedor', 'caixa', 'montador', 'optometrista')),
  commission_rate NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (commission_rate >= 0 AND commission_rate <= 100),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Clientes
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  name VARCHAR(100) NOT NULL,
  cpf VARCHAR(20),
  rg VARCHAR(24),
  phone VARCHAR(24) NOT NULL,
  birth_date VARCHAR(12) NOT NULL,
  email VARCHAR(100),
  address VARCHAR(160),
  convenio VARCHAR(60),
  allergies VARCHAR(200),
  preferences VARCHAR(200),
  notes VARCHAR(500),
  last_exam_date VARCHAR(12),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Documentos do Cliente
CREATE TABLE IF NOT EXISTS customer_documents (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  customer_name VARCHAR(100) NOT NULL,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  title VARCHAR(100) NOT NULL,
  doc_type VARCHAR(32) NOT NULL CHECK (doc_type IN (
    'receita_medica', 'identidade_cpf', 'comprovante_residencia',
    'contrato_crediario', 'convenio', 'termo_garantia', 'outro'
  )),
  doc_number VARCHAR(60),
  issue_date VARCHAR(12),
  expiry_date VARCHAR(12),
  file_name VARCHAR(120),
  file_url VARCHAR(300),
  status VARCHAR(16) NOT NULL CHECK (status IN ('valido', 'pendente', 'vencido')),
  notes VARCHAR(400),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Receitas Oftalmológicas
CREATE TABLE IF NOT EXISTS prescriptions (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  customer_name VARCHAR(100) NOT NULL,
  origin VARCHAR(24) NOT NULL CHECK (origin IN ('otica_optometrista', 'receita_externa')),
  professional_name VARCHAR(80),
  professional_crm VARCHAR(30),
  exam_date VARCHAR(12) NOT NULL,
  expiry_date VARCHAR(12),
  lens_type VARCHAR(24) NOT NULL CHECK (lens_type IN ('visao_simples', 'multifocal', 'bifocal', 'ocupacional', 'contato')),
  od_esf VARCHAR(12) NOT NULL,
  od_cil VARCHAR(12) NOT NULL,
  od_eixo VARCHAR(8),
  od_add VARCHAR(12),
  od_dnp VARCHAR(12),
  od_dnp_perto VARCHAR(12),
  od_altura VARCHAR(12),
  oe_esf VARCHAR(12) NOT NULL,
  oe_cil VARCHAR(12) NOT NULL,
  oe_eixo VARCHAR(8),
  oe_add VARCHAR(12),
  oe_dnp VARCHAR(12),
  oe_dnp_perto VARCHAR(12),
  oe_altura VARCHAR(12),
  dp_total VARCHAR(16),
  prisma VARCHAR(24),
  prisma_base VARCHAR(24),
  medida_aro VARCHAR(24),
  queixa VARCHAR(160),
  file_name VARCHAR(120),
  file_url VARCHAR(300),
  notes VARCHAR(400),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Produtos e Estoque
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  sku VARCHAR(32) NOT NULL,
  barcode VARCHAR(32) NOT NULL,
  name VARCHAR(100) NOT NULL,
  brand VARCHAR(60),
  model_ref VARCHAR(60),
  color VARCHAR(40),
  frame_size VARCHAR(24),
  frame_material VARCHAR(16) CHECK (frame_material IN ('acetato', 'metal', 'titanio', 'tr90', 'misto', '')),
  lens_origin_type VARCHAR(16) CHECK (lens_origin_type IN ('pronta', 'surfacada', '')),
  category VARCHAR(24) NOT NULL CHECK (category IN ('armacao_grau', 'solar', 'lente_oftalmica', 'lente_contato', 'acessorio', 'servico')),
  cost_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
  sale_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (sale_price >= 0),
  stock_qty INTEGER NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  reserved_qty INTEGER NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  min_stock INTEGER NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  supplier VARCHAR(80),
  image_key VARCHAR(40),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Ordens de Serviço (O.S.)
CREATE TABLE IF NOT EXISTS service_orders (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  order_number VARCHAR(24) NOT NULL,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  customer_name VARCHAR(100) NOT NULL,
  customer_phone VARCHAR(24),
  prescription_id TEXT REFERENCES prescriptions(id) ON DELETE SET NULL,
  prescription_summary VARCHAR(200),
  is_solar_no_rx BOOLEAN NOT NULL DEFAULT FALSE,
  is_customer_frame BOOLEAN NOT NULL DEFAULT FALSE,
  frame_damage_checklist VARCHAR(300),
  seller_id TEXT REFERENCES staff(id) ON DELETE SET NULL,
  seller_name VARCHAR(80),
  assembler_name VARCHAR(80),
  frame_description VARCHAR(120) NOT NULL,
  frame_product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  frame_reserved BOOLEAN NOT NULL DEFAULT FALSE,
  lens_description VARCHAR(160) NOT NULL,
  treatments VARCHAR(120),
  assembly_type VARCHAR(24) NOT NULL CHECK (assembly_type IN ('montagem_propria', 'lab_externo')),
  lab_name VARCHAR(80),
  lab_order_code VARCHAR(40),
  due_date VARCHAR(12),
  status VARCHAR(24) NOT NULL CHECK (status IN (
    'orcamento', 'aprovado', 'laboratorio', 'lente_chegou',
    'montagem', 'conferencia', 'pronto', 'entregue', 'garantia', 'cancelado'
  )),
  stage_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  lensometry_checked BOOLEAN NOT NULL DEFAULT FALSE,
  lensometry_summary VARCHAR(300),
  lensometry_checked_by VARCHAR(80),
  total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 100),
  deposit_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
  payment_method VARCHAR(24) CHECK (payment_method IN ('pix', 'dinheiro', 'debito', 'credito', 'crediario', 'convenio', 'link_pagamento', 'transferencia', 'boleto')),
  installments_count INTEGER NOT NULL DEFAULT 1 CHECK (installments_count >= 1 AND installments_count <= 36),
  payment_recorded BOOLEAN NOT NULL DEFAULT FALSE,
  paid_sale_id TEXT,
  stock_deducted BOOLEAN NOT NULL DEFAULT FALSE,
  commission_recorded BOOLEAN NOT NULL DEFAULT FALSE,
  whatsapp_notified BOOLEAN NOT NULL DEFAULT FALSE,
  notes VARCHAR(400),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_os_financial_ready CHECK (
    status NOT IN ('montagem', 'conferencia', 'pronto', 'entregue')
    OR (payment_recorded = TRUE AND paid_sale_id IS NOT NULL)
  )
);

-- 9. Vendas (PDV)
CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  sale_number VARCHAR(24) NOT NULL,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
  customer_name VARCHAR(100) NOT NULL,
  service_order_id TEXT REFERENCES service_orders(id) ON DELETE SET NULL,
  seller_id TEXT REFERENCES staff(id) ON DELETE SET NULL,
  seller_name VARCHAR(80),
  commission_rate NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (commission_rate >= 0 AND commission_rate <= 100),
  commission_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (commission_amount >= 0),
  payment_method VARCHAR(24) NOT NULL CHECK (payment_method IN ('pix', 'dinheiro', 'debito', 'credito', 'crediario', 'convenio', 'link_pagamento', 'transferencia', 'boleto')),
  installments_count INTEGER NOT NULL DEFAULT 1 CHECK (installments_count >= 1 AND installments_count <= 36),
  total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  fiscal_status VARCHAR(20) NOT NULL CHECK (fiscal_status IN ('nao_solicitada', 'pendente', 'emitida')),
  fiscal_type VARCHAR(16) NOT NULL CHECK (fiscal_type IN ('nenhuma', 'nfce', 'nfe')),
  fiscal_number VARCHAR(40),
  items_summary VARCHAR(400) NOT NULL,
  status VARCHAR(16) NOT NULL CHECK (status IN ('pago', 'crediario', 'cancelado')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Parcelas do Crediário / Carnê
CREATE TABLE IF NOT EXISTS installments (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  sale_number VARCHAR(24) NOT NULL,
  customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
  customer_name VARCHAR(100) NOT NULL,
  customer_phone VARCHAR(24),
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  installment_number INTEGER NOT NULL CHECK (installment_number >= 1),
  total_installments INTEGER NOT NULL CHECK (total_installments >= 1),
  due_date VARCHAR(12) NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  status VARCHAR(16) NOT NULL CHECK (status IN ('aberto', 'pago', 'atrasado')),
  paid_date VARCHAR(12),
  last_notified_at VARCHAR(24),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Réguas de Cobrança WhatsApp
CREATE TABLE IF NOT EXISTS billing_rules (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  title VARCHAR(80) NOT NULL,
  trigger_mode VARCHAR(24) NOT NULL CHECK (trigger_mode IN ('relative_due', 'day_of_month', 'specific_date')),
  day_offset INTEGER NOT NULL CHECK (day_offset BETWEEN -60 AND 180),
  day_of_month INTEGER NOT NULL CHECK (day_of_month BETWEEN 1 AND 31),
  specific_date VARCHAR(12),
  send_time VARCHAR(8) NOT NULL,
  channel VARCHAR(16) NOT NULL CHECK (channel IN ('whatsapp')),
  target_scope VARCHAR(24) NOT NULL CHECK (target_scope IN ('all_open', 'overdue_only', 'upcoming_only')),
  template VARCHAR(500) NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Promoções
CREATE TABLE IF NOT EXISTS promotions (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  title VARCHAR(80) NOT NULL,
  description VARCHAR(240),
  discount_type VARCHAR(16) NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
  discount_value NUMERIC(12, 2) NOT NULL CHECK (discount_value >= 0),
  category_scope VARCHAR(24) NOT NULL CHECK (category_scope IN ('all', 'armacao_grau', 'solar', 'lente_oftalmica', 'lente_contato', 'acessorio', 'servico')),
  start_date VARCHAR(12),
  end_date VARCHAR(12),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. Agenda de Exames e Atendimentos
CREATE TABLE IF NOT EXISTS appointments (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
  customer_name VARCHAR(100) NOT NULL,
  customer_phone VARCHAR(24),
  staff_id TEXT REFERENCES staff(id) ON DELETE SET NULL,
  staff_name VARCHAR(80),
  service_type VARCHAR(24) NOT NULL CHECK (service_type IN ('exame_vista', 'ajuste_conserto', 'orcamento', 'entrega', 'lente_contato')),
  date VARCHAR(12) NOT NULL,
  time VARCHAR(8) NOT NULL,
  status VARCHAR(24) NOT NULL CHECK (status IN ('agendado', 'aguardando', 'em_atendimento', 'concluido', 'cancelado')),
  notes VARCHAR(400),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. Metas da Loja e Colaboradores
CREATE TABLE IF NOT EXISTS sales_goals (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  month_key VARCHAR(10) NOT NULL,
  store_target NUMERIC(12, 2) NOT NULL CHECK (store_target >= 0),
  split_equally BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_goals (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  month_key VARCHAR(10) NOT NULL,
  staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  staff_name VARCHAR(80) NOT NULL,
  participating BOOLEAN NOT NULL DEFAULT TRUE,
  target_amount NUMERIC(12, 2) NOT NULL CHECK (target_amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. Pós-Venda e Garantias
CREATE TABLE IF NOT EXISTS post_sales (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  customer_id TEXT REFERENCES customers(id) ON DELETE SET NULL,
  customer_name VARCHAR(100) NOT NULL,
  customer_phone VARCHAR(24),
  service_order_id TEXT REFERENCES service_orders(id) ON DELETE SET NULL,
  order_number VARCHAR(24),
  reason VARCHAR(24) NOT NULL CHECK (reason IN ('adaptacao_lente', 'entrega_recente', 'ajuste_cortesia', 'garantia')),
  due_date VARCHAR(12) NOT NULL,
  status VARCHAR(16) NOT NULL CHECK (status IN ('pendente', 'contatado', 'resolvido')),
  rating INTEGER NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),
  notes VARCHAR(400),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. Turnos de Caixa Diário
CREATE TABLE IF NOT EXISTS cash_registers (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  operator_id TEXT REFERENCES staff(id) ON DELETE SET NULL,
  operator_name VARCHAR(80) NOT NULL,
  opened_at_iso VARCHAR(24) NOT NULL,
  closed_at_iso VARCHAR(24),
  opening_balance NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (opening_balance >= 0),
  cash_sales_total NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (cash_sales_total >= 0),
  pix_card_total NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (pix_card_total >= 0),
  counted_balance NUMERIC(12, 2) CHECK (counted_balance >= 0),
  difference_amount NUMERIC(12, 2),
  status VARCHAR(16) NOT NULL CHECK (status IN ('aberto', 'fechado')),
  notes VARCHAR(400),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. Contas a Pagar
CREATE TABLE IF NOT EXISTS payables (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  description VARCHAR(120) NOT NULL,
  supplier_name VARCHAR(80) NOT NULL,
  category VARCHAR(24) NOT NULL CHECK (category IN ('armacao', 'laboratorio', 'despesa_fixa', 'outro')),
  due_date VARCHAR(12) NOT NULL,
  amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
  status VARCHAR(16) NOT NULL CHECK (status IN ('aberto', 'pago')),
  paid_date VARCHAR(12),
  notes VARCHAR(300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. Log de Auditoria (Imutável)
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  store_id TEXT NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  action VARCHAR(32) NOT NULL CHECK (action IN (
    'alteracao_preco', 'desconto_acima_limite', 'cancelamento_os',
    'exclusao_os', 'estorno_venda', 'ajuste_estoque'
  )),
  actor_name VARCHAR(80) NOT NULL,
  actor_role VARCHAR(40) NOT NULL,
  target_type VARCHAR(40) NOT NULL,
  target_label VARCHAR(120) NOT NULL,
  details VARCHAR(400) NOT NULL,
  created_at_iso VARCHAR(24) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índices operacionais para consultas rápidas no balcão e área do gerente
CREATE INDEX IF NOT EXISTS idx_stores_shop ON stores(shop_id);
CREATE INDEX IF NOT EXISTS idx_staff_shop_active ON staff(shop_id, active);
CREATE INDEX IF NOT EXISTS idx_customers_shop_name ON customers(shop_id, name);
CREATE INDEX IF NOT EXISTS idx_prescriptions_customer ON prescriptions(shop_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(shop_id, barcode);
CREATE INDEX IF NOT EXISTS idx_products_sku ON products(shop_id, sku);
CREATE INDEX IF NOT EXISTS idx_service_orders_status ON service_orders(shop_id, status, store_id);
CREATE INDEX IF NOT EXISTS idx_sales_store_created ON sales(shop_id, store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_installments_due_status ON installments(shop_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_payables_due_status ON payables(shop_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_audit_logs_shop_created ON audit_logs(shop_id, created_at DESC);
