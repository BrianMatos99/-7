import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  CheckSquare,
  Glasses,
  ImagePlus,
  LayoutGrid,
  Link2,
  List,
  Lock,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  TrendingUp,
  Unlock,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, getFriendlyFirestoreError, logFirestoreError, OperationType } from '../lib/firebase';
import { compressProductImage, isValidExternalPhotoUrl } from '../lib/productMedia';
import { useToast } from '../lib/toast';
import { triggerSmartPrint } from '../lib/printHelper';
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
  resolveProductImageSrc,
} from '../types/optical';
import { ManagerAuthGate } from './ManagerAuthGate';

interface Props {
  uid: string;
  shop: Shop;
  stores: StoreUnit[];
  products: Product[];
  productMediaMap?: Record<string, string>;
  orders?: ServiceOrder[];
  sales?: Sale[];
  activeStaff?: StaffMember;
  activeStoreId: string;
  managerUnlocked: boolean;
  onUnlockManager: () => void;
  onLockManager: () => void;
  onLogAudit?: (params: {
    action: AuditActionType;
    targetType: string;
    targetLabel: string;
    details: string;
    storeId?: string;
  }) => Promise<void> | void;
}

type InventoryArea = 'funcionario' | 'gerente';
type PhotoSourceMode = 'none' | 'upload' | 'url' | 'preset';

