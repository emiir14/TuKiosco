import * as XLSX from 'xlsx';
import type {
  CashMovement,
  CashSession,
  SaleItem,
  TenantInfo,
  TenantProfile,
} from '../types';
import {
  computeFiadoAccounts,
  computeSalesLedgerPartitions,
  computeTopProducts,
  SALE_SOURCE_LABELS,
} from '../lib/analytics';

export function sanitizeExcelCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (!text) return '';
  // Guard against spreadsheet formula execution even when preceded by whitespace or control chars
  const trimmedLeading = text.replace(/^[\s\u0000-\u001F]+/, '');
  if (/^[=+\-@\t\r]/.test(trimmedLeading) || /^[\t\r]/.test(text)) {
    return `'${text}`;
  }
  return text;
}

function buildSalesOnlyWorksheet(items: SaleItem[]): XLSX.WorkSheet {
  const rows = items.map((item) => {
    const dt = new Date(item.createdAt);
    return {
      Fecha: dt.toLocaleDateString('es-AR'),
      Hora: dt.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
      Producto: sanitizeExcelCell(item.productName),
      Categoría: sanitizeExcelCell(item.category),
      Cantidad: item.quantity,
      'Precio Unitario ($)': item.unitPrice,
      'Total ($)': item.totalPrice,
      'Medio de Pago': sanitizeExcelCell(item.paymentMethod),
      Origen: sanitizeExcelCell(
        item.fiadoPaid
          ? `Cobro fiado (${item.customerName || 'Cliente'})`
          : SALE_SOURCE_LABELS[item.source] || item.source
      ),
      'Cajero / Registró': sanitizeExcelCell(item.createdByName),
    };
  });

  const ws = XLSX.utils.json_to_sheet(
    rows.length > 0
      ? rows
      : [{ Fecha: '', Hora: '', Producto: 'Sin ventas en el filtro', Categoría: '', Cantidad: 0, 'Precio Unitario ($)': 0, 'Total ($)': 0, 'Medio de Pago': '', Origen: '', 'Cajero / Registró': '' }]
  );
  ws['!cols'] = [
    { wch: 12 },
    { wch: 8 },
    { wch: 28 },
    { wch: 14 },
    { wch: 10 },
    { wch: 18 },
    { wch: 15 },
    { wch: 16 },
    { wch: 24 },
    { wch: 20 },
  ];
  return ws;
}

function buildFiadosWorksheet(items: SaleItem[]): XLSX.WorkSheet {
  const rows = items.map((item) => {
    const dt = new Date(item.createdAt);
    return {
      Fecha: dt.toLocaleDateString('es-AR'),
      Hora: dt.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
      'Cliente (Quién debe)': sanitizeExcelCell(item.customerName || 'Cliente sin nombre'),
      'Qué llevó': sanitizeExcelCell(`${item.quantity}x ${item.productName}`),
      'Monto ($)': item.totalPrice,
      Estado: sanitizeExcelCell(
        item.fiadoPaid
          ? `Cobrado (${item.fiadoPaidMethod || item.paymentMethod})`
          : 'Pendiente de cobro'
      ),
      'Anotado por': sanitizeExcelCell(item.createdByName),
    };
  });
  const ws = XLSX.utils.json_to_sheet(
    rows.length > 0
      ? rows
      : [{ Fecha: '', Hora: '', 'Cliente (Quién debe)': 'Sin fiados en el filtro', 'Qué llevó': '', 'Monto ($)': 0, Estado: '', 'Anotado por': '' }]
  );
  ws['!cols'] = [
    { wch: 12 },
    { wch: 8 },
    { wch: 24 },
    { wch: 28 },
    { wch: 14 },
    { wch: 22 },
    { wch: 20 },
  ];
  return ws;
}

function buildSuppliersWorksheet(items: SaleItem[]): XLSX.WorkSheet {
  const rows = items.map((item) => {
    const dt = new Date(item.createdAt);
    return {
      Fecha: dt.toLocaleDateString('es-AR'),
      Hora: dt.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
      'Proveedor / Concepto': sanitizeExcelCell(item.productName),
      'Factura / Remito': sanitizeExcelCell(item.comprobante || ''),
      'Medio de Pago': sanitizeExcelCell(item.paymentMethod),
      'Monto Pagado ($)': item.totalPrice,
      'Registrado por': sanitizeExcelCell(item.createdByName),
      Detalle: sanitizeExcelCell(item.rawTranscript || ''),
    };
  });
  const ws = XLSX.utils.json_to_sheet(
    rows.length > 0
      ? rows
      : [{ Fecha: '', Hora: '', 'Proveedor / Concepto': 'Sin pagos a proveedores en el filtro', 'Factura / Remito': '', 'Medio de Pago': '', 'Monto Pagado ($)': 0, 'Registrado por': '', Detalle: '' }]
  );
  ws['!cols'] = [
    { wch: 12 },
    { wch: 8 },
    { wch: 28 },
    { wch: 18 },
    { wch: 16 },
    { wch: 16 },
    { wch: 20 },
    { wch: 36 },
  ];
  return ws;
}

