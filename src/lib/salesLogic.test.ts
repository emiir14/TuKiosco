import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSaleTranscript } from './salesParser';
import { canEditSaleItem, canDeleteSaleItem, OPERATOR_EDIT_WINDOW_MS } from './permissions';
import {
  computeDashboardMetrics,
  computeFrequentQuickItems,
  computePaymentBreakdown,
  computeTopProducts,
} from './analytics';
import type { SaleItem } from '../types';

test('parseSaleTranscript parses multiple items with quantities, unit prices, and payment method', () => {
  const parsed = parseSaleTranscript(
    'Vendí dos Coca Cola 500ml a 1800 cada una y un alfajor Jorgito a 950 por Mercado Pago'
  );
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].quantity, 2);
  assert.equal(parsed[0].unitPrice, 1800);
  assert.equal(parsed[0].category, 'Bebidas');
  assert.equal(parsed[0].paymentMethod, 'Mercado Pago');

  assert.equal(parsed[1].quantity, 1);
  assert.equal(parsed[1].unitPrice, 950);
  assert.equal(parsed[1].category, 'Golosinas');
  assert.equal(parsed[1].paymentMethod, 'Mercado Pago');

  const spriteAndLays = parseSaleTranscript(
    'Vendí dos gaseosas Sprite 500ml a 1750 cada una y un paquete de Lays a 2400 por Mercado Pago'
  );
  assert.equal(spriteAndLays.length, 2);
  assert.equal(spriteAndLays[0].productName, 'Gaseosas Sprite 500ml');
  assert.equal(spriteAndLays[0].quantity, 2);
  assert.equal(spriteAndLays[0].unitPrice, 1750);
  assert.equal(spriteAndLays[1].productName, 'Paquete de Lays');
  assert.equal(spriteAndLays[1].unitPrice, 2400);
  assert.equal(spriteAndLays[1].paymentMethod, 'Mercado Pago');
});

test('parseSaleTranscript handles total price division when "total" is spoken', () => {
  const parsed = parseSaleTranscript('3 aguas saborizadas por 4500 en total efectivo');
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].quantity, 3);
  assert.equal(parsed[0].unitPrice, 1500);
  assert.equal(parsed[0].paymentMethod, 'Efectivo');
});

test('canEditSaleItem enforces 1-hour lock for operador and unlimited access for owner', () => {
  const now = Date.UTC(2026, 10, 30, 15, 0, 0);
  const created15MinAgo = new Date(now - 15 * 60 * 1000).toISOString();
  const created59MinAgo = new Date(now - 59 * 60 * 1000).toISOString();
  const created61MinAgo = new Date(now - (OPERATOR_EDIT_WINDOW_MS + 60 * 1000)).toISOString();

  const opRecent = canEditSaleItem('operador', created15MinAgo, now);
  assert.equal(opRecent.allowed, true);
  assert.equal(opRecent.remainingMinutes, 45);

  const opBorderline = canEditSaleItem('operador', created59MinAgo, now);
  assert.equal(opBorderline.allowed, true);
  assert.equal(opBorderline.remainingMinutes, 1);

  const opExpired = canEditSaleItem('operador', created61MinAgo, now);
  assert.equal(opExpired.allowed, false);
  assert.equal(opExpired.remainingMinutes, 0);

  const ownerExpired = canEditSaleItem('owner', created61MinAgo, now);
  assert.equal(ownerExpired.allowed, true);

  assert.equal(canDeleteSaleItem('operador'), false);
  assert.equal(canDeleteSaleItem('owner'), true);
});

test('computeTopProducts, frequent quick items, and payment breakdown work deterministically', () => {
  const now = Date.UTC(2026, 10, 30, 14, 0, 0);
  const items: SaleItem[] = [
    {
      id: '1',
      tenantId: 't1',
      createdByProfileId: 'p1',
      createdByName: 'Carlos',
      productName: 'Coca Cola 500ml',
      category: 'Bebidas',
      quantity: 2,
      unitPrice: 1800,
      totalPrice: 3600,
      paymentMethod: 'Efectivo',
      source: 'whatsapp_audio',
      createdAt: new Date(now - 10 * 60 * 1000).toISOString(),
      updatedAt: new Date(now - 10 * 60 * 1000).toISOString(),
    },
    {
      id: '2',
      tenantId: 't1',
      createdByProfileId: 'p1',
      createdByName: 'Carlos',
      productName: 'coca cola 500ml',
      category: 'Bebidas',
      quantity: 1,
      unitPrice: 1900,
      totalPrice: 1900,
      paymentMethod: 'Mercado Pago',
      source: 'web_texto',
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    },
    {
      id: '3',
      tenantId: 't1',
      createdByProfileId: 'p1',
      createdByName: 'Carlos',
      productName: 'Caramelo Flynn Paff',
      category: 'Golosinas',
      quantity: 10,
      unitPrice: 150,
      totalPrice: 1500,
      paymentMethod: 'Efectivo',
      source: 'whatsapp_texto',
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    },
  ];

  const topByRev = computeTopProducts(items, 5, 'revenue');
  assert.equal(topByRev[0].productName.toLowerCase(), 'coca cola 500ml');
  assert.equal(topByRev[0].revenue, 5500);
  assert.equal(topByRev[0].unitsSold, 3);

  const topByUnits = computeTopProducts(items, 5, 'units');
  assert.equal(topByUnits[0].productName, 'Caramelo Flynn Paff');
  assert.equal(topByUnits[0].unitsSold, 10);

  const frequent = computeFrequentQuickItems(items, 4);
  assert.equal(frequent[0].productName.toLowerCase(), 'coca cola 500ml');
  assert.equal(frequent[0].frequency, 2);
  assert.equal(frequent[0].unitPrice, 1900);
  assert.equal(frequent[0].paymentMethod, 'Mercado Pago');

  const payments = computePaymentBreakdown(items);
  assert.equal(payments[0].method, 'Efectivo');
  assert.equal(payments[0].revenue, 5100);
  assert.equal(payments[1].method, 'Mercado Pago');
  assert.equal(payments[1].revenue, 1900);

  const metrics = computeDashboardMetrics(items, now);
  assert.equal(metrics.todayRevenue, 7000);
  assert.equal(metrics.todayCount, 3);
  assert.equal(metrics.avgTicket, 2333);
});

test('parseSaleTranscript extracts fiado customer and petty cash expenses accurately', () => {
  const fiado = parseSaleTranscript('anotá 1 Coca Cola 500ml fiado a Juan a 1800');
  assert.equal(fiado.length, 1);
  assert.equal(fiado[0].productName, 'Coca Cola 500ml');
  assert.equal(fiado[0].paymentMethod, 'Fiado');
  assert.equal(fiado[0].customerName, 'Juan');
  assert.equal(fiado[0].unitPrice, 1800);
  assert.equal(fiado[0].entryType, 'sale');

  const gasto = parseSaleTranscript('pagué 15.000 de hielo en efectivo');
  assert.equal(gasto.length, 1);
  assert.equal(gasto[0].entryType, 'expense');
  assert.equal(gasto[0].quantity, 1);
  assert.equal(gasto[0].unitPrice, 15000);
  assert.equal(gasto[0].paymentMethod, 'Efectivo');
  assert.equal(gasto[0].productName, 'Hielo');
});

test('petty cash expenses subtract from expected cash without inflating sales and fiados group by customer', async () => {
  const { computeFiadoAccounts, computeShiftComparison, computeCashierComparison } = await import('./analytics');
  const baseDay = new Date(2026, 10, 30, 10, 0, 0);
  const morningIso = new Date(2026, 10, 30, 9, 30, 0).toISOString();
  const afternoonIso = new Date(2026, 10, 30, 15, 30, 0).toISOString();
  const nightIso = new Date(2026, 10, 30, 21, 15, 0).toISOString();

  const items: SaleItem[] = [
    {
      id: 's1',
      tenantId: 't1',
      createdByProfileId: 'p1',
      createdByName: 'Carlos',
      productName: 'Coca Cola 500ml',
      category: 'Bebidas',
      quantity: 10,
      unitPrice: 2000,
      totalPrice: 20000,
      paymentMethod: 'Efectivo',
      source: 'web_texto',
      entryType: 'sale',
      createdAt: morningIso,
      updatedAt: morningIso,
    },
    {
      id: 's2',
      tenantId: 't1',
      createdByProfileId: 'p2',
      createdByName: 'Lucía',
      productName: 'Alfajor Jorgito',
      category: 'Golosinas',
      quantity: 2,
      unitPrice: 950,
      totalPrice: 1900,
      paymentMethod: 'Fiado',
      customerName: 'Juan',
      source: 'web_audio',
      entryType: 'sale',
      createdAt: afternoonIso,
      updatedAt: afternoonIso,
    },
    {
      id: 'e1',
      tenantId: 't1',
      createdByProfileId: 'p1',
      createdByName: 'Carlos',
      productName: 'Hielo en bolsa',
      category: 'Varios',
      quantity: 1,
      unitPrice: 15000,
      totalPrice: 15000,
      paymentMethod: 'Efectivo',
      source: 'web_audio',
      entryType: 'expense',
      createdAt: nightIso,
      updatedAt: nightIso,
    },
    {
      id: 's3',
      tenantId: 't1',
      createdByProfileId: 'p2',
      createdByName: 'Lucía',
      productName: 'Marlboro Box',
      category: 'Cigarrillos',
      quantity: 1,
      unitPrice: 4300,
      totalPrice: 4300,
      paymentMethod: 'Mercado Pago',
      source: 'whatsapp_audio',
      entryType: 'sale',
      createdAt: nightIso,
      updatedAt: nightIso,
    },
  ];

  const metrics = computeDashboardMetrics(items, baseDay.getTime());
  assert.equal(metrics.todayRevenue, 26200);
  assert.equal(metrics.todayExpenses, 15000);
  assert.equal(metrics.todayCashSales, 20000);
  assert.equal(metrics.todayCashExpenses, 15000);
  assert.equal(metrics.expectedCashToday, 5000);
  assert.equal(metrics.pendingFiadoTotal, 1900);

  const fiados = computeFiadoAccounts(items);
  assert.equal(fiados.pending.length, 1);
  assert.equal(fiados.pending[0].customerName, 'Juan');
  assert.equal(fiados.pending[0].pendingTotal, 1900);

  const shifts = computeShiftComparison(items);
  assert.equal(shifts.find((s) => s.key === 'manana')?.revenue, 20000);
  assert.equal(shifts.find((s) => s.key === 'tarde')?.revenue, 1900);
  assert.equal(shifts.find((s) => s.key === 'noche')?.revenue, 4300);

  const cashiers = computeCashierComparison(items);
  assert.equal(cashiers[0].cashierName, 'Carlos');
  assert.equal(cashiers[0].revenue, 20000);
});

