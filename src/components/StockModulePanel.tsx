import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Download,
  Edit3,
  FileSpreadsheet,
  History,
  Lock,
  Minus,
  Package,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { hasPlanCapability } from '../lib/plans';
import { formatARS } from '../lib/analytics';
import {
  downloadStockImportTemplate,
  parseStockImportFile,
  type ParsedStockImportRow,
} from '../lib/stockImport';
import type {
  PlanTier,
  ProductCategory,
  StockItem,
  StockMovement,
  StockUnit,
  UserRole,
} from '../types';

interface StockModulePanelProps {
  planTier?: PlanTier;
  token: string;
  role: UserRole;
  refreshSignal?: number;
  onGoToPlans: () => void;
  onStockMutated?: () => void;
}

const CATEGORIES: ProductCategory[] = [
  'Bebidas',
  'Golosinas',
  'Cigarrillos',
  'Snacks',
  'Almacén',
  'Varios',
];

const UNITS: Array<{ id: StockUnit; label: string }> = [
  { id: 'unidad', label: 'Unidades (u.)' },
  { id: 'kg', label: 'Kilogramos (kg)' },
  { id: 'g', label: 'Gramos (g)' },
  { id: 'litro', label: 'Litros (L)' },
];

export const StockModulePanel: React.FC<StockModulePanelProps> = ({
  planTier,
  token,
  role,
  refreshSignal = 0,
  onGoToPlans,
  onStockMutated,
}) => {
  const isUnlocked = hasPlanCapability(planTier, 'stock_sync');

  const [items, setItems] = useState<StockItem[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [view, setView] = useState<'catalog' | 'movements'>('catalog');
  const [search, setSearch] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);

  // Modal crear/editar producto
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<StockItem | null>(null);
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState<ProductCategory>('Bebidas');
  const [formUnit, setFormUnit] = useState<StockUnit>('unidad');
  const [formQty, setFormQty] = useState('10');
  const [formMinQty, setFormMinQty] = useState('5');
  const [formSalePrice, setFormSalePrice] = useState('');
  const [formCostPrice, setFormCostPrice] = useState('');
  const [formAliases, setFormAliases] = useState('');
  const [savingForm, setSavingForm] = useState(false);

  // Modal importar documento (Excel/CSV/TXT)
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importFileName, setImportFileName] = useState<string | null>(null);
  const [importRows, setImportRows] = useState<Array<ParsedStockImportRow & { selected: boolean }>>([]);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [importSkipped, setImportSkipped] = useState(0);
  const [importMode, setImportMode] = useState<'upsert' | 'skip_existing'>('upsert');
  const [parsingFile, setParsingFile] = useState(false);
  const [importingDocs, setImportingDocs] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadStock = useCallback(async () => {
    if (!isUnlocked || !token) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/stock', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        items?: StockItem[];
        movements?: StockMovement[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'No pudimos cargar el stock.');
      }
      setItems(data.items || []);
      setMovements(data.movements || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, [isUnlocked, token]);

  useEffect(() => {
    void loadStock();
  }, [loadStock, refreshSignal]);

  const openCreateModal = () => {
    setEditingItem(null);
    setFormName('');
    setFormCategory('Bebidas');
    setFormUnit('unidad');
    setFormQty('12');
    setFormMinQty('4');
    setFormSalePrice('');
    setFormCostPrice('');
    setFormAliases('');
    setModalOpen(true);
  };

  const openEditModal = (item: StockItem) => {
    setEditingItem(item);
    setFormName(item.name);
    setFormCategory(item.category);
    setFormUnit(item.unit);
    setFormQty(String(item.quantity));
    setFormMinQty(String(item.minQuantity));
    setFormSalePrice(item.salePrice !== undefined ? String(item.salePrice) : '');
    setFormCostPrice(item.costPrice !== undefined ? String(item.costPrice) : '');
    setFormAliases((item.aliases || []).join(', '));
    setModalOpen(true);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || savingForm) return;
    setSavingForm(true);
    setErrorMsg(null);
    try {
      const aliases = formAliases
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const payload = {
        name: formName.trim(),
        category: formCategory,
        unit: formUnit,
        quantity: Math.max(0, Number(formQty) || 0),
        minQuantity: Math.max(0, Number(formMinQty) || 0),
        salePrice: formSalePrice.trim() ? Number(formSalePrice) : null,
        costPrice: formCostPrice.trim() ? Number(formCostPrice) : null,
        aliases,
      };
      const url = editingItem ? `/api/stock/${editingItem.id}` : '/api/stock';
      const method = editingItem ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'No pudimos guardar el producto.');
      }
      setModalOpen(false);
      await loadStock();
      onStockMutated?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al guardar.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleAdjust = async (item: StockItem, delta: number) => {
    try {
      const res = await fetch(`/api/stock/${item.id}/adjust`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          delta,
          note: delta > 0 ? 'Suma rápida desde Stock' : 'Descuento manual desde Stock',
        }),
      });
      if (res.ok) {
        await loadStock();
        onStockMutated?.();
      }
    } catch {
      // ignore
    }
  };

  const openImportModal = () => {
    setImportFileName(null);
    setImportRows([]);
    setImportWarnings([]);
    setImportSkipped(0);
    setErrorMsg(null);
    setImportModalOpen(true);
  };

  const handleImportFile = async (file: File | null | undefined) => {
    if (!file) return;
    setParsingFile(true);
    setErrorMsg(null);
    setImportFileName(file.name);
    try {
      const parsed = await parseStockImportFile(file);
      setImportRows(parsed.rows.map((r) => ({ ...r, selected: true })));
      setImportWarnings(parsed.warnings);
      setImportSkipped(parsed.skippedRows);
      if (parsed.rows.length === 0 && parsed.warnings.length === 0) {
        setImportWarnings(['No encontramos filas de productos válidas en este documento.']);
      }
    } catch (err) {
      setImportRows([]);
      setImportWarnings([
        err instanceof Error
          ? err.message
          : 'No pudimos leer el archivo. Probá guardarlo como .xlsx o .csv.',
      ]);
    } finally {
      setParsingFile(false);
    }
  };

  const handleConfirmImport = async () => {
    const selectedRows = importRows.filter((r) => r.selected);
    if (selectedRows.length === 0 || importingDocs) return;
    setImportingDocs(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/stock/import', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          mode: importMode,
          rows: selectedRows.map(({ rowNumber: _rn, selected: _sel, ...rest }) => rest),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        importedCount?: number;
        updatedCount?: number;
        skippedCount?: number;
        lowStockItems?: Array<{ name: string }>;
        items?: StockItem[];
        movements?: StockMovement[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'No pudimos importar el documento de stock.');
      }
      if (data.items) setItems(data.items);
      if (data.movements) setMovements(data.movements);
      setImportModalOpen(false);

      const parts: string[] = [];
      if (data.importedCount) parts.push(`${data.importedCount} agregados`);
      if (data.updatedCount) parts.push(`${data.updatedCount} actualizados`);
      if (data.skippedCount) parts.push(`${data.skippedCount} omitidos`);
      const lowCount = data.lowStockItems?.length || 0;
      setStatusNotice(
        `Importación lista${parts.length > 0 ? `: ${parts.join(', ')}` : ''}.${
          lowCount > 0 ? ` ${lowCount} producto(s) quedaron con alerta de stock bajo.` : ''
        }`
      );
      onStockMutated?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al importar el archivo.');
    } finally {
      setImportingDocs(false);
    }
  };

  const handleDelete = async (item: StockItem) => {
    if (role !== 'owner') return;
    try {
      const res = await fetch(`/api/stock/${item.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        await loadStock();
      }
    } catch {
      // ignore
    }
  };

  const existingNameSet = useMemo(
    () => new Set(items.map((i) => i.name.trim().toLowerCase())),
    [items]
  );

  const lowStockList = useMemo(
    () =>
      items
        .filter((i) => i.quantity <= i.minQuantity)
        .sort((a, b) => a.quantity - b.quantity),
    [items]
  );

  const stats = useMemo(() => {
    const lowCount = lowStockList.length;
    const totalValuation = items.reduce(
      (sum, i) => sum + (i.salePrice ? i.salePrice * i.quantity : 0),
      0
    );
    return {
      totalItems: items.length,
      lowCount,
      totalValuation,
    };
  }, [items, lowStockList]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (onlyLow && item.quantity > item.minQuantity) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.aliases.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [items, search, onlyLow]);

  if (!isUnlocked) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="max-w-2xl">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            <Lock className="h-5 w-5" />
          </div>
          <h2 className="mt-4 text-xl font-bold text-slate-900 dark:text-white">
            Stock conectado automático en tiempo real
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Con el <strong>Plan Stock Total ($ 70.000/mes)</strong> cargás tus productos y aliases
            una sola vez y cada venta dictada en mostrador o por WhatsApp descuenta automáticamente el inventario.
          </p>
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-300">
            Ejemplo: dictás <strong>“una coca de litro y medio a 2800”</strong> y el sistema resta
            automáticamente <strong>1 unidad</strong> de <strong>Coca Cola 1.5L</strong>. Si
            anulás o editás la venta, revierte el stock solo.
          </div>
          <button
            type="button"
            onClick={onGoToPlans}
            disabled={role !== 'owner'}
            className={`mt-6 inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
              role !== 'owner'
                ? 'cursor-not-allowed bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                : 'bg-emerald-600 text-white hover:bg-emerald-700'
            }`}
          >
            {role !== 'owner' ? 'Pedile al dueño que active el plan' : 'Activar Plan Stock Total'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {/* Encabezado y KPIs */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Stock conectado automático
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Cada venta por voz, mostrador o WhatsApp descuenta automáticamente del inventario.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setView(view === 'catalog' ? 'movements' : 'catalog')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {view === 'catalog' ? (
                <>
                  <History className="h-4 w-4" />
                  Movimientos ({movements.length})
                </>
              ) : (
                <>
                  <Package className="h-4 w-4" />
                  Ver catálogo ({items.length})
                </>
              )}
            </button>
            <button
              type="button"
              onClick={openImportModal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Upload className="h-4 w-4" />
              Importar documento
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              Nuevo producto
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Productos en catálogo
            </p>
            <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums dark:text-white">
              {stats.totalItems}
            </p>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Para reponer (bajo mínimo)
            </p>
            <p
              className={`mt-1 text-xl font-bold tabular-nums ${
                stats.lowCount > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {stats.lowCount}
            </p>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Valor estimado a precio de venta
            </p>
            <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums dark:text-white">
              {formatARS(stats.totalValuation, 'ARS')}
            </p>
          </div>
        </div>
      </section>

      {lowStockList.length > 0 && (
        <section
          role="status"
          className="rounded-xl border border-amber-300 bg-amber-50/90 p-4 dark:border-amber-700/70 dark:bg-amber-950/35"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400" />
              <div>
                <p className="text-sm font-bold text-amber-950 dark:text-amber-200">
                  Alerta de stock bajo ({lowStockList.length}{' '}
                  {lowStockList.length === 1 ? 'producto' : 'productos'} por debajo del mínimo)
                </p>
                <p className="mt-0.5 text-xs text-amber-900/90 dark:text-amber-200/80">
                  {lowStockList
                    .slice(0, 4)
                    .map(
                      (i) =>
                        `${i.name} (${i.quantity} ${i.unit === 'unidad' ? 'u.' : i.unit} / mín ${i.minQuantity})`
                    )
                    .join(' · ')}
                  {lowStockList.length > 4 ? ` · +${lowStockList.length - 4} más` : ''}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {lowStockList.slice(0, 2).map((low) => {
                const addStep = low.unit === 'kg' ? 1 : low.unit === 'g' ? 500 : 6;
                return (
                  <button
                    key={low.id}
                    type="button"
                    onClick={() => void handleAdjust(low, addStep)}
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-400/70 bg-white px-2.5 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200 dark:hover:bg-amber-900/60"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Reponer +{addStep} {low.name.split(' ')[0]}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setView('catalog');
                  setOnlyLow((prev) => !prev);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
              >
                {onlyLow ? 'Ver todos' : 'Ver urgentes'}
              </button>
            </div>
          </div>
        </section>
      )}

      {statusNotice && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          <span>{statusNotice}</span>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            aria-label="Cerrar aviso"
            className="rounded p-1 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {view === 'catalog' ? (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nombre, alias (ej. litro y medio) o rubro..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </div>

            <button
              type="button"
              onClick={() => setOnlyLow((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                onlyLow
                  ? 'border-amber-400 bg-amber-50 text-amber-800 dark:border-amber-600 dark:bg-amber-950/50 dark:text-amber-300'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Solo stock bajo ({stats.lowCount})
            </button>
          </div>

          {loading && items.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Cargando inventario...
            </p>
          ) : filteredItems.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No hay productos que coincidan con tu búsqueda.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-slate-800">
                <thead className="bg-slate-50 dark:bg-slate-950/50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Producto y aliases de dictado
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Rubro
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Stock actual
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Precio venta
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Acciones
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredItems.map((item) => {
                    const isLow = item.quantity <= item.minQuantity;
                    const step = item.unit === 'kg' ? 0.5 : item.unit === 'g' ? 100 : 1;
                    return (
                      <tr
                        key={item.id}
                        data-testid={`stock-row-${item.id}`}
                        className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
                      >
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {item.name}
                          </div>
                          {item.aliases.length > 0 && (
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              Dictado: {item.aliases.join(' · ')}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                          {item.category}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <span
                              data-testid={`stock-qty-${item.id}`}
                              className={`font-bold tabular-nums ${
                                isLow
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-900 dark:text-white'
                              }`}
                            >
                              {item.quantity} {item.unit === 'unidad' ? 'u.' : item.unit}
                            </span>
                            {isLow && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                Bajo
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 tabular-nums">
                            Mín: {item.minQuantity}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          {item.salePrice !== undefined ? formatARS(item.salePrice, 'ARS') : '—'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              title={`Restar ${step}`}
                              onClick={() => void handleAdjust(item, -step)}
                              className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title={`Sumar ${step}`}
                              onClick={() => void handleAdjust(item, step)}
                              className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Editar producto"
                              onClick={() => openEditModal(item)}
                              className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            {role === 'owner' && (
                              <button
                                type="button"
                                title="Eliminar producto"
                                onClick={() => void handleDelete(item)}
                                className="rounded-md border border-slate-200 p-1.5 text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Historial automático de movimientos de stock
            </h3>
          </div>
          {movements.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Todavía no se registraron movimientos automáticos.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-200 text-sm dark:divide-slate-800">
                <thead className="bg-slate-50 dark:bg-slate-950/50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Producto
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Motivo
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Variación
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Saldo final
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Usuario
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {movements.map((mov) => (
                    <tr key={mov.id}>
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                        {mov.stockItemName}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                        {mov.note || mov.reason}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-bold tabular-nums ${
                          mov.delta < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {mov.delta > 0 ? `+${mov.delta}` : mov.delta}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                        {mov.newQuantity}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                        {mov.createdByName}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Modal Agregar / Editar */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingItem ? 'Editar producto en stock' : 'Nuevo producto en stock'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveForm} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Nombre del producto *
                </label>
                <input
                  type="text"
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Ej. Coca Cola 1.5L"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Rubro
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as ProductCategory)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Unidad de control
                  </label>
                  <select
                    value={formUnit}
                    onChange={(e) => setFormUnit(e.target.value as StockUnit)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  >
                    {UNITS.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Stock actual
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={formQty}
                    onChange={(e) => setFormQty(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Mínimo para alerta
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    min="0"
                    value={formMinQty}
                    onChange={(e) => setFormMinQty(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Precio de venta (opcional)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={formSalePrice}
                    onChange={(e) => setFormSalePrice(e.target.value)}
                    placeholder="2800"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Costo (opcional)
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={formCostPrice}
                    onChange={(e) => setFormCostPrice(e.target.value)}
                    placeholder="1950"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 tabular-nums focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Frases o aliases de dictado (separados por coma)
                </label>
                <input
                  type="text"
                  value={formAliases}
                  onChange={(e) => setFormAliases(e.target.value)}
                  placeholder="coca de litro y medio, coca litro y medio, coca 1.5"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  {savingForm ? 'Guardando...' : editingItem ? 'Guardar cambios' : 'Agregar producto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Importar Documento (Excel / CSV / TXT) */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Importar stock desde documento
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Subí tu planilla Excel (.xlsx, .xls), CSV, TSV o lista de texto (.txt).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                aria-label="Cerrar importador"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {/* Selector / Drag & Drop */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  void handleImportFile(e.dataTransfer.files?.[0]);
                }}
                className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
                  dragOver
                    ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                    : 'border-slate-300 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-950/40'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.ods,.csv,.tsv,.txt"
                  onChange={(e) => void handleImportFile(e.target.files?.[0])}
                  className="hidden"
                />
                <Upload className="mx-auto h-7 w-7 text-slate-400" />
                <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                  {importFileName
                    ? `Archivo cargado: ${importFileName}`
                    : 'Arrastrá tu archivo acá o elegilo desde tu dispositivo'}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Detectamos columnas automáticamente: Producto, Stock, Mínimo alerta, Precio, Rubro, Unidad y Aliases.
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={parsingFile}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    {parsingFile ? 'Leyendo archivo...' : importFileName ? 'Elegir otro archivo' : 'Elegir documento'}
                  </button>
                  <button
                    type="button"
                    onClick={downloadStockImportTemplate}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Descargar plantilla Excel
                  </button>
                </div>
              </div>

              {importWarnings.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
                  {importWarnings.map((w) => (
                    <p key={w}>{w}</p>
                  ))}
                </div>
              )}

              {importRows.length > 0 && (
                <>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {importRows.filter((r) => r.selected).length} de {importRows.length} productos
                      listos para importar
                      {importSkipped > 0 ? ` · ${importSkipped} fila(s) vacías omitidas` : ''}
                    </p>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Si ya existe:</span>
                      <select
                        value={importMode}
                        onChange={(e) =>
                          setImportMode(
                            e.target.value === 'skip_existing' ? 'skip_existing' : 'upsert'
                          )
                        }
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        <option value="upsert">Actualizar cantidad y precios</option>
                        <option value="skip_existing">Dejar existente sin cambios</option>
                      </select>
                    </div>
                  </div>

                  <div className="max-h-64 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
                    <table className="min-w-full divide-y divide-slate-200 text-xs dark:divide-slate-800">
                      <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950">
                        <tr>
                          <th className="w-8 px-3 py-2 text-center">
                            <input
                              type="checkbox"
                              aria-label="Seleccionar todos"
                              checked={importRows.every((r) => r.selected)}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setImportRows((prev) =>
                                  prev.map((r) => ({ ...r, selected: checked }))
                                );
                              }}
                            />
                          </th>
                          <th className="px-3 py-2 text-left font-semibold text-slate-600 dark:text-slate-300">
                            Producto
                          </th>
                          <th className="px-3 py-2 text-left font-semibold text-slate-600 dark:text-slate-300">
                            Rubro
                          </th>
                          <th className="px-3 py-2 text-right font-semibold text-slate-600 dark:text-slate-300">
                            Stock
                          </th>
                          <th className="px-3 py-2 text-right font-semibold text-slate-600 dark:text-slate-300">
                            Mín. alerta
                          </th>
                          <th className="px-3 py-2 text-right font-semibold text-slate-600 dark:text-slate-300">
                            Precio
                          </th>
                          <th className="px-3 py-2 text-left font-semibold text-slate-600 dark:text-slate-300">
                            Estado
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {importRows.map((row, idx) => {
                          const exists = existingNameSet.has(row.name.trim().toLowerCase());
                          const isLow = row.quantity <= row.minQuantity;
                          return (
                            <tr
                              key={`${row.name}-${row.rowNumber}`}
                              className={row.selected ? '' : 'opacity-45'}
                            >
                              <td className="px-3 py-2 text-center">
                                <input
                                  type="checkbox"
                                  aria-label={`Incluir ${row.name}`}
                                  checked={row.selected}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setImportRows((prev) =>
                                      prev.map((item, i) =>
                                        i === idx ? { ...item, selected: checked } : item
                                      )
                                    );
                                  }}
                                />
                              </td>
                              <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white">
                                {row.name}
                              </td>
                              <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                                {row.category}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-slate-800 dark:text-slate-200">
                                {row.quantity} {row.unit === 'unidad' ? 'u.' : row.unit}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-slate-500 dark:text-slate-400">
                                {row.minQuantity}
                              </td>
                              <td className="px-3 py-2 text-right tabular-nums text-slate-700 dark:text-slate-300">
                                {row.salePrice !== undefined
                                  ? formatARS(row.salePrice, 'ARS')
                                  : '—'}
                              </td>
                              <td className="px-3 py-2">
                                <span
                                  className={`font-semibold ${
                                    isLow
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : exists
                                        ? 'text-sky-600 dark:text-sky-400'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                  }`}
                                >
                                  {isLow
                                    ? 'Stock bajo'
                                    : exists
                                      ? importMode === 'upsert'
                                        ? 'Actualiza'
                                        : 'Omitido'
                                      : 'Nuevo'}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  importingDocs || importRows.filter((r) => r.selected).length === 0
                }
                onClick={() => void handleConfirmImport()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Check className="h-4 w-4" />
                {importingDocs
                  ? 'Importando...'
                  : `Importar (${importRows.filter((r) => r.selected).length} productos)`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