function buildEnvasesWorksheet(clientItems: SaleItem[]): XLSX.WorkSheet {
  const rows = clientItems.map((item) => ({
    Movimiento:
      item.entryType === 'devolucion_envases'
        ? 'Devolución de cliente'
        : 'Me deben envase (Cliente)',
    Cliente: sanitizeExcelCell(item.customerName || 'Cliente'),
    Envase: sanitizeExcelCell(item.productName),
    Cantidad: item.quantity,
    Estado:
      item.entryType === 'devolucion_envases' || item.envaseReturned
        ? 'Devuelto'
        : 'Pendiente',
    Fecha: new Date(item.createdAt).toLocaleDateString('es-AR'),
    'Registrado por': sanitizeExcelCell(item.createdByName),
  }));
  const ws = XLSX.utils.json_to_sheet(
    rows.length > 0
      ? rows
      : [{ Movimiento: 'Sin envases registrados', Cliente: '', Envase: '', Cantidad: 0, Estado: '', Fecha: '', 'Registrado por': '' }]
  );
  ws['!cols'] = [
    { wch: 26 },
    { wch: 24 },
    { wch: 24 },
    { wch: 10 },
    { wch: 14 },
    { wch: 12 },
    { wch: 20 },
  ];
  return ws;
}

function buildTopProductsWorksheet(items: SaleItem[]): XLSX.WorkSheet {
  const topProducts = computeTopProducts(items, 50, 'revenue').map((p, idx) => ({
    Ranking: idx + 1,
    Producto: sanitizeExcelCell(p.productName),
    Categoría: sanitizeExcelCell(p.category),
    'Unidades Vendidas': p.unitsSold,
    'Total Recaudado ($)': p.revenue,
  }));

  const wsTop = XLSX.utils.json_to_sheet(topProducts);
  wsTop['!cols'] = [
    { wch: 9 },
    { wch: 28 },
    { wch: 14 },
    { wch: 18 },
    { wch: 20 },
  ];
  return wsTop;
}

function buildCashSessionsWorksheet(sessions: CashSession[]): XLSX.WorkSheet {
  const rows = sessions.map((session) => {
    const opened = new Date(session.openedAt);
    const closed = session.closedAt ? new Date(session.closedAt) : null;
    return {
      'Fecha apertura': opened.toLocaleDateString('es-AR'),
      'Hora apertura': opened.toLocaleTimeString('es-AR', {
        hour: '2-digit',
        minute: '2-digit',
      }),
      'Abrió': sanitizeExcelCell(session.openedByName),
      'Fondo inicial ($)': session.openingCash,
      'Estado': session.status === 'closed' ? 'Cerrado' : 'Abierto',
      'Fecha cierre': closed ? closed.toLocaleDateString('es-AR') : '',
      'Hora cierre': closed
        ? closed.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })
        : '',
      'Cerró': sanitizeExcelCell(session.closedByName || ''),
      'Esperado ($)': session.expectedCash ?? '',
      'Contado ($)': session.countedCash ?? '',
      'Diferencia ($)': session.difference ?? '',
      'Nota': sanitizeExcelCell(session.note || ''),
    };
  });
  const ws = XLSX.utils.json_to_sheet(
    rows.length > 0
      ? rows
      : [
          {
            'Fecha apertura': 'Sin arqueos registrados',
            'Hora apertura': '',
            'Abrió': '',
            'Fondo inicial ($)': 0,
            'Estado': '',
            'Fecha cierre': '',
            'Hora cierre': '',
            'Cerró': '',
            'Esperado ($)': '',
            'Contado ($)': '',
            'Diferencia ($)': '',
            'Nota': '',
          },
        ]
  );
  ws['!cols'] = [
    { wch: 14 },
    { wch: 12 },
    { wch: 20 },
    { wch: 16 },
    { wch: 10 },
    { wch: 14 },
    { wch: 12 },
    { wch: 20 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 32 },
  ];
  return ws;
}

function buildCashMovementsWorksheet(movements: CashMovement[]): XLSX.WorkSheet {
  const rows = movements.map((movement) => {
    const dt = new Date(movement.createdAt);
    return {
      Fecha: dt.toLocaleDateString('es-AR'),
      Hora: dt.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
      Tipo: movement.type === 'deposit' ? 'Ingreso de cambio' : 'Retiro',
      'Monto ($)': movement.amount,
      Nota: sanitizeExcelCell(movement.note || ''),
      'Registrado por': sanitizeExcelCell(movement.createdByName),
    };
  });
  const ws = XLSX.utils.json_to_sheet(
    rows.length > 0
      ? rows
      : [{ Fecha: 'Sin retiros ni ingresos', Hora: '', Tipo: '', 'Monto ($)': 0, Nota: '', 'Registrado por': '' }]
  );
  ws['!cols'] = [
    { wch: 12 },
    { wch: 8 },
    { wch: 20 },
    { wch: 14 },
    { wch: 32 },
    { wch: 20 },
  ];
  return ws;
}