test('computeShiftComparison and computeCashierComparison detect real opening/closing times vs scheduled hours', async () => {
  const { computeShiftComparison, computeCashierComparison } = await import('./analytics');
  const { getVerticalByPath } = await import('./verticals');

  const baseDay = new Date(2026, 10, 30, 22, 0, 0);
  const items: SaleItem[] = [
    {
      id: 'o1',
      tenantId: 't1',
      createdByProfileId: 'p1',
      createdByName: 'Carlos Méndez',
      productName: 'Agua 500ml',
      category: 'Bebidas',
      quantity: 1,
      unitPrice: 1200,
      totalPrice: 1200,
      paymentMethod: 'Efectivo',
      source: 'web_texto',
      createdAt: new Date(2026, 10, 30, 7, 10, 0).toISOString(),
      updatedAt: new Date(2026, 10, 30, 7, 10, 0).toISOString(),
    },
    {
      id: 'o2',
      tenantId: 't1',
      createdByProfileId: 'p2',
      createdByName: 'Lucía Fernández',
      productName: 'Coca Cola 500ml',
      category: 'Bebidas',
      quantity: 2,
      unitPrice: 1800,
      totalPrice: 3600,
      paymentMethod: 'Mercado Pago',
      source: 'whatsapp_audio',
      createdAt: new Date(2026, 10, 30, 14, 15, 0).toISOString(),
      updatedAt: new Date(2026, 10, 30, 14, 15, 0).toISOString(),
    },
    {
      id: 'o3',
      tenantId: 't1',
      createdByProfileId: 'p2',
      createdByName: 'Lucía Fernández',
      productName: 'Alfajor Jorgito',
      category: 'Golosinas',
      quantity: 1,
      unitPrice: 950,
      totalPrice: 950,
      paymentMethod: 'Efectivo',
      source: 'web_texto',
      createdAt: new Date(2026, 10, 30, 19, 45, 0).toISOString(),
      updatedAt: new Date(2026, 10, 30, 19, 45, 0).toISOString(),
    },
  ];

  const profiles = [
    {
      id: 'p1',
      tenantId: 't1',
      fullName: 'Carlos Méndez (Dueño)',
      email: 'carlos@test.com',
      role: 'owner' as const,
      active: true,
      shiftStart: '07:00',
      shiftEnd: '13:00',
      createdAt: baseDay.toISOString(),
    },
    {
      id: 'p2',
      tenantId: 't1',
      fullName: 'Lucía Fernández (Turno Tarde)',
      email: 'lucia@test.com',
      role: 'operador' as const,
      active: true,
      shiftStart: '13:00',
      shiftEnd: '20:00',
      createdAt: baseDay.toISOString(),
    },
  ];

  const shifts = computeShiftComparison(items, baseDay.getTime());
  const morning = shifts.find((s) => s.key === 'manana')!;
  const afternoon = shifts.find((s) => s.key === 'tarde')!;

  assert.equal(morning.firstSaleTime, '07:10');
  assert.equal(morning.openingStatus, 'A horario');
  assert.equal(afternoon.firstSaleTime, '14:15');
  assert.equal(afternoon.lastSaleTime, '19:45');
  assert.equal(afternoon.openingStatus, 'Abrió +75m tarde');
  assert.equal(afternoon.openingStatusTone, 'late');

  const cashiers = computeCashierComparison(items, profiles, baseDay.getTime());
  const lucia = cashiers.find((c) => c.cashierName === 'Lucía Fernández')!;
  assert.equal(lucia.firstSaleTime, '14:15');
  assert.equal(lucia.lastSaleTime, '19:45');
  assert.equal(lucia.expectedStart, '13:00');
  assert.equal(lucia.punctualityLabel, 'Abrió +75m tarde');
  assert.equal(lucia.punctualityTone, 'late');

  assert.equal(getVerticalByPath('/maxikioscos').key, 'maxikioscos');
  assert.equal(getVerticalByPath('/despensas').key, 'despensas');
  assert.equal(getVerticalByPath('/polirrubros').key, 'polirrubros');
  assert.equal(getVerticalByPath('/').key, 'kiosco');
});

test('resolveWhatsappSender attributes sales to specific cashier or owner phone and rejects strangers', async () => {
  const { phonesMatch, resolveWhatsappSender } = await import('./whatsappRouting');

  assert.equal(phonesMatch('+54 9 11 5555-0193', '5491155550193'), true);
  assert.equal(phonesMatch('011 5555-0193', '5491155550193'), true);
  assert.equal(phonesMatch('+54 9 11 9999-8888', '5491155550193'), false);

  const tenants = [
    {
      id: 't1',
      name: 'Kiosco El Sol',
      whatsappPhone: '+54 9 11 5555-0192',
      webhookToken: 'tok_1',
      isDemo: false,
      createdAt: '2026-11-30T10:00:00.000Z',
    },
  ];
  const profiles = [
    {
      id: 'owner-1',
      tenantId: 't1',
      fullName: 'Carlos (Dueño)',
      email: 'carlos@elsol.com',
      role: 'owner' as const,
      active: true,
      whatsappPhone: '+54 9 11 5555-0192',
      createdAt: '2026-11-30T10:00:00.000Z',
    },
    {
      id: 'cashier-1',
      tenantId: 't1',
      fullName: 'Lucía (Cajera)',
      email: 'lucia@elsol.com',
      role: 'operador' as const,
      active: true,
      whatsappPhone: '+54 9 11 5555-0193',
      createdAt: '2026-11-30T10:00:00.000Z',
    },
  ];

  const fromCashier = resolveWhatsappSender({
    fromPhone: '5491155550193',
    tenants,
    profiles,
  });
  assert.equal(fromCashier?.tenant.id, 't1');
  assert.equal(fromCashier?.profile.id, 'cashier-1');
  assert.equal(fromCashier?.matchedBy, 'profile_phone');

  const fromOwner = resolveWhatsappSender({
    fromPhone: '5491155550192',
    tenants,
    profiles,
  });
  assert.equal(fromOwner?.tenant.id, 't1');
  assert.equal(fromOwner?.profile.id, 'owner-1');

  const fromStranger = resolveWhatsappSender({
    fromPhone: '5491199990000',
    tenants,
    profiles,
  });
  assert.equal(fromStranger, null);
});

test('formatSaleNotification, filtering, unread count, and validateOwnerUserMutation work deterministically', async () => {
  const {
    formatSaleNotification,
    formatFiadoSettledNotification,
    filterNotifications,
    countUnreadNotifications,
    validateOwnerUserMutation,
  } = await import('./notifications');

  const saleDraft = formatSaleNotification({
    id: 'n1',
    tenantId: 't1',
    createdByProfileId: 'p2',
    createdByName: 'Lucía Fernández (Turno Tarde)',
    productName: 'Coca Cola 500ml',
    category: 'Bebidas',
    quantity: 3,
    unitPrice: 1800,
    totalPrice: 5400,
    paymentMethod: 'Efectivo',
    source: 'web_texto',
    entryType: 'sale',
    createdAt: '2026-11-30T14:00:00.000Z',
    updatedAt: '2026-11-30T14:00:00.000Z',
  });
  assert.equal(saleDraft.category, 'sale');
  assert.ok(saleDraft.body.includes('Lucía Fernández'));
  assert.ok(saleDraft.body.includes('3x Coca Cola 500ml'));

  const expenseDraft = formatSaleNotification({
    id: 'n2',
    tenantId: 't1',
    createdByProfileId: 'p1',
    createdByName: 'Carlos',
    productName: 'Hielo en bolsa x 3',
    category: 'Varios',
    quantity: 1,
    unitPrice: 15000,
    totalPrice: 15000,
    paymentMethod: 'Efectivo',
    source: 'web_texto',
    entryType: 'expense',
    createdAt: '2026-11-30T14:05:00.000Z',
    updatedAt: '2026-11-30T14:05:00.000Z',
  });
  assert.equal(expenseDraft.category, 'supplier');
  assert.ok(expenseDraft.body.includes('proveedor / gasto'));

  const fiadoSettled = formatFiadoSettledNotification(
    {
      id: 'n3',
      tenantId: 't1',
      createdByProfileId: 'p2',
      createdByName: 'Lucía',
      productName: 'Yerba Playadito',
      category: 'Almacén',
      quantity: 1,
      unitPrice: 3100,
      totalPrice: 3100,
      paymentMethod: 'Efectivo',
      customerName: 'Marta',
      source: 'web_texto',
      createdAt: '2026-11-30T14:10:00.000Z',
      updatedAt: '2026-11-30T14:10:00.000Z',
    },
    'Efectivo'
  );
  assert.equal(fiadoSettled.category, 'fiado');
  assert.ok(fiadoSettled.body.includes('Marta'));

  const sampleList = [
    {
      id: '1',
      tenantId: 't1',
      title: 'A',
      body: 'B',
      category: 'sale' as const,
      read: false,
      targetTab: 'sales' as const,
      createdAt: '2026-11-30T14:00:00.000Z',
    },
    {
      id: '2',
      tenantId: 't1',
      title: 'C',
      body: 'D',
      category: 'supplier' as const,
      read: true,
      targetTab: 'sales' as const,
      createdAt: '2026-11-30T13:00:00.000Z',
    },
  ];
  assert.equal(countUnreadNotifications(sampleList), 1);
  assert.equal(filterNotifications(sampleList, 'unread').length, 1);
  assert.equal(filterNotifications(sampleList, 'read').length, 1);
  assert.equal(filterNotifications(sampleList, 'all').length, 2);

  const owner = {
    id: 'owner-1',
    tenantId: 't1',
    fullName: 'Carlos',
    email: 'carlos@k.com',
    role: 'owner' as const,
    active: true,
    createdAt: '2026-11-30T10:00:00.000Z',
  };
  const cashier = {
    id: 'op-1',
    tenantId: 't1',
    fullName: 'Lucía',
    email: 'lucia@k.com',
    role: 'operador' as const,
    active: true,
    createdAt: '2026-11-30T10:00:00.000Z',
  };
  const profiles = [owner, cashier];

  assert.equal(
    validateOwnerUserMutation({
      actorId: 'op-1',
      actorRole: 'operador',
      targetProfile: cashier,
      allProfiles: profiles,
      patch: { active: false },
    }).ok,
    false
  );
  assert.equal(
    validateOwnerUserMutation({
      actorId: 'owner-1',
      actorRole: 'owner',
      targetProfile: owner,
      allProfiles: profiles,
      patch: { active: false },
    }).ok,
    false
  );
  assert.equal(
    validateOwnerUserMutation({
      actorId: 'owner-1',
      actorRole: 'owner',
      targetProfile: cashier,
      allProfiles: profiles,
      patch: { active: false, role: 'operador' },
    }).ok,
    true
  );
});

