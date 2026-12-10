export type UserRole = 'owner' | 'operador';

export type SaleSource =
  | 'whatsapp_audio'
  | 'whatsapp_texto'
  | 'web_audio'
  | 'web_texto'
  | 'manual';

export type PaymentMethod =
  | 'Efectivo'
  | 'Mercado Pago'
  | 'Transferencia'
  | 'Tarjeta'
  | 'Fiado';

export type ProductCategory =
  | 'Bebidas'
  | 'Golosinas'
  | 'Cigarrillos'
  | 'Snacks'
  | 'Almacén'
  | 'Varios';

export type SaleEntryType =
  | 'sale'
  | 'expense'
  | 'envase_cliente'
  | 'cobro_fiado'
  | 'devolucion_envases'
  | 'compra';

export type VoiceOperationType =
  | 'venta'
  | 'fiado'
  | 'cobro_fiado'
  | 'prestamo_envases'
  | 'devolucion_envases'
  | 'pago_proveedor'
  | 'compra'
  | 'gasto';

export type CurrencyCode = 'ARS' | 'USD' | 'UYU';

export type EnvaseUnitAlias =
  | 'cajon'
  | 'pack'
  | 'docena'
  | 'botellon'
  | 'canasta'
  | 'sifon';

export type EnvaseRatiosConfig = Record<EnvaseUnitAlias, number>;

export interface VoiceGlossaryEntry {
  id: string;
  heard: string;
  normalized: string;
}

export type AssumablePaymentMethod = Exclude<PaymentMethod, 'Fiado'>;

export interface KioscoVoiceConfig {
  currency: CurrencyCode;
  envaseRatios: EnvaseRatiosConfig;
  glossary: VoiceGlossaryEntry[];
  audioRetentionDays: number;
  dailyBudgetUsd: number;
  monthlyBudgetUsd: number;
  /** Medio de pago que se usa cuando el audio/texto no lo menciona. */
  defaultPaymentMethod: AssumablePaymentMethod;
}

export interface VoiceUsageSummary {
  totalOps: number;
  correctedOps: number;
  totalAudioSeconds: number;
  todayAudioSeconds: number;
  estimatedCostMonthUsd: number;
  estimatedCostTodayUsd: number;
  rateLimitRemainingRequests?: number | null;
  rateLimitRemainingAudioSec?: number | null;
  rateLimitResetAt?: string | null;
  recentLogs: Array<{
    id: string;
    model: string;
    audioSeconds: number;
    latencyMs: number;
    estimatedCostUsd: number;
    correctedByUser: boolean;
    rawTranscript: string;
    createdAt: string;
  }>;
}

export interface StructuredVoiceOperation {
  tempId: string;
  tipo: VoiceOperationType;
  textoCrudo: string;
  productName: string;
  category: ProductCategory;
  quantity: number;
  unitPrice: number;
  totalAmount: number;
  paymentMethod: PaymentMethod;
  /** true cuando el medio de pago salió del valor por defecto, no de lo dictado. */
  paymentMethodInferred?: boolean;
  clienteDictado?: string;
  clienteClave?: string;
  proveedor?: string;
  comprobante?: string;
  envaseTipo?: string;
  confianza: number;
  faltantes: string[];
}

export type ShiftKey = 'manana' | 'tarde' | 'noche';

