import React, { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Barcode,
  Printer,
  Upload,
  Glasses,
  X,
  CheckSquare,
  Square,
  LayoutGrid,
  List,
  TrendingUp,
} from 'lucide-react';
import {
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useToast } from '../lib/toast';
import { productSchema } from '../lib/validation';
import {
  AuditActionType,
  CATEGORY_LABELS,
  FRAME_MATERIAL_LABELS,
  FrameMaterial,
  LensOriginType,
  PRODUCT_IMAGE_MAP,
  Product,
  ProductCategory,
  Sale,
  ServiceOrder,
  Shop,
  StaffMember,
  StoreUnit,
  formatBRL,
  getAvailableProductQty,
  makeSafeId,
} from '../types/optical';

interface Props {
  uid: string;
  shop: Shop;
  stores: StoreUnit[];
  products: Product[];
  orders?: ServiceOrder[];
  sales?: Sale[];
  activeStaff?: StaffMember;
  activeStoreId: string;
  onLogAudit?: (params: {
    action: AuditActionType;
    targetType: string;
    targetLabel: string;
    details: string;
    storeId?: string;
  }) => Promise<void> | void;
}

const BarcodeSvg: React.FC<{ code: string }> = ({ code }) => {
  const bars: { x: number; w: number }[] = [];
  let cursor = 4;
  const normalized = (code || '7890000000000').slice(0, 18);
  for (let i = 0; i < normalized.length; i++) {
    const charCode = normalized.charCodeAt(i);
    const w1 = (charCode % 3) + 1;
    const g1 = ((charCode >> 2) % 2) + 1;
    const w2 = ((charCode >> 3) % 2) + 1;
    bars.push({ x: cursor, w: w1 });
    cursor += w1 + g1;
    bars.push({ x: cursor, w: w2 });
    cursor += w2 + 2;
  }

  return (
    <svg
      viewBox={`0 0 ${Math.max(120, cursor + 4)} 34`}
      className="w-full h-9 text-slate-900"
      aria-label={`Código de barras ${code}`}
    >
      {bars.map((b, idx) => (
        <rect key={idx} x={b.x} y={2} width={b.w} height={26} fill="currentColor" />
      ))}
    </svg>
  );
};