const BarcodeSvg: React.FC<{ code: string }> = ({ code }) => {
  const bars: { x: number; w: number }[] = [];
  let cursor = 4;
  const normalized = (code || '7890000000000').slice(0, 18);
  for (let i = 0; i < normalized.length; i += 1) {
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
  productMediaMap = {},
  orders = [],
  sales = [],
  activeStaff,
  activeStoreId,
  managerUnlocked,
  onUnlockManager,
  onLockManager,
  onLogAudit,
}) => {
  const { notify } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const labelsSheetRef = useRef<HTMLDivElement | null>(null);

  const [inventoryArea, setInventoryArea] = useState<InventoryArea>('funcionario');
  const [viewMode, setViewMode] = useState<'vitrine' | 'list' | 'giro'>('vitrine');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ProductCategory>('all');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showProductModal, setShowProductModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showLabelsModal, setShowLabelsModal] = useState(false);
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvText, setCsvText] = useState(
    'SKU;CodigoBarras;Nome;Marca;Categoria;Custo;Venda;Estoque;Minimo\nARM-100;7891001000100;Armação Nylon Preto;Carrera;armacao_grau;190;520;4;2'
  );
  const [saving, setSaving] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!managerUnlocked && viewMode === 'giro') {
      setViewMode('vitrine');
    }
  }, [managerUnlocked, viewMode]);

  const isManagerView = inventoryArea === 'gerente' && managerUnlocked;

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

  // Estado minimalista de foto do produto
  const [photoSourceMode, setPhotoSourceMode] = useState<PhotoSourceMode>('none');
  const [pCustomDataUrl, setPCustomDataUrl] = useState('');
  const [pImageUrl, setPImageUrl] = useState('');
  const [pPresetKey, setPPresetKey] = useState('');
  const [showUrlField, setShowUrlField] = useState(false);
  const [processingPhoto, setProcessingPhoto] = useState(false);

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

  const managerCapitalSummary = useMemo(() => {
    const physicalItems = filteredProducts.filter((p) => p.category !== 'servico');
    const totalUnits = physicalItems.reduce((acc, p) => acc + Math.max(0, p.stockQty), 0);
    const lowCount = physicalItems.filter((p) => getAvailableProductQty(p) <= p.minStock).length;
    const costValue = physicalItems.reduce(
      (acc, p) => acc + Math.max(0, p.stockQty) * Math.max(0, p.costPrice),
      0
    );
    const saleValue = physicalItems.reduce(
      (acc, p) => acc + Math.max(0, p.stockQty) * Math.max(0, p.salePrice),
      0
    );
    const avgMarginPct =
      saleValue > 0 ? Math.max(0, ((saleValue - costValue) / saleValue) * 100) : 0;

    return {
      totalSkus: filteredProducts.length,
      totalUnits,
      lowCount,
      costValue,
      saleValue,
      avgMarginPct,
    };
  }, [filteredProducts]);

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

  const resetPhotoDraft = () => {
    setPhotoSourceMode('none');
    setPCustomDataUrl('');
    setPImageUrl('');
    setPPresetKey('');
    setShowUrlField(false);
  };

  const openNewProduct = () => {
    if (!isManagerView) return;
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
    resetPhotoDraft();
    setShowProductModal(true);
  };

  const openEditProduct = (p: Product) => {
    if (!isManagerView) return;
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

    if (p.imageKey === 'media' && productMediaMap[p.id]) {
      setPhotoSourceMode('upload');
      setPCustomDataUrl(productMediaMap[p.id]);
      setPImageUrl('');
      setPPresetKey('');
      setShowUrlField(false);
    } else if (p.imageKey === 'url' && p.imageUrl) {
      setPhotoSourceMode('url');
      setPCustomDataUrl('');
      setPImageUrl(p.imageUrl);
      setPPresetKey('');
      setShowUrlField(true);
    } else if (p.imageKey && PRODUCT_IMAGE_MAP[p.imageKey]) {
      setPhotoSourceMode('preset');
      setPCustomDataUrl('');
      setPImageUrl('');
      setPPresetKey(p.imageKey);
      setShowUrlField(false);
    } else {
      resetPhotoDraft();
    }

    setShowProductModal(true);
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProcessingPhoto(true);
    try {
      const dataUrl = await compressProductImage(file);
      setPhotoSourceMode('upload');
      setPCustomDataUrl(dataUrl);
      setPImageUrl('');
      setPPresetKey('');
      setShowUrlField(false);
      notify('Foto anexada e otimizada.');
    } catch (error) {
      notify(
        error instanceof Error ? error.message : 'Não foi possível processar a foto.',
        'error'
      );
    } finally {
      setProcessingPhoto(false);
    }
  };

  const activePhotoPreviewSrc = useMemo(() => {
    if (photoSourceMode === 'upload' && pCustomDataUrl) return pCustomDataUrl;
    if (photoSourceMode === 'url' && isValidExternalPhotoUrl(pImageUrl)) return pImageUrl.trim();
    if (photoSourceMode === 'preset' && PRODUCT_IMAGE_MAP[pPresetKey]) {
      return PRODUCT_IMAGE_MAP[pPresetKey];
    }
    return undefined;
  }, [photoSourceMode, pCustomDataUrl, pImageUrl, pPresetKey]);

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isManagerView) {
      notify('Entre como Gerente / Dono para salvar alterações no estoque.', 'error');
      return;
    }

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

    let resolvedImageKey = '';
    let resolvedImageUrl = '';
    if (photoSourceMode === 'upload' && pCustomDataUrl) {
      resolvedImageKey = 'media';
    } else if (photoSourceMode === 'url' && pImageUrl.trim()) {
      if (!isValidExternalPhotoUrl(pImageUrl)) {
        notify('Informe uma URL de imagem válida começando com https://.', 'error');
        return;
      }
      resolvedImageKey = 'url';
      resolvedImageUrl = pImageUrl.trim().slice(0, 500);
    } else if (photoSourceMode === 'preset' && pPresetKey && PRODUCT_IMAGE_MAP[pPresetKey]) {
      resolvedImageKey = pPresetKey;
    }

    const isFrame = pCategory === 'armacao_grau' || pCategory === 'solar';
    const isLens = pCategory === 'lente_oftalmica';

    setSaving(true);
    try {
      const pid = editingProduct?.id || makeSafeId('prod');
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
        imageKey: resolvedImageKey,
        imageUrl: resolvedImageUrl,
        updatedAt: serverTimestamp(),
      };

      if (editingProduct) {
        await updateDoc(doc(db, 'shops', shop.id, 'products', pid), payload);

        if (salePrice !== editingProduct.salePrice || costPrice !== editingProduct.costPrice) {
          await onLogAudit?.({
            action: 'alteracao_preco',
            targetType: 'Produto',
            targetLabel: `${payload.sku} · ${payload.name}`,
            details: `Venda: ${formatBRL(editingProduct.salePrice)} -> ${formatBRL(salePrice)} | Custo: ${formatBRL(editingProduct.costPrice)} -> ${formatBRL(costPrice)} (${activeStaff?.name || 'Gerente'})`,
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
        await setDoc(doc(db, 'shops', shop.id, 'products', pid), {
          ownerId: uid,
          ...payload,
          createdAt: serverTimestamp(),
        });
      }

      const hadExistingMedia = Boolean(productMediaMap[pid]);
      if (resolvedImageKey === 'media' && pCustomDataUrl) {
        if (hadExistingMedia) {
          await updateDoc(doc(db, 'shops', shop.id, 'productMedia', pid), {
            dataUrl: pCustomDataUrl,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(doc(db, 'shops', shop.id, 'productMedia', pid), {
            ownerId: uid,
            productId: pid,
            dataUrl: pCustomDataUrl,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } else if (hadExistingMedia) {
        await deleteDoc(doc(db, 'shops', shop.id, 'productMedia', pid));
      }

      setFailedImages((prev) => {
        if (!prev[pid]) return prev;
        const next = { ...prev };
        delete next[pid];
        return next;
      });

      notify(editingProduct ? 'Item do estoque atualizado.' : 'Produto cadastrado no estoque!');
      setShowProductModal(false);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/products`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProduct = async (p: Product) => {
    if (!isManagerView) return;
    try {
      await deleteDoc(doc(db, 'shops', shop.id, 'products', p.id));
      if (productMediaMap[p.id]) {
        await deleteDoc(doc(db, 'shops', shop.id, 'productMedia', p.id)).catch(() => {});
      }
      await onLogAudit?.({
        action: 'ajuste_estoque',
        targetType: 'Produto',
        targetLabel: `${p.sku} · ${p.name}`,
        details: `Item excluído do estoque pelo gerente (${activeStaff?.name || 'Gerente'}).`,
        storeId: p.storeId,
      });
      setConfirmDeleteId(null);
      notify(`Item "${p.name}" excluído do estoque.`, 'info');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.DELETE, `shops/${shop.id}/products/${p.id}`);
    }
  };

  const adjustStock = async (p: Product, delta: number) => {
    if (!isManagerView) return;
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
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/products/${p.id}`);
    }
  };

  const handleCsvImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isManagerView) return;
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      notify('Cole ao menos uma linha válida de produto.', 'error');
      return;
    }

    const startIdx = lines[0].toLowerCase().includes('sku') ? 1 : 0;
    const rows = lines.slice(startIdx, startIdx + 50);
    if (rows.length === 0) {
      notify('Cole ao menos uma linha válida de produto.', 'error');
      return;
    }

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
      let importedCount = 0;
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
          imageUrl: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        importedCount += 1;
      }
      if (importedCount === 0) {
        notify('Cole ao menos uma linha válida de produto.', 'error');
        setSaving(false);
        return;
      }
      await batch.commit();
      notify(`${importedCount} itens importados para o estoque!`);
      setShowCsvModal(false);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/products`);
    } finally {
      setSaving(false);
    }
  };

  const labelItems =
    selectedIds.length > 0
      ? products.filter((p) => selectedIds.includes(p.id))
      : filteredProducts.slice(0, 6);

  const modalInputClass =
    'w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]';

  const isFrameCategory = pCategory === 'armacao_grau' || pCategory === 'solar';
  const isLensCategory = pCategory === 'lente_oftalmica';

  return (
    <div className="space-y-6 ideal-pop">
      {/* Cabeçalho + Seletor Funcionário vs Gerente/Dono */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-white">
            {isManagerView
              ? 'Estoque Gerencial, Custos e Giro'
              : 'Estoque de Balcão (Funcionário)'}
          </h1>
          <p className="text-sm text-slate-400">
            {isManagerView
              ? 'Controle completo de preços de custo, margens, fotos de catálogo, entradas e exclusões.'
              : 'Consulta rápida de disponibilidade, reservas em O.S., fotos de peças, preço de venda e etiquetas.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Separação Funcionário / Gerente-Dono */}
          <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/25 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setInventoryArea('funcionario');
                if (viewMode === 'giro') setViewMode('vitrine');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap transition-colors ${
                inventoryArea === 'funcionario'
                  ? 'tech-nav-active font-semibold'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Funcionário</span>
            </button>
            <button
              type="button"
              onClick={() => setInventoryArea('gerente')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap transition-colors ${
                inventoryArea === 'gerente'
                  ? 'tech-nav-active font-semibold'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              {managerUnlocked ? (
                <Unlock className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Lock className="w-3.5 h-3.5 shrink-0 text-[#F5C451]" />
              )}
              <span>Gerente / Dono</span>
            </button>
          </div>

          {isManagerView && (
            <button
              type="button"
              onClick={() => {
                onLockManager();
                setInventoryArea('funcionario');
                setViewMode('vitrine');
                notify('Área do gerente bloqueada.', 'info');
              }}
              title="Trancar acesso gerencial e retornar à visão de balcão"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-300 bg-white/[0.04] border border-white/15 rounded-lg hover:border-[#F5C451]/40 hover:text-white cursor-pointer whitespace-nowrap"
            >
              <Lock className="w-3.5 h-3.5 text-[#F5C451]" />
              <span>Bloquear</span>
            </button>
          )}

          {!(inventoryArea === 'gerente' && !managerUnlocked) && (
            <button
              type="button"
              onClick={() => setShowLabelsModal(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4 text-[#F5C451]" />
              <span>Etiquetas {selectedIds.length > 0 ? `(${selectedIds.length})` : ''}</span>
            </button>
          )}

          {isManagerView && (
            <>
              <button
                type="button"
                onClick={() => setShowCsvModal(true)}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-medium text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-4 h-4 text-[#F5C451]" />
                <span>Importar CSV</span>
              </button>
              <button
                type="button"
                onClick={openNewProduct}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Novo Item</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Bloqueio com Login & Senha quando selecionar Estoque Gerente / Dono */}
      {inventoryArea === 'gerente' && !managerUnlocked ? (
        <ManagerAuthGate
          shop={shop}
          title="Estoque do Gerente / Dono"
          subtitle="Área restrita: informe o login e a senha do gerente ou dono para visualizar custos, margens, cadastrar itens e editar saldos."
          defaultLoginSuggestion={activeStaff?.role === 'gerente' ? activeStaff.name : 'gerente'}
          onUnlocked={() => {
            onUnlockManager();
            setInventoryArea('gerente');
          }}
          onCancel={() => setInventoryArea('funcionario')}
        />
      ) : (
        <>
          {/* Painel Financeiro Exclusivo do Gerente / Dono */}
          {isManagerView && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 empirical-3d-stage">
              <div className="tech-surface empirical-3d-plate border border-[#D4AF37]/20 rounded-xl p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Peças no Catálogo
                </p>
                <p className="mt-1.5 font-display text-2xl font-bold text-white tabular-nums">
                  {managerCapitalSummary.totalUnits} un.
                </p>
                <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
                  {managerCapitalSummary.totalSkus} itens · {managerCapitalSummary.lowCount} em nível mínimo
                </p>
              </div>
              <div className="tech-surface empirical-3d-plate border border-[#D4AF37]/20 rounded-xl p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Capital Imobilizado (Custo)
                </p>
                <p className="mt-1.5 font-display text-2xl font-bold text-slate-100 tabular-nums">
                  {formatBRL(managerCapitalSummary.costValue)}
                </p>
                <p className="mt-0.5 text-xs text-slate-400">Valor total investido em peças</p>
              </div>
              <div className="tech-surface empirical-3d-plate border border-[#D4AF37]/20 rounded-xl p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Potencial de Venda
                </p>
                <p className="mt-1.5 font-display text-2xl font-bold text-[#F5C451] tabular-nums">
                  {formatBRL(managerCapitalSummary.saleValue)}
                </p>
                <p className="mt-0.5 text-xs text-slate-400">Receita bruta estimada do estoque</p>
              </div>
              <div className="tech-surface empirical-3d-plate border border-emerald-500/25 rounded-xl p-4">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Margem Bruta Média
                </p>
                <p className="mt-1.5 font-display text-2xl font-bold text-emerald-300 tabular-nums">
                  {managerCapitalSummary.avgMarginPct.toFixed(1)}%
                </p>
                <p className="mt-0.5 text-xs text-slate-400 tabular-nums">
                  Lucro estimado {formatBRL(managerCapitalSummary.saleValue - managerCapitalSummary.costValue)}
                </p>
              </div>
            </div>
          )}

          {/* Leitor de Código de Barras e Filtros */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 flex-1">
              <div className="relative flex-1 min-w-[240px] max-w-md">
                <Barcode className="w-4 h-4 text-[#F5C451] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Bipe o código de barras ou busque SKU, modelo, cor, medida..."
                  className="w-full pl-9 pr-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>

              <button
                type="button"
                onClick={() => setLowStockOnly((v) => !v)}
                className={`px-3 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  lowStockOnly
                    ? 'bg-[#F5C451]/15 border-[#F5C451]/45 text-[#F5C451]'
                    : 'tech-surface border-[#D4AF37]/25 text-slate-300 hover:text-white'
                }`}
              >
                Apenas estoque crítico
              </button>

              <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/20 rounded-lg">
                <button
                  type="button"
                  onClick={() => setViewMode('vitrine')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    viewMode === 'vitrine'
                      ? 'tech-nav-active font-semibold shadow-xs'
                      : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Vitrine</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    viewMode === 'list'
                      ? 'tech-nav-active font-semibold shadow-xs'
                      : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>Lista</span>
                </button>
                {isManagerView && (
                  <button
                    type="button"
                    onClick={() => setViewMode('giro')}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      viewMode === 'giro'
                        ? 'tech-nav-active font-semibold shadow-xs'
                        : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
                    }`}
                  >
                    <TrendingUp className="w-3.5 h-3.5" />
                    <span>Giro &amp; Margem</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/20 rounded-lg overflow-x-auto">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                  categoryFilter === 'all'
                    ? 'tech-nav-active font-semibold shadow-xs'
                    : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                Todos
              </button>
              {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setCategoryFilter(k as ProductCategory)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                    categoryFilter === k
                      ? 'tech-nav-active font-semibold shadow-xs'
                      : 'text-slate-400 hover:text-white hover:bg-white/[0.06]'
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
                : 'tech-surface border border-[#D4AF37]/20 rounded-xl overflow-hidden'
            }
          >
            {filteredProducts.length === 0 ? (
              <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-10 text-center space-y-3">
                <Search className="w-8 h-8 text-slate-500 mx-auto" />
                <p className="text-sm text-slate-400">Nenhum produto ou serviço encontrado.</p>
                {isManagerView && (
                  <button
                    type="button"
                    onClick={openNewProduct}
                    className="px-4 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer"
                  >
                    Cadastrar item no estoque
                  </button>
                )}
              </div>
            ) : viewMode === 'vitrine' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredProducts.map((p) => {
                  const available = getAvailableProductQty(p);
                  const reserved = Math.max(0, p.reservedQty || 0);
                  const isLow = p.category !== 'servico' && available <= p.minStock;
                  const imgSrc = resolveProductImageSrc(p, productMediaMap);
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
                      className="tech-surface border border-[#D4AF37]/20 hover:border-[#F5C451]/45 rounded-xl overflow-hidden flex flex-col justify-between transition-colors"
                    >
                      <div className="relative h-40 bg-[#050506] border-b border-[#D4AF37]/15 flex items-center justify-center overflow-hidden">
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
                          <div className="flex flex-col items-center gap-1.5 text-slate-500">
                            <Glasses className="w-8 h-8 text-[#F5C451]/55" />
                            <span className="text-[11px] text-slate-500">
                              {CATEGORY_LABELS[p.category]}
                            </span>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => toggleSelect(p.id)}
                          aria-label={`Selecionar ${p.name} para etiqueta`}
                          className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-[#050506]/85 border border-[#D4AF37]/30 text-slate-300 hover:border-[#F5C451] cursor-pointer"
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-[#F5C451]" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </div>

                      <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                            <span>{CATEGORY_LABELS[p.category]}</span>
                            <span className="font-mono tabular-nums">{p.sku}</span>
                          </div>
                          <h3 className="font-display text-sm font-semibold text-white truncate">
                            {p.name}
                          </h3>
                          <p className="text-xs text-slate-400 truncate">
                            {p.brand || 'Linha Ótica'}
                            {p.barcode ? ` · EAN ${p.barcode}` : ''}
                          </p>
                          {frameMeta && (
                            <p className="text-[11px] font-mono text-slate-300 truncate">
                              {frameMeta}
                            </p>
                          )}
                          {p.category === 'lente_oftalmica' && p.lensOriginType && (
                            <p className="text-[11px] text-[#F5C451]">
                              Lente {p.lensOriginType === 'pronta' ? 'Pronta (Estoque)' : 'Surfaçada (Lab)'}
                            </p>
                          )}
                        </div>

                        <div className="pt-3 border-t border-[#D4AF37]/15 flex items-center justify-between gap-2">
                          <div>
                            <span className="block font-mono text-base font-bold text-white tabular-nums">
                              {formatBRL(p.salePrice)}
                            </span>
                            <span className="block font-mono text-[11px] text-slate-400 tabular-nums">
                              {p.category === 'servico' ? (
                                isManagerView ? (
                                  `Custo ${formatBRL(p.costPrice)}`
                                ) : (
                                  'Serviço de balcão'
                                )
                              ) : (
                                <>
                                  <span className={isLow ? 'text-rose-400 font-semibold' : ''}>
                                    Disp. {available} un.
                                  </span>
                                  {reserved > 0 ? ` · ${reserved} res.` : ''}
                                  {isManagerView ? ` · Custo ${formatBRL(p.costPrice)}` : ''}
                                </>
                              )}
                            </span>
                          </div>

                          {isManagerView ? (
                            <div className="flex items-center gap-1.5">
                              {p.category !== 'servico' && (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => adjustStock(p, -1)}
                                    aria-label={`Diminuir estoque de ${p.name}`}
                                    className="w-7 h-7 border border-[#D4AF37]/25 bg-[#050506] text-slate-200 rounded text-xs hover:bg-white/[0.08] cursor-pointer"
                                  >
                                    -
                                  </button>
                                  <span
                                    className={`w-7 text-center font-mono text-xs font-semibold tabular-nums ${
                                      isLow ? 'text-rose-400' : 'text-white'
                                    }`}
                                  >
                                    {p.stockQty}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => adjustStock(p, 1)}
                                    aria-label={`Aumentar estoque de ${p.name}`}
                                    className="w-7 h-7 border border-[#D4AF37]/25 bg-[#050506] text-slate-200 rounded text-xs hover:bg-white/[0.08] cursor-pointer"
                                  >
                                    +
                                  </button>
                                </div>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditProduct(p)}
                                className="px-2.5 py-1.5 text-xs font-semibold text-[#F5C451] border border-[#F5C451]/35 bg-[#F5C451]/12 rounded-lg hover:bg-[#F5C451]/20 cursor-pointer"
                              >
                                Editar
                              </button>
                            </div>
                          ) : (
                            <span
                              className={`text-xs font-medium tabular-nums ${
                                p.category === 'servico'
                                  ? 'text-slate-400'
                                  : available === 0
                                    ? 'text-rose-400'
                                    : isLow
                                      ? 'text-amber-300'
                                      : 'text-emerald-400'
                              }`}
                            >
                              {p.category === 'servico'
                                ? 'Disponível'
                                : available === 0
                                  ? 'Sem saldo'
                                  : isLow
                                    ? 'Repor'
                                    : 'Em estoque'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : viewMode === 'giro' && isManagerView ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="tech-thead border-b border-[#D4AF37]/20 text-xs text-slate-400">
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
                  <tbody className="divide-y divide-white/10">
                    {turnoverRows.map(({ product: p, available, reserved, movements, marginPct, status }) => (
                      <tr key={p.id} className="hover:bg-white/[0.04]">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-white">{p.name}</p>
                          <p className="text-xs text-slate-400">
                            {CATEGORY_LABELS[p.category]} · {p.brand || 'Ótica'}
                            {p.frameSize ? ` · ${p.frameSize}` : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-slate-200 tabular-nums">
                          {p.stockQty} un.
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-[#F5C451] font-semibold tabular-nums">
                          {reserved} un.
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono text-xs font-bold tabular-nums ${
                            available <= p.minStock ? 'text-rose-400' : 'text-white'
                          }`}
                        >
                          {available} un. (mín. {p.minStock})
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-white tabular-nums">
                          {movements}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-emerald-400 font-semibold tabular-nums">
                          {marginPct.toFixed(1)}%
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`text-xs font-semibold ${
                              status === 'repor'
                                ? 'text-rose-300'
                                : status === 'alto'
                                  ? 'text-[#F5C451]'
                                  : status === 'normal'
                                    ? 'text-emerald-300'
                                    : 'text-slate-400'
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
                  <thead className="tech-thead border-b border-[#D4AF37]/20 text-xs text-slate-400">
                    <tr>
                      <th className="w-10 px-4 py-2.5 text-left font-semibold">Etiq.</th>
                      <th className="text-left font-semibold px-4 py-2.5">Produto / Especificações</th>
                      <th className="text-left font-semibold px-4 py-2.5">Código / SKU</th>
                      <th className="text-left font-semibold px-4 py-2.5">Categoria</th>
                      {isManagerView && (
                        <th className="text-right font-semibold px-4 py-2.5">Custo</th>
                      )}
                      <th className="text-right font-semibold px-4 py-2.5">Venda</th>
                      <th className="text-center font-semibold px-4 py-2.5">
                        {isManagerView ? 'Físico / Disp.' : 'Disponível'}
                      </th>
                      {isManagerView && (
                        <th className="text-right font-semibold px-4 py-2.5">Ações</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {filteredProducts.map((p) => {
                      const available = getAvailableProductQty(p);
                      const reserved = Math.max(0, p.reservedQty || 0);
                      const isLow = p.category !== 'servico' && available <= p.minStock;
                      const imgSrc = resolveProductImageSrc(p, productMediaMap);
                      const checked = selectedIds.includes(p.id);
                      const isConfirmDel = confirmDeleteId === p.id;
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
                        <tr key={p.id} className="hover:bg-white/[0.04]">
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => toggleSelect(p.id)}
                              className="text-slate-500 hover:text-[#F5C451] cursor-pointer"
                              aria-label={`Selecionar ${p.name} para etiqueta`}
                            >
                              {checked ? (
                                <CheckSquare className="w-4 h-4 text-[#F5C451]" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <div className="w-11 h-9 rounded-md bg-[#050506] border border-[#D4AF37]/20 overflow-hidden shrink-0 flex items-center justify-center">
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
                                  <Glasses className="w-4 h-4 text-slate-500" />
                                )}
                              </div>
                              <div>
                                <p className="font-semibold text-white">{p.name}</p>
                                <p className="text-xs text-slate-400">
                                  {specText}
                                  {isManagerView && p.supplier ? ` · ${p.supplier}` : ''}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-300 tabular-nums">
                            <p>{p.sku}</p>
                            <p className="text-slate-400">{p.barcode}</p>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-300">
                            {CATEGORY_LABELS[p.category]}
                          </td>
                          {isManagerView && (
                            <td className="px-4 py-3 text-right font-mono text-xs text-slate-400 tabular-nums">
                              {formatBRL(p.costPrice)}
                            </td>
                          )}
                          <td className="px-4 py-3 text-right font-mono text-xs font-bold text-[#F5C451] tabular-nums">
                            {formatBRL(p.salePrice)}
                          </td>
                          <td className="px-4 py-3 text-center">
                            {p.category === 'servico' ? (
                              <span className="text-xs text-slate-400">Serviço</span>
                            ) : isManagerView ? (
                              <div className="inline-flex flex-col items-center gap-0.5">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => adjustStock(p, -1)}
                                    className="w-6 h-6 border border-[#D4AF37]/25 bg-[#050506] text-slate-200 rounded text-xs hover:bg-white/[0.08] cursor-pointer"
                                  >
                                    -
                                  </button>
                                  <span
                                    className={`w-8 text-center font-mono text-xs font-semibold tabular-nums ${
                                      isLow ? 'text-rose-400' : 'text-white'
                                    }`}
                                  >
                                    {p.stockQty}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => adjustStock(p, 1)}
                                    className="w-6 h-6 border border-[#D4AF37]/25 bg-[#050506] text-slate-200 rounded text-xs hover:bg-white/[0.08] cursor-pointer"
                                  >
                                    +
                                  </button>
                                </div>
                                <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                                  Disp: {available}
                                  {reserved > 0 ? ` (${reserved} res.)` : ''}
                                </span>
                              </div>
                            ) : (
                              <div className="inline-flex flex-col items-center">
                                <span
                                  className={`font-mono text-xs font-semibold tabular-nums ${
                                    isLow ? 'text-rose-400' : 'text-white'
                                  }`}
                                >
                                  {available} un.
                                </span>
                                {reserved > 0 && (
                                  <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                                    {reserved} reserv.
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          {isManagerView && (
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => openEditProduct(p)}
                                  className="text-xs font-semibold text-[#F5C451] hover:text-white cursor-pointer"
                                >
                                  Editar
                                </button>
                                {isConfirmDel ? (
                                  <span className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteProduct(p)}
                                      className="px-2 py-0.5 text-[11px] font-semibold text-rose-200 bg-rose-500/20 border border-rose-500/40 rounded cursor-pointer"
                                    >
                                      Excluir
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                                    >
                                      Não
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(p.id)}
                                    aria-label={`Excluir ${p.name}`}
                                    className="text-slate-500 hover:text-rose-400 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Modal Produto (Apenas Gerente/Dono desbloqueado) com Área Minimalista de Foto */}
      {showProductModal && isManagerView && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="tech-surface tech-reticle border border-[#D4AF37]/25 rounded-xl max-w-xl w-full p-6 space-y-4 my-8 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#F5C451]" />
                <h3 className="font-display text-lg font-bold text-white">
                  {editingProduct ? 'Editar Item do Estoque' : 'Novo Produto ou Serviço'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowProductModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} noValidate className="space-y-4">
              {/* Área Minimalista para Anexar Foto do Produto */}
              <div className="pb-3 border-b border-[#D4AF37]/15 space-y-2.5">
                <div className="flex items-center gap-3.5">
                  <div className="w-16 h-16 rounded-lg bg-[#050506] border border-[#D4AF37]/25 overflow-hidden shrink-0 flex items-center justify-center">
                    {activePhotoPreviewSrc ? (
                      <img
                        src={activePhotoPreviewSrc}
                        alt={pName || 'Prévia do produto'}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Glasses className="w-6 h-6 text-slate-500" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handlePhotoFileChange}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={processingPhoto}
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#F5C451] bg-[#F5C451]/10 border border-[#D4AF37]/30 rounded-lg hover:bg-[#F5C451]/20 cursor-pointer disabled:opacity-60"
                      >
                        <ImagePlus className="w-3.5 h-3.5" />
                        <span>
                          {processingPhoto
                            ? 'Processando...'
                            : activePhotoPreviewSrc
                              ? 'Trocar foto'
                              : 'Anexar foto'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowUrlField((v) => !v);
                          if (!showUrlField) {
                            setPhotoSourceMode('url');
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white border border-white/10 rounded-lg cursor-pointer"
                      >
                        <Link2 className="w-3.5 h-3.5 text-slate-400" />
                        <span>URL</span>
                      </button>

                      {activePhotoPreviewSrc && (
                        <button
                          type="button"
                          onClick={resetPhotoDraft}
                          className="text-xs text-slate-400 hover:text-rose-300 px-1.5 py-1 cursor-pointer"
                        >
                          Remover
                        </button>
                      )}
                    </div>

                    <p className="text-[11px] text-slate-400">
                      Foto minimalista do produto · PNG, JPG ou WebP com ajuste automático.
                    </p>
                  </div>
                </div>

                {showUrlField && (
                  <input
                    type="url"
                    maxLength={500}
                    value={pImageUrl}
                    onChange={(e) => {
                      setPhotoSourceMode('url');
                      setPCustomDataUrl('');
                      setPPresetKey('');
                      setPImageUrl(e.target.value);
                    }}
                    placeholder="https://exemplo.com/foto-armacao.jpg"
                    className={`${modalInputClass} text-xs`}
                  />
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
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
                  <label className="block text-xs font-medium text-slate-300 mb-1">SKU *</label>
                  <input
                    required
                    maxLength={32}
                    value={pSku}
                    onChange={(e) => setPSku(e.target.value)}
                    className={`${modalInputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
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
                  <label className="block text-xs font-medium text-slate-300 mb-1">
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
                  <label className="block text-xs font-medium text-slate-300 mb-1">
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
                      <label className="block text-xs font-medium text-slate-300 mb-1">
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
                      <label className="block text-xs font-medium text-slate-300 mb-1">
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
                      <label className="block text-xs font-medium text-slate-300 mb-1">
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
                      <label className="block text-xs font-medium text-slate-300 mb-1">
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
                    <label className="block text-xs font-medium text-slate-300 mb-1">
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
                  <label className="block text-xs font-medium text-slate-300 mb-1">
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
                  <label className="block text-xs font-medium text-slate-300 mb-1">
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
                  <label className="block text-xs font-medium text-slate-300 mb-1">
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
                  <label className="block text-xs font-medium text-slate-300 mb-1">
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
                  <label className="block text-xs font-medium text-slate-300 mb-1">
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
                  <label className="block text-xs font-medium text-slate-300 mb-1">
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
                  className="px-4 py-2 text-sm font-medium text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || processingPhoto}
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
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto print-sheet-overlay">
          <div className="tech-surface tech-reticle border border-[#D4AF37]/25 rounded-xl max-w-2xl w-full p-6 space-y-4 my-8 shadow-2xl ideal-pop print-sheet-card">
            <div className="flex items-center justify-between no-print">
              <div>
                <h3 className="font-display text-lg font-bold text-white">
                  Impressão de Etiquetas para Armações
                </h3>
                <p className="text-xs text-slate-400">
                  {selectedIds.length > 0
                    ? `${selectedIds.length} itens selecionados`
                    : 'Exibindo os primeiros 6 itens filtrados. Marque itens na vitrine ou tabela para personalizar.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLabelsModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div ref={labelsSheetRef} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                className="px-4 py-2 text-sm font-medium text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer"
              >
                Fechar
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerSmartPrint({
                    element: labelsSheetRef.current,
                    title: `Etiquetas de Estoque — ${shop.name}`,
                    filenameBase: `etiquetas-${shop.name}`,
                    onNotify: notify,
                  })
                }
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir Etiquetas</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal CSV Produtos (Somente Gerente) */}
      {showCsvModal && isManagerView && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="tech-surface tech-reticle border border-[#D4AF37]/25 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">
                Importar Produtos de Planilha (CSV)
              </h3>
              <button
                type="button"
                onClick={() => setShowCsvModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Formato:{' '}
              <span className="font-mono text-[#F5C451] font-semibold">
                SKU;CodigoBarras;Nome;Marca;Categoria;Custo;Venda;Estoque;Minimo
              </span>
            </p>
            <form onSubmit={handleCsvImport} noValidate className="space-y-3">
              <textarea
                rows={6}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCsvModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer"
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