export interface SaleItem {
  id: string;
  tenantId: string;
  createdByProfileId: string;
  createdByName: string;
  productName: string;
  category: ProductCategory;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  paymentMethod: PaymentMethod;
  /** true cuando el medio de pago se asumió por defecto (no se dictó). */
  paymentMethodInferred?: boolean;
  source: SaleSource;
  entryType?: SaleEntryType;
  operationType?: VoiceOperationType;
  customerName?: string;
  customerKey?: string;
  supplierName?: string;
  comprobante?: string;
  envaseTipo?: string;
  fiadoPaid?: boolean;
  fiadoPaidMethod?: Exclude<PaymentMethod, 'Fiado'>;
  fiadoSettledAt?: string;
  envaseReturned?: boolean;
  envaseReturnedAt?: string;
  editCount?: number;
  previousTotalPrice?: number;
  lastEditedByName?: string;
  lastEditedByRole?: UserRole;
  rawTranscript?: string;
  voiceModel?: string;
  voiceAudioSeconds?: number;
  voiceLatencyMs?: number;
  voiceEstimatedCostUsd?: number;
  idempotencyKey?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TenantProfile {
  id: string;
  tenantId: string;
  fullName: string;
  email: string;
  role: UserRole;
  active: boolean;
  whatsappPhone?: string;
  shiftStart?: string;
  shiftEnd?: string;
  createdAt: string;
}

export type SubscriptionStatus = 'active' | 'paused';

export type PlanTier = 'base' | 'asistente' | 'stock';

export type BillingCycle = 'monthly' | 'semiannual' | 'annual';

export interface BillingCycleOption {
  id: BillingCycle;
  label: string;
  shortLabel: string;
  months: number;
  discountPercent: number;
  badge?: string;
}

export interface PlanPriceBreakdown {
  cycle: BillingCycle;
  months: number;
  discountPercent: number;
  regularMonthlyArs: number;
  effectiveMonthlyArs: number;
  regularTotalArs: number;
  totalArs: number;
  savingsArs: number;
}

export interface BankTransferConfig {
  configured: boolean;
  alias: string;
  cbu: string;
  holderName: string;
  bankName: string;
  cuit: string;
  whatsappDigits: string;
  supportEmail: string;
  acceptsCards: boolean;
}

export type PlanCapability = 'core' | 'bot_chat' | 'whatsapp_reply' | 'stock_sync';

export interface PlanDefinition {
  id: PlanTier;
  name: string;
  shortName: string;
  priceArs: number;
  tagline: string;
  badge?: string;
  highlighted?: boolean;
  includesPreviousLabel?: string;
  features: string[];
  capabilities: PlanCapability[];
}

export type StockUnit = 'unidad' | 'kg' | 'g' | 'litro';

export interface StockItem {
  id: string;
  tenantId: string;
  name: string;
  category: ProductCategory;
  unit: StockUnit;
  quantity: number;
  minQuantity: number;
  salePrice?: number;
  costPrice?: number;
  aliases: string[];
  updatedAt: string;
  createdAt: string;
}

export type StockMovementReason =
  | 'sale_deduction'
  | 'compra_addition'
  | 'sale_reversal'
  | 'sale_edit_adjustment'
  | 'manual_adjustment'
  | 'initial_stock';

export interface StockMovement {
  id: string;
  tenantId: string;
  stockItemId: string;
  stockItemName: string;
  saleItemId?: string;
  delta: number;
  previousQuantity: number;
  newQuantity: number;
  reason: StockMovementReason;
  note?: string;
  createdByName: string;
  createdAt: string;
}

export interface StockDeductionSummary {
  stockItemId: string;
  stockItemName: string;
  unit: StockUnit;
  delta: number;
  previousQuantity: number;
  newQuantity: number;
  lowStock: boolean;
  saleProductName: string;
}

export interface BotChatMessage {
  id: string;
  tenantId: string;
  role: 'user' | 'assistant';
  channel: 'web' | 'whatsapp';
  content: string;
  createdByName?: string;
  createdAt: string;
}

export interface TenantInfo {
  id: string;
  name: string;
  whatsappPhone: string;
  webhookToken: string;
  isDemo: boolean;
  planTier?: PlanTier;
  billingCycle?: BillingCycle;
  subscriptionStatus?: SubscriptionStatus;
  pausedAt?: string;
  referralCode?: string;
  referredByTenantId?: string;
  referralBonusMonths?: number;
  whatsappActivated?: boolean;
  createdAt: string;
}

export interface ReferralRecord {
  id: string;
  referrerTenantId: string;
  referredTenantId: string;
  referredKioscoName: string;
  referredWhatsappPhone: string;
  status: 'pending_whatsapp' | 'rewarded';
  createdAt: string;
  rewardedAt?: string;
}

export interface SupportTicket {
  id: string;
  tenantId: string;
  tenantName: string;
  senderName: string;
  senderEmail: string;
  subject: string;
  message: string;
  createdAt: string;
}

export type CashSessionStatus = 'open' | 'closed';

export type CashMovementType = 'withdrawal' | 'deposit';

export interface CashSessionSummary {
  openingCash: number;
  cashSales: number;
  fiadoSettlements: number;
  fiadoCollections: number;
  cashExpenses: number;
  cashPurchases: number;
  withdrawals: number;
  deposits: number;
  expectedCash: number;
}

export interface CashSession {
  id: string;
  tenantId: string;
  status: CashSessionStatus;
  openedByProfileId?: string;
  openedByName: string;
  openedAt: string;
  openingCash: number;
  closedByProfileId?: string;
  closedByName?: string;
  closedAt?: string;
  expectedCash?: number;
  countedCash?: number;
  difference?: number;
  billBreakdown?: Record<string, number>;
  summary?: CashSessionSummary;
  note?: string;
  createdAt: string;
}

export interface CashMovement {
  id: string;
  tenantId: string;
  sessionId: string;
  type: CashMovementType;
  amount: number;
  note?: string;
  createdByProfileId?: string;
  createdByName: string;
  createdAt: string;
}

export interface CashPanelData {
  session: CashSession | null;
  movements: CashMovement[];
  expected: CashSessionSummary | null;
  sessions: CashSession[];
}

export interface AuthSession {
  token: string;
  profile: TenantProfile;
  tenant: TenantInfo;
}

export interface ParsedSaleDraft {
  productName: string;
  category: ProductCategory;
  quantity: number;
  unitPrice: number;
  paymentMethod: PaymentMethod;
  /** true cuando el medio de pago se asumió por defecto (no se dictó). */
  paymentMethodInferred?: boolean;
  entryType?: SaleEntryType;
  operationType?: VoiceOperationType;
  customerName?: string;
  customerKey?: string;
  supplierName?: string;
  comprobante?: string;
  envaseTipo?: string;
  rawTranscript?: string;
  correctedByUser?: boolean;
  confianza?: number;
}

export type UsageProviderId = 'cloudflare' | 'groq' | 'meta';

export interface UsageMetricView {
  id: string;
  label: string;
  used: number;
  limit: number | null;
  unit: string;
  resetAt: string | null;
  resetLabel: string;
  approximate?: boolean;
  perInvocation?: boolean;
  detail?: string;
  note?: string;
}

export interface UsageProviderView {
  id: UsageProviderId;
  name: string;
  source: string;
  available: boolean;
  status: 'ok' | 'warning' | 'critical' | 'unknown';
  notes: string[];
  metrics: UsageMetricView[];
}

export interface UsageOverview {
  generatedAt: string;
  day: string;
  month: string;
  monthlyCostUsd: number;
  costNote: string;
  providers: UsageProviderView[];
}

export interface ArcaWaitlistEntry {
  cuit: string;
  condicionIva: string;
  puntoVenta: number;
  contactEmail: string;
  submittedAt: string;
}

export type NotificationCategory =
  | 'sale'
  | 'supplier'
  | 'fiado'
  | 'team'
  | 'alert';

export type NotificationTargetTab =
  | 'overview'
  | 'sales'
  | 'cash'
  | 'stock'
  | 'assistant'
  | 'plans'
  | 'whatsapp'
  | 'notifications'
  | 'users';

export interface AppNotification {
  id: string;
  tenantId: string;
  title: string;
  body: string;
  category: NotificationCategory;
  read: boolean;
  targetTab: NotificationTargetTab;
  amountLabel?: string;
  createdAt: string;
}