function safeFileSlug(tenantName: string): string {
  return tenantName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function buildCoreSalesWorkbook(items: SaleItem[]): XLSX.WorkBook {
  const partitions = computeSalesLedgerPartitions(items);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildSalesOnlyWorksheet(partitions.ventas), 'Ventas');
  XLSX.utils.book_append_sheet(wb, buildFiadosWorksheet(partitions.fiados), 'Fiados');
  XLSX.utils.book_append_sheet(
    wb,
    buildSuppliersWorksheet(partitions.proveedoresYGastos),
    'Proveedores y Gastos'
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildEnvasesWorksheet(partitions.envasesMeDeben),
    'Envases'
  );
  XLSX.utils.book_append_sheet(wb, buildTopProductsWorksheet(items), 'Lo más vendido');
  return wb;
}

export function exportCashToExcel(input: {
  tenantName: string;
  sessions: CashSession[];
  movements: CashMovement[];
}): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    buildCashSessionsWorksheet(input.sessions),
    'Arqueos'
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildCashMovementsWorksheet(input.movements),
    'Movimientos'
  );
  const safeSlug = safeFileSlug(input.tenantName);
  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `tukiosco-arqueos-${safeSlug || 'caja'}-${dateStamp}.xlsx`);
}

export function exportSalesToExcel(items: SaleItem[], tenantName: string): void {
  const wb = buildCoreSalesWorkbook(items);
  const safeSlug = safeFileSlug(tenantName);
  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `tukiosco-${safeSlug || 'ventas'}-${dateStamp}.xlsx`);
}

export function exportFullBackupToExcel(input: {
  tenant: TenantInfo;
  sales: SaleItem[];
  profiles: TenantProfile[];
  cashSessions?: CashSession[];
  cashMovements?: CashMovement[];
}): void {
  const { tenant, sales, profiles, cashSessions, cashMovements } = input;
  const wb = buildCoreSalesWorkbook(sales);

  XLSX.utils.book_append_sheet(
    wb,
    buildCashSessionsWorksheet(cashSessions || []),
    'Arqueos de Caja'
  );
  XLSX.utils.book_append_sheet(
    wb,
    buildCashMovementsWorksheet(cashMovements || []),
    'Movimientos de Caja'
  );

  const fiadoAccounts = computeFiadoAccounts(sales);
  const fiadoRows = fiadoAccounts.pending.map((cust) => ({
    Cliente: sanitizeExcelCell(cust.customerName),
    'Saldo Pendiente ($)': cust.pendingTotal,
    'Cantidad de Ítems': cust.items.length,
    Detalle: sanitizeExcelCell(
      cust.items.map((i) => `${i.quantity}x ${i.productName}`).join(' · ')
    ),
  }));
  const wsFiado = XLSX.utils.json_to_sheet(
    fiadoRows.length > 0
      ? fiadoRows
      : [{ Cliente: 'Sin fiados pendientes', 'Saldo Pendiente ($)': 0, 'Cantidad de Ítems': 0, Detalle: '' }]
  );
  wsFiado['!cols'] = [{ wch: 24 }, { wch: 18 }, { wch: 16 }, { wch: 44 }];
  XLSX.utils.book_append_sheet(wb, wsFiado, 'Resumen Fiados');

  const teamRows = profiles.map((p) => ({
    Nombre: sanitizeExcelCell(p.fullName),
    Email: sanitizeExcelCell(p.email),
    Rol: p.role === 'owner' ? 'Dueño' : 'Cajero',
    Estado: p.active ? 'Activo' : 'Inactivo',
    'WhatsApp Autorizado': sanitizeExcelCell(p.whatsappPhone || ''),
    'Horario Entrada': sanitizeExcelCell(p.shiftStart || ''),
    'Horario Salida': sanitizeExcelCell(p.shiftEnd || ''),
  }));
  const wsTeam = XLSX.utils.json_to_sheet(teamRows);
  wsTeam['!cols'] = [
    { wch: 26 },
    { wch: 24 },
    { wch: 10 },
    { wch: 10 },
    { wch: 20 },
    { wch: 14 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsTeam, 'Equipo y Turnos');

  const safeSlug = safeFileSlug(tenant.name);
  const dateStamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `respaldo-completo-${safeSlug || 'comercio'}-${dateStamp}.xlsx`);
}