export const InventoryView: React.FC<Props> = ({
  uid,
  shop,
  stores,
  products,
  orders = [],
  sales = [],
  activeStaff,
  activeStoreId,
  onLogAudit,
}) => {
  const { notify } = useToast();
  const [viewMode, setViewMode] = useState<'vitrine' | 'list' | 'giro'>('vitrine');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ProductCategory>('all');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [showLabelsModal, setShowLabelsModal] = useState(false);
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvText, setCsvText] = useState(
    'SKU;CodigoBarras;Nome;Marca;Categoria;Custo;Venda;Estoque;Minimo\nARM-100;7891001000100;Armação Nylon Preto;Carrera;armacao_grau;190;520;4;2'
  );
  const [saving, setSaving] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const defaultStoreId =
    activeStoreId === 'all' ? stores[0]?.id || 'store_matriz' : activeStoreId;

  const [pSku, setPSku] = useState('');
  const [pBarcode, setPBarcode] = useState('');
  const [pName, setPName] = useState('');
  const [pBrand, setPBrand] = useState('');
  const [pModelRef, setPModelRef] = useState('');
  const [pColor, setPColor] = useState('');
  const [pFrameSize, setPFrameSize] = useState('');
  const [pFrameMaterial, setPFrameMaterial] = useState<FrameMaterial>('');
  const [pLensOriginType, setPLensOriginType] = useState<LensOriginType>('');
  const [pCategory, setPCategory] = useState<ProductCategory>('armacao_grau');
  const [pStoreId, setPStoreId] = useState(defaultStoreId);
  const [pCost, setPCost] = useState('0');
  const [pPrice, setPPrice] = useState('0');
  const [pStock, setPStock] = useState('1');
  const [pMinStock, setPMinStock] = useState('2');
  const [pSupplier, setPSupplier] = useState('');

  const filteredProducts = useMemo(() => {
    return products
      .filter((p) => activeStoreId === 'all' || p.storeId === activeStoreId)
      .filter((p) => categoryFilter === 'all' || p.category === categoryFilter)
      .filter(
        (p) =>
          !lowStockOnly ||
          (p.category !== 'servico' && getAvailableProductQty(p) <= p.minStock)
      )
      .filter((p) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          (p.brand || '').toLowerCase().includes(q) ||
          (p.modelRef || '').toLowerCase().includes(q) ||
          (p.color || '').toLowerCase().includes(q) ||
          (p.frameSize || '').toLowerCase().includes(q)
        );
      });
  }, [products, activeStoreId, categoryFilter, lowStockOnly, search]);

  const turnoverRows = useMemo(() => {
    return filteredProducts
      .filter((p) => p.category !== 'servico')
      .map((p) => {
        const available = getAvailableProductQty(p);
        const reserved = Math.max(0, p.reservedQty || 0);
        const linkedOrders = orders.filter(
          (o) => o.status !== 'cancelado' && o.frameProductId === p.id
        ).length;
        const nameLower = p.name.toLowerCase();
        const linkedSales = sales.filter(
          (s) =>
            s.status !== 'cancelado' &&
            (s.itemsSummary.toLowerCase().includes(nameLower) ||
              (p.sku && s.itemsSummary.toLowerCase().includes(p.sku.toLowerCase())))
        ).length;
        const movements = linkedOrders + linkedSales;
        const marginPct =
          p.salePrice > 0
            ? Math.max(0, ((p.salePrice - p.costPrice) / p.salePrice) * 100)
            : 0;
        const status: 'repor' | 'alto' | 'normal' | 'parado' =
          available <= p.minStock
            ? 'repor'
            : movements >= 3
              ? 'alto'
              : movements >= 1
                ? 'normal'
                : 'parado';
        return {
          product: p,
          available,
          reserved,
          movements,
          marginPct,
          status,
        };
      })
      .sort((a, b) => b.movements - a.movements || a.available - b.available);
  }, [filteredProducts, orders, sales]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const openNewProduct = () => {
    const randBarcode = `789${Math.floor(1000000000 + Math.random() * 8999999999)}`;
    setEditingProduct(null);
    setPSku(`PRD-${Math.floor(100 + Math.random() * 900)}`);
    setPBarcode(randBarcode.slice(0, 13));
    setPName('');
    setPBrand('');
    setPModelRef('');
    setPColor('');
    setPFrameSize('');
    setPFrameMaterial('acetato');
    setPLensOriginType('');
    setPCategory('armacao_grau');
    setPStoreId(defaultStoreId);
    setPCost('0');
    setPPrice('0');
    setPStock('1');
    setPMinStock('2');
    setPSupplier('');
    setShowProductModal(true);
  };

  const openEditProduct = (p: Product) => {
    setEditingProduct(p);
    setPSku(p.sku);
    setPBarcode(p.barcode);
    setPName(p.name);
    setPBrand(p.brand || '');
    setPModelRef(p.modelRef || '');
    setPColor(p.color || '');
    setPFrameSize(p.frameSize || '');
    setPFrameMaterial(p.frameMaterial || '');
    setPLensOriginType(p.lensOriginType || '');
    setPCategory(p.category);
    setPStoreId(p.storeId);
    setPCost(String(p.costPrice));
    setPPrice(String(p.salePrice));
    setPStock(String(p.stockQty));
    setPMinStock(String(p.minStock));
    setPSupplier(p.supplier || '');
    setShowProductModal(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const costPrice = Math.max(0, Number(pCost) || 0);
    const salePrice = Math.max(0, Number(pPrice) || 0);
    const stockQty = Math.max(0, Number(pStock) || 0);
    const minStock = Math.max(0, Number(pMinStock) || 0);

    const parsed = productSchema.safeParse({
      sku: pSku,
      barcode: pBarcode,
      name: pName,
      costPrice,
      salePrice,
      stockQty,
      minStock,
    });
    if (!parsed.success) {
      notify(parsed.error.issues[0]?.message || 'Verifique os campos do item.', 'error');
      return;
    }

    const isFrame = pCategory === 'armacao_grau' || pCategory === 'solar';
    const isLens = pCategory === 'lente_oftalmica';

    setSaving(true);
    try {
      const payload = {
        sku: pSku.trim().slice(0, 32),
        barcode: pBarcode.trim().slice(0, 32),
        name: pName.trim().slice(0, 100),
        brand: pBrand.trim().slice(0, 60),
        modelRef: isFrame ? pModelRef.trim().slice(0, 60) : '',
        color: isFrame ? pColor.trim().slice(0, 40) : '',
        frameSize: isFrame ? pFrameSize.trim().slice(0, 24) : '',
        frameMaterial: (isFrame ? pFrameMaterial : '') as FrameMaterial,
        lensOriginType: (isLens ? pLensOriginType : '') as LensOriginType,
        category: pCategory,
        storeId: pStoreId,
        costPrice,
        salePrice,
        stockQty,
        reservedQty: editingProduct?.reservedQty ?? 0,
        minStock,
        supplier: pSupplier.trim().slice(0, 80),
        imageKey: editingProduct?.imageKey || '',
        updatedAt: serverTimestamp(),
      };

      if (editingProduct) {
        await updateDoc(doc(db, 'shops', shop.id, 'products', editingProduct.id), payload);

        if (salePrice !== editingProduct.salePrice || costPrice !== editingProduct.costPrice) {
          await onLogAudit?.({
            action: 'alteracao_preco',
            targetType: 'Produto',
            targetLabel: `${payload.sku} · ${payload.name}`,
            details: `Venda: ${formatBRL(editingProduct.salePrice)} -> ${formatBRL(salePrice)} | Custo: ${formatBRL(editingProduct.costPrice)} -> ${formatBRL(costPrice)} (${activeStaff?.name || 'Operador'})`,
            storeId: pStoreId,
          });
        }
        if (stockQty !== editingProduct.stockQty) {
          await onLogAudit?.({
            action: 'ajuste_estoque',
            targetType: 'Produto',
            targetLabel: `${payload.sku} · ${payload.name}`,
            details: `Estoque editado: ${editingProduct.stockQty} -> ${stockQty} un.`,
            storeId: pStoreId,
          });
        }
      } else {
        const pid = makeSafeId('prod');
        await setDoc(doc(db, 'shops', shop.id, 'products', pid), {
          ownerId: uid,
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
      notify(editingProduct ? 'Item do estoque atualizado.' : 'Produto cadastrado no estoque!');
      setShowProductModal(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/products`);
    } finally {
      setSaving(false);
    }
  };

  const adjustStock = async (p: Product, delta: number) => {
    const nextQty = Math.max(0, p.stockQty + delta);
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'products', p.id), {
        stockQty: nextQty,
        updatedAt: serverTimestamp(),
      });
      await onLogAudit?.({
        action: 'ajuste_estoque',
        targetType: 'Produto',
        targetLabel: `${p.sku} · ${p.name}`,
        details: `Ajuste rápido (${delta > 0 ? `+${delta}` : delta}): ${p.stockQty} -> ${nextQty} un.`,
        storeId: p.storeId,
      });
      notify(`Estoque de ${p.name}: ${nextQty} un.`, 'info');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/products/${p.id}`);
    }
  };

  const handleCsvImport = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const startIdx = lines[0].toLowerCase().includes('sku') ? 1 : 0;
    const rows = lines.slice(startIdx, startIdx + 50);
    if (rows.length === 0) return;

    const validCats: ProductCategory[] = [
      'armacao_grau',
      'solar',
      'lente_oftalmica',
      'lente_contato',
      'acessorio',
      'servico',
    ];

    setSaving(true);
    try {
      const batch = writeBatch(db);
      for (const line of rows) {
        const sep = line.includes(';') ? ';' : ',';
        const cols = line.split(sep).map((c) => c.trim());
        const sku = cols[0];
        const barcode = cols[1] || sku;
        const name = cols[2];
        if (!sku || !name) continue;
        const cat = validCats.includes(cols[4] as ProductCategory)
          ? (cols[4] as ProductCategory)
          : 'armacao_grau';

        const pid = makeSafeId('prod');
        batch.set(doc(db, 'shops', shop.id, 'products', pid), {
          ownerId: uid,
          sku: sku.slice(0, 32),
          barcode: barcode.slice(0, 32),
          name: name.slice(0, 100),
          brand: (cols[3] || '').slice(0, 60),
          modelRef: '',
          color: '',
          frameSize: '',
          frameMaterial: '',
          lensOriginType: '',
          category: cat,
          storeId: defaultStoreId,
          costPrice: Math.max(0, Number(cols[5]) || 0),
          salePrice: Math.max(0, Number(cols[6]) || 0),
          stockQty: Math.max(0, Number(cols[7]) || 0),
          reservedQty: 0,
          minStock: Math.max(0, Number(cols[8]) || 1),
          supplier: '',
          imageKey: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      notify(`${rows.length} itens importados para o estoque!`);
      setShowCsvModal(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/products`);
    } finally {
      setSaving(false);
    }
  };

  const labelItems =
    selectedIds.length > 0
      ? products.filter((p) => selectedIds.includes(p.id))
      : filteredProducts.slice(0, 6);

  const modalInputClass =
    'w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:border-amber-500';

  const isFrameCategory = pCategory === 'armacao_grau' || pCategory === 'solar';
  const isLensCategory = pCategory === 'lente_oftalmica';

  return (
    <div className="space-y-6 ideal-pop">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#090B0E]">
            Estoque Especializado, Reservas e Giro
          </h1>
          <p className="text-sm text-slate-500">
            Armações (aro-ponte-haste e material), lentes oftálmicas, reservas de O.S., giro e etiquetas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowLabelsModal(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap ideal-pill-pop"
          >
            <Printer className="w-4 h-4 text-amber-600" />
            <span>
              Etiquetas {selectedIds.length > 0 ? `(${selectedIds.length})` : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setShowCsvModal(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap ideal-pill-pop"
          >
            <Upload className="w-4 h-4 text-amber-600" />
            <span>Importar CSV</span>
          </button>
          <button
            type="button"
            onClick={openNewProduct}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Item</span>
          </button>
        </div>
      </div>

      {/* Leitor de Código de Barras e Filtros */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Barcode className="w-4 h-4 text-amber-600 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Bipe o código de barras ou busque SKU, modelo, cor, medida..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:border-amber-500"
            />
          </div>

          <button
            type="button"
            onClick={() => setLowStockOnly((v) => !v)}
            className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ideal-pill-pop ${
              lowStockOnly
                ? 'bg-amber-50 border-amber-400 text-amber-800'
                : 'tech-surface border-slate-300 text-slate-600 hover:text-slate-900'
            }`}
          >
            Apenas estoque crítico
          </button>

          <div className="flex items-center gap-1 p-1 tech-surface border border-slate-200 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('vitrine')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ideal-pill-pop ${
                viewMode === 'vitrine'
                  ? 'bg-[#090B0E] text-[#FFD000] font-semibold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Vitrine</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ideal-pill-pop ${
                viewMode === 'list'
                  ? 'bg-[#090B0E] text-[#FFD000] font-semibold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Lista</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('giro')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ideal-pill-pop ${
                viewMode === 'giro'
                  ? 'bg-[#090B0E] text-[#FFD000] font-semibold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>Giro de Estoque</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 tech-surface border border-slate-200 rounded-lg overflow-x-auto">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ideal-pill-pop ${
              categoryFilter === 'all'
                ? 'bg-[#090B0E] text-[#FFD000] font-semibold shadow-xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            Todos
          </button>
          {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setCategoryFilter(k as ProductCategory)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ideal-pill-pop ${
                categoryFilter === k
                  ? 'bg-[#090B0E] text-[#FFD000] font-semibold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Catálogo: Vitrine Visual, Lista ou Giro de Estoque */}
      <div
        className={
          viewMode === 'vitrine'
            ? ''
            : 'tech-surface border border-slate-200 rounded-xl overflow-hidden'
        }
      >
        {filteredProducts.length === 0 ? (
          <div className="tech-surface border border-slate-200 rounded-xl p-10 text-center space-y-3">
            <Search className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm text-slate-500">Nenhum produto ou serviço encontrado.</p>
            <button
              type="button"
              onClick={openNewProduct}
              className="px-4 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer"
            >
              Cadastrar item no estoque
            </button>
          </div>
        ) : viewMode === 'vitrine' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredProducts.map((p) => {
              const available = getAvailableProductQty(p);
              const reserved = Math.max(0, p.reservedQty || 0);
              const isLow = p.category !== 'servico' && available <= p.minStock;
              const imgSrc = p.imageKey ? PRODUCT_IMAGE_MAP[p.imageKey] : undefined;
              const checked = selectedIds.includes(p.id);
              const frameMeta = [
                p.modelRef ? `Ref ${p.modelRef}` : '',
                p.color || '',
                p.frameSize || '',
                p.frameMaterial ? FRAME_MATERIAL_LABELS[p.frameMaterial] : '',
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <div
                  key={p.id}
                  className="tech-surface border border-slate-200 hover:border-amber-500/60 rounded-xl overflow-hidden flex flex-col justify-between transition-colors ideal-card-pop"
                >
                  <div className="relative h-40 bg-slate-50 border-b border-slate-200 flex items-center justify-center overflow-hidden">
                    {imgSrc && !failedImages[p.id] ? (
                      <img
                        src={imgSrc}
                        alt={p.name}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [p.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-slate-400">
                        <Glasses className="w-9 h-9 text-amber-600/70" />
                        <span className="text-[11px] font-mono uppercase text-slate-500">
                          {CATEGORY_LABELS[p.category]}
                        </span>
                      </div>
                    )}
                    {reserved > 0 && p.category !== 'servico' && (
                      <span className="absolute top-2.5 left-2.5 px-2 py-0.5 text-[10px] font-semibold bg-[#090B0E] text-[#FFD000] rounded-md">
                        {reserved} reserv. em O.S.
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleSelect(p.id)}
                      aria-label={`Selecionar ${p.name} para etiqueta`}
                      className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-white/95 border border-slate-300 text-slate-600 hover:border-amber-500 shadow-xs cursor-pointer"
                    >
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-amber-600" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span>{CATEGORY_LABELS[p.category]}</span>
                        <span className="font-mono tabular-nums">{p.sku}</span>
                      </div>
                      <h3 className="font-display text-sm font-semibold text-[#090B0E] truncate">
                        {p.name}
                      </h3>
                      <p className="text-xs text-slate-500 truncate">
                        {p.brand || 'Linha Ótica'}
                        {p.barcode ? ` · EAN ${p.barcode}` : ''}
                      </p>
                      {frameMeta && (
                        <p className="text-[11px] font-mono text-slate-600 truncate">
                          {frameMeta}
                        </p>
                      )}
                      {p.category === 'lente_oftalmica' && p.lensOriginType && (
                        <p className="text-[11px] font-medium text-amber-700">
                          Lente {p.lensOriginType === 'pronta' ? 'Pronta (Estoque)' : 'Surfaçada (Lab)'}
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-2">
                      <div>
                        <span className="block font-mono text-base font-bold text-[#090B0E] tabular-nums">
                          {formatBRL(p.salePrice)}
                        </span>
                        <span className="block font-mono text-[11px] text-slate-500 tabular-nums">
                          {p.category === 'servico'
                            ? `Custo ${formatBRL(p.costPrice)}`
                            : `Disp. ${available} un. · Custo ${formatBRL(p.costPrice)}`}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {p.category !== 'servico' && (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => adjustStock(p, -1)}
                              aria-label={`Diminuir estoque de ${p.name}`}
                              className="w-7 h-7 border border-slate-300 bg-white text-slate-700 rounded text-xs hover:bg-slate-50 cursor-pointer"
                            >
                              -
                            </button>
                            <span
                              className={`w-7 text-center font-mono text-xs font-semibold tabular-nums ${
                                isLow ? 'text-rose-600' : 'text-slate-900'
                              }`}
                            >
                              {p.stockQty}
                            </span>
                            <button
                              type="button"
                              onClick={() => adjustStock(p, 1)}
                              aria-label={`Aumentar estoque de ${p.name}`}
                              className="w-7 h-7 border border-slate-300 bg-white text-slate-700 rounded text-xs hover:bg-slate-50 cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditProduct(p)}
                          className="px-2.5 py-1.5 text-xs font-semibold text-[#090B0E] border border-amber-500/40 bg-amber-50 rounded-lg hover:bg-amber-100 cursor-pointer ideal-pill-pop"
                        >
                          Editar
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : viewMode === 'giro' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="tech-thead border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="text-left font-semibold px-4 py-2.5">Item / Categoria</th>
                  <th className="text-right font-semibold px-4 py-2.5">Físico</th>
                  <th className="text-right font-semibold px-4 py-2.5">Reservado O.S.</th>
                  <th className="text-right font-semibold px-4 py-2.5">Disponível</th>
                  <th className="text-right font-semibold px-4 py-2.5">Saídas / O.S.</th>
                  <th className="text-right font-semibold px-4 py-2.5">Margem</th>
                  <th className="text-left font-semibold px-4 py-2.5">Giro</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {turnoverRows.map(({ product: p, available, reserved, movements, marginPct, status }) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#090B0E]">{p.name}</p>
                      <p className="text-xs text-slate-500">
                        {CATEGORY_LABELS[p.category]} · {p.brand || 'Ótica'}
                        {p.frameSize ? ` · ${p.frameSize}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                      {p.stockQty} un.
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-amber-700 font-semibold tabular-nums">
                      {reserved} un.
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono text-xs font-bold tabular-nums ${
                        available <= p.minStock ? 'text-rose-600' : 'text-[#090B0E]'
                      }`}
                    >
                      {available} un. (mín. {p.minStock})
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {movements}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-emerald-700 font-semibold tabular-nums">
                      {marginPct.toFixed(1)}%
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex px-2 py-0.5 text-[11px] font-semibold rounded-md ${
                          status === 'repor'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : status === 'alto'
                              ? 'bg-[#090B0E] text-[#FFD000]'
                              : status === 'normal'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {status === 'repor'
                          ? 'Repor Estoque'
                          : status === 'alto'
                            ? 'Giro Alto'
                            : status === 'normal'
                              ? 'Em Giro'
                              : 'Sem Giro'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="tech-thead border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="w-10 px-4 py-2.5 text-left font-semibold">Etiq.</th>
                  <th className="text-left font-semibold px-4 py-2.5">Produto / Especificações</th>
                  <th className="text-left font-semibold px-4 py-2.5">Código / SKU</th>
                  <th className="text-left font-semibold px-4 py-2.5">Categoria</th>
                  <th className="text-right font-semibold px-4 py-2.5">Custo</th>
                  <th className="text-right font-semibold px-4 py-2.5">Venda</th>
                  <th className="text-center font-semibold px-4 py-2.5">Físico / Disp.</th>
                  <th className="text-right font-semibold px-4 py-2.5">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredProducts.map((p) => {
                  const available = getAvailableProductQty(p);
                  const reserved = Math.max(0, p.reservedQty || 0);
                  const isLow = p.category !== 'servico' && available <= p.minStock;
                  const imgSrc = p.imageKey ? PRODUCT_IMAGE_MAP[p.imageKey] : undefined;
                  const checked = selectedIds.includes(p.id);
                  const specText = [
                    p.brand || 'Marca própria',
                    p.modelRef ? `Ref ${p.modelRef}` : '',
                    p.color || '',
                    p.frameSize || '',
                    p.frameMaterial ? FRAME_MATERIAL_LABELS[p.frameMaterial] : '',
                    p.lensOriginType
                      ? p.lensOriginType === 'pronta'
                        ? 'Lente Pronta'
                        : 'Surfaçada'
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ');

                  return (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => toggleSelect(p.id)}
                          className="text-slate-400 hover:text-amber-600 cursor-pointer"
                          aria-label={`Selecionar ${p.name} para etiqueta`}
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-amber-600" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="w-11 h-9 rounded-md bg-slate-50 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                            {imgSrc && !failedImages[p.id] ? (
                              <img
                                src={imgSrc}
                                alt={p.name}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setFailedImages((prev) => ({ ...prev, [p.id]: true }))
                                }
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Glasses className="w-4 h-4 text-slate-400" />
                            )}
                          </div>
                          <div>
                            <p className="font-semibold text-slate-900">{p.name}</p>
                            <p className="text-xs text-slate-500">
                              {specText}
                              {p.supplier ? ` · ${p.supplier}` : ''}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums">
                        <p>{p.sku}</p>
                        <p className="text-slate-500">{p.barcode}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {CATEGORY_LABELS[p.category]}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-500 tabular-nums">
                        {formatBRL(p.costPrice)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-bold text-[#090B0E] tabular-nums">
                        {formatBRL(p.salePrice)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        {p.category === 'servico' ? (
                          <span className="text-xs text-slate-500">Serviço</span>
                        ) : (
                          <div className="inline-flex flex-col items-center gap-0.5">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => adjustStock(p, -1)}
                                className="w-6 h-6 border border-slate-300 bg-white text-slate-700 rounded text-xs hover:bg-slate-50 cursor-pointer"
                              >
                                -
                              </button>
                              <span
                                className={`w-8 text-center font-mono text-xs font-semibold tabular-nums ${
                                  isLow ? 'text-rose-600' : 'text-slate-900'
                                }`}
                              >
                                {p.stockQty}
                              </span>
                              <button
                                type="button"
                                onClick={() => adjustStock(p, 1)}
                                className="w-6 h-6 border border-slate-300 bg-white text-slate-700 rounded text-xs hover:bg-slate-50 cursor-pointer"
                              >
                                +
                              </button>
                            </div>
                            <span className="text-[10px] font-mono text-slate-500">
                              Disp: {available}
                              {reserved > 0 ? ` (${reserved} res.)` : ''}
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openEditProduct(p)}
                          className="text-xs font-semibold text-amber-700 hover:text-[#090B0E] cursor-pointer"
                        >
                          Editar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Produto */}
      {showProductModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="tech-surface tech-reticle border border-slate-200 rounded-xl max-w-xl w-full p-6 space-y-4 my-8 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#090B0E]">
                {editingProduct ? 'Editar Item do Estoque' : 'Novo Produto ou Serviço'}
              </h3>
              <button
                type="button"
                onClick={() => setShowProductModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveProduct} className="space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nome do item *
                  </label>
                  <input
                    required
                    maxLength={100}
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    className={modalInputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    SKU *
                  </label>
                  <input
                    required
                    maxLength={32}
                    value={pSku}
                    onChange={(e) => setPSku(e.target.value)}
                    className={`${modalInputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Código de Barras (EAN) *
                  </label>
                  <input
                    required
                    maxLength={32}
                    value={pBarcode}
                    onChange={(e) => setPBarcode(e.target.value)}
                    className={`${modalInputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Categoria
                  </label>
                  <select
                    value={pCategory}
                    onChange={(e) => setPCategory(e.target.value as ProductCategory)}
                    className={modalInputClass}
                  >
                    {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Marca / Grife
                  </label>
                  <input
                    maxLength={60}
                    value={pBrand}
                    onChange={(e) => setPBrand(e.target.value)}
                    className={modalInputClass}
                  />
                </div>

                {isFrameCategory && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Modelo / Referência
                      </label>
                      <input
                        maxLength={60}
                        value={pModelRef}
                        onChange={(e) => setPModelRef(e.target.value)}
                        placeholder="Ex.: RB5154 / AH6321"
                        className={modalInputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Cor da Armação
                      </label>
                      <input
                        maxLength={40}
                        value={pColor}
                        onChange={(e) => setPColor(e.target.value)}
                        placeholder="Ex.: Tartaruga / Dourado"
                        className={modalInputClass}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Tamanho (Aro-Ponte-Haste)
                      </label>
                      <input
                        maxLength={24}
                        value={pFrameSize}
                        onChange={(e) => setPFrameSize(e.target.value)}
                        placeholder="Ex.: 54-17-140"
                        className={`${modalInputClass} font-mono`}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Material
                      </label>
                      <select
                        value={pFrameMaterial}
                        onChange={(e) => setPFrameMaterial(e.target.value as FrameMaterial)}
                        className={modalInputClass}
                      >
                        <option value="">Selecionar material...</option>
                        {Object.entries(FRAME_MATERIAL_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}

                {isLensCategory && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Tipo de Lente Oftálmica
                    </label>
                    <select
                      value={pLensOriginType}
                      onChange={(e) => setPLensOriginType(e.target.value as LensOriginType)}
                      className={modalInputClass}
                    >
                      <option value="">Não especificado</option>
                      <option value="pronta">Lente Pronta (Estoque de Balcão)</option>
                      <option value="surfacada">Lente Surfaçada (Pedido sob Medida no Lab)</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Preço de custo (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={pCost}
                    onChange={(e) => setPCost(e.target.value)}
                    className={`${modalInputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Preço de venda (R$) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={pPrice}
                    onChange={(e) => setPPrice(e.target.value)}
                    className={`${modalInputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Quantidade física em estoque
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={pStock}
                    onChange={(e) => setPStock(e.target.value)}
                    className={`${modalInputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Estoque mínimo
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={pMinStock}
                    onChange={(e) => setPMinStock(e.target.value)}
                    className={`${modalInputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fornecedor
                  </label>
                  <input
                    maxLength={80}
                    value={pSupplier}
                    onChange={(e) => setPSupplier(e.target.value)}
                    className={modalInputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Unidade
                  </label>
                  <select
                    value={pStoreId}
                    onChange={(e) => setPStoreId(e.target.value)}
                    className={modalInputClass}
                  >
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowProductModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer ideal-pill-pop"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Salvando...' : 'Salvar Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Etiquetas de Armação */}
      {showLabelsModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="tech-surface tech-reticle border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-4 my-8 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between no-print">
              <div>
                <h3 className="font-display text-lg font-bold text-[#090B0E]">
                  Impressão de Etiquetas para Armações
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedIds.length > 0
                    ? `${selectedIds.length} itens selecionados`
                    : 'Exibindo os primeiros 6 itens filtrados. Marque itens na vitrine ou tabela para personalizar.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLabelsModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {labelItems.map((item) => (
                <div
                  key={item.id}
                  className="border border-slate-300 rounded-lg p-3 space-y-1 bg-white text-slate-900"
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-600">
                    <span className="font-semibold truncate">{shop.name}</span>
                    <span className="font-mono">{item.sku}</span>
                  </div>
                  <p className="text-xs font-medium text-slate-900 truncate">
                    {item.name}
                    {item.frameSize ? ` · ${item.frameSize}` : ''}
                  </p>
                  <BarcodeSvg code={item.barcode} />
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="text-[11px] text-slate-500">{item.barcode}</span>
                    <span className="font-bold text-slate-900">{formatBRL(item.salePrice)}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 no-print">
              <button
                type="button"
                onClick={() => setShowLabelsModal(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer ideal-pill-pop"
              >
                Fechar
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir Etiquetas</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal CSV Produtos */}
      {showCsvModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="tech-surface tech-reticle border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#090B0E]">
                Importar Produtos de Planilha (CSV)
              </h3>
              <button
                type="button"
                onClick={() => setShowCsvModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Formato:{' '}
              <span className="font-mono text-amber-700 font-semibold">
                SKU;CodigoBarras;Nome;Marca;Categoria;Custo;Venda;Estoque;Minimo
              </span>
            </p>
            <form onSubmit={handleCsvImport} className="space-y-3">
              <textarea
                rows={6}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCsvModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer ideal-pill-pop"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Importando...' : 'Importar Produtos'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
