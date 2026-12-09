import type {
  AppNotification,
  BotChatMessage,
  PaymentMethod,
  ProductCategory,
  ReferralRecord,
  SaleItem,
  SaleSource,
  StockItem,
  TenantInfo,
  TenantProfile,
} from '../src/types';
export const DEMO_TENANT_ID = 'demo-kiosco-palermo';
export const DEMO_OWNER_ID = 'demo-owner-carlos';
export const DEMO_OPERATOR_ID = 'demo-operador-lucia';
export const TEST_USER_ID = 'demo-user-test';

// Precomputed PBKDF2-SHA256 hashes for the demo accounts.
// Generating these at request time costs ~200 ms of CPU and exceeds the
// Workers Free 10 ms budget, so they are stored as constants instead.
const DEMO_OWNER_PASSWORD_HASH =
  'pbkdf2_sha256$100000$f2679f7791d45cacb37ff4218904593e$91fea6b84dbe7aea14f7815f5740854a815b3fa3839f5982355accf405e03fc8';
const DEMO_TEST_PASSWORD_HASH =
  'pbkdf2_sha256$100000$c2a189562be940bf020a189292008d2f$062be440ad4a9cdbbbdde488b0ea26a89684c4ccb7680cdce1db3ca0949524fa';
const DEMO_OPERATOR_PASSWORD_HASH =
  'pbkdf2_sha256$100000$79950aae2e06095b4b81b1c5c2141e73$93586e01c2c08221e499d47d76bca35d98edf7567e7d102adb1eca905b3d0543';

export interface StoredProfile extends TenantProfile {
  passwordHash: string;
}

export interface StoredTenant extends TenantInfo {
  ownerEmail: string;
}