test('subscription pause guards and summary visibility configuration behave deterministically', async () => {
  const { isTenantSubscriptionPaused, canMutateTenantData } = await import('./permissions');
  const {
    DEFAULT_SUMMARY_VISIBILITY,
    sanitizeSummaryVisibility,
    countVisibleSummaryWidgets,
  } = await import('./summaryConfig');

  assert.equal(isTenantSubscriptionPaused({ subscriptionStatus: 'active' }), false);
  assert.equal(canMutateTenantData({ subscriptionStatus: 'active' }), true);
  assert.equal(isTenantSubscriptionPaused({ subscriptionStatus: 'paused' }), true);
  assert.equal(canMutateTenantData({ subscriptionStatus: 'paused' }), false);

  const partial = sanitizeSummaryVisibility({ hourlyChart: false, fiado: false });
  assert.equal(partial.hourlyChart, false);
  assert.equal(partial.fiado, false);
  assert.equal(partial.kpis, true);
  assert.equal(
    countVisibleSummaryWidgets(partial),
    countVisibleSummaryWidgets(DEFAULT_SUMMARY_VISIBILITY) - 2
  );

  // Guard: never allow disabling 100% of widgets silently
  const allFalse = Object.fromEntries(
    Object.keys(DEFAULT_SUMMARY_VISIBILITY).map((k) => [k, false])
  );
  const recovered = sanitizeSummaryVisibility(allFalse);
  assert.equal(
    countVisibleSummaryWidgets(recovered),
    countVisibleSummaryWidgets(DEFAULT_SUMMARY_VISIBILITY)
  );
});

test('time range filtering and multi-day hourly aggregation behave deterministically', async () => {
  const {
    filterSalesByTimeRange,
    computePeriodMetrics,
    computeHourlyPulse,
    toLocalDateInputValue,
  } = await import('./analytics');

  const nowMs = new Date(2026, 11, 1, 15, 0, 0).getTime();
  const makeSale = (id: string, daysAgo: number, hour: number, total: number, entryType: 'sale' | 'expense' = 'sale') => {
    const d = new Date(nowMs);
    d.setDate(d.getDate() - daysAgo);
    d.setHours(hour, 15, 0, 0);
    return {
      id,
      tenantId: 't1',
      createdByProfileId: 'p1',
      createdByName: 'Carlos',
      productName: id,
      category: 'Bebidas' as const,
      quantity: 1,
      unitPrice: total,
      totalPrice: total,
      paymentMethod: 'Efectivo' as const,
      source: 'web_texto' as const,
      entryType,
      createdAt: d.toISOString(),
      updatedAt: d.toISOString(),
    };
  };

  const dataset = [
    makeSale('hoy-1', 0, 10, 3000),
    makeSale('semana-1', 3, 14, 5000),
    makeSale('mes-1', 15, 14, 7000),
    makeSale('gasto-1', 3, 12, 1200, 'expense'),
    makeSale('viejo-1', 45, 11, 9000),
  ];

  const todayOnly = filterSalesByTimeRange(dataset, { preset: 'today', nowMs });
  assert.equal(todayOnly.length, 1);
  assert.equal(todayOnly[0].id, 'hoy-1');

  const weekItems = filterSalesByTimeRange(dataset, { preset: 'week', nowMs });
  assert.equal(weekItems.length, 3);

  const monthItems = filterSalesByTimeRange(dataset, { preset: 'month', nowMs });
  assert.equal(monthItems.length, 4);

  const customItems = filterSalesByTimeRange(dataset, {
    preset: 'custom',
    customFrom: toLocalDateInputValue(new Date(2026, 10, 14).getTime()),
    customTo: toLocalDateInputValue(new Date(2026, 10, 29).getTime()),
    nowMs,
  });
  assert.equal(customItems.length, 3);

  const periodStats = computePeriodMetrics(weekItems, dataset);
  assert.equal(periodStats.periodRevenue, 8000);
  assert.equal(periodStats.periodExpenses, 1200);
  assert.equal(periodStats.expectedCashPeriod, 6800);

  const hourlyAgg = computeHourlyPulse(monthItems, nowMs, { aggregateAllDays: true });
  const slot14 = hourlyAgg.find((b) => b.hour === 14);
  assert.ok(slot14);
  assert.equal(slot14.revenue, 12000);
  assert.equal(slot14.count, 2);
  assert.equal(slot14.avgTicket, 6000);
  assert.equal(slot14.sharePercent, 80);
});

test('cashierPerformance defaults to false and envases separate cleanly from sales, fiados, and suppliers', async () => {
  const { DEFAULT_SUMMARY_VISIBILITY, sanitizeSummaryVisibility } = await import('./summaryConfig');
  const { computeSalesLedgerPartitions } = await import('./analytics');

  assert.equal(DEFAULT_SUMMARY_VISIBILITY.cashierPerformance, false);
  const enabledPerf = sanitizeSummaryVisibility({ cashierPerformance: true });
  assert.equal(enabledPerf.cashierPerformance, true);

  const clientEnv = parseSaleTranscript('Marta me debe 2 envases 1.25L');
  assert.equal(clientEnv.length, 1);
  assert.equal(clientEnv[0].entryType, 'envase_cliente');
  assert.equal(clientEnv[0].quantity, 2);
  assert.equal(clientEnv[0].unitPrice, 0);
  assert.equal(clientEnv[0].customerName, 'Marta');

  const now = new Date(2026, 11, 2, 11, 0, 0).toISOString();
  const mixedLedger: SaleItem[] = [
    {
      id: 'v1',
      tenantId: 't1',
      createdByProfileId: 'p1',
      createdByName: 'Carlos',
      productName: 'Coca Cola 500ml',
      category: 'Bebidas',
      quantity: 2,
      unitPrice: 1800,
      totalPrice: 3600,
      paymentMethod: 'Efectivo',
      source: 'web_texto',
      entryType: 'sale',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'f1',
      tenantId: 't1',
      createdByProfileId: 'p1',
      createdByName: 'Carlos',
      productName: 'Yerba Playadito',
      category: 'Almacén',
      quantity: 1,
      unitPrice: 3200,
      totalPrice: 3200,
      paymentMethod: 'Fiado',
      customerName: 'Juan',
      source: 'web_texto',
      entryType: 'sale',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'g1',
      tenantId: 't1',
      createdByProfileId: 'p1',
      createdByName: 'Carlos',
      productName: 'Hielo en bolsa',
      category: 'Varios',
      quantity: 1,
      unitPrice: 10000,
      totalPrice: 10000,
      paymentMethod: 'Efectivo',
      source: 'web_texto',
      entryType: 'expense',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ec1',
      tenantId: 't1',
      createdByProfileId: 'p1',
      createdByName: 'Carlos',
      productName: 'Envase retornable 1.25L',
      category: 'Bebidas',
      quantity: 2,
      unitPrice: 0,
      totalPrice: 0,
      paymentMethod: 'Efectivo',
      customerName: 'Marta',
      source: 'web_texto',
      entryType: 'envase_cliente',
      envaseReturned: false,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const partitions = computeSalesLedgerPartitions(mixedLedger);
  assert.equal(partitions.ventas.length, 1);
  assert.equal(partitions.fiados.length, 1);
  assert.equal(partitions.fiadosPendientes.length, 1);
  assert.equal(partitions.proveedoresYGastos.length, 1);
  assert.equal(partitions.envasesMeDeben.length, 1);

  assert.equal(partitions.summary.ventasTotal, 3600);
  assert.equal(partitions.summary.fiadosPendientesTotal, 3200);
  assert.equal(partitions.summary.proveedoresTotal, 10000);
  assert.equal(partitions.summary.envasesMeDebenUnits, 2);

  // Envases must NOT inflate sales metrics or cash
  const metrics = computeDashboardMetrics(mixedLedger, Date.parse(now));
  assert.equal(metrics.todayRevenue, 6800);
  assert.equal(metrics.todayCount, 2);
  assert.equal(metrics.todayExpenses, 10000);
});

test('voice postprocess parses the 5 real Rioplatense kiosco phrases without inventing prices', async () => {
  const {
    DEFAULT_KIOSCO_VOICE_CONFIG,
    parseVoiceTextToStructuredOperations,
  } = await import('./voicePostprocess');

  // 1. Fiado sin precio dictado -> marca faltante 'monto', nunca inventa precio
  const op1 = parseVoiceTextToStructuredOperations(
    'fiado a Marta, dos Coca de 2,25 y un pack de galletitas',
    DEFAULT_KIOSCO_VOICE_CONFIG
  ).operations;
  assert.equal(op1.length >= 1, true);
  assert.equal(op1[0].tipo, 'fiado');
  assert.equal(op1[0].clienteDictado, 'Marta');
  assert.equal(op1[0].clienteClave, 'marta');
  assert.ok(op1[0].faltantes.includes('monto'));

  // 2. Devolución de envases
  const op2 = parseVoiceTextToStructuredOperations(
    'me devolvió cuatro cajones',
    DEFAULT_KIOSCO_VOICE_CONFIG
  ).operations;
  assert.equal(op2.length, 1);
  assert.equal(op2[0].tipo, 'devolucion_envases');
  assert.equal(op2[0].quantity, 4);

  // 3. Pago a proveedor
  const op3 = parseVoiceTextToStructuredOperations(
    'le pagué quince mil al proveedor de lácteos',
    DEFAULT_KIOSCO_VOICE_CONFIG
  ).operations;
  assert.equal(op3.length, 1);
  assert.equal(op3[0].tipo, 'pago_proveedor');
  assert.equal(op3[0].totalAmount, 15000);

  // 4. Cobro parcial/total de fiado
  const op4 = parseVoiceTextToStructuredOperations(
    'cobrale a Marta mil quinientos del fiado',
    DEFAULT_KIOSCO_VOICE_CONFIG
  ).operations;
  assert.equal(op4.length, 1);
  assert.equal(op4[0].tipo, 'cobro_fiado');
  assert.equal(op4[0].clienteDictado, 'Marta');
  assert.equal(op4[0].totalAmount, 1500);

  // 5. Venta simple sin precio -> flag faltante 'monto', nunca inventa $1500
  const op5 = parseVoiceTextToStructuredOperations(
    'venta de un desodorante en efectivo',
    DEFAULT_KIOSCO_VOICE_CONFIG
  ).operations;
  assert.equal(op5.length, 1);
  assert.equal(op5[0].tipo, 'venta');
  assert.equal(op5[0].paymentMethod, 'Efectivo');
  assert.equal(op5[0].totalAmount, 0);
  assert.ok(op5[0].faltantes.includes('monto'));
});

test('Argentine number normalization, domain glossary, hallucination filter & chunk merge work accurately', async () => {
  const {
    applyDomainGlossary,
    buildWhisperPrompt,
    filterWhisperHallucinations,
    mergeChunkTranscripts,
    normalizeArgentineNumbersAndUnits,
  } = await import('./voicePostprocess');

  const norm1 = normalizeArgentineNumbersAndUnits('dos mil quinientos pesos y cinco lucas');
  assert.match(norm1.normalizedText, /2500/);
  assert.match(norm1.normalizedText, /5000/);

  const norm2 = normalizeArgentineNumbersAndUnits('una coca de 2,5 litros a 2.500');
  assert.match(norm2.normalizedText, /2\.5 litros/);
  assert.match(norm2.normalizedText, /2500/);

  const ambig = normalizeArgentineNumbersAndUnits('dame unos veinte o milqui de queso');
  assert.ok(ambig.ambiguousTokens.length >= 1);

  const glossed = applyDomainGlossary('dos coquitas y un paco de cerveza', [
    { id: '1', heard: 'coquita', normalized: 'Coca Cola' },
    { id: '2', heard: 'paco', normalized: 'pack' },
  ]);
  // 'coquita' is NOT a whole-word match for 'coquitas', 'paco' IS whole-word match -> no substring corruption
  assert.equal(glossed, 'dos coquitas y un pack de cerveza');

  assert.equal(filterWhisperHallucinations('Gracias por ver el video.'), '');
  assert.equal(
    filterWhisperHallucinations('dos cocas a 1800. Suscríbanse al canal'),
    'dos cocas a 1800.'
  );

  const merged = mergeChunkTranscripts([
    { text: 'dos cocas a 1800 efectivo', durationSec: 12 },
    { text: 'efectivo fiado a Marta', durationSec: 8 },
  ]);
  assert.equal(merged, 'dos cocas a 1800 efectivo fiado a Marta');

  const prompt = buildWhisperPrompt(['Coca Cola 2,25', 'Alfajor Jorgito'], 'texto previo');
  assert.ok(prompt.length <= 900);
  assert.match(prompt, /Fiados/);
});

test('Float32 DSP normalizes to -1 dBFS, trims dynamic silence, and splits at lowest energy under 3.8MB', async () => {
  const {
    encodeWav16kMono,
    normalizeGainMinus1Dbfs,
    splitAudioAtLowestEnergy,
    trimSilenceDynamicRms,
  } = await import('./voiceAudio');

  const sr = 16000;
  // 5 seconds: 1s quiet noise, 3s speech-like tone, 1s quiet noise
  const samples = new Float32Array(sr * 5);
  for (let i = 0; i < samples.length; i++) {
    if (i >= sr && i < sr * 4) {
      samples[i] = 0.2 * Math.sin((2 * Math.PI * 440 * i) / sr);
    } else {
      samples[i] = 0.002 * Math.sin((2 * Math.PI * 60 * i) / sr);
    }
  }

  const { normalized } = normalizeGainMinus1Dbfs(samples);
  let peak = 0;
  for (let i = 0; i < normalized.length; i++) {
    peak = Math.max(peak, Math.abs(normalized[i]));
  }
  assert.ok(Math.abs(peak - Math.pow(10, -1 / 20)) < 0.01);

  const { trimmed, isSilent } = trimSilenceDynamicRms(normalized, sr);
  assert.equal(isSilent, false);
  assert.ok(trimmed.length < normalized.length);
  assert.ok(trimmed.length >= sr * 3); // kept 3s active + 0.2s padding

  // Split 10s into <= 4s chunks without dropping any samples
  const longArr = new Float32Array(sr * 10).fill(0.1);
  const chunks = splitAudioAtLowestEnergy(longArr, sr, 4, 3_800_000);
  assert.ok(chunks.length >= 3);
  const totalSamples = chunks.reduce((acc, c) => acc + c.samples.length, 0);
  assert.equal(totalSamples, longArr.length);

  const wav = encodeWav16kMono(chunks[0].samples, sr);
  assert.equal(wav.byteLength, 44 + chunks[0].samples.length * 2);
});

test('Idempotency key, 60s duplicate detector, and clienteClave normalization + similarity hint work safely', async () => {
  const {
    buildOperationIdempotencyKey,
    buildOpSignature,
    isRecentClientDuplicate,
  } = await import('./offlineAudioQueue');
  const {
    findSimilarFiadoCustomer,
    normalizeClientKey,
  } = await import('./voicePostprocess');

  const keyA = buildOperationIdempotencyKey('k1', 'abc123', 'venta|coca|1|180000||Efectivo');
  const keyB = buildOperationIdempotencyKey('k1', 'abc123', 'venta|coca|1|180000||Efectivo');
  assert.equal(keyA, keyB);

  const sig = buildOpSignature({
    tipo: 'venta',
    productName: 'Coca',
    quantity: 1,
    totalAmount: 1800,
    paymentMethod: 'Efectivo',
  });
  const map = new Map<string, number>();
  const t0 = 1_700_000_000_000;
  assert.equal(isRecentClientDuplicate(map, sig, t0), false);
  map.set(sig, t0);
  assert.equal(isRecentClientDuplicate(map, sig, t0 + 30_000), true);
  assert.equal(isRecentClientDuplicate(map, sig, t0 + 61_000), false);

  assert.equal(normalizeClientKey('  José Pérez '), 'jose perez');
  const hint = findSimilarFiadoCustomer('Martaa', [
    { customerKey: 'marta', customerName: 'Marta' },
  ]);
  assert.equal(hint, 'Marta');
});

test('voiceAudio enforces 0.35s edge margin and 0.6s minimum active duration threshold', async () => {
  const { MIN_ACTIVE_AUDIO_SECONDS, trimSilenceDynamicRms } = await import('./voiceAudio');
  assert.equal(MIN_ACTIVE_AUDIO_SECONDS, 0.6);

  const sr = 16000;
  // 2 seconds: 0.8s silence, 0.2s speech tone, 1.0s silence
  const samples = new Float32Array(sr * 2);
  for (let i = 0; i < samples.length; i++) {
    if (i >= sr * 0.8 && i < sr * 1.0) {
      samples[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / sr);
    } else {
      samples[i] = 0.001 * Math.sin((2 * Math.PI * 60 * i) / sr);
    }
  }

  const { trimmed, isSilent } = trimSilenceDynamicRms(samples, sr);
  assert.equal(isSilent, false);
  // 0.2s active + 0.35s leading + 0.35s trailing = 0.9s (with 20ms window alignment >= 0.88s)
  const trimmedSec = trimmed.length / sr;
  assert.ok(trimmedSec >= 0.86 && trimmedSec <= 0.96, `Unexpected trimmed length: ${trimmedSec}s`);
});

test('Groq cost estimator bills 10s minimum per request and prompt-echo filter protects < 1.3s clips', async () => {
  const {
    GROQ_WHISPER_MIN_BILLED_SECONDS,
    estimateWhisperCostUsd,
    isShortClipPromptEcho,
  } = await import('../../worker/groq');

  assert.equal(GROQ_WHISPER_MIN_BILLED_SECONDS, 10);
  assert.equal(estimateWhisperCostUsd(0), 0);
  assert.equal(estimateWhisperCostUsd(1), 0.000111);
  assert.equal(estimateWhisperCostUsd(2), 0.000111);
  assert.equal(estimateWhisperCostUsd(10), 0.000111);
  assert.equal(estimateWhisperCostUsd(20), 0.000222);

  // Prompt echo on ultra-short (<1.3s) clips must be filtered
  assert.equal(isShortClipPromptEcho('Venta en un kiosco argentino.', 0.8), true);
  assert.equal(isShortClipPromptEcho('El vuelto', 1.1), true);
  // Real short kiosco dictation on <1.3s clips must NOT be filtered
  assert.equal(isShortClipPromptEcho('coca 1800', 0.9), false);
  // Same text on >=1.3s clips must NOT be filtered by ultra-short echo guard
  assert.equal(isShortClipPromptEcho('Venta en un kiosco argentino.', 1.4), false);
});

test('shared currency/initials helpers and structuredOpToParsedDraft behave consistently', async () => {
  const { formatARS, getInitials } = await import('./analytics');
  const { structuredOpToParsedDraft } = await import('./voicePostprocess');

  assert.match(formatARS(2500, 'ARS'), /2\.500/);
  assert.match(formatARS(12.5, 'USD'), /12,5/);
  assert.match(formatARS(1500, 'UYU'), /1\.500/);

  assert.equal(getInitials('Lucía Fernández (Turno Tarde)'), 'LF');
  assert.equal(getInitials('Carlos'), 'CA');
  assert.equal(getInitials('', 'US'), 'US');

  const draft = structuredOpToParsedDraft({
    tempId: 'tmp-1',
    tipo: 'fiado',
    productName: 'Coca Cola 2,25',
    category: 'Bebidas',
    quantity: 2,
    unitPrice: 2800,
    totalAmount: 5600,
    paymentMethod: 'Efectivo',
    clienteDictado: '  Marta   Gómez ',
    confianza: 0.95,
    faltantes: [],
    textoCrudo: 'fiado a Marta Gómez 2 cocas',
  });
  assert.equal(draft.paymentMethod, 'Fiado');
  assert.equal(draft.customerName, 'Marta Gómez');
  assert.equal(draft.customerKey, 'marta gomez');
});

test('Modo Mostrador quick box item builder always prepares drafts for human confirmation', async () => {
  const {
    COUNTER_PAYMENT_OPTIONS,
    buildQuickItemDraftOperation,
  } = await import('./counterMode');

  assert.equal(COUNTER_PAYMENT_OPTIONS.length, 4);
  assert.ok(COUNTER_PAYMENT_OPTIONS.every((o) => o.id !== ('Fiado' as string)));

  const quickOp = buildQuickItemDraftOperation(
    {
      productName: 'Coca Cola 500ml',
      category: 'Bebidas',
      unitPrice: 1800,
      paymentMethod: 'Efectivo',
      frequency: 4,
      lastSoldAt: '2026-12-03T12:00:00.000Z',
    },
    'Transferencia',
    'test3'
  );
  assert.equal(quickOp.paymentMethod, 'Transferencia');
  assert.equal(quickOp.totalAmount, 1800);
  assert.equal(quickOp.faltantes.length, 0);

  const zeroPriceOp = buildQuickItemDraftOperation(
    {
      productName: 'Carga SUBE / Virtual',
      category: 'Varios',
      unitPrice: 0,
      paymentMethod: 'Efectivo',
      frequency: 2,
      lastSoldAt: '2026-12-03T12:00:00.000Z',
    },
    'Mercado Pago',
    'test4'
  );
  assert.equal(zeroPriceOp.paymentMethod, 'Mercado Pago');
  assert.equal(zeroPriceOp.totalAmount, 0);
  assert.ok(zeroPriceOp.faltantes.includes('monto'));
});

test('computeChangeDue and computePendingCashTotal compute exact change, shortfalls, and cash-only pending sums', async () => {
  const { computeChangeDue, computePendingCashTotal } = await import('./counterMode');

  assert.deepEqual(computeChangeDue(0, 10000), { status: 'empty', changeAmount: 0, missingAmount: 0 });
  assert.deepEqual(computeChangeDue(5500, 0), { status: 'empty', changeAmount: 0, missingAmount: 0 });
  assert.deepEqual(computeChangeDue(5500, 5500), { status: 'exact', changeAmount: 0, missingAmount: 0 });
  assert.deepEqual(computeChangeDue(5500, 10000), { status: 'change', changeAmount: 4500, missingAmount: 0 });
  assert.deepEqual(computeChangeDue(5500, 5000), { status: 'short', changeAmount: 0, missingAmount: 500 });

  const totalCash = computePendingCashTotal([
    {
      tempId: '1',
      tipo: 'venta',
      textoCrudo: 'coca',
      productName: 'Coca Cola',
      category: 'Bebidas',
      quantity: 2,
      unitPrice: 1800,
      totalAmount: 3600,
      paymentMethod: 'Efectivo',
      confianza: 1,
      faltantes: [],
    },
    {
      tempId: '2',
      tipo: 'venta',
      textoCrudo: 'alfajor',
      productName: 'Alfajor',
      category: 'Golosinas',
      quantity: 1,
      unitPrice: 950,
      totalAmount: 950,
      paymentMethod: 'Mercado Pago',
      confianza: 1,
      faltantes: [],
    },
    {
      tempId: '3',
      tipo: 'cobro_fiado',
      textoCrudo: 'cobro marta',
      productName: 'Cobro fiado',
      category: 'Varios',
      quantity: 1,
      unitPrice: 1500,
      totalAmount: 1500,
      paymentMethod: 'Efectivo',
      confianza: 1,
      faltantes: [],
    },
    {
      tempId: '4',
      tipo: 'pago_proveedor',
      textoCrudo: 'pago proveedor',
      productName: 'Proveedor',
      category: 'Varios',
      quantity: 1,
      unitPrice: 5000,
      totalAmount: 5000,
      paymentMethod: 'Efectivo',
      confianza: 1,
      faltantes: [],
    },
  ]);
  assert.equal(totalCash, 5100);
});

test('sanitizeExcelCell neutralizes formula injection payloads including leading whitespace prefixes', async () => {
  const { sanitizeExcelCell } = await import('../utils/excelExport');

  assert.equal(sanitizeExcelCell('=CMD|"/C calc"!A0'), "'=CMD|\"/C calc\"!A0");
  assert.equal(sanitizeExcelCell('+SUM(A1:A2)'), "'+SUM(A1:A2)");
  assert.equal(sanitizeExcelCell('-1+1'), "'-1+1");
  assert.equal(sanitizeExcelCell('@SUM(1,1)'), "'@SUM(1,1)");
  assert.equal(sanitizeExcelCell('  =HYPERLINK("https://evil.test","x")'), "'  =HYPERLINK(\"https://evil.test\",\"x\")");
  assert.equal(sanitizeExcelCell('\t=1+1'), "'\t=1+1");
  assert.equal(sanitizeExcelCell('Coca Cola 500ml'), 'Coca Cola 500ml');
  assert.equal(sanitizeExcelCell(null), '');
});

test('payment method is taken from the config only when the transcript does not mention it', async () => {
  const {
    DEFAULT_KIOSCO_VOICE_CONFIG,
    parseVoiceTextToStructuredOperations,
    structuredOpToParsedDraft,
  } = await import('./voicePostprocess');

  const assumed = parseSaleTranscript('2 cocas 500ml a 1800', {
    defaultPaymentMethod: 'Mercado Pago',
  });
  assert.equal(assumed.length, 1);
  assert.equal(assumed[0].paymentMethod, 'Mercado Pago');
  assert.equal(assumed[0].paymentMethodInferred, true);

  const explicit = parseSaleTranscript('2 cocas 500ml a 1800 por transferencia');
  assert.equal(explicit[0].paymentMethod, 'Transferencia');
  assert.equal(explicit[0].paymentMethodInferred, undefined);

  const ops = parseVoiceTextToStructuredOperations('2 cocas 500ml a 1800', {
    ...DEFAULT_KIOSCO_VOICE_CONFIG,
    defaultPaymentMethod: 'Tarjeta',
  }).operations;
  assert.equal(ops.length, 1);
  assert.equal(ops[0].paymentMethod, 'Tarjeta');
  assert.equal(ops[0].paymentMethodInferred, true);

  const explicitOps = parseVoiceTextToStructuredOperations(
    '2 cocas 500ml a 1800 en efectivo',
    DEFAULT_KIOSCO_VOICE_CONFIG
  ).operations;
  assert.equal(explicitOps[0].paymentMethod, 'Efectivo');
  assert.equal(explicitOps[0].paymentMethodInferred, undefined);

  const draft = structuredOpToParsedDraft(ops[0]);
  assert.equal(draft.paymentMethod, 'Tarjeta');
  assert.equal(draft.paymentMethodInferred, true);
});

test('authSecurity builds and parses HttpOnly session cookies for HTTP and HTTPS', async () => {
  const {
    SESSION_COOKIE_NAME,
    buildClearSessionCookieHeader,
    buildSessionCookieHeader,
    parseCookieValue,
  } = await import('../../worker/authSecurity');

  const httpsCookie = buildSessionCookieHeader('abc.def+123', true);
  assert.match(httpsCookie, /^tukiosco_session=abc\.def%2B123;/);
  assert.match(httpsCookie, /HttpOnly/);
  assert.match(httpsCookie, /Secure; SameSite=None; Partitioned/);

  const httpCookie = buildSessionCookieHeader('tok.123', false);
  assert.match(httpCookie, /HttpOnly/);
  assert.match(httpCookie, /SameSite=Lax/);
  assert.ok(!httpCookie.includes('Secure'));

  const cleared = buildClearSessionCookieHeader(true);
  assert.match(cleared, /Max-Age=0/);

  const parsed = parseCookieValue(
    `foo=bar; ${SESSION_COOKIE_NAME}=abc.def%2B123; baz=1`,
    SESSION_COOKIE_NAME
  );
  assert.equal(parsed, 'abc.def+123');
  assert.equal(parseCookieValue('foo=bar', SESSION_COOKIE_NAME), '');
});

test('authSecurity rate-limit transitions lock on 5th failed attempt and recover after lockout expiry', async () => {
  const {
    LOGIN_LOCKOUT_MS,
    buildAuthLoginRateRules,
    buildUsageLoginRateRules,
    checkRateLimitRow,
    computeNextFailureState,
    formatLockoutMessage,
  } = await import('../../worker/authSecurity');

  const t0 = Date.UTC(2026, 11, 5, 12, 0, 0);
  let row: {
    rate_key: string;
    failures: number;
    first_failure_at: string;
    locked_until: string | null;
  } | null = null;

  for (let attempt = 1; attempt <= 4; attempt++) {
    const next = computeNextFailureState(row, 5, t0 + attempt * 1000);
    assert.equal(next.failures, attempt);
    assert.equal(next.isLocked, false);
    row = {
      rate_key: 'auth:acct:test@example.com',
      failures: next.failures,
      first_failure_at: next.firstFailureAt,
      locked_until: next.lockedUntil,
    };
  }

  const fifth = computeNextFailureState(row, 5, t0 + 5000);
  assert.equal(fifth.failures, 5);
  assert.equal(fifth.isLocked, true);
  assert.ok(fifth.lockedUntil);
  row = {
    rate_key: 'auth:acct:test@example.com',
    failures: fifth.failures,
    first_failure_at: fifth.firstFailureAt,
    locked_until: fifth.lockedUntil,
  };

  const blockedDuringLock = checkRateLimitRow(row, t0 + 60_000);
  assert.equal(blockedDuringLock.blocked, true);
  assert.ok(blockedDuringLock.retryAfterSeconds > 600);
  assert.match(formatLockoutMessage(blockedDuringLock.retryAfterSeconds), /Demasiados intentos fallidos/);

  const afterExpiry = checkRateLimitRow(row, t0 + 5000 + LOGIN_LOCKOUT_MS + 1000);
  assert.equal(afterExpiry.blocked, false);

  const freshAttempt = computeNextFailureState(
    row,
    5,
    t0 + 5000 + LOGIN_LOCKOUT_MS + 1000
  );
  assert.equal(freshAttempt.failures, 1);
  assert.equal(freshAttempt.isLocked, false);

  const authRules = buildAuthLoginRateRules('  Dueño@Test.COM ', '198.51.100.4');
  assert.equal(authRules[0].key, 'auth:acct:dueño@test.com');
  assert.equal(authRules[0].maxFailures, 5);
  assert.equal(authRules[1].key, 'auth:ip:198.51.100.4');
  assert.equal(authRules[1].maxFailures, 15);

  const usageRules = buildUsageLoginRateRules('198.51.100.4');
  assert.equal(usageRules[0].key, 'usage:ip:198.51.100.4');
  assert.equal(usageRules[0].maxFailures, 5);
  assert.equal(usageRules[1].key, 'usage:global');
});

test('weighed goods by gram and fractional kilo parse accurately without multiplying grams by total price', async () => {
  const {
    DEFAULT_KIOSCO_VOICE_CONFIG,
    parseVoiceTextToStructuredOperations,
  } = await import('./voicePostprocess');

  const g1 = parseVoiceTextToStructuredOperations(
    '700 gramos de salame a 5600',
    DEFAULT_KIOSCO_VOICE_CONFIG
  ).operations;
  assert.equal(g1.length, 1);
  assert.equal(g1[0].quantity, 1);
  assert.equal(g1[0].unitPrice, 5600);
  assert.equal(g1[0].totalAmount, 5600);
  assert.match(g1[0].productName, /Salame \(700 g\)/i);

  const gMissing = parseVoiceTextToStructuredOperations(
    '700 gramos de salame',
    DEFAULT_KIOSCO_VOICE_CONFIG
  ).operations;
  assert.equal(gMissing.length, 1);
  assert.equal(gMissing[0].quantity, 1);
  assert.equal(gMissing[0].unitPrice, 0);
  assert.ok(gMissing[0].faltantes.includes('monto'));
  assert.match(gMissing[0].productName, /Salame \(700 g\)/i);

  const gPerKg = parseVoiceTextToStructuredOperations(
    '700 gramos de salame a 8000 el kilo',
    DEFAULT_KIOSCO_VOICE_CONFIG
  ).operations;
  assert.equal(gPerKg.length, 1);
  assert.equal(gPerKg[0].quantity, 0.7);
  assert.equal(gPerKg[0].unitPrice, 8000);
  assert.equal(gPerKg[0].totalAmount, 5600);

  const gInline = parseSaleTranscript('salame 700 gramos 5600');
  assert.equal(gInline.length, 1);
  assert.equal(gInline[0].quantity, 1);
  assert.equal(gInline[0].unitPrice, 5600);
  assert.match(gInline[0].productName, /Salame \(700 g\)/i);

  const kPerKg = parseVoiceTextToStructuredOperations(
    'un kilo y medio de pan a 2000 el kilo',
    DEFAULT_KIOSCO_VOICE_CONFIG
  ).operations;
  assert.equal(kPerKg.length, 1);
  assert.equal(kPerKg[0].quantity, 1.5);
  assert.equal(kPerKg[0].unitPrice, 2000);
  assert.equal(kPerKg[0].totalAmount, 3000);

  const kTotal = parseVoiceTextToStructuredOperations(
    'un kilo y medio de pan por 3000',
    DEFAULT_KIOSCO_VOICE_CONFIG
  ).operations;
  assert.equal(kTotal.length, 1);
  assert.equal(kTotal[0].quantity, 1.5);
  assert.equal(kTotal[0].unitPrice, 2000);
  assert.equal(kTotal[0].totalAmount, 3000);

  const kTranscript = parseSaleTranscript('un kilo y medio de pan');
  assert.equal(kTranscript.length, 1);
  assert.equal(kTranscript[0].quantity, 1.5);
  assert.equal(kTranscript[0].unitPrice, 0);
  assert.match(kTranscript[0].productName, /Pan/i);
});

test('price parser handles payment prepositions, mixed thousands, US commas, and "unos" without dropping prices', async () => {
  const {
    DEFAULT_KIOSCO_VOICE_CONFIG,
    parseVoiceTextToStructuredOperations,
  } = await import('./voicePostprocess');

  const cases: Array<{ text: string; qty: number; unit: number; total: number; pay?: string }> = [
    { text: 'coca 1800 en efectivo', qty: 1, unit: 1800, total: 1800, pay: 'Efectivo' },
    { text: 'coca 1800 por mercado pago', qty: 1, unit: 1800, total: 1800, pay: 'Mercado Pago' },
    { text: 'coca 1800 con tarjeta', qty: 1, unit: 1800, total: 1800, pay: 'Tarjeta' },
    { text: 'vendí 2 cocas a $1,800', qty: 2, unit: 1800, total: 3600 },
    { text: 'pan a 2 mil 500', qty: 1, unit: 2500, total: 2500 },
    { text: '15 mil de flete en efectivo', qty: 1, unit: 15000, total: 15000, pay: 'Efectivo' },
    { text: 'vendí unos caramelos a 500', qty: 1, unit: 500, total: 500 },
    { text: '1800 pesos de pan', qty: 1, unit: 1800, total: 1800 },
  ];

  for (const c of cases) {
    const ops = parseVoiceTextToStructuredOperations(c.text, DEFAULT_KIOSCO_VOICE_CONFIG).operations;
    assert.equal(ops.length, 1, `Expected 1 op for "${c.text}"`);
    assert.equal(ops[0].quantity, c.qty, `Qty mismatch for "${c.text}"`);
    assert.equal(ops[0].unitPrice, c.unit, `UnitPrice mismatch for "${c.text}"`);
    assert.equal(ops[0].totalAmount, c.total, `Total mismatch for "${c.text}"`);
    if (c.pay) assert.equal(ops[0].paymentMethod, c.pay);
  }
});

test('extractStructuredOperations repairs formatted prices, gram explosions, and missing prices from Groq', async () => {
  const { extractStructuredOperations } = await import('../../worker/groq');
  const { DEFAULT_KIOSCO_VOICE_CONFIG } = await import('./voicePostprocess');

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  operations: [
                    {
                      tipo: 'venta',
                      textoCrudo: '700 gramos de salame a 5600',
                      productName: 'Salame',
                      category: 'Almacén',
                      quantity: 700,
                      unitPrice: '$5.600',
                      paymentMethod: null,
                      confianza: 0.9,
                      faltantes: [],
                    },
                    {
                      tipo: 'venta',
                      textoCrudo: 'coca 1800 en efectivo',
                      productName: 'Coca Cola',
                      category: 'Bebidas',
                      quantity: 1,
                      unitPrice: 0,
                      paymentMethod: 'Efectivo',
                      confianza: 0.5,
                      faltantes: ['monto'],
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const result = await extractStructuredOperations(
      '700 gramos de salame a 5600 y coca 1800 en efectivo',
      DEFAULT_KIOSCO_VOICE_CONFIG,
      'gsk_test_mock_key_value_12345'
    );

    assert.equal(result.operations.length, 2);
    assert.equal(result.operations[0].quantity, 1);
    assert.equal(result.operations[0].unitPrice, 5600);
    assert.equal(result.operations[0].totalAmount, 5600);
    assert.match(result.operations[0].productName, /700 g/);

    assert.equal(result.operations[1].unitPrice, 1800);
    assert.equal(result.operations[1].totalAmount, 1800);
    assert.equal(result.operations[1].faltantes.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('PLAN_CATALOG defines exact ARS pricing ($30k, $40k, $70k) and tier capabilities', async () => {
  const {
    PLAN_CATALOG,
    getPlanDefinition,
    hasPlanCapability,
    normalizePlanTier,
  } = await import('./plans');

  assert.equal(PLAN_CATALOG.length, 3);
  assert.equal(getPlanDefinition('base').priceArs, 30000);
  assert.equal(getPlanDefinition('asistente').priceArs, 40000);
  assert.equal(getPlanDefinition('stock').priceArs, 70000);
  assert.equal(normalizePlanTier('unknown'), 'base');

  assert.equal(hasPlanCapability('base', 'core'), true);
  assert.equal(hasPlanCapability('base', 'bot_chat'), false);
  assert.equal(hasPlanCapability('base', 'stock_sync'), false);

  assert.equal(hasPlanCapability('asistente', 'core'), true);
  assert.equal(hasPlanCapability('asistente', 'bot_chat'), true);
  assert.equal(hasPlanCapability('asistente', 'stock_sync'), false);

  assert.equal(hasPlanCapability('stock', 'core'), true);
  assert.equal(hasPlanCapability('stock', 'bot_chat'), true);
  assert.equal(hasPlanCapability('stock', 'stock_sync'), true);
});

test('stockMatcher normalizes "litro y medio" and weighed goods ("Salame (700 g)") accurately', async () => {
  const { computeStockDeltaForSale, findBestStockMatch } = await import('./stockMatcher');

  const stock = [
    {
      id: 'st-coca-15',
      tenantId: 't1',
      name: 'Coca Cola 1.5L',
      category: 'Bebidas' as const,
      unit: 'unidad' as const,
      quantity: 18,
      minQuantity: 6,
      aliases: ['coca de litro y medio', 'coca 1.5l', 'coca 1,5 litros'],
      updatedAt: '2026-12-08T10:00:00.000Z',
      createdAt: '2026-12-08T10:00:00.000Z',
    },
    {
      id: 'st-salame',
      tenantId: 't1',
      name: 'Salame',
      category: 'Almacén' as const,
      unit: 'kg' as const,
      quantity: 4.5,
      minQuantity: 1,
      aliases: ['salame milan', 'salame por peso'],
      updatedAt: '2026-12-08T10:00:00.000Z',
      createdAt: '2026-12-08T10:00:00.000Z',
    },
  ];

  const cocaMatch = findBestStockMatch('una coca de litro y medio', stock);
  assert.equal(cocaMatch?.item.id, 'st-coca-15');
  assert.equal(
    computeStockDeltaForSale(
      { productName: 'una coca de litro y medio', quantity: 1, entryType: 'sale' },
      cocaMatch!.item
    ),
    -1
  );
  assert.equal(
    computeStockDeltaForSale(
      { productName: 'una coca de litro y medio', quantity: 6, entryType: 'compra' },
      cocaMatch!.item
    ),
    6
  );

  const salameMatch = findBestStockMatch('Salame (700 g)', stock);
  assert.equal(salameMatch?.item.id, 'st-salame');
  assert.equal(
    computeStockDeltaForSale(
      { productName: 'Salame (700 g)', quantity: 1, entryType: 'sale' },
      salameMatch!.item
    ),
    -0.7
  );
});

test('botAssistant answers business questions deterministically with live sales, cash, fiados, and stock', async () => {
  const {
    answerBusinessQuestionLocally,
    buildBusinessAssistantContext,
    formatWhatsappOperationReply,
    isBusinessQuestion,
  } = await import('./botAssistant');

  assert.equal(isBusinessQuestion('¿Cuánto vendí hoy?'), true);
  assert.equal(isBusinessQuestion('Cuanto queda de coca 1.5L'), true);
  assert.equal(isBusinessQuestion('Vendí 1 coca 500ml a 1800'), false);

  const now = new Date();
  const isoNow = now.toISOString();
  const ctx = buildBusinessAssistantContext({
    tenant: { name: 'Kiosco El Sol', planTier: 'stock' },
    now,
    sales: [
      {
        id: 's1',
        tenantId: 't1',
        createdByProfileId: 'p1',
        createdByName: 'Carlos',
        productName: 'Coca Cola 1.5L',
        category: 'Bebidas',
        quantity: 2,
        unitPrice: 3200,
        totalPrice: 6400,
        paymentMethod: 'Efectivo',
        source: 'web_audio',
        entryType: 'sale',
        createdAt: isoNow,
        updatedAt: isoNow,
      },
      {
        id: 's2',
        tenantId: 't1',
        createdByProfileId: 'p1',
        createdByName: 'Carlos',
        productName: 'Yerba',
        category: 'Almacén',
        quantity: 1,
        unitPrice: 3000,
        totalPrice: 3000,
        paymentMethod: 'Fiado',
        customerName: 'Marta',
        source: 'web_texto',
        entryType: 'sale',
        createdAt: isoNow,
        updatedAt: isoNow,
      },
    ],
    stockItems: [
      {
        id: 'st1',
        tenantId: 't1',
        name: 'Speed Unlimited Lata 250ml',
        category: 'Bebidas',
        unit: 'unidad',
        quantity: 3,
        minQuantity: 6,
        aliases: ['speed'],
        updatedAt: isoNow,
        createdAt: isoNow,
      },
    ],
  });

  const salesReply = answerBusinessQuestionLocally('¿Cuánto vendí hoy?', ctx);
  assert.match(salesReply, /9\.400/);
  const cashReply = answerBusinessQuestionLocally('¿Cuánta plata tengo en efectivo en el cajón?', ctx);
  assert.match(cashReply, /6\.400/);

  const fiadoReply = answerBusinessQuestionLocally('¿Quién me debe fiado?', ctx);
  assert.match(fiadoReply, /Marta/);

  const stockReply = answerBusinessQuestionLocally('¿Qué productos tienen bajo stock?', ctx);
  assert.match(stockReply, /Speed Unlimited/);

  const waConfirm = formatWhatsappOperationReply({
    summaryLines: ['1x Coca Cola 1.5L ($3.200)'],
    stockUpdates: [
      {
        stockItemId: 'st-coca',
        stockItemName: 'Coca Cola 1.5L',
        saleProductName: 'Coca Cola 1.5L',
        delta: -1,
        previousQuantity: 18,
        newQuantity: 17,
        unit: 'unidad',
        lowStock: false,
      },
    ],
  });
  assert.match(waConfirm, /Coca Cola 1\.5L/);
  assert.match(waConfirm, /17 unidad/);
});

test('D1 stock integration deducts "una coca de litro y medio" and restores it on undo/delete', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createLocalSqliteD1 } = await import('../../worker/localSqliteD1');
  const {
    DEMO_OWNER_ID,
    DEMO_TENANT_ID,
    deleteSaleItem,
    getActiveAuthContext,
    insertSalesItems,
    listStockForTenant,
  } = await import('../../worker/d1Store');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tukiosco-stock-test-'));
  let db: ReturnType<typeof createLocalSqliteD1> | undefined;
  try {
    db = createLocalSqliteD1(path.join(tmpDir, 'test.sqlite'));
    const ctx = await getActiveAuthContext(db, DEMO_OWNER_ID, DEMO_TENANT_ID);
    assert.ok(ctx);
    assert.equal(ctx.tenant.planTier, 'stock');

    const before = await listStockForTenant(db, DEMO_TENANT_ID);
    const cocaBefore = before.items.find((i) => i.name === 'Coca Cola 1.5L');
    assert.ok(cocaBefore);
    const initialQty = cocaBefore.quantity;

    const inserted = await insertSalesItems(db, {
      tenantId: DEMO_TENANT_ID,
      profileId: DEMO_OWNER_ID,
      profileName: ctx.profile.fullName,
      source: 'web_texto',
      rawTranscript: 'vendí una coca de litro y medio a 3200',
      drafts: [
        {
          productName: 'Coca de litro y medio',
          category: 'Bebidas',
          quantity: 1,
          unitPrice: 3200,
          paymentMethod: 'Efectivo',
          entryType: 'sale',
        },
      ],
    });

    assert.equal(inserted.items.length, 1);
    assert.equal(inserted.stockUpdates.length, 1);
    assert.equal(inserted.stockUpdates[0].stockItemId, cocaBefore.id);
    assert.equal(inserted.stockUpdates[0].delta, -1);
    assert.equal(inserted.stockUpdates[0].newQuantity, initialQty - 1);

    const mid = await listStockForTenant(db, DEMO_TENANT_ID);
    const cocaMid = mid.items.find((i) => i.id === cocaBefore.id);
    assert.equal(cocaMid?.quantity, initialQty - 1);

    const deleted = await deleteSaleItem(
      db,
      inserted.items[0].id,
      DEMO_TENANT_ID,
      ctx.profile.fullName
    );
    assert.equal(deleted, true);

    const afterUndo = await listStockForTenant(db, DEMO_TENANT_ID);
    const cocaAfter = afterUndo.items.find((i) => i.id === cocaBefore.id);
    assert.equal(cocaAfter?.quantity, initialQty);
  } finally {
    (db as unknown as { close?: () => void } | undefined)?.close?.();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('notificationAlerts detects only post-hydration unread notifications and degrades safely outside browser', async () => {
  const {
    detectNewNotifications,
    getBrowserNotificationPermission,
    playNotificationChime,
    showNativeBrowserNotification,
  } = await import('./notificationAlerts');

  const seen = new Set<string>();
  const baseNotif = {
    tenantId: 't-1',
    category: 'sale' as const,
    title: 'Venta registrada',
    body: 'Coca Cola 1.5L',
    targetTab: 'sales' as const,
    createdAt: new Date().toISOString(),
  };

  // Initial hydration seeds seen IDs without triggering popups
  const initialFresh = detectNewNotifications(
    [
      { ...baseNotif, id: 'n-1', read: false },
      { ...baseNotif, id: 'n-2', read: true },
    ],
    seen,
    false
  );
  assert.equal(initialFresh.length, 0);
  assert.equal(seen.size, 2);

  // Subsequent sync emits only new unread notifications (ignores read ones & duplicates)
  const secondFresh = detectNewNotifications(
    [
      { ...baseNotif, id: 'n-3', read: false },
      { ...baseNotif, id: 'n-4', read: true },
      { ...baseNotif, id: 'n-1', read: false },
    ],
    seen,
    true
  );
  assert.equal(secondFresh.length, 1);
  assert.equal(secondFresh[0].id, 'n-3');

  // Re-poll with n-3 still present must not re-fire
  const thirdFresh = detectNewNotifications(
    [{ ...baseNotif, id: 'n-3', read: false }],
    seen,
    true
  );
  assert.equal(thirdFresh.length, 0);

  // Non-DOM Node runtime guards
  assert.equal(getBrowserNotificationPermission(), 'unsupported');
  assert.equal(await playNotificationChime('sale'), false);
  assert.equal(
    await showNativeBrowserNotification({
      id: 'n-3',
      title: 'Test',
      body: 'Body',
      targetTab: 'notifications',
    }),
    false
  );
});

test('stockImport parses Excel/CSV/TXT formats, Argentine prices, unit normalization, and duplicates', async () => {
  const {
    parseFlexibleNumber,
    parseStockImportMatrix,
    parseStockImportText,
  } = await import('./stockImport');

  assert.equal(parseFlexibleNumber('$ 2.850,50'), 2850.5);
  assert.equal(parseFlexibleNumber('1.200'), 1200);
  assert.equal(parseFlexibleNumber('3,5'), 3.5);

  const csvResult = parseStockImportText(
    [
      'Producto;Rubro;Unidad;Stock;Minimo;Precio venta;Costo;Aliases',
      '"Coca Cola 1.5L";Bebidas;unidad;18;6;"$ 2.850,00";"$ 1.950";"coca 1.5, coca litro y medio"',
      '"Salame Milán";Almacén;kg;3,5;1;14500;9800;"salame"',
      '"Coca Cola 1.5L";Bebidas;unidad;2;6;"$ 2.900";"";"otra coca"',
      'TOTAL;; ;23,5;;20250;;',
    ].join('\n')
  );

  assert.equal(csvResult.rows.length, 2);
  assert.equal(csvResult.skippedRows, 1); // Skips TOTAL row
  assert.equal(csvResult.rows[0].name, 'Coca Cola 1.5L');
  assert.equal(csvResult.rows[0].quantity, 20); // 18 + 2 deduplicated
  assert.equal(csvResult.rows[0].salePrice, 2900);
  assert.equal(csvResult.rows[0].unit, 'unidad');
  assert.equal(csvResult.rows[1].name, 'Salame Milán');
  assert.equal(csvResult.rows[1].unit, 'kg');
  assert.equal(csvResult.rows[1].quantity, 3.5);

  // Headerless matrix fallback
  const headerless = parseStockImportMatrix([
    ['Alfajor Jorgito', '25', '$ 950'],
    ['Agua 500ml', '3', '1200'],
  ]);
  assert.equal(headerless.rows.length, 2);
  assert.equal(headerless.rows[0].quantity, 25);
  assert.equal(headerless.rows[0].salePrice, 950);
  assert.equal(headerless.rows[1].quantity, 3);
});

test('D1 stock import and low-stock crossing trigger alert notifications accurately', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createLocalSqliteD1 } = await import('../../worker/localSqliteD1');
  const {
    DEMO_TENANT_ID,
    adjustStockItem,
    bulkImportStockItems,
    createStockItem,
    listNotificationsForTenant,
    listStockForTenant,
  } = await import('../../worker/d1Store');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tukiosco-import-alert-'));
  let db: ReturnType<typeof createLocalSqliteD1> | undefined;
  try {
    db = createLocalSqliteD1(path.join(tmpDir, 'test.sqlite'));
    await listStockForTenant(db, DEMO_TENANT_ID);

    // 1. Create product above minQuantity -> no low-stock alert yet
    const created = await createStockItem(db, {
      tenantId: DEMO_TENANT_ID,
      name: 'Guaymallén Blanco Test',
      category: 'Golosinas',
      unit: 'unidad',
      quantity: 5,
      minQuantity: 4,
      salePrice: 600,
      actorName: 'Carlos',
    });

    // Cross into <= minQuantity -> triggers alert notification targeting 'stock'
    await adjustStockItem(
      db,
      created.id,
      DEMO_TENANT_ID,
      -2,
      'Prueba stock bajo',
      'Carlos'
    );

    const notifsAfterAdjust = await listNotificationsForTenant(db, DEMO_TENANT_ID);
    const adjustAlert = notifsAfterAdjust.find(
      (n) =>
        n.category === 'alert' &&
        n.targetTab === 'stock' &&
        n.body.includes('Guaymallén Blanco Test')
    );
    assert.ok(adjustAlert);

    // 2. Bulk import with upsert + low-stock item
    const importRes = await bulkImportStockItems(db, {
      tenantId: DEMO_TENANT_ID,
      actorName: 'Carlos',
      mode: 'upsert',
      rows: [
        {
          name: 'Guaymallén Blanco Test',
          category: 'Golosinas',
          unit: 'unidad',
          quantity: 30,
          minQuantity: 5,
          salePrice: 650,
        },
        {
          name: 'Sprite 500ml Importada',
          category: 'Bebidas',
          unit: 'unidad',
          quantity: 2,
          minQuantity: 6,
          salePrice: 1750,
        },
      ],
    });

    assert.equal(importRes.importedCount, 1);
    assert.equal(importRes.updatedCount, 1);
    assert.equal(importRes.lowStockItems.length, 1);
    assert.equal(importRes.lowStockItems[0].name, 'Sprite 500ml Importada');

    const notifsAfterImport = await listNotificationsForTenant(db, DEMO_TENANT_ID);
    const importAlert = notifsAfterImport.find(
      (n) =>
        n.category === 'alert' &&
        n.targetTab === 'stock' &&
        n.body.includes('Sprite 500ml Importada')
    );
    assert.ok(importAlert);
  } finally {
    (db as unknown as { close?: () => void } | undefined)?.close?.();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('BILLING_CYCLES & calculatePlanPricing apply 15% (6m) and 25% (12m) discounts accurately', async () => {
  const {
    BILLING_CYCLES,
    calculatePlanPricing,
    normalizeBillingCycle,
  } = await import('./plans');

  assert.equal(BILLING_CYCLES.length, 3);
  assert.equal(normalizeBillingCycle('semiannual'), 'semiannual');
  assert.equal(normalizeBillingCycle('annual'), 'annual');
  assert.equal(normalizeBillingCycle('invalid'), 'monthly');

  // Plan Base ($30.000)
  const baseSemi = calculatePlanPricing(30000, 'semiannual');
  assert.equal(baseSemi.discountPercent, 15);
  assert.equal(baseSemi.effectiveMonthlyArs, 25500);
  assert.equal(baseSemi.totalArs, 153000);
  assert.equal(baseSemi.savingsArs, 27000);

  const baseAnnual = calculatePlanPricing(30000, 'annual');
  assert.equal(baseAnnual.discountPercent, 25);
  assert.equal(baseAnnual.effectiveMonthlyArs, 22500);
  assert.equal(baseAnnual.totalArs, 270000);
  assert.equal(baseAnnual.savingsArs, 90000);

  // Plan Bot Asistente ($40.000)
  const botSemi = calculatePlanPricing(40000, 'semiannual');
  assert.equal(botSemi.effectiveMonthlyArs, 34000);
  assert.equal(botSemi.totalArs, 204000);
  assert.equal(botSemi.savingsArs, 36000);

  const botAnnual = calculatePlanPricing(40000, 'annual');
  assert.equal(botAnnual.effectiveMonthlyArs, 30000);
  assert.equal(botAnnual.totalArs, 360000);
  assert.equal(botAnnual.savingsArs, 120000);

  // Plan Stock Total ($70.000)
  const stockSemi = calculatePlanPricing(70000, 'semiannual');
  assert.equal(stockSemi.effectiveMonthlyArs, 59500);
  assert.equal(stockSemi.totalArs, 357000);
  assert.equal(stockSemi.savingsArs, 63000);

  const stockAnnual = calculatePlanPricing(70000, 'annual');
  assert.equal(stockAnnual.effectiveMonthlyArs, 52500);
  assert.equal(stockAnnual.totalArs, 630000);
  assert.equal(stockAnnual.savingsArs, 210000);
});

test('cash expected calculation includes float, cash sales, fiado collections, expenses and withdrawals', async () => {
  const {
    computeCashExpected,
    computeCashDifference,
    computeBillTotal,
    describeCashDifference,
    CASH_DIFFERENCE_ALERT_THRESHOLD_ARS,
  } = await import('./cash');

  const summary = computeCashExpected({
    openingCash: 10000,
    cashSales: 3000,
    fiadoSettlements: 500,
    fiadoCollections: 2000,
    cashExpenses: 1000,
    cashPurchases: 500,
    withdrawals: 1500,
    deposits: 300,
  });

  assert.equal(summary.expectedCash, 12800);
  assert.equal(computeCashDifference(12500, 12800), -300);
  assert.equal(describeCashDifference(-300).status, 'shortage');
  assert.equal(describeCashDifference(0).status, 'exact');
  assert.equal(describeCashDifference(300).status, 'surplus');
  assert.equal(CASH_DIFFERENCE_ALERT_THRESHOLD_ARS, 5000);

  assert.equal(
    computeBillTotal({ '1000': 3, '200': 2, '100': 1, '500': '1', basura: 9 }),
    4000
  );
  assert.equal(computeBillTotal({}), 0);
});

test('D1 cash sessions compute expected cash, seal closures and alert only over threshold', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createLocalSqliteD1 } = await import('../../worker/localSqliteD1');
  const {
    addCashMovement,
    CashSessionError,
    closeCashSession,
    createTenantAndOwner,
    getCashAssistantSnapshot,
    getOpenCashSession,
    insertSalesItems,
    listCashSessions,
    listNotificationsForTenant,
    openCashSession,
  } = await import('../../worker/d1Store');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tukiosco-cash-test-'));
  let db: ReturnType<typeof createLocalSqliteD1> | undefined;
  try {
    db = createLocalSqliteD1(path.join(tmpDir, 'test.sqlite'));
    const created = await createTenantAndOwner(db, {
      kioscoName: 'Kiosco Arqueo Test',
      ownerName: 'Ana Caja',
      email: 'ana-arqueo@tukiosco.test',
      password: 'Password123!',
      whatsappPhone: '+5491144440000',
    });
    const tenantId = created.tenant.id;

    const opened = await openCashSession(db, {
      tenantId,
      profileId: created.profile.id,
      profileName: created.profile.fullName,
      openingCash: 10000,
    });
    assert.equal(opened.status, 'open');
    assert.equal(opened.openingCash, 10000);
    assert.equal((await getOpenCashSession(db, tenantId))?.id, opened.id);

    await insertSalesItems(db, {
      tenantId,
      profileId: created.profile.id,
      profileName: created.profile.fullName,
      source: 'web_texto',
      drafts: [
        {
          productName: 'Venta efectivo',
          category: 'Varios',
          quantity: 1,
          unitPrice: 3000,
          paymentMethod: 'Efectivo',
          entryType: 'sale',
        },
        {
          productName: 'Venta transferencia',
          category: 'Varios',
          quantity: 1,
          unitPrice: 5000,
          paymentMethod: 'Transferencia',
          entryType: 'sale',
        },
        {
          productName: 'Gasto luz',
          category: 'Varios',
          quantity: 1,
          unitPrice: 1000,
          paymentMethod: 'Efectivo',
          entryType: 'expense',
        },
        {
          productName: 'Compra proveedor',
          category: 'Varios',
          quantity: 1,
          unitPrice: 500,
          paymentMethod: 'Efectivo',
          entryType: 'compra',
        },
        {
          productName: 'Cobro fiado',
          category: 'Varios',
          quantity: 1,
          unitPrice: 2000,
          paymentMethod: 'Efectivo',
          entryType: 'cobro_fiado',
          customerName: 'Cliente Fiado',
        },
      ],
    });

    await addCashMovement(db, {
      tenantId,
      profileId: created.profile.id,
      profileName: created.profile.fullName,
      type: 'withdrawal',
      amount: 1500,
      note: 'Depósito banco',
    });

    const snapshot = await getCashAssistantSnapshot(db, tenantId);
    assert.ok(snapshot.openSession);
    assert.equal(snapshot.openSession.expectedCash, 12000);

    const firstClose = await closeCashSession(db, {
      tenantId,
      profileId: created.profile.id,
      profileName: created.profile.fullName,
      sessionId: opened.id,
      countedCash: 12000,
    });
    assert.equal(firstClose.session.status, 'closed');
    assert.equal(firstClose.summary.expectedCash, 12000);
    assert.equal(firstClose.session.countedCash, 12000);
    assert.equal(firstClose.session.difference, 0);
    assert.equal(firstClose.session.summary?.withdrawals, 1500);
    assert.equal(firstClose.session.summary?.cashSales, 3000);
    assert.equal(firstClose.session.summary?.fiadoCollections, 2000);

    // No owner alert for an exact close.
    const notifsAfterExact = await listNotificationsForTenant(db, tenantId);
    assert.equal(
      notifsAfterExact.filter((n) => n.title.includes('Arqueo de caja')).length,
      0
    );

    // A closed session is sealed: direct updates are rejected by the trigger.
    await assert.rejects(
      async () =>
        db!
          .prepare('UPDATE cash_sessions SET note = ? WHERE id = ?')
          .bind('intento de edición', opened.id)
          .run(),
      /cash_session_sealed/
    );

    // A second close with no open session is rejected.
    await assert.rejects(
      async () =>
        closeCashSession(db!, {
          tenantId,
          profileId: created.profile.id,
          profileName: created.profile.fullName,
          sessionId: opened.id,
          countedCash: 12000,
        }),
      (error: unknown) =>
        error instanceof CashSessionError && error.code === 'NO_OPEN_CASH_SESSION'
    );

    // Second shift: big shortage must alert the owner and keep the breakdown.
    const second = await openCashSession(db, {
      tenantId,
      profileId: created.profile.id,
      profileName: created.profile.fullName,
      openingCash: 0,
    });
    await insertSalesItems(db, {
      tenantId,
      profileId: created.profile.id,
      profileName: created.profile.fullName,
      source: 'web_texto',
      drafts: [
        {
          productName: 'Venta efectivo grande',
          category: 'Varios',
          quantity: 1,
          unitPrice: 10000,
          paymentMethod: 'Efectivo',
          entryType: 'sale',
        },
      ],
    });
    const secondClose = await closeCashSession(db, {
      tenantId,
      profileId: created.profile.id,
      profileName: created.profile.fullName,
      sessionId: second.id,
      countedCash: 1000,
      billBreakdown: { '1000': 1 },
      note: 'Faltó plata',
    });
    assert.equal(secondClose.session.difference, -9000);
    assert.deepEqual(secondClose.session.billBreakdown, { '1000': 1 });

    const notifsAfterShortage = await listNotificationsForTenant(db, tenantId);
    const alert = notifsAfterShortage.find((n) => n.title.includes('Arqueo de caja'));
    assert.ok(alert);
    assert.equal(alert.targetTab, 'cash');
    assert.match(alert.body, /faltante/);

    const history = await listCashSessions(db, tenantId);
    assert.equal(history.length, 2);
    assert.equal(history.filter((s) => s.status === 'closed').length, 2);
    assert.equal((await getOpenCashSession(db, tenantId)), null);
  } finally {
    (db as unknown as { close?: () => void } | undefined)?.close?.();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('D1 createTenantAndOwner and updateTenantPlanTier persist billingCycle across cycles', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { createLocalSqliteD1 } = await import('../../worker/localSqliteD1');
  const {
    createTenantAndOwner,
    getActiveAuthContext,
    updateTenantPlanTier,
  } = await import('../../worker/d1Store');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tukiosco-billing-cycle-'));
  let db: ReturnType<typeof createLocalSqliteD1> | undefined;
  try {
    db = createLocalSqliteD1(path.join(tmpDir, 'test.sqlite'));
    const created = await createTenantAndOwner(db, {
      kioscoName: 'Kiosco Prueba Anual',
      ownerName: 'Lucía Test',
      email: 'lucia-ciclo@tukiosco.test',
      password: 'Password123!',
      whatsappPhone: '+5491155550000',
      planTier: 'asistente',
      billingCycle: 'semiannual',
    });

    assert.equal(created.tenant.planTier, 'asistente');
    assert.equal(created.tenant.billingCycle, 'semiannual');

    const updated = await updateTenantPlanTier(db, created.tenant.id, 'stock', 'annual');
    assert.ok(updated);
    assert.equal(updated.planTier, 'stock');
    assert.equal(updated.billingCycle, 'annual');

    const ctx = await getActiveAuthContext(db, created.profile.id, created.tenant.id);
    assert.equal(ctx?.tenant.planTier, 'stock');
    assert.equal(ctx?.tenant.billingCycle, 'annual');
  } finally {
    (db as unknown as { close?: () => void } | undefined)?.close?.();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});