export async function buildDemoSeedData(): Promise<{
  tenant: StoredTenant;
  profiles: StoredProfile[];
  sales: SaleItem[];
  notifications: AppNotification[];
  referrals: ReferralRecord[];
  stockItems: StockItem[];
  botMessages: BotChatMessage[];
}> {
  const now = Date.now();
  const minsAgo = (m: number) => new Date(now - m * 60 * 1000).toISOString();

  const demoTenant: StoredTenant = {
    id: DEMO_TENANT_ID,
    name: 'Kiosco El Sol · Palermo',
    ownerEmail: 'demo@kioscovoz.app',
    whatsappPhone: '+54 9 11 5555-0192',
    webhookToken: 'kv_demo_palermo_2026',
    isDemo: true,
    planTier: 'stock',
    billingCycle: 'monthly',
    subscriptionStatus: 'active',
    referralCode: 'ELSOL-1MES',
    referralBonusMonths: 1,
    whatsappActivated: true,
    createdAt: minsAgo(60 * 24 * 14),
  };

  const ownerHash = DEMO_OWNER_PASSWORD_HASH;
  const testHash = DEMO_TEST_PASSWORD_HASH;
  const operatorHash = DEMO_OPERATOR_PASSWORD_HASH;

  const demoOwner: StoredProfile = {
    id: DEMO_OWNER_ID,
    tenantId: DEMO_TENANT_ID,
    fullName: 'Carlos Méndez (Dueño)',
    email: 'demo@kioscovoz.app',
    passwordHash: ownerHash,
    role: 'owner',
    active: true,
    whatsappPhone: '+54 9 11 5555-0192',
    shiftStart: '07:00',
    shiftEnd: '13:00',
    createdAt: minsAgo(60 * 24 * 14),
  };

  const testUser: StoredProfile = {
    id: TEST_USER_ID,
    tenantId: DEMO_TENANT_ID,
    fullName: 'Usuario Test (Dueño)',
    email: 'test',
    passwordHash: testHash,
    role: 'owner',
    active: true,
    shiftStart: '07:00',
    shiftEnd: '13:00',
    createdAt: minsAgo(60 * 24 * 10),
  };

  const demoOperator: StoredProfile = {
    id: DEMO_OPERATOR_ID,
    tenantId: DEMO_TENANT_ID,
    fullName: 'Lucía Fernández (Turno Tarde)',
    email: 'caja@kioscovoz.app',
    passwordHash: operatorHash,
    role: 'operador',
    active: true,
    whatsappPhone: '+54 9 11 5555-0193',
    shiftStart: '13:00',
    shiftEnd: '20:00',
    createdAt: minsAgo(60 * 24 * 5),
  };

  const nowDate = new Date(now);
  const startOfToday = new Date(nowDate);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTodayMs = startOfToday.getTime();
  const elapsedMinutesToday = Math.max(
    30,
    Math.floor((now - startOfTodayMs) / (60 * 1000))
  );

  const atLocalHour = (hour: number, minute: number) => {
    const d = new Date(nowDate);
    d.setHours(hour, minute, 0, 0);
    if (d.getTime() <= now) {
      return d.toISOString();
    }
    const frac = Math.min(
      0.95,
      Math.max(0.05, (hour * 60 + minute - 480) / (22 * 60 - 480))
    );
    const spanMs = Math.max(
      30 * 60 * 1000,
      elapsedMinutesToday * 60 * 1000 - 50 * 60 * 1000
    );
    const fallbackMs = Math.min(
      now - 5 * 60 * 1000,
      startOfTodayMs + Math.round(spanMs * frac)
    );
    return new Date(Math.max(startOfTodayMs + 60 * 1000, fallbackMs)).toISOString();
  };

  const daysAgoAtLocalHour = (daysAgo: number, hour: number, minute: number) => {
    const d = new Date(nowDate);
    d.setDate(d.getDate() - daysAgo);
    d.setHours(hour, minute, 0, 0);
    return d.toISOString();
  };

  const seedSales: Array<{
    id: string;
    productName: string;
    category: ProductCategory;
    quantity: number;
    unitPrice: number;
    paymentMethod: PaymentMethod;
    source: SaleSource;
    entryType?: SaleItem['entryType'];
    customerName?: string;
    createdByProfileId: string;
    createdByName: string;
    rawTranscript?: string;
    createdAtIso: string;
  }> = [
    {
      id: 'sale-demo-1',
      productName: 'Coca Cola 500ml',
      category: 'Bebidas',
      quantity: 3,
      unitPrice: 1800,
      paymentMethod: 'Efectivo',
      source: 'whatsapp_audio',
      createdByProfileId: DEMO_OPERATOR_ID,
      createdByName: 'Lucía Fernández',
      rawTranscript: 'Vendí tres coca cola de 500 a 1800 cada una efectivo',
      createdAtIso: minsAgo(12),
    },
    {
      id: 'sale-demo-2',
      productName: 'Alfajor Jorgito Chocolate',
      category: 'Golosinas',
      quantity: 4,
      unitPrice: 950,
      paymentMethod: 'Mercado Pago',
      source: 'web_audio',
      createdByProfileId: DEMO_OPERATOR_ID,
      createdByName: 'Lucía Fernández',
      rawTranscript: 'Cuatro alfajores jorgito chocolate a 950 con mercado pago',
      createdAtIso: minsAgo(28),
    },
    {
      id: 'sale-demo-fiado-1',
      productName: 'Coca Cola 500ml',
      category: 'Bebidas',
      quantity: 2,
      unitPrice: 1800,
      paymentMethod: 'Fiado',
      customerName: 'Juan (Taller)',
      source: 'web_audio',
      createdByProfileId: DEMO_OPERATOR_ID,
      createdByName: 'Lucía Fernández',
      rawTranscript: 'Anotá 2 Coca Cola 500ml fiado a Juan a 1800 cada una',
      createdAtIso: minsAgo(36),
    },
    {
      id: 'sale-demo-3',
      productName: 'Marlboro Box 20',
      category: 'Cigarrillos',
      quantity: 2,
      unitPrice: 4300,
      paymentMethod: 'Transferencia',
      source: 'whatsapp_texto',
      createdByProfileId: DEMO_OWNER_ID,
      createdByName: 'Carlos Méndez',
      rawTranscript: '2 marlboro box a 4300 transferencia',
      createdAtIso: minsAgo(44),
    },
    {
      id: 'sale-demo-expense-1',
      productName: 'Hielo en bolsa x 3',
      category: 'Varios',
      quantity: 1,
      unitPrice: 15000,
      paymentMethod: 'Efectivo',
      entryType: 'expense',
      source: 'whatsapp_audio',
      createdByProfileId: DEMO_OWNER_ID,
      createdByName: 'Carlos Méndez',
      rawTranscript: 'Pagué 15.000 de hielo en efectivo',
      createdAtIso: atLocalHour(10, 45),
    },
    {
      id: 'sale-demo-4',
      productName: 'Papas Lays Clásicas 85g',
      category: 'Snacks',
      quantity: 2,
      unitPrice: 2400,
      paymentMethod: 'Efectivo',
      source: 'whatsapp_audio',
      createdByProfileId: DEMO_OPERATOR_ID,
      createdByName: 'Lucía Fernández',
      rawTranscript: 'Dos lays clásicas 2400 cada una efectivo',
      createdAtIso: atLocalHour(15, 20),
    },
    {
      id: 'sale-demo-fiado-2',
      productName: 'Yerba Playadito 500g',
      category: 'Almacén',
      quantity: 1,
      unitPrice: 3100,
      paymentMethod: 'Fiado',
      customerName: 'Marta (Vecina)',
      source: 'whatsapp_texto',
      createdByProfileId: DEMO_OWNER_ID,
      createdByName: 'Carlos Méndez',
      rawTranscript: '1 yerba playadito 500g a 3100 fiado a Marta',
      createdAtIso: atLocalHour(11, 40),
    },
    {
      id: 'sale-demo-5',
      productName: 'Coca Cola 500ml',
      category: 'Bebidas',
      quantity: 4,
      unitPrice: 1800,
      paymentMethod: 'Mercado Pago',
      source: 'whatsapp_audio',
      createdByProfileId: DEMO_OPERATOR_ID,
      createdByName: 'Lucía Fernández',
      rawTranscript: 'Cuatro cocas de medio 1800 c/u mercado pago',
      createdAtIso: atLocalHour(17, 10),
    },
    {
      id: 'sale-demo-6',
      productName: 'Chicles Beldent Menta',
      category: 'Golosinas',
      quantity: 6,
      unitPrice: 550,
      paymentMethod: 'Efectivo',
      source: 'web_texto',
      createdByProfileId: DEMO_OPERATOR_ID,
      createdByName: 'Lucía Fernández',
      rawTranscript: '6 chicles beldent menta a 550 efectivo',
      createdAtIso: atLocalHour(14, 15),
    },
    {
      id: 'sale-demo-7',
      productName: 'Agua Mineral Villavicencio 500ml',
      category: 'Bebidas',
      quantity: 5,
      unitPrice: 1200,
      paymentMethod: 'Efectivo',
      source: 'whatsapp_audio',
      createdByProfileId: DEMO_OWNER_ID,
      createdByName: 'Carlos Méndez',
      rawTranscript: 'Cinco aguas villavicencio 500ml a 1200 efectivo',
      createdAtIso: atLocalHour(9, 25),
    },
    {
      id: 'sale-demo-8',
      productName: 'Speed Unlimited Lata 250ml',
      category: 'Bebidas',
      quantity: 3,
      unitPrice: 2100,
      paymentMethod: 'Mercado Pago',
      source: 'whatsapp_texto',
      createdByProfileId: DEMO_OPERATOR_ID,
      createdByName: 'Lucía Fernández',
      rawTranscript: '3 speed lata 2100 mercado pago',
      createdAtIso: atLocalHour(21, 30),
    },
    {
      id: 'sale-demo-9',
      productName: 'Alfajor Guaymallén Triple',
      category: 'Golosinas',
      quantity: 5,
      unitPrice: 700,
      paymentMethod: 'Efectivo',
      source: 'whatsapp_audio',
      createdByProfileId: DEMO_OWNER_ID,
      createdByName: 'Carlos Méndez',
      rawTranscript: '5 guaymallen triple a 700 c/u efectivo',
      createdAtIso: atLocalHour(8, 40),
    },
    {
      id: 'sale-demo-10',
      productName: 'Yerba Playadito 500g',
      category: 'Almacén',
      quantity: 2,
      unitPrice: 3100,
      paymentMethod: 'Tarjeta',
      source: 'web_texto',
      createdByProfileId: DEMO_OWNER_ID,
      createdByName: 'Carlos Méndez',
      rawTranscript: '2 yerba playadito 500g a 3100 tarjeta',
      createdAtIso: atLocalHour(10, 5),
    },
    {
      id: 'sale-demo-week-1',
      productName: 'Pack Gaseosas Línea Coca x12',
      category: 'Bebidas',
      quantity: 1,
      unitPrice: 18500,
      paymentMethod: 'Transferencia',
      entryType: 'expense',
      source: 'whatsapp_audio',
      createdByProfileId: DEMO_OWNER_ID,
      createdByName: 'Carlos Méndez',
      rawTranscript: 'Pagué 18.500 a distribuidora de bebidas por transferencia',
      createdAtIso: daysAgoAtLocalHour(2, 11, 20),
    },
    {
      id: 'sale-demo-week-2',
      productName: 'Coca Cola 1.5L Retornable',
      category: 'Bebidas',
      quantity: 6,
      unitPrice: 2300,
      paymentMethod: 'Efectivo',
      source: 'whatsapp_audio',
      createdByProfileId: DEMO_OPERATOR_ID,
      createdByName: 'Lucía Fernández',
      rawTranscript: '6 cocas retornables de litro y medio a 2300 efectivo',
      createdAtIso: daysAgoAtLocalHour(2, 18, 40),
    },
    {
      id: 'sale-demo-week-3',
      productName: 'Philip Morris Box 20',
      category: 'Cigarrillos',
      quantity: 4,
      unitPrice: 3900,
      paymentMethod: 'Mercado Pago',
      source: 'web_audio',
      createdByProfileId: DEMO_OPERATOR_ID,
      createdByName: 'Lucía Fernández',
      rawTranscript: '4 philip box a 3900 mercado pago',
      createdAtIso: daysAgoAtLocalHour(4, 16, 15),
    },
    {
      id: 'sale-demo-month-1',
      productName: 'Facturas surtidas docena',
      category: 'Almacén',
      quantity: 3,
      unitPrice: 4800,
      paymentMethod: 'Efectivo',
      source: 'whatsapp_texto',
      createdByProfileId: DEMO_OWNER_ID,
      createdByName: 'Carlos Méndez',
      rawTranscript: '3 docenas facturas a 4800 efectivo',
      createdAtIso: daysAgoAtLocalHour(10, 9, 30),
    },
    {
      id: 'sale-demo-month-2',
      productName: 'Reparto Golosinas Arcor',
      category: 'Golosinas',
      quantity: 1,
      unitPrice: 24000,
      paymentMethod: 'Efectivo',
      entryType: 'expense',
      source: 'web_texto',
      createdByProfileId: DEMO_OWNER_ID,
      createdByName: 'Carlos Méndez',
      rawTranscript: 'Pagué 24.000 al reparto de golosinas en efectivo',
      createdAtIso: daysAgoAtLocalHour(12, 14, 10),
    },
    {
      id: 'sale-demo-month-3',
      productName: 'Fernet Branca 750ml',
      category: 'Bebidas',
      quantity: 3,
      unitPrice: 11200,
      paymentMethod: 'Mercado Pago',
      source: 'whatsapp_audio',
      createdByProfileId: DEMO_OPERATOR_ID,
      createdByName: 'Lucía Fernández',
      rawTranscript: '3 fernet branca 750 a 11200 mercado pago',
      createdAtIso: daysAgoAtLocalHour(15, 21, 5),
    },
    {
      id: 'sale-demo-env-cli-1',
      productName: 'Envase retornable 1.25L',
      category: 'Bebidas',
      quantity: 2,
      unitPrice: 0,
      paymentMethod: 'Efectivo',
      entryType: 'envase_cliente',
      customerName: 'Marta (Vecina)',
      source: 'whatsapp_audio',
      createdByProfileId: DEMO_OPERATOR_ID,
      createdByName: 'Lucía Fernández',
      rawTranscript: 'Marta me debe 2 envases retornables 1.25L',
      createdAtIso: minsAgo(55),
    },
    {
      id: 'sale-demo-env-cli-2',
      productName: 'Envase cerveza 1L',
      category: 'Bebidas',
      quantity: 1,
      unitPrice: 0,
      paymentMethod: 'Efectivo',
      entryType: 'envase_cliente',
      customerName: 'Lucas (Edificio)',
      source: 'web_texto',
      createdByProfileId: DEMO_OWNER_ID,
      createdByName: 'Carlos Méndez',
      rawTranscript: 'Envase cerveza 1L prestado a Lucas',
      createdAtIso: atLocalHour(12, 10),
    },
  ];

  const sales: SaleItem[] = seedSales.map((s) => ({
    id: s.id,
    tenantId: DEMO_TENANT_ID,
    createdByProfileId: s.createdByProfileId,
    createdByName: s.createdByName,
    productName: s.productName,
    category: s.category,
    quantity: s.quantity,
    unitPrice: s.unitPrice,
    totalPrice: s.quantity * s.unitPrice,
    paymentMethod: s.paymentMethod,
    source: s.source,
    entryType: s.entryType || 'sale',
    ...(s.customerName ? { customerName: s.customerName } : {}),
    rawTranscript: s.rawTranscript,
    createdAt: s.createdAtIso,
    updatedAt: s.createdAtIso,
  }));

  const seedReferrals: ReferralRecord[] = [
    {
      id: 'ref-demo-1',
      referrerTenantId: DEMO_TENANT_ID,
      referredTenantId: 'demo-colleague-pepe',
      referredKioscoName: 'Kiosco Don Pepe · Villa Crespo',
      referredWhatsappPhone: '+54 9 11 4432-8810',
      status: 'rewarded',
      createdAt: minsAgo(60 * 24 * 8),
      rewardedAt: minsAgo(60 * 24 * 7),
    },
    {
      id: 'ref-demo-2',
      referrerTenantId: DEMO_TENANT_ID,
      referredTenantId: 'demo-colleague-ruta8',
      referredKioscoName: 'Maxikiosco Ruta 8 · San Martín',
      referredWhatsappPhone: '+54 9 11 6120-3349',
      status: 'pending_whatsapp',
      createdAt: minsAgo(60 * 18),
    },
  ];

  const seedNotifications: AppNotification[] = [
    {
      id: 'notif-demo-1',
      tenantId: DEMO_TENANT_ID,
      title: 'Nueva venta registrada',
      body: 'Lucía Fernández vendió 3x Coca Cola 500ml ($5.400) · Efectivo',
      category: 'sale',
      read: false,
      targetTab: 'sales',
      amountLabel: '+$5.400',
      createdAt: minsAgo(12),
    },
    {
      id: 'notif-demo-2',
      tenantId: DEMO_TENANT_ID,
      title: 'Acumulado de turno',
      body: 'Lucía Fernández lleva $28.550 vendidos en el turno tarde',
      category: 'team',
      read: false,
      targetTab: 'overview',
      amountLabel: '$28.550',
      createdAt: minsAgo(25),
    },
    {
      id: 'notif-demo-3',
      tenantId: DEMO_TENANT_ID,
      title: 'Fiado anotado',
      body: 'Lucía Fernández anotó fiado a Juan (Taller): 2x Coca Cola 500ml ($3.600)',
      category: 'fiado',
      read: false,
      targetTab: 'sales',
      amountLabel: '$3.600',
      createdAt: minsAgo(36),
    },
    {
      id: 'notif-demo-4',
      tenantId: DEMO_TENANT_ID,
      title: 'Nuevo gasto / proveedor',
      body: 'Se anotó proveedor / gasto: Hielo en bolsa x 3 (-$15.000) en Efectivo',
      category: 'supplier',
      read: true,
      targetTab: 'sales',
      amountLabel: '-$15.000',
      createdAt: minsAgo(90),
    },
    {
      id: 'notif-demo-5',
      tenantId: DEMO_TENANT_ID,
      title: 'Nueva venta registrada',
      body: 'Carlos Méndez vendió 2x Marlboro Box 20 ($8.600) · Transferencia',
      category: 'sale',
      read: true,
      targetTab: 'sales',
      amountLabel: '+$8.600',
      createdAt: minsAgo(130),
    },
  ];

  const stockItems: StockItem[] = [
    {
      id: 'stk-demo-coca-15',
      tenantId: DEMO_TENANT_ID,
      name: 'Coca Cola 1.5L',
      category: 'Bebidas',
      unit: 'unidad',
      quantity: 18,
      minQuantity: 6,
      salePrice: 2800,
      costPrice: 1950,
      aliases: [
        'coca de litro y medio',
        'coca litro y medio',
        'coca cola 1.5l',
        'coca 1.5',
        'coca retornable 1.5',
      ],
      updatedAt: minsAgo(40),
      createdAt: minsAgo(60 * 24 * 10),
    },
    {
      id: 'stk-demo-coca-500',
      tenantId: DEMO_TENANT_ID,
      name: 'Coca Cola 500ml',
      category: 'Bebidas',
      unit: 'unidad',
      quantity: 24,
      minQuantity: 8,
      salePrice: 1800,
      costPrice: 1180,
      aliases: ['coca de medio', 'coca chica', 'coca 500'],
      updatedAt: minsAgo(12),
      createdAt: minsAgo(60 * 24 * 10),
    },
    {
      id: 'stk-demo-alfajor-jorgito',
      tenantId: DEMO_TENANT_ID,
      name: 'Alfajor Jorgito Chocolate',
      category: 'Golosinas',
      unit: 'unidad',
      quantity: 32,
      minQuantity: 10,
      salePrice: 950,
      costPrice: 580,
      aliases: ['alfajor jorgito', 'jorgito chocolate'],
      updatedAt: minsAgo(28),
      createdAt: minsAgo(60 * 24 * 10),
    },
    {
      id: 'stk-demo-marlboro',
      tenantId: DEMO_TENANT_ID,
      name: 'Marlboro Box 20',
      category: 'Cigarrillos',
      unit: 'unidad',
      quantity: 11,
      minQuantity: 6,
      salePrice: 4300,
      costPrice: 3650,
      aliases: ['marlboro box', 'atado marlboro'],
      updatedAt: minsAgo(44),
      createdAt: minsAgo(60 * 24 * 10),
    },
    {
      id: 'stk-demo-yerba-playadito',
      tenantId: DEMO_TENANT_ID,
      name: 'Yerba Playadito 500g',
      category: 'Almacén',
      unit: 'unidad',
      quantity: 9,
      minQuantity: 4,
      salePrice: 3100,
      costPrice: 2200,
      aliases: ['yerba playadito', 'playadito medio kilo'],
      updatedAt: minsAgo(120),
      createdAt: minsAgo(60 * 24 * 10),
    },
    {
      id: 'stk-demo-speed',
      tenantId: DEMO_TENANT_ID,
      name: 'Speed Unlimited Lata 250ml',
      category: 'Bebidas',
      unit: 'unidad',
      quantity: 3,
      minQuantity: 6,
      salePrice: 2100,
      costPrice: 1350,
      aliases: ['speed lata', 'speed 250', 'energizante speed'],
      updatedAt: minsAgo(90),
      createdAt: minsAgo(60 * 24 * 10),
    },
    {
      id: 'stk-demo-salame',
      tenantId: DEMO_TENANT_ID,
      name: 'Salame',
      category: 'Almacén',
      unit: 'kg',
      quantity: 4.5,
      minQuantity: 1.5,
      salePrice: 8000,
      costPrice: 5400,
      aliases: ['salame milan', 'salame picado fino'],
      updatedAt: minsAgo(180),
      createdAt: minsAgo(60 * 24 * 7),
    },
    {
      id: 'stk-demo-pan',
      tenantId: DEMO_TENANT_ID,
      name: 'Pan',
      category: 'Almacén',
      unit: 'kg',
      quantity: 8,
      minQuantity: 2,
      salePrice: 2200,
      costPrice: 1400,
      aliases: ['pan frances', 'pan miñon', 'kilo de pan'],
      updatedAt: minsAgo(180),
      createdAt: minsAgo(60 * 24 * 7),
    },
  ];

  const botMessages: BotChatMessage[] = [
    {
      id: 'bot-demo-1',
      tenantId: DEMO_TENANT_ID,
      role: 'user',
      channel: 'web',
      content: '¿Cuánto stock queda de Coca Cola 1.5L y quién nos debe fiado?',
      createdByName: 'Carlos Méndez',
      createdAt: minsAgo(45),
    },
    {
      id: 'bot-demo-2',
      tenantId: DEMO_TENANT_ID,
      role: 'assistant',
      channel: 'web',
      content:
        'Tenés 18 unidades de Coca Cola 1.5L en stock (y Speed Lata 250ml está bajo con 3 unidades). En fiados pendientes hay $ 6.700 entre Juan (Taller) con $ 3.600 y Marta (Vecina) con $ 3.100.',
      createdAt: minsAgo(44),
    },
  ];

  return {
    tenant: demoTenant,
    profiles: [demoOwner, testUser, demoOperator],
    sales,
    notifications: seedNotifications,
    referrals: seedReferrals,
    stockItems,
    botMessages,
  };
}
