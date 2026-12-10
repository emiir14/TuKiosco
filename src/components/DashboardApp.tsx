import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
} from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Bell,
  BookOpen,
  Bot,
  Calculator,
  CheckCircle2,
  ChevronRight,
  Clock,
  CreditCard,
  Download,
  FileSpreadsheet,
  Gift,
  Headphones,
  Layers,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  Mic,
  MicOff,
  Package,
  PackageCheck,
  PanelLeft,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Store,
  Trash2,
  TrendingUp,
  UserCog,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import {
  SALE_SOURCE_LABELS,
  SETTLE_PAYMENT_METHODS,
  computeFiadoAccounts,
  computeFrequentQuickItems,
  computePeriodMetrics,
  filterSalesByTimeRange,
  formatARS,
  getTimeRangeBounds,
  isActualSaleItem,
  toLocalDateInputValue,
  type FrequentQuickItem,
  type SettlePaymentMethod,
  type TimeRangePreset,
} from '../lib/analytics';
import { countUnreadNotifications } from '../lib/notifications';
import {
  canDeleteSaleItem,
  canEditSaleItem,
  isTenantSubscriptionPaused,
} from '../lib/permissions';
import {
  DEFAULT_SUMMARY_VISIBILITY,
  getSummaryStorageKey,
  sanitizeSummaryVisibility,
  type SummaryVisibilityConfig,
  type SummaryWidgetId,
} from '../lib/summaryConfig';
import {
  buildOperationIdempotencyKey,
  buildOpSignature,
  computeShortHashHex,
  isRecentClientDuplicate,
  listQueuedAudioJobs,
  removeQueuedAudioJob,
  upsertQueuedAudioJob,
  type QueuedAudioJob,
} from '../lib/offlineAudioQueue';
import {
  decodeAndPreprocessBlob,
  DEFAULT_MAX_CHUNK_BYTES,
  linearToDbfs,
  MAX_RECORDING_SECONDS,
  playEndCaptureFeedback,
} from '../lib/voiceAudio';
import {
  DEFAULT_KIOSCO_VOICE_CONFIG,
  mergeChunkTranscripts,
  structuredOpToParsedDraft,
} from '../lib/voicePostprocess';
import {
  buildQuickItemDraftOperation,
  computePendingCashTotal,
  type CounterPaymentMethod,
} from '../lib/counterMode';
import type { ThemeId } from '../lib/themes';
import {
  calculatePlanPricing,
  formatPlanPriceArs,
  getBillingCycleOption,
  getPlanDefinition,
  hasPlanCapability,
  normalizeBillingCycle,
  normalizePlanTier,
} from '../lib/plans';
import {
  detectNewNotifications,
  getBrowserAlertsEnabled,
  getBrowserNotificationPermission,
  getNotificationSoundEnabled,
  initNotificationAudioUnlock,
  playNotificationChime,
  requestBrowserNotificationPermission,
  setBrowserAlertsEnabled as persistBrowserAlertsEnabled,
  setNotificationSoundEnabled,
  showNativeBrowserNotification,
  type BrowserNotificationPermissionState,
} from '../lib/notificationAlerts';
import { BankTransferCard } from './BankTransferCard';
import { BotAssistantPanel } from './BotAssistantPanel';
import { ChangeCalculatorModal } from './ChangeCalculatorModal';
import { CounterModePanel } from './CounterModePanel';
import { FloatingBotWidget } from './FloatingBotWidget';
import { NotificationBellPopover, NotificationsPage } from './NotificationsCenter';
import { CashReconciliationPanel } from './CashReconciliationPanel';
import { NotificationToasts } from './NotificationToasts';
import { PlansModule } from './PlansModule';
import { SalesCharts } from './SalesCharts';
import { SalesTablesView } from './SalesTablesView';
import { StockModulePanel } from './StockModulePanel';
import { SummaryConfigurator } from './SummaryConfigurator';
import { UsersPanel } from './UsersPanel';
import {
  UndoRecentConfirmBanner,
  VoiceConfirmationCards,
} from './VoiceConfirmationCards';
import {
  VoiceSettingsPanel,
  type VoiceSettingsSection,
} from './VoiceSettingsPanel';
import { Button } from './ui/Button';
import { CompactFilterBar } from './ui/CompactFilterBar';
import { Modal } from './ui/Modal';
import {
  AlertBanner,
  Badge,
  Card,
  FieldLabel,
  Input,
  Select,
  Textarea,
} from './ui/Surface';
import { ThemeSelector } from './ui/ThemeSelector';
import { ThemeToggle } from './ui/ThemeToggle';
import type {
  AppNotification,
  AuthSession,
  BillingCycle,
  CashMovement,
  CashPanelData,
  CashSession,
  KioscoVoiceConfig,
  PaymentMethod,
  PlanTier,
  ProductCategory,
  SaleItem,
  StockDeductionSummary,
  StructuredVoiceOperation,
  TenantInfo,
  TenantProfile,
  UserRole,
  VoiceUsageSummary,
} from '../types';

export type DashboardTab =
  | 'overview'
  | 'sales'
  | 'counter'
  | 'cash'
  | 'stock'
  | 'assistant'
  | 'notifications'
  | 'users'
  | 'arca'
  | 'referrals'
  | 'plans'
  | 'subscription'
  | 'settings';

interface DashboardAppProps {
  session: AuthSession;
  darkMode: boolean;
  activeTheme: ThemeId;
  onToggleTheme: (e?: MouseEvent<HTMLButtonElement>) => void;
  onSelectTheme: (theme: ThemeId, origin?: { clientX: number; clientY: number }) => void;
  onSessionChange: (next: AuthSession) => void;
  onLogout: () => void;
  onOpenLegal: (tab: 'terms' | 'privacy') => void;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el bloque de audio'));
    reader.readAsDataURL(blob);
  });
}

export function DashboardApp({
  session,
  darkMode,
  activeTheme,
  onToggleTheme,
  onSelectTheme,
  onSessionChange,
  onLogout,
  onOpenLegal,
}: DashboardAppProps) {
  const prefersReducedMotion = useReducedMotion();
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [settingsSection, setSettingsSection] = useState<'resumen' | VoiceSettingsSection>('resumen');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [sales, setSales] = useState<SaleItem[]>([]);
  const [loadingSales, setLoadingSales] = useState(true);
  const [profiles, setProfiles] = useState<TenantProfile[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [toastNotifications, setToastNotifications] = useState<AppNotification[]>([]);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => getNotificationSoundEnabled());
  const [browserAlertsEnabled, setBrowserAlertsEnabled] = useState<boolean>(() =>
    getBrowserAlertsEnabled()
  );
  const [browserPermission, setBrowserPermission] =
    useState<BrowserNotificationPermissionState>(() => getBrowserNotificationPermission());
  const [syncActive, setSyncActive] = useState(false);
  const [salesHistoryLoading, setSalesHistoryLoading] = useState(false);
  const [salesHistoryComplete, setSalesHistoryComplete] = useState(false);
  const [stockRefreshSignal, setStockRefreshSignal] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const syncVersionRef = useRef<string>('');
  const seenNotificationIdsRef = useRef<Set<string>>(new Set());
  const notifHydratedRef = useRef(false);
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const browserAlertsEnabledRef = useRef(browserAlertsEnabled);
  browserAlertsEnabledRef.current = browserAlertsEnabled;

  const isPaused = isTenantSubscriptionPaused(session.tenant);

  // Summary configurator state (persisted per tenant + profile)
  const [summaryVisibility, setSummaryVisibility] = useState<SummaryVisibilityConfig>(() => {
    try {
      const saved = window.localStorage.getItem(
        getSummaryStorageKey(session.tenant.id, session.profile.id)
      );
      return saved ? sanitizeSummaryVisibility(JSON.parse(saved)) : { ...DEFAULT_SUMMARY_VISIBILITY };
    } catch {
      return { ...DEFAULT_SUMMARY_VISIBILITY };
    }
  });

  // Subscription & Backup state
  const [subUpdating, setSubUpdating] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [subFeedback, setSubFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(
        getSummaryStorageKey(session.tenant.id, session.profile.id)
      );
      setSummaryVisibility(
        saved ? sanitizeSummaryVisibility(JSON.parse(saved)) : { ...DEFAULT_SUMMARY_VISIBILITY }
      );
    } catch {
      setSummaryVisibility({ ...DEFAULT_SUMMARY_VISIBILITY });
    }
  }, [session.tenant.id, session.profile.id]);

  // Scroll to top when switching dashboard tabs
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [activeTab]);

  // Enforce strict Owner-only lock if active role switches to operador
  useEffect(() => {
    if (
      session.profile.role !== 'owner' &&
      (activeTab === 'users' ||
        activeTab === 'arca' ||
        activeTab === 'referrals' ||
        activeTab === 'plans' ||
        activeTab === 'subscription')
    ) {
      setActiveTab('overview');
    }
  }, [session.profile.role, activeTab]);

  // Prime Web Audio unlock on first interaction, track permission changes & SW click routing safely
  useEffect(() => {
    const cleanupAudio = initNotificationAudioUnlock();
    const syncPermission = () => setBrowserPermission(getBrowserNotificationPermission());
    syncPermission();
    window.addEventListener('focus', syncPermission);

    const onSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; targetTab?: string } | null;
      if (data?.type !== 'TUKIOSCO_OPEN_NOTIF_TAB' || !data.targetTab) return;
      const requested = data.targetTab as DashboardTab;
      const validTabs: DashboardTab[] = [
        'overview',
        'sales',
        'counter',
        'stock',
        'assistant',
        'notifications',
        'users',
        'arca',
        'referrals',
        'plans',
        'subscription',
        'settings',
      ];
      if (!validTabs.includes(requested)) return;
      if (
        sessionRef.current.profile.role !== 'owner' &&
        (requested === 'users' ||
          requested === 'arca' ||
          requested === 'referrals' ||
          requested === 'plans' ||
          requested === 'subscription')
      ) {
        setActiveTab('notifications');
        return;
      }
      setActiveTab(requested);
    };

    const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
    sw?.addEventListener?.('message', onSwMessage);

    return () => {
      cleanupAudio();
      window.removeEventListener('focus', syncPermission);
      sw?.removeEventListener?.('message', onSwMessage);
    };
  }, []);

  // Reset seen notification baseline when switching tenant accounts
  useEffect(() => {
    seenNotificationIdsRef.current.clear();
    notifHydratedRef.current = false;
    setToastNotifications([]);
  }, [session.tenant.id]);

  // Close mobile administration drawer with Escape and lock background scroll
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  // Voice Settings, Telemetry & Quota state
  const [voiceConfig, setVoiceConfig] = useState<KioscoVoiceConfig>(DEFAULT_KIOSCO_VOICE_CONFIG);
  const [voiceUsage, setVoiceUsage] = useState<VoiceUsageSummary>({
    totalOps: 0,
    correctedOps: 0,
    totalAudioSeconds: 0,
    todayAudioSeconds: 0,
    estimatedCostMonthUsd: 0,
    estimatedCostTodayUsd: 0,
    recentLogs: [],
  });
  const [groqConfigured, setGroqConfigured] = useState(true);
  const [quotaBanner, setQuotaBanner] = useState<string | null>(null);
  const fmt = (amount: number) => formatARS(amount, voiceConfig.currency);

  // Quick Text / Push-to-Talk Audio Capture state
  const [textInput, setTextInput] = useState('');
  const [submittingSale, setSubmittingSale] = useState(false);
  const [processingAudio, setProcessingAudio] = useState(false);
  const [captureFeedback, setCaptureFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // 1-Click Mic Recorder + Live RMS Meter state (3-min hard cap, NO VAD)
  const [isOpeningMic, setIsOpeningMic] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [micLevelPct, setMicLevelPct] = useState(0);
  const [lowLevelWarning, setLowLevelWarning] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const isOpeningMicRef = useRef<boolean>(false);
  const pendingStopOnStartRef = useRef<boolean>(false);
  const recordingStartedAtRef = useRef<number>(0);
  const meterFrameRef = useRef<number | null>(null);
  const meterAudioCtxRef = useRef<AudioContext | null>(null);

  // Modo Mostrador (quick box frequent items -> prepares draft for confirmation)
  const [counterPaymentMethod, setCounterPaymentMethod] =
    useState<CounterPaymentMethod>('Efectivo');

  // Pending Human Confirmation Cards (NO unconfirmed DB saves)
  const [pendingOps, setPendingOps] = useState<StructuredVoiceOperation[]>([]);
  const [pendingRawTranscript, setPendingRawTranscript] = useState('');
  const [pendingSource, setPendingSource] = useState<'web_audio' | 'web_texto' | 'manual'>('web_audio');
  const [pendingVoiceMeta, setPendingVoiceMeta] = useState<{
    model?: string;
    audioSeconds?: number;
    latencyMs?: number;
    estimatedCostUsd?: number;
    audioHash?: string;
  }>({});
  const [pendingCorrectedByUser, setPendingCorrectedByUser] = useState(false);
  const [pendingQueueJobId, setPendingQueueJobId] = useState<string | null>(null);

  // Offline / Error Queue (IndexedDB) + 10s Undo + 60s Duplicate Guard + Consent Modal
  const [queuedJobs, setQueuedJobs] = useState<QueuedAudioJob[]>([]);
  const queuedJobsRef = useRef<QueuedAudioJob[]>([]);
  queuedJobsRef.current = queuedJobs;
  const processQueuedAudioJobRef = useRef<(job: QueuedAudioJob) => Promise<void>>(async () => {});
  const [showQueueModal, setShowQueueModal] = useState(false);
  const [recentUndoBatch, setRecentUndoBatch] = useState<{
    items: Array<{ id: string; label: string }>;
    expiresAtMs: number;
  } | null>(null);
  const recentSignaturesRef = useRef<Map<string, number>>(new Map());
  const [managingCustomer, setManagingCustomer] = useState<{
    customerName: string;
    customerKey: string;
  } | null>(null);
  const [renameCustomerInput, setRenameCustomerInput] = useState('');
  const [customerPrivacyResult, setCustomerPrivacyResult] = useState<string | null>(null);

  // Sales Ledger Inline Edit & Quick Actions
  const [settlingFiadoId, setSettlingFiadoId] = useState<string | null>(null);
  const [returningEnvaseId, setReturningEnvaseId] = useState<string | null>(null);
  const [editingSale, setEditingSale] = useState<SaleItem | null>(null);
  const [editDraft, setEditDraft] = useState<{
    productName: string;
    category: ProductCategory;
    quantity: number;
    unitPrice: number;
    paymentMethod: PaymentMethod;
  } | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  // Quick Guide, Change Calculator & 24/7 Support
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [showChangeCalcModal, setShowChangeCalcModal] = useState(false);
  const pendingCashTotal = useMemo(() => computePendingCashTotal(pendingOps), [pendingOps]);

  // Resumen time filter state
  const [timePreset, setTimePreset] = useState<TimeRangePreset>('today');
  const [customFrom, setCustomFrom] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return toLocalDateInputValue(d.getTime());
  });
  const [customTo, setCustomTo] = useState<string>(() => toLocalDateInputValue(Date.now()));

  // ARCA interactive preview/simulation state (Próximamente)
  const [arcaTaxMode, setArcaTaxMode] = useState<'monotributo' | 'responsable'>('monotributo');
  const [arcaPointOfSale, setArcaPointOfSale] = useState<string>('0003');
  const [arcaDocType, setArcaDocType] = useState<'C' | 'B' | 'NC'>('C');
  const [arcaReceiverName, setArcaReceiverName] = useState<string>('Consumidor Final');
  const [arcaReceiverDoc, setArcaReceiverDoc] = useState<string>('');
  const [arcaSourceMode, setArcaSourceMode] = useState<'single_sale' | 'period_bundle'>('single_sale');
  const [arcaSelectedSaleId, setArcaSelectedSaleId] = useState<string>('');
  const [arcaPreviewSeq, setArcaPreviewSeq] = useState<number>(142);
  const [arcaGeneratedAt, setArcaGeneratedAt] = useState<string | null>(null);
  const [supportConfig, setSupportConfig] = useState<{
    whatsappDigits: string;
    supportEmail: string;
  }>({
    whatsappDigits: '',
    supportEmail: 'emirderespaldo@gmail.com',
  });
  const [supportSubject, setSupportSubject] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportSending, setSupportSending] = useState(false);
  const [supportFeedback, setSupportFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 20000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoadingSales(true);
      try {
        const [salesRes, profilesRes, notifRes, supRes, voiceRes, idbJobs] = await Promise.all([
          fetch('/api/sales', {
            headers: { Authorization: `Bearer ${session.token}` },
          }),
          fetch('/api/tenants/profiles', {
            headers: { Authorization: `Bearer ${session.token}` },
          }),
          fetch('/api/notifications', {
            headers: { Authorization: `Bearer ${session.token}` },
          }),
          fetch('/api/support/config'),
          fetch('/api/tenant/voice-settings', {
            headers: { Authorization: `Bearer ${session.token}` },
          }),
          listQueuedAudioJobs(session.tenant.id),
        ]);

        if (!cancelled && salesRes.ok) {
          const data = (await salesRes.json()) as { items?: SaleItem[] };
          setSales(data.items || []);
          setSyncActive(true);
        }
        if (!cancelled && profilesRes.ok) {
          const data = (await profilesRes.json()) as { profiles?: TenantProfile[] };
          setProfiles(data.profiles || []);
        }
        if (!cancelled && notifRes.ok) {
          const data = (await notifRes.json()) as {
            notifications?: AppNotification[];
          };
          applyIncomingNotifications(data.notifications || [], true);
        }
        if (!cancelled && supRes.ok) {
          const data = (await supRes.json()) as {
            whatsappDigits?: string;
            supportEmail?: string;
          };
          setSupportConfig({
            whatsappDigits: data.whatsappDigits || '',
            supportEmail: data.supportEmail || 'emirderespaldo@gmail.com',
          });
        }
        if (!cancelled && voiceRes.ok) {
          const vData = (await voiceRes.json()) as {
            config?: KioscoVoiceConfig;
            usage?: VoiceUsageSummary;
            groqConfigured?: boolean;
          };
          if (vData.config) setVoiceConfig(vData.config);
          if (vData.usage) setVoiceUsage(vData.usage);
          setGroqConfigured(Boolean(vData.groqConfigured));
        }
        if (!cancelled) {
          setQueuedJobs(idbJobs);
          const ready = idbJobs.find((j) => j.status === 'ready_review' && j.operations?.length);
          if (ready && ready.operations) {
            setPendingOps(ready.operations);
            setPendingRawTranscript(ready.transcript || '');
            setPendingSource('web_audio');
            setPendingQueueJobId(ready.id);
            setPendingVoiceMeta({ audioHash: ready.audioHash, audioSeconds: ready.durationSeconds });
          }
        }
      } finally {
        if (!cancelled) setLoadingSales(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [session.token, session.tenant.id]);

  // Stateless foreground sync for Cloudflare Workers & D1 (zero persistent sockets/Durable Objects)
  useEffect(() => {
    syncVersionRef.current = '';
    let cancelled = false;
    let inFlight = false;

    const runSync = async () => {
      if (cancelled || inFlight) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      inFlight = true;
      try {
        const versionQs = syncVersionRef.current
          ? `?v=${encodeURIComponent(syncVersionRef.current)}`
          : '';
        const res = await fetch(`/api/sync${versionQs}`, {
          headers: { Authorization: `Bearer ${session.token}` },
        });
        if (!res.ok) {
          if (!cancelled && res.status >= 500) setSyncActive(false);
          return;
        }
        const data = (await res.json()) as {
          unchanged?: boolean;
          version?: string;
          tenant?: TenantInfo;
          sales?: SaleItem[];
          notifications?: AppNotification[];
          windowStart?: string;
          truncated?: boolean;
        };
        if (cancelled) return;
        setSyncActive(true);
        if (data.version) {
          syncVersionRef.current = data.version;
        }
        if (data.unchanged) return;
        if (Array.isArray(data.sales)) {
          const incoming = data.sales;
          const windowStartMs = data.windowStart ? Date.parse(data.windowStart) : NaN;
          setSales((prev) => {
            // Sync only refreshes the recent window. Keep older rows already
            // loaded (e.g. full history / older open fiado) so they are not
            // dropped on every 45 s refresh. Deletions inside the window are
            // handled because the whole window is replaced by `incoming`.
            if (!Number.isFinite(windowStartMs) || prev.length === 0) {
              return incoming;
            }
            const incomingIds = new Set(incoming.map((s) => s.id));
            const keptOlder = prev.filter(
              (s) =>
                Date.parse(s.createdAt) < windowStartMs && !incomingIds.has(s.id)
            );
            return keptOlder.length > 0 ? [...incoming, ...keptOlder] : incoming;
          });
        }
        if (Array.isArray(data.notifications)) {
          applyIncomingNotifications(data.notifications, false);
        }
        if (data.tenant) {
          const prevTenant = sessionRef.current.tenant;
          if (
            prevTenant.subscriptionStatus !== data.tenant.subscriptionStatus ||
            prevTenant.whatsappActivated !== data.tenant.whatsappActivated ||
            prevTenant.referralBonusMonths !== data.tenant.referralBonusMonths ||
            prevTenant.whatsappPhone !== data.tenant.whatsappPhone
          ) {
            onSessionChange({
              ...sessionRef.current,
              tenant: data.tenant,
            });
          }
        }
      } catch {
        if (!cancelled) setSyncActive(false);
      } finally {
        inFlight = false;
      }
    };

    // 45 s keeps WhatsApp/web updates fresh while cutting Workers requests and
    // D1 reads ~4.5x versus the old 10 s poll. Own saves already update state
    // locally, and focus/visibility changes trigger an immediate sync.
    const intervalId = window.setInterval(() => {
      void runSync();
    }, 45_000);

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        void runSync();
      }
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
      setSyncActive(false);
    };
  }, [session.token]);

  useEffect(() => {
    if (!isRecording) {
      setRecordingSeconds(0);
      return;
    }
    const id = setInterval(() => {
      setRecordingSeconds((s) => {
        const next = s + 1;
        if (next >= MAX_RECORDING_SECONDS) {
          stopAudioRecording();
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [isRecording]);

  // Clean up mic analyzer and auto-retry queued jobs when browser comes back online
  useEffect(() => {
    const handleOnline = () => {
      const retryable = queuedJobsRef.current.filter(
        (j) => j.status === 'pending' || j.status === 'error_retry'
      );
      if (retryable.length > 0) {
        void processQueuedAudioJobRef.current(retryable[0]);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
      if (meterFrameRef.current !== null) {
        cancelAnimationFrame(meterFrameRef.current);
      }
      meterAudioCtxRef.current?.close().catch(() => {});
    };
  }, []);

  // PC keyboard shortcuts in Modo Mostrador: Space / F2 for voice dictation, Enter to confirm pending cards
  const counterShortcutsRef = useRef({
    canUse: false,
    isRecording: false,
    isOpeningMic: false,
    processingAudio: false,
    submittingSale: false,
    textInputEmpty: true,
    hasConfirmableOps: false,
    toggleDictation: () => {},
    confirmPending: () => {},
  });

  counterShortcutsRef.current = {
    canUse:
      activeTab === 'counter' &&
      !isPaused &&
      !mobileMenuOpen &&
      !editingSale &&
      !showGuideModal &&
      !showSupportModal &&
      !showQueueModal &&
      !showChangeCalcModal &&
      !managingCustomer,
    isRecording,
    isOpeningMic,
    processingAudio,
    submittingSale,
    textInputEmpty: textInput.trim().length === 0,
    hasConfirmableOps:
      pendingOps.length > 0 &&
      !pendingOps.some((op) => op.faltantes.length > 0),
    toggleDictation: () => {
      if (isRecording || isOpeningMicRef.current) {
        stopAudioRecording();
      } else if (!processingAudio && !submittingSale) {
        void startAudioRecording();
      }
    },
    confirmPending: () => {
      if (
        pendingOps.length > 0 &&
        !pendingOps.some((op) => op.faltantes.length > 0) &&
        !submittingSale &&
        !processingAudio &&
        !isRecording &&
        !isOpeningMicRef.current
      ) {
        void handleConfirmOperations(pendingOps);
      }
    },
  };

  useEffect(() => {
    const handleCounterKeyDown = (e: KeyboardEvent) => {
      const state = counterShortcutsRef.current;
      if (!state.canUse || e.repeat || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      if (document.querySelector('[role="dialog"]')) {
        return;
      }

      const target = e.target as HTMLElement | null;

      if (e.key === 'F2') {
        if (!state.processingAudio && !state.submittingSale) {
          e.preventDefault();
          state.toggleDictation();
        }
        return;
      }

      if (e.code === 'Space' || e.key === ' ') {
        if (e.shiftKey) return;
        const isMicButton = Boolean(target?.closest('#counter-mic-button'));
        const isInteractiveOrInput = Boolean(
          target?.closest(
            'input, textarea, select, button, a, [contenteditable="true"], [role="textbox"], [role="button"]'
          )
        );
        if (isInteractiveOrInput && !isMicButton) {
          return;
        }
        if (!state.processingAudio && !state.submittingSale) {
          e.preventDefault();
          state.toggleDictation();
        }
        return;
      }

      if (e.key === 'Enter') {
        if (
          e.shiftKey ||
          !state.hasConfirmableOps ||
          state.submittingSale ||
          state.processingAudio ||
          state.isRecording ||
          state.isOpeningMic
        ) {
          return;
        }
        if (target?.closest('button, a, textarea, select, [role="button"]')) {
          return;
        }
        if (target?.id === 'quick-sale-input' && !state.textInputEmpty) {
          return;
        }
        e.preventDefault();
        state.confirmPending();
      }
    };

    window.addEventListener('keydown', handleCounterKeyDown);
    return () => window.removeEventListener('keydown', handleCounterKeyDown);
  }, []);

  const overviewFilter = useMemo(
    () => ({
      preset: timePreset,
      customFrom,
      customTo,
      nowMs,
    }),
    [timePreset, customFrom, customTo, nowMs]
  );
  const overviewBounds = useMemo(() => getTimeRangeBounds(overviewFilter), [overviewFilter]);
  const overviewSales = useMemo(
    () => filterSalesByTimeRange(sales, overviewFilter),
    [sales, overviewFilter]
  );
  const periodMetrics = useMemo(
    () => computePeriodMetrics(overviewSales, sales),
    [overviewSales, sales]
  );

  const fiadoAccounts = useMemo(() => computeFiadoAccounts(sales), [sales]);
  const frequentQuickItems = useMemo(() => computeFrequentQuickItems(sales, 6), [sales]);
  const arcaSaleOptions = useMemo(
    () => sales.filter(isActualSaleItem).slice(0, 12),
    [sales]
  );
  const arcaActiveSale = useMemo(
    () =>
      arcaSaleOptions.find((s) => s.id === arcaSelectedSaleId) ||
      arcaSaleOptions[0] ||
      null,
    [arcaSaleOptions, arcaSelectedSaleId]
  );
  const unreadNotifCount = useMemo(
    () => countUnreadNotifications(notifications),
    [notifications]
  );
  const whatsappSales = useMemo(
    () => sales.filter((s) => s.source === 'whatsapp_audio' || s.source === 'whatsapp_texto'),
    [sales]
  );

  function dismissToastNotification(id: string) {
    setToastNotifications((prev) => prev.filter((t) => t.id !== id));
  }

  function enqueuePopupAlert(items: AppNotification[]) {
    if (items.length === 0) return;
    setToastNotifications((prev) => {
      const existingIds = new Set(prev.map((t) => t.id));
      const additions = items.filter((item) => !existingIds.has(item.id));
      return [...additions, ...prev].slice(0, 5);
    });
    for (const item of items) {
      window.setTimeout(() => {
        dismissToastNotification(item.id);
      }, 6500);
    }

    const latest = items[0];
    if (soundEnabledRef.current) {
      void playNotificationChime(latest.category);
    }
    if (
      browserAlertsEnabledRef.current &&
      getBrowserNotificationPermission() === 'granted' &&
      (typeof document === 'undefined' || document.visibilityState === 'hidden' || items[0].id.startsWith('test-'))
    ) {
      void showNativeBrowserNotification(latest);
    }
  }

  function applyIncomingNotifications(incoming: AppNotification[], isInitialLoad: boolean) {
    setNotifications(incoming);
    if (isInitialLoad || !notifHydratedRef.current) {
      detectNewNotifications(incoming, seenNotificationIdsRef.current, false);
      notifHydratedRef.current = true;
      return;
    }
    const freshUnread = detectNewNotifications(incoming, seenNotificationIdsRef.current, true);
    if (freshUnread.length > 0) {
      enqueuePopupAlert(freshUnread);
    }
  }

  function handleToggleNotificationSound() {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setNotificationSoundEnabled(next);
    if (next) {
      void playNotificationChime('sale');
    }
  }

  async function handleEnableOrToggleBrowserAlerts() {
    const currentPerm = getBrowserNotificationPermission();
    setBrowserPermission(currentPerm);
    if (currentPerm === 'default') {
      const result = await requestBrowserNotificationPermission();
      setBrowserPermission(result);
      if (result === 'granted') {
        setBrowserAlertsEnabled(true);
        setBrowserAlertsEnabledStateSafe(true);
      }
      return;
    }
    if (currentPerm === 'granted') {
      const next = !browserAlertsEnabled;
      setBrowserAlertsEnabledStateSafe(next);
    }
  }

  function setBrowserAlertsEnabledStateSafe(next: boolean) {
    setBrowserAlertsEnabled(next);
    persistBrowserAlertsEnabled(next);
  }

  function handleTestNotificationAlert() {
    const sample: AppNotification = {
      id: `test-${Date.now()}`,
      tenantId: session.tenant.id,
      category: 'sale',
      title: 'Alerta de prueba · TuKiosco',
      body: 'Así vas a recibir cada nueva venta, cobro de fiado o alerta de stock en tu caja.',
      amountLabel: '$ 3.200',
      targetTab: 'notifications',
      read: false,
      createdAt: new Date().toISOString(),
    };
    enqueuePopupAlert([sample]);
  }

  async function refreshNotifications() {
    try {
      const res = await fetch('/api/notifications', {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { notifications?: AppNotification[] };
        applyIncomingNotifications(data.notifications || [], false);
      }
    } catch {
      // ignore
    }
  }

  async function handleMarkNotificationRead(id: string) {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );
    await fetch(`/api/notifications/${id}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${session.token}` },
    });
  }

  async function handleMarkAllNotificationsRead() {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    await fetch('/api/notifications/read-all', {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.token}` },
    });
  }

  async function handleSwitchDemoRole(nextRole: UserRole) {
    if (!session.tenant.isDemo) return;
    const res = await fetch('/api/auth/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: nextRole }),
    });
    if (res.ok) {
      const nextSession = (await res.json()) as AuthSession;
      onSessionChange(nextSession);
      setEditingSale(null);
      setEditDraft(null);
      setEditError(null);
    }
  }

  function persistSummaryVisibility(next: SummaryVisibilityConfig) {
    const sanitized = sanitizeSummaryVisibility(next);
    setSummaryVisibility(sanitized);
    try {
      window.localStorage.setItem(
        getSummaryStorageKey(session.tenant.id, session.profile.id),
        JSON.stringify(sanitized)
      );
    } catch {
      // ignore storage quota errors
    }
  }

  function handleToggleSummaryWidget(widgetId: SummaryWidgetId) {
    const candidate: SummaryVisibilityConfig = {
      ...summaryVisibility,
      [widgetId]: !summaryVisibility[widgetId],
    };
    if (!Object.values(candidate).some(Boolean)) {
      return;
    }
    persistSummaryVisibility(candidate);
  }

  function handleResetSummaryVisibility() {
    persistSummaryVisibility({ ...DEFAULT_SUMMARY_VISIBILITY });
  }

  async function appendOrSetManualDrafts(
    draftOps: StructuredVoiceOperation[],
    label: string
  ) {
    if (isPaused) {
      setCaptureFeedback({
        type: 'error',
        message: 'Tu servicio está pausado. Descargá tu Excel o renová para seguir cargando ventas.',
      });
      return;
    }
    setCaptureFeedback(null);
    const shouldAppend = pendingOps.length > 0 && pendingSource === 'manual';
    const nextOps = shouldAppend ? [...pendingOps, ...draftOps] : draftOps;
    const nextRaw = shouldAppend
      ? `${pendingRawTranscript} + ${label}`
      : `Modo Mostrador: ${label}`;
    const hash = await computeShortHashHex(`${nextRaw}:${Date.now()}:${Math.random()}`);

    setPendingOps(nextOps);
    setPendingRawTranscript(nextRaw);
    setPendingSource('manual');
    setPendingVoiceMeta({ audioHash: hash });
    setPendingCorrectedByUser(false);
    setPendingQueueJobId(null);
  }

  function handlePrepareQuickItemDraft(item: FrequentQuickItem) {
    const op = buildQuickItemDraftOperation(item, counterPaymentMethod);
    void appendOrSetManualDrafts([op], `1x ${item.productName}`);
  }

  async function handleTextSubmit(e: FormEvent) {
    e.preventDefault();
    if (isPaused) {
      setCaptureFeedback({
        type: 'error',
        message: 'Tu servicio está pausado. Descargá tu Excel o renová para seguir operando.',
      });
      return;
    }
    const clean = textInput.trim();
    if (!clean) return;
    setSubmittingSale(true);
    setCaptureFeedback(null);
    try {
      const res = await fetch('/api/sales/parse-text', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({ text: clean }),
      });
      const data = (await res.json()) as {
        error?: string;
        operations?: StructuredVoiceOperation[];
      };
      if (!res.ok) {
        setCaptureFeedback({
          type: 'error',
          message: data.error || 'No se pudo analizar lo que escribiste.',
        });
        return;
      }
      const ops = (data.operations || []) as StructuredVoiceOperation[];
      if (ops.length === 0) {
        setCaptureFeedback({
          type: 'error',
          message:
            'No detectamos una operación clara. Probá por ejemplo: "2 cocas a 1800 efectivo" o "fiado a Marta".',
        });
        return;
      }
      const textHash = await computeShortHashHex(clean);
      setPendingOps(ops);
      setPendingRawTranscript(clean);
      setPendingSource('web_texto');
      setPendingVoiceMeta({ audioHash: textHash });
      setPendingCorrectedByUser(false);
      setPendingQueueJobId(null);
      setTextInput('');
    } catch {
      setCaptureFeedback({
        type: 'error',
        message: 'Error de conexión al analizar la frase.',
      });
    } finally {
      setSubmittingSale(false);
    }
  }

  async function updateQueueJobState(job: QueuedAudioJob) {
    await upsertQueuedAudioJob(job);
    setQueuedJobs((prev) => {
      const idx = prev.findIndex((j) => j.id === job.id);
      if (idx === -1) return [...prev, job];
      const next = [...prev];
      next[idx] = job;
      return next;
    });
  }

  async function deleteQueueJobState(jobId: string) {
    await removeQueuedAudioJob(jobId);
    setQueuedJobs((prev) => prev.filter((j) => j.id !== jobId));
  }

  async function processQueuedAudioJob(
    initialJob: QueuedAudioJob,
    retry413Count: number = 0
  ): Promise<void> {
    setProcessingAudio(true);
    const workingJob: QueuedAudioJob = {
      ...initialJob,
      status: 'transcribing',
      attempts: initialJob.attempts + 1,
    };
    await updateQueueJobState(workingJob);

    try {
      const preprocessed = await decodeAndPreprocessBlob(workingJob.blob, {
        maxChunkBytes: workingJob.maxChunkBytes,
      });

      if (preprocessed.isSilentOrMuted) {
        await deleteQueueJobState(workingJob.id);
        setCaptureFeedback({
          type: 'error',
          message:
            'El audio parece mudo o muy bajito. Acercate al micrófono y volvé a dictar.',
        });
        return;
      }

      if (preprocessed.isTooShort || preprocessed.chunks.length === 0) {
        await deleteQueueJobState(workingJob.id);
        setCaptureFeedback({
          type: 'error',
          message:
            'Audio demasiado corto (< 0,6 s). Esperá a ver "Grabando" al hablar o usá un atajo de 1 clic.',
        });
        return;
      }

      if (preprocessed.trimmedDurationSeconds > 0) {
        workingJob.durationSeconds = Math.round(preprocessed.trimmedDurationSeconds * 10) / 10;
      }

      const rawParts: Array<{ text: string; durationSec: number }> = [];
      const cleanedParts: Array<{ text: string; durationSec: number }> = [];
      let totalAudioSec = 0;
      let totalLatencyMs = 0;
      let totalCostUsd = 0;
      let lastModel = 'whisper-large-v3-turbo';
      let lastOps: StructuredVoiceOperation[] = [];

      for (let i = 0; i < preprocessed.chunks.length; i++) {
        const chunk = preprocessed.chunks[i];
        const base64Wav = await blobToBase64(chunk.wavBlob);
        const rollingTail = cleanedParts
          .map((p) => p.text)
          .join(' ')
          .slice(-650);

        let chunkDone = false;
        let transientTry = 0;

        while (!chunkDone) {
          try {
            const res = await fetch('/api/transcribe', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${sessionRef.current.token}`,
              },
              body: JSON.stringify({
                audioBase64: base64Wav,
                mimeType: 'audio/wav',
                rollingTail,
                audioSeconds: chunk.durationSeconds,
                extractOperations: preprocessed.chunks.length === 1,
              }),
            });

            const data = (await res.json().catch(() => ({}))) as {
              error?: string;
              code?: string;
              resetAt?: string;
              rawText?: string;
              cleanedText?: string;
              audioSeconds?: number;
              latencyMs?: number;
              estimatedCostUsd?: number;
              model?: string;
              usage?: VoiceUsageSummary;
              operations?: StructuredVoiceOperation[];
              quotaStatus?: {
                warning90?: boolean;
                warning70?: boolean;
                dailyPct?: number;
                monthlyPct?: number;
              };
            };

            if (res.status === 401 || res.status === 403) {
              await updateQueueJobState({
                ...workingJob,
                status: 'error_auth',
                lastError: data.error || 'Tu sesión venció. Volvé a iniciar sesión sin perder el audio.',
              });
              setCaptureFeedback({
                type: 'error',
                message: 'Tu sesión venció. El audio quedó guardado en la cola local.',
              });
              return;
            }

            if (res.status === 413) {
              if (retry413Count === 0 && workingJob.maxChunkBytes > 900_000) {
                const smallerJob: QueuedAudioJob = {
                  ...workingJob,
                  maxChunkBytes: Math.max(900_000, Math.floor(workingJob.maxChunkBytes / 2)),
                  attempts: Math.max(0, workingJob.attempts - 1),
                };
                await updateQueueJobState(smallerJob);
                await processQueuedAudioJob(smallerJob, 1);
                return;
              }
              await updateQueueJobState({
                ...workingJob,
                status: 'error_too_large',
                lastError: data.error || 'El bloque supera el tamaño máximo permitido.',
              });
              setCaptureFeedback({
                type: 'error',
                message: 'El audio es demasiado grande para un bloque. Quedó guardado en pendientes.',
              });
              return;
            }

            if (res.status === 429) {
              await updateQueueJobState({
                ...workingJob,
                status: 'error_quota',
                rateLimitResetAt: data.resetAt,
                lastError: data.error || 'Límite o presupuesto de Groq alcanzado.',
              });
              setQuotaBanner(
                data.error ||
                  'Límite temporal o de presupuesto alcanzado. El audio quedó a salvo en tu cola.'
              );
              setCaptureFeedback({
                type: 'error',
                message: data.error || 'Cupo agotado por el momento. Audio guardado en pendientes.',
              });
              return;
            }

            if (res.status === 503 && data.code === 'GROQ_API_KEY_MISSING') {
              await updateQueueJobState({
                ...workingJob,
                status: 'error_missing_key',
                lastError: data.error || 'Falta configurar GROQ_API_KEY en el servidor.',
              });
              setGroqConfigured(false);
              setCaptureFeedback({
                type: 'error',
                message:
                  'Falta GROQ_API_KEY en el servidor. Tu audio quedó guardado en pendientes.',
              });
              return;
            }

            if (!res.ok) {
              throw new Error(data.error || `HTTP ${res.status}`);
            }

            if (data.rawText) {
              rawParts.push({
                text: String(data.rawText),
                durationSec: Number(data.audioSeconds) || chunk.durationSeconds,
              });
            }
            if (data.cleanedText) {
              cleanedParts.push({
                text: String(data.cleanedText),
                durationSec: Number(data.audioSeconds) || chunk.durationSeconds,
              });
            }
            totalAudioSec += Number(data.audioSeconds) || chunk.durationSeconds;
            totalLatencyMs += Number(data.latencyMs) || 0;
            totalCostUsd += Number(data.estimatedCostUsd) || 0;
            if (data.model) lastModel = String(data.model);
            if (data.usage) setVoiceUsage(data.usage);
            if (Array.isArray(data.operations)) lastOps = data.operations;

            if (data.quotaStatus?.warning90) {
              setQuotaBanner(
                `Atención: ya alcanzaste el ${Math.max(
                  data.quotaStatus.dailyPct || 0,
                  data.quotaStatus.monthlyPct || 0
                )}% de tu presupuesto de voz.`
              );
            } else if (data.quotaStatus?.warning70) {
              setQuotaBanner(
                `Aviso: llevás usado el ${Math.max(
                  data.quotaStatus.dailyPct || 0,
                  data.quotaStatus.monthlyPct || 0
                )}% de tu cupo de voz.`
              );
            }

            chunkDone = true;
          } catch (err) {
            transientTry++;
            if (transientTry >= 3) {
              await updateQueueJobState({
                ...workingJob,
                status: 'error_retry',
                lastError:
                  err instanceof Error
                    ? err.message
                    : 'Sin conexión con Groq. Reintentá desde pendientes.',
              });
              setCaptureFeedback({
                type: 'error',
                message:
                  'No pudimos conectar con Groq tras 3 intentos. Tu audio quedó guardado en la cola local.',
              });
              return;
            }
            await new Promise((r) => setTimeout(r, 1200 * transientTry));
          }
        }
      }

      const mergedRaw = mergeChunkTranscripts(rawParts);
      const mergedClean = mergeChunkTranscripts(cleanedParts);

      if (!mergedClean.trim()) {
        await deleteQueueJobState(workingJob.id);
        setCaptureFeedback({
          type: 'error',
          message: 'No escuchamos palabras claras en ese audio. Probá dictar más cerca.',
        });
        return;
      }

      if (preprocessed.chunks.length > 1 || lastOps.length === 0) {
        const parseRes = await fetch('/api/sales/parse-text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${sessionRef.current.token}`,
          },
          body: JSON.stringify({ text: mergedClean }),
        });
        if (parseRes.ok) {
          const parsedData = (await parseRes.json()) as {
            operations?: StructuredVoiceOperation[];
          };
          if (Array.isArray(parsedData.operations)) {
            lastOps = parsedData.operations;
          }
        }
      }

      const readyJob: QueuedAudioJob = {
        ...workingJob,
        status: 'ready_review',
        transcript: mergedRaw || mergedClean,
        operations: lastOps,
        lastError: undefined,
      };
      await updateQueueJobState(readyJob);

      setPendingOps(lastOps);
      setPendingRawTranscript(mergedRaw || mergedClean);
      setPendingSource('web_audio');
      setPendingVoiceMeta({
        model: lastModel,
        audioSeconds: Number(totalAudioSec.toFixed(2)),
        latencyMs: totalLatencyMs,
        estimatedCostUsd: Number(totalCostUsd.toFixed(6)),
        audioHash: workingJob.audioHash,
      });
      setPendingCorrectedByUser(false);
      setPendingQueueJobId(workingJob.id);
    } finally {
      setProcessingAudio(false);
    }
  }
  processQueuedAudioJobRef.current = processQueuedAudioJob;

  async function startAudioRecording() {
    if (isPaused) {
      setCaptureFeedback({
        type: 'error',
        message: 'Tu servicio está pausado. Renová para volver a grabar ventas.',
      });
      return;
    }
    if (isRecording || isOpeningMicRef.current || processingAudio) return;

    setCaptureFeedback(null);
    setLowLevelWarning(false);
    setMicLevelPct(0);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCaptureFeedback({
        type: 'error',
        message:
          'Este dispositivo no habilitó el micrófono. Podés escribir la venta o tocar un atajo de tu caja.',
      });
      return;
    }

    isOpeningMicRef.current = true;
    pendingStopOnStartRef.current = false;
    setIsOpeningMic(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      // If user already released/cancelled while hardware mic was opening, abort cleanly
      if (pendingStopOnStartRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        pendingStopOnStartRef.current = false;
        isOpeningMicRef.current = false;
        setIsOpeningMic(false);
        setCaptureFeedback({
          type: 'error',
          message:
            'Se canceló antes de abrir el micrófono. Tocá una vez y esperá a ver "Grabando".',
        });
        return;
      }

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/mp4';

      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];

      // Live RMS input meter (for visual level + "acercate al micrófono")
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const sourceNode = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 1024;
          sourceNode.connect(analyser);
          meterAudioCtxRef.current = ctx;

          const dataArr = new Float32Array(analyser.fftSize);
          let lowFrames = 0;
          const startedAt = performance.now();

          const tickMeter = () => {
            analyser.getFloatTimeDomainData(dataArr);
            let sum = 0;
            for (let i = 0; i < dataArr.length; i++) {
              sum += dataArr[i] * dataArr[i];
            }
            const rms = Math.sqrt(sum / dataArr.length);
            const db = linearToDbfs(rms);
            const pct = Math.max(4, Math.min(100, Math.round(((db + 55) / 55) * 100)));
            setMicLevelPct(pct);

            if (performance.now() - startedAt > 1800) {
              if (db < -42) {
                lowFrames++;
                if (lowFrames > 25) setLowLevelWarning(true);
              } else {
                lowFrames = 0;
                setLowLevelWarning(false);
              }
            }
            meterFrameRef.current = requestAnimationFrame(tickMeter);
          };
          meterFrameRef.current = requestAnimationFrame(tickMeter);
        }
      } catch {
        // Non-blocking meter failure
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        if (meterFrameRef.current !== null) {
          cancelAnimationFrame(meterFrameRef.current);
          meterFrameRef.current = null;
        }
        meterAudioCtxRef.current?.close().catch(() => {});
        meterAudioCtxRef.current = null;
        setMicLevelPct(0);
        setLowLevelWarning(false);
        stream.getTracks().forEach((t) => t.stop());

        const rawBlob = new Blob(chunksRef.current, { type: mimeType });
        const elapsedSec = recordingStartedAtRef.current
          ? Math.max(0.1, Math.round(((Date.now() - recordingStartedAtRef.current) / 1000) * 10) / 10)
          : 1;
        if (rawBlob.size < 256) {
          setCaptureFeedback({
            type: 'error',
            message: 'Grabación demasiado corta. Hablá al menos 1 segundo antes de detener.',
          });
          return;
        }

        void playEndCaptureFeedback();
        const arrayBuf = await rawBlob.arrayBuffer();
        const audioHash = await computeShortHashHex(arrayBuf);
        const newJob: QueuedAudioJob = {
          id: `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          tenantId: sessionRef.current.tenant.id,
          profileId: sessionRef.current.profile.id,
          blob: rawBlob,
          mimeType,
          durationSeconds: elapsedSec,
          audioHash,
          status: 'pending',
          attempts: 0,
          maxChunkBytes: DEFAULT_MAX_CHUNK_BYTES,
          createdAt: new Date().toISOString(),
        };
        await updateQueueJobState(newJob);
        await processQueuedAudioJob(newJob);
      };

      mediaRecorderRef.current = recorder;
      recordingStartedAtRef.current = Date.now();
      recorder.start(250);
      isOpeningMicRef.current = false;
      setIsOpeningMic(false);
      setIsRecording(true);
    } catch {
      isOpeningMicRef.current = false;
      pendingStopOnStartRef.current = false;
      setIsOpeningMic(false);
      setCaptureFeedback({
        type: 'error',
        message: 'No pudimos abrir el micrófono. Verificá los permisos del navegador.',
      });
    }
  }

  function stopAudioRecording() {
    if (isOpeningMicRef.current) {
      pendingStopOnStartRef.current = true;
      return;
    }
    if (!isRecording && !mediaRecorderRef.current) return;
    setIsRecording(false);
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }
  }

  async function handleConfirmOperations(opsToConfirm: StructuredVoiceOperation[]) {
    if (isPaused || opsToConfirm.length === 0) return;

    const firstSig = buildOpSignature(opsToConfirm[0]);
    if (isRecentClientDuplicate(recentSignaturesRef.current, firstSig)) {
      const okRepeat = window.confirm(
        `Ya anotaste "${opsToConfirm[0].quantity}x ${opsToConfirm[0].productName}" hace menos de un minuto. ¿Querés anotarlo igual?`
      );
      if (!okRepeat) return;
    }

    setSubmittingSale(true);
    setCaptureFeedback(null);
    try {
      const batchAudioHash = pendingVoiceMeta.audioHash || (await computeShortHashHex(pendingRawTranscript || firstSig));
      const idempotencyKey = buildOperationIdempotencyKey(
        session.tenant.id,
        batchAudioHash,
        opsToConfirm.map(buildOpSignature).join(';')
      );

      const drafts = opsToConfirm.map(structuredOpToParsedDraft);
      const res = await fetch('/api/sales/confirm', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          drafts,
          source: pendingSource,
          rawTranscript: pendingRawTranscript,
          idempotencyKey,
          voiceMeta: pendingVoiceMeta,
          correctedByUser: pendingCorrectedByUser,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        items?: SaleItem[];
        stockUpdates?: StockDeductionSummary[];
      };
      if (!res.ok) {
        setCaptureFeedback({
          type: 'error',
          message: data.error || 'No pudimos guardar la operación confirmada.',
        });
        return;
      }

      const created = (data.items || []) as SaleItem[];
      const nowStamp = Date.now();
      for (const op of opsToConfirm) {
        recentSignaturesRef.current.set(buildOpSignature(op), nowStamp);
      }

      setSales((prev) => {
        const ids = new Set(prev.map((i) => i.id));
        const fresh = created.filter((i) => !ids.has(i.id));
        return [...fresh, ...prev];
      });

      const confirmedIds = new Set(opsToConfirm.map((o) => o.tempId));
      const remaining = pendingOps.filter((o) => !confirmedIds.has(o.tempId));
      setPendingOps(remaining);

      if (remaining.length === 0 && pendingQueueJobId) {
        await deleteQueueJobState(pendingQueueJobId);
        setPendingQueueJobId(null);
      }

      if (created.length > 0) {
        setRecentUndoBatch({
          items: created.map((c) => ({
            id: c.id,
            label: `${c.quantity}x ${c.productName}`,
          })),
          expiresAtMs: Date.now() + 10_000,
        });
      }

      refreshNotifications();
      setStockRefreshSignal((n) => n + 1);
      // Refresh voice metrics
      fetch('/api/tenant/voice-settings', {
        headers: { Authorization: `Bearer ${session.token}` },
      })
        .then((r) => (r.ok ? (r.json() as Promise<{ usage?: VoiceUsageSummary }>) : null))
        .then((v) => {
          if (v?.usage) setVoiceUsage(v.usage);
        })
        .catch(() => {});

      const stockUpdates = (data.stockUpdates || []) as StockDeductionSummary[];
      const stockSuffix =
        stockUpdates.length > 0
          ? ` · Stock actualizado: ${stockUpdates
              .map((u) => `${u.stockItemName} (${u.newQuantity} ${u.unit})`)
              .join(', ')}`
          : '';

      setCaptureFeedback({
        type: 'success',
        message:
          (created.length === 1
            ? `Confirmado y anotado: ${created[0].quantity}x ${created[0].productName}.`
            : `Confirmadas y anotadas ${created.length} operaciones.`) + stockSuffix,
      });
    } catch {
      setCaptureFeedback({
        type: 'error',
        message: 'Error de conexión al confirmar en la base.',
      });
    } finally {
      setSubmittingSale(false);
    }
  }

  async function handleUndoRecentBatch() {
    if (!recentUndoBatch) return;
    const batch = recentUndoBatch;
    setRecentUndoBatch(null);
    for (const row of batch.items) {
      const res = await fetch(`/api/sales/${row.id}/undo`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (res.ok) {
        setSales((prev) => prev.filter((s) => s.id !== row.id));
      }
    }
    setStockRefreshSignal((n) => n + 1);
    setCaptureFeedback({
      type: 'success',
      message: 'Deshiciste la última confirmación sin problema.',
    });
  }

  async function handleSaveVoiceConfig(patch: Partial<KioscoVoiceConfig>) {
    const res = await fetch('/api/tenant/voice-settings', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        config?: KioscoVoiceConfig;
        usage?: VoiceUsageSummary;
      };
      if (data.config) setVoiceConfig(data.config);
      if (data.usage) setVoiceUsage(data.usage);
    }
  }

  async function handleRenameFiadoCustomer(e: FormEvent) {
    e.preventDefault();
    if (!managingCustomer || !renameCustomerInput.trim()) return;
    const res = await fetch('/api/fiados/rename', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        oldCustomerKey: managingCustomer.customerKey,
        targetDisplayName: renameCustomerInput.trim(),
      }),
    });
    const data = (await res.json()) as {
      items?: SaleItem[];
      updatedCount?: number;
    };
    if (res.ok) {
      if (Array.isArray(data.items)) setSales(data.items);
      setCustomerPrivacyResult(
        `Actualizamos ${data.updatedCount || 0} registro(s) a "${renameCustomerInput.trim()}".`
      );
      setManagingCustomer(null);
    }
  }

  async function handleCustomerPrivacyAction(deleteAfterExport: boolean) {
    if (!managingCustomer) return;
    const res = await fetch('/api/fiados/customer-privacy', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({
        customerKey: managingCustomer.customerKey,
        deleteAfterExport,
      }),
    });
    const data = (await res.json()) as {
      exported?: unknown[];
      items?: SaleItem[];
      deletedCount?: number;
    };
    if (res.ok) {
      const blob = new Blob([JSON.stringify(data.exported || [], null, 2)], {
        type: 'application/json',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cliente_${managingCustomer.customerKey}.json`;
      a.click();
      URL.revokeObjectURL(url);
      if (Array.isArray(data.items)) setSales(data.items);
      setCustomerPrivacyResult(
        deleteAfterExport
          ? `Descargamos los datos y borramos ${data.deletedCount || 0} registro(s) del cliente.`
          : `Descargamos ${data.exported?.length || 0} registro(s) del cliente.`
      );
      if (deleteAfterExport) setManagingCustomer(null);
    }
  }

  function openEditModal(item: SaleItem) {
    if (isPaused) {
      setCaptureFeedback({
        type: 'error',
        message: 'Servicio pausado en solo lectura. Renová para editar movimientos.',
      });
      return;
    }
    const perm = canEditSaleItem(session.profile.role, item.createdAt, nowMs);
    if (!perm.allowed) {
      setCaptureFeedback({
        type: 'error',
        message: perm.reason,
      });
      return;
    }
    setEditingSale(item);
    setEditDraft({
      productName: item.productName,
      category: item.category,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      paymentMethod: item.paymentMethod,
    });
    setEditError(null);
  }

  async function saveEditModal(e: FormEvent) {
    e.preventDefault();
    if (!editingSale || !editDraft) return;
    setEditError(null);

    const res = await fetch(`/api/sales/${editingSale.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify(editDraft),
    });
    const data = (await res.json()) as { item?: SaleItem; error?: string };
    if (!res.ok || !data.item) {
      setEditError(data.error || 'No se pudo actualizar.');
      return;
    }
    const updatedItem = data.item;
    setSales((prev) => prev.map((row) => (row.id === updatedItem.id ? updatedItem : row)));
    setStockRefreshSignal((n) => n + 1);
    setEditingSale(null);
    setEditDraft(null);
  }

  async function handleDeleteSale(item: SaleItem) {
    if (isPaused || !canDeleteSaleItem(session.profile.role)) return;
    const res = await fetch(`/api/sales/${item.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.token}` },
    });
    if (res.ok) {
      setSales((prev) => prev.filter((row) => row.id !== item.id));
      setStockRefreshSignal((n) => n + 1);
    }
  }

  async function handleLoadFullSalesHistory() {
    if (salesHistoryLoading) return;
    setSalesHistoryLoading(true);
    try {
      // Explicit user action: one full read, never part of the 45 s poll.
      const res = await fetch('/api/sales?all=1', {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { items?: SaleItem[] };
        if (Array.isArray(data.items)) {
          setSales(data.items);
          setSalesHistoryComplete(true);
        }
      }
    } finally {
      setSalesHistoryLoading(false);
    }
  }

  async function handleSettleFiado(
    itemsToSettle: SaleItem[],
    paidMethod: SettlePaymentMethod
  ) {
    if (isPaused || itemsToSettle.length === 0) return;
    const primaryId = itemsToSettle[0].id;
    setSettlingFiadoId(primaryId);
    try {
      const settledItems: SaleItem[] = [];
      for (const fiadoItem of itemsToSettle) {
        const res = await fetch(`/api/sales/${fiadoItem.id}/settle-fiado`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.token}`,
          },
          body: JSON.stringify({ paidMethod }),
        });
        if (res.ok) {
          const data = (await res.json()) as { item?: SaleItem };
          if (data.item) settledItems.push(data.item);
        }
      }
      if (settledItems.length > 0) {
        const settledMap = new Map(settledItems.map((i) => [i.id, i]));
        setSales((prev) => prev.map((row) => settledMap.get(row.id) || row));
        refreshNotifications();
        const totalCollected = settledItems.reduce((sum, i) => sum + i.totalPrice, 0);
        setCaptureFeedback({
          type: 'success',
          message: `Cobrado fiado de ${
            settledItems[0].customerName || 'Cliente'
          } (${fmt(totalCollected)} en ${paidMethod}).`,
        });
      }
    } finally {
      setSettlingFiadoId(null);
    }
  }

  async function handleReturnEnvase(item: SaleItem) {
    if (isPaused) return;
    setReturningEnvaseId(item.id);
    try {
      const res = await fetch(`/api/sales/${item.id}/return-envase`, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${session.token}`,
        },
      });
      if (res.ok) {
        const data = (await res.json()) as { item?: SaleItem };
        if (data.item) {
          const updatedItem = data.item;
          setSales((prev) =>
            prev.map((row) => (row.id === updatedItem.id ? updatedItem : row))
          );
          refreshNotifications();
          setCaptureFeedback({
            type: 'success',
            message: `Envases devueltos por ${item.customerName || 'Cliente'}.`,
          });
        }
      }
    } finally {
      setReturningEnvaseId(null);
    }
  }

  async function handleSubscriptionChange() {
    setSubUpdating(true);
    setSubFeedback(null);
    try {
      const res = await fetch('/api/tenants/subscription', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({ status: 'active' }),
      });
      const data = (await res.json()) as {
        error?: string;
        tenant?: TenantInfo;
      };
      if (!res.ok) {
        setSubFeedback({
          type: 'error',
          message: data.error || 'No se pudo actualizar el estado del servicio.',
        });
        return;
      }
      if (data.tenant) {
        onSessionChange({
          ...session,
          tenant: data.tenant,
        });
      }
      setSubFeedback({
        type: 'success',
        message: 'Servicio reactivado. Ya podés volver a cargar ventas normalmente.',
      });
    } catch {
      setSubFeedback({
        type: 'error',
        message: 'Error de conexión al actualizar la suscripción.',
      });
    } finally {
      setSubUpdating(false);
    }
  }

  async function handleChangePlan(nextTier: PlanTier, nextCycle: BillingCycle = 'monthly') {
    const res = await fetch('/api/tenants/plan', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.token}`,
      },
      body: JSON.stringify({ planTier: nextTier, billingCycle: nextCycle }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      tenant?: TenantInfo;
    };
    if (!res.ok) {
      throw new Error(data.error || 'No se pudo actualizar el plan.');
    }
    if (data.tenant) {
      onSessionChange({
        ...session,
        tenant: data.tenant,
      });
      setStockRefreshSignal((n) => n + 1);
    }
  }

  async function handleFullBackupExport() {
    setExportingBackup(true);
    setSubFeedback(null);
    try {
      const [{ exportFullBackupToExcel }, res] = await Promise.all([
        import('../utils/excelExport'),
        fetch('/api/tenants/export', {
          headers: { Authorization: `Bearer ${session.token}` },
        }).catch(() => null),
      ]);
      if (res && res.ok) {
        const payload = (await res.json()) as {
          tenant?: TenantInfo;
          sales?: SaleItem[];
          profiles?: TenantProfile[];
          cashSessions?: CashSession[];
          cashMovements?: CashMovement[];
        };
        exportFullBackupToExcel({
          tenant: payload.tenant || session.tenant,
          sales: payload.sales || sales,
          profiles: payload.profiles || profiles,
          cashSessions: payload.cashSessions || [],
          cashMovements: payload.cashMovements || [],
        });
      } else {
        exportFullBackupToExcel({
          tenant: session.tenant,
          sales,
          profiles,
        });
      }
      setSubFeedback({
        type: 'success',
        message:
          'Descargamos tu respaldo completo en Excel (ventas, gastos, productos, fiados y equipo).',
      });
    } catch {
      const { exportFullBackupToExcel } = await import('../utils/excelExport');
      exportFullBackupToExcel({
        tenant: session.tenant,
        sales,
        profiles,
      });
    } finally {
      setExportingBackup(false);
    }
  }

  async function handleSupportSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supportMessage.trim()) return;
    setSupportSending(true);
    setSupportFeedback(null);
    try {
      const res = await fetch('/api/support', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.token}`,
        },
        body: JSON.stringify({
          subject: supportSubject,
          message: supportMessage,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        supportEmail?: string;
      };
      if (!res.ok) {
        setSupportFeedback({
          type: 'error',
          message: data.error || 'No se pudo enviar la consulta.',
        });
        return;
      }
      setSupportFeedback({
        type: 'success',
        message: `Consulta enviada a ${data.supportEmail}. También podés escribir directo por WhatsApp 24/7 abajo.`,
      });
      setSupportMessage('');
      setSupportSubject('');
    } catch {
      setSupportFeedback({
        type: 'error',
        message: 'Error de conexión al enviar el mensaje de soporte.',
      });
    } finally {
      setSupportSending(false);
    }
  }

  const isOwner = session.profile.role === 'owner';
  const tenantIsBasePlan = normalizePlanTier(session.tenant.planTier) === 'base';

  const navItems: Array<{
    id: DashboardTab;
    group: 'operacion' | 'administracion';
    label: string;
    shortLabel: string;
    pageTitle: string;
    badgeCount?: number;
    badgeText?: string;
    iconTone: string;
    icon: typeof LayoutDashboard;
  }> = [
    {
      id: 'overview',
      group: 'operacion',
      label: 'Resumen',
      shortLabel: 'Resumen',
      pageTitle: 'Resumen de caja',
      iconTone: 'sidebar-icon-tone-1',
      icon: LayoutDashboard,
    },
    {
      id: 'sales',
      group: 'operacion',
      label: 'Ventas y Excel',
      shortLabel: 'Ventas',
      pageTitle: 'Planilla de ventas',
      iconTone: 'sidebar-icon-tone-3',
      icon: FileSpreadsheet,
    },
    {
      id: 'counter',
      group: 'operacion',
      label: 'Modo Mostrador',
      shortLabel: 'Mostrador',
      pageTitle: 'Modo Mostrador',
      iconTone: 'sidebar-icon-tone-4',
      icon: Zap,
    },
    {
      id: 'cash',
      group: 'operacion',
      label: 'Arqueo de Caja',
      shortLabel: 'Arqueo',
      pageTitle: 'Arqueo de caja',
      iconTone: 'sidebar-icon-tone-2',
      icon: Wallet,
    },
    {
      id: 'stock',
      group: 'operacion',
      label: 'Stock',
      shortLabel: 'Stock',
      pageTitle: 'Stock conectado',
      badgeText: hasPlanCapability(session.tenant.planTier, 'stock_sync') ? undefined : 'Stock',
      iconTone: 'sidebar-icon-tone-3',
      icon: PackageCheck,
    },
    {
      id: 'assistant',
      group: 'operacion',
      label: 'Bot Asistente',
      shortLabel: 'Bot',
      pageTitle: 'Bot Asistente',
      badgeText: hasPlanCapability(session.tenant.planTier, 'bot_chat') ? undefined : 'Bot',
      iconTone: 'sidebar-icon-tone-2',
      icon: Bot,
    },
    {
      id: 'notifications',
      group: 'operacion',
      label: 'Notificaciones',
      shortLabel: 'Alertas',
      pageTitle: 'Notificaciones',
      badgeCount: unreadNotifCount,
      iconTone: 'sidebar-icon-tone-1',
      icon: Bell,
    },
    ...(isOwner
      ? [
          {
            id: 'users' as const,
            group: 'administracion' as const,
            label: 'Usuarios',
            shortLabel: 'Usuarios',
            pageTitle: 'Usuarios y WhatsApp',
            iconTone: 'sidebar-icon-tone-2',
            icon: Users,
          },
          {
            id: 'arca' as const,
            group: 'administracion' as const,
            label: 'Facturación ARCA',
            shortLabel: 'ARCA',
            pageTitle: 'Facturación ARCA · Próximamente',
            badgeText: 'Pronto',
            iconTone: 'sidebar-icon-tone-4',
            icon: Receipt,
          },
          {
            id: 'referrals' as const,
            group: 'administracion' as const,
            label: 'Referidos',
            shortLabel: 'Referidos',
            pageTitle: 'Referidos · Próximamente',
            badgeText: 'Pronto',
            iconTone: 'sidebar-icon-tone-1',
            icon: Gift,
          },
          {
            id: 'plans' as const,
            group: 'administracion' as const,
            label: 'Planes y Tiers',
            shortLabel: 'Planes',
            pageTitle: 'Planes y Tiers',
            badgeText: getPlanDefinition(session.tenant.planTier).shortName,
            iconTone: 'sidebar-icon-tone-5',
            icon: Layers,
          },
          {
            id: 'subscription' as const,
            group: 'administracion' as const,
            label: 'Suscripción y Respaldo',
            shortLabel: 'Plan',
            pageTitle: 'Suscripción y Respaldo',
            iconTone: 'sidebar-icon-tone-2',
            icon: CreditCard,
          },
        ]
      : []),
    {
      id: 'settings',
      group: 'administracion',
      label: 'Configuración',
      shortLabel: 'Config',
      pageTitle: 'Configuración',
      iconTone: 'sidebar-icon-tone-5',
      icon: SlidersHorizontal,
    },
  ];

  const currentTabMeta = navItems.find((n) => n.id === activeTab) || navItems[0];
  const operacionItems = navItems.filter((n) => n.group === 'operacion');
  const adminItems = navItems.filter((n) => n.group === 'administracion');
  const mobileBottomOperacionItems = operacionItems.filter(
    (n) =>
      n.id === 'overview' ||
      n.id === 'sales' ||
      n.id === 'counter' ||
      n.id === 'notifications'
  );
  const mobileDrawerItems = [
    ...operacionItems.filter(
      (n) => n.id === 'cash' || n.id === 'stock' || n.id === 'assistant'
    ),
    ...adminItems,
  ];

  const kpiStaggerProps = (idx: number) =>
    prefersReducedMotion
      ? {}
      : {
          initial: { opacity: 0, y: 8 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.22, delay: idx * 0.04, ease: 'easeOut' as const },
        };

  const renderPendingConfirmationAndFeedback = () => (
    <>
      <VoiceConfirmationCards
        operations={pendingOps}
        rawTranscript={pendingRawTranscript}
        currency={voiceConfig.currency}
        existingCustomers={fiadoAccounts.pending.map((c) => ({
          customerKey: c.customerKey,
          customerName: c.customerName,
        }))}
        submitting={submittingSale}
        onUpdateOperation={(tempId, patch) => {
          setPendingCorrectedByUser(true);
          setPendingOps((prev) =>
            prev.map((op) => (op.tempId === tempId ? { ...op, ...patch } : op))
          );
        }}
        onDiscardOperation={(tempId) => {
          setPendingOps((prev) => {
            const next = prev.filter((o) => o.tempId !== tempId);
            if (next.length === 0 && pendingQueueJobId) {
              void deleteQueueJobState(pendingQueueJobId);
              setPendingQueueJobId(null);
            }
            return next;
          });
        }}
        onConfirmOne={(op) => void handleConfirmOperations([op])}
        onConfirmAll={() => void handleConfirmOperations(pendingOps)}
        onOpenChangeCalculator={() => setShowChangeCalcModal(true)}
        onDiscardAll={() => {
          setPendingOps([]);
          setPendingRawTranscript('');
          if (pendingQueueJobId) {
            void deleteQueueJobState(pendingQueueJobId);
            setPendingQueueJobId(null);
          }
        }}
      />

      {recentUndoBatch && (
        <UndoRecentConfirmBanner
          items={recentUndoBatch.items}
          expiresAtMs={recentUndoBatch.expiresAtMs}
          onUndo={() => void handleUndoRecentBatch()}
          onDismiss={() => setRecentUndoBatch(null)}
        />
      )}

      {captureFeedback && (
        <div className="mt-3">
          <AlertBanner tone={captureFeedback.type}>{captureFeedback.message}</AlertBanner>
        </div>
      )}
    </>
  );

  return (
    <div className="flex min-h-screen bg-sidebar text-sidebar-foreground">
      {/* Kiranism Collapsible Full-Viewport Sidebar */}
      <aside
        className={`hidden shrink-0 flex-col justify-between border-r border-sidebar-border bg-sidebar transition-[width] duration-200 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:self-start ${
          sidebarCollapsed ? 'w-16' : 'w-64'
        }`}
      >
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-3">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
              <Store className="h-3.5 w-3.5" />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <span className="block truncate text-sm font-bold tracking-tight text-sidebar-foreground">
                  TuKiosco
                </span>
                <p className="truncate text-[0.65rem] font-semibold leading-tight text-muted-foreground">
                  {session.tenant.name}
                </p>
              </div>
            )}
          </div>

          <nav aria-label="Menú del tablero" className="flex-1 space-y-2.5 overflow-y-auto p-2">
            <div>
              {!sidebarCollapsed && (
                <p className="mb-1 px-2 text-[0.65rem] font-semibold text-muted-foreground">
                  Operación diaria
                </p>
              )}
              <div className="space-y-0.5">
                {operacionItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      onClick={() => setActiveTab(item.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-[0.8125rem] transition-all ${
                        active
                          ? 'sidebar-nav-item-active font-bold'
                          : 'sidebar-nav-item-idle border-transparent font-semibold text-sidebar-foreground/85 hover:text-sidebar-foreground'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? 'text-primary' : item.iconTone
                          }`}
                        />
                        {!sidebarCollapsed && (
                          <span className="truncate">{item.label}</span>
                        )}
                      </span>
                      {!sidebarCollapsed &&
                        typeof item.badgeCount === 'number' &&
                        item.badgeCount > 0 && (
                          <span className="font-mono-num rounded-full bg-destructive px-1.5 py-0.5 text-[0.625rem] font-bold text-destructive-foreground">
                            {item.badgeCount > 9 ? '9+' : item.badgeCount}
                          </span>
                        )}
                      {!sidebarCollapsed && !item.badgeCount && item.badgeText && (
                        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[0.625rem] font-bold text-muted-foreground">
                          {item.badgeText}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              {!sidebarCollapsed && (
                <p className="mb-1 px-2 text-[0.65rem] font-semibold text-muted-foreground">
                  Administración
                </p>
              )}
              <div className="space-y-0.5">
                {adminItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      onClick={() => setActiveTab(item.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-[0.8125rem] transition-all ${
                        active
                          ? 'sidebar-nav-item-active font-bold'
                          : 'sidebar-nav-item-idle border-transparent font-semibold text-sidebar-foreground/85 hover:text-sidebar-foreground'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? 'text-primary' : item.iconTone
                          }`}
                        />
                        {!sidebarCollapsed && (
                          <span className="truncate">{item.label}</span>
                        )}
                      </span>
                      {!sidebarCollapsed && item.badgeText && (
                        <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[0.625rem] font-bold text-amber-700 dark:text-amber-300">
                          {item.badgeText}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </nav>
        </div>

        <div className="shrink-0 space-y-2 border-t border-sidebar-border px-2.5 py-2 text-xs">
          {!sidebarCollapsed && (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowGuideModal(true)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-card px-2 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-accent"
                >
                  <BookOpen className="sidebar-icon-tone-2 h-3.5 w-3.5" />
                  <span>Guía</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSupportFeedback(null);
                    setShowSupportModal(true);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-md border border-border bg-card px-2 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-accent"
                >
                  <Headphones className="sidebar-icon-tone-3 h-3.5 w-3.5" />
                  <span>Soporte</span>
                </button>
              </div>

              <div className="rounded-md border border-border bg-card/80 px-2.5 py-1.5">
                <p className="truncate text-xs font-bold text-foreground">
                  {session.profile.fullName}
                </p>
                <p className="text-[0.6875rem] font-semibold text-muted-foreground">
                  {isOwner ? 'Dueño · Control total' : 'Cajero · Edita máx. 1 hora'}
                </p>
              </div>
            </>
          )}

          <div
            className={`flex items-center ${
              sidebarCollapsed ? 'justify-center' : 'justify-between gap-2 px-1'
            }`}
          >
            {!sidebarCollapsed && (
              <div className="flex items-center gap-2 text-[0.6875rem] font-semibold text-muted-foreground">
                <button
                  type="button"
                  onClick={() => onOpenLegal('terms')}
                  className="underline-offset-2 hover:text-foreground hover:underline"
                >
                  Términos
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onOpenLegal('privacy')}
                  className="underline-offset-2 hover:text-foreground hover:underline"
                >
                  Privacidad
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onLogout}
              title="Salir"
              className="inline-flex items-center gap-1.5 text-[0.75rem] font-semibold text-muted-foreground hover:text-destructive"
            >
              <LogOut className="h-3.5 w-3.5" />
              {!sidebarCollapsed && <span>Salir</span>}
            </button>
          </div>
        </div>
      </aside>

      {/* Kiranism SidebarInset Main Workspace */}
      <div className="flex min-w-0 flex-1 flex-col bg-background text-foreground lg:m-2 lg:overflow-hidden lg:rounded-xl lg:border lg:border-border/80 lg:shadow-xs">
        {/* Header h-14 with Sidebar Toggle + Breadcrumbs + ThemeSelector + ThemeToggle + Notifications Bell */}
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-x-2 gap-y-2 border-b border-border bg-background/95 px-4 py-2.5 backdrop-blur-md sm:h-14 sm:flex-nowrap sm:px-5 sm:py-0">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? 'Expandir barra lateral' : 'Colapsar barra lateral'}
              title={sidebarCollapsed ? 'Expandir menú' : 'Colapsar menú'}
              className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground lg:inline-flex"
            >
              <PanelLeft className="h-4 w-4" />
            </button>
            <div className="hidden h-4 w-px bg-border lg:block" aria-hidden="true" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm">
                <span className="hidden text-muted-foreground sm:inline">Tablero</span>
                <ChevronRight className="hidden h-3.5 w-3.5 text-muted-foreground sm:inline" />
                <h1 className="truncate font-semibold tracking-tight text-foreground">
                  {currentTabMeta.pageTitle}
                </h1>
                <span className="hidden md:inline-flex">
                  <Badge variant="outline">
                    {syncActive ? 'En vivo' : 'Conectando'}
                  </Badge>
                </span>
              </div>
              <p className="truncate text-[0.6875rem] text-muted-foreground sm:hidden">
                {session.tenant.name}
              </p>
            </div>
          </div>

          {session.tenant.isDemo && (
            <div className="order-last flex w-full items-center justify-between gap-2 border-t border-border pt-2 sm:order-none sm:w-auto sm:justify-end sm:border-t-0 sm:pt-0">
              <span className="text-[0.6875rem] font-medium text-muted-foreground sm:hidden">
                Vista:
              </span>
              <div className="flex items-center gap-1.5">
                <div
                  className="flex items-center gap-1 rounded-lg border border-border bg-muted/60 p-0.5"
                  aria-label="Cambiar perspectiva de prueba entre Dueño y Cajero"
                >
                  <button
                    type="button"
                    onClick={() => handleSwitchDemoRole('owner')}
                    className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      isOwner
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Dueño
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchDemoRole('operador')}
                    className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      !isOwner
                        ? 'bg-card text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Cajero (1h)
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setShowChangeCalcModal(true)}
              aria-label="Calculadora de vuelto"
              title={
                pendingCashTotal > 0
                  ? `Calculadora de vuelto (caja pendiente: ${fmt(pendingCashTotal)})`
                  : 'Calculadora de vuelto'
              }
              className={`relative inline-flex h-8 w-8 items-center justify-center rounded-lg border text-xs font-medium transition-colors hover:bg-accent xl:w-auto xl:gap-1.5 xl:px-2.5 ${
                pendingCashTotal > 0
                  ? 'border-primary/50 bg-primary/10 text-primary'
                  : 'border-border bg-card text-foreground'
              }`}
            >
              <Calculator className="h-4 w-4 shrink-0 text-primary xl:h-3.5 xl:w-3.5" />
              <span className="hidden xl:inline">Vuelto</span>
              {pendingCashTotal > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-primary xl:hidden"
                />
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowGuideModal(true)}
              aria-label="Abrir guía de uso y palabras clave de voz"
              title="Guía de uso y palabras clave de voz"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-card text-xs font-medium text-foreground transition-colors hover:bg-accent xl:w-auto xl:gap-1.5 xl:px-2.5"
            >
              <BookOpen className="h-4 w-4 shrink-0 text-primary xl:h-3.5 xl:w-3.5" />
              <span className="hidden xl:inline">Guía</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setSupportFeedback(null);
                setShowSupportModal(true);
              }}
              aria-label="Soporte 24/7"
              title="Soporte 24/7 por WhatsApp y Email"
              className="hidden h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent xl:inline-flex"
            >
              <Headphones className="h-3.5 w-3.5 text-primary" />
              <span>Soporte 24/7</span>
            </button>

            <ThemeSelector activeTheme={activeTheme} onSelectTheme={onSelectTheme} compact />
            <ThemeToggle darkMode={darkMode} onToggle={onToggleTheme} />
            <NotificationBellPopover
              notifications={notifications}
              nowMs={nowMs}
              onMarkRead={handleMarkNotificationRead}
              onMarkAllRead={handleMarkAllNotificationsRead}
              onNavigateTab={(tab) =>
                setActiveTab(tab === 'whatsapp' ? (isOwner ? 'users' : 'sales') : tab)
              }
              soundEnabled={soundEnabled}
              onToggleSound={handleToggleNotificationSound}
              browserAlertsEnabled={browserAlertsEnabled}
              browserPermission={browserPermission}
              onEnableOrToggleBrowserAlerts={() => void handleEnableOrToggleBrowserAlerts()}
              onTestAlert={handleTestNotificationAlert}
            />

            <button
              type="button"
              onClick={onLogout}
              aria-label="Salir del panel"
              title="Salir"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-accent hover:text-destructive lg:hidden"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 space-y-5 p-4 pb-28 sm:p-6 lg:pb-16">
          {isPaused && (
            <AlertBanner tone="warning" role="status">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <PauseCircle className="h-4 w-4 shrink-0" />
                  <span>
                    <strong>Servicio pausado.</strong> Tu historial está guardado en modo solo lectura.
                    Podés bajar toda tu info en Excel y renovar cuando quieras.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('subscription')}
                  className="shrink-0 font-semibold underline underline-offset-2 hover:opacity-80"
                >
                  Descargar respaldo o renovar →
                </button>
              </div>
            </AlertBanner>
          )}

          {/* TAB: OVERVIEW */}
          {activeTab === 'overview' && (
            <motion.div
              key="tab-overview"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
              className="space-y-5"
            >
              {/* Single CTA Button to go to Modo Mostrador */}
              {summaryVisibility.quickCapture && (
                <div>
                  <Button
                    type="button"
                    variant="primary"
                    size="md"
                    onClick={() => setActiveTab('counter')}
                    className="w-full sm:w-auto"
                  >
                    <Mic className="h-4 w-4" />
                    <span>Anotar producto</span>
                  </Button>
                </div>
              )}

              {/* Compact Time Range Filter Bar for Resumen */}
              <CompactFilterBar
                label="Período:"
                showCalendarIcon
                ariaLabel="Filtrar resumen por período"
                value={timePreset}
                onChange={(next) => setTimePreset(next)}
                options={[
                  { id: 'today', label: 'Hoy' },
                  { id: 'week', label: 'Semana' },
                  { id: 'month', label: 'Mes' },
                  { id: 'custom', label: 'Rango' },
                ]}
                rightSlot={
                  <Badge variant="outline" className="font-mono-num">
                    {overviewBounds.rangeDetail} · {overviewSales.length} mov.
                  </Badge>
                }
                customDateRange={{
                  open: timePreset === 'custom',
                  from: customFrom,
                  to: customTo,
                  onFromChange: setCustomFrom,
                  onToChange: setCustomTo,
                }}
              />

              <AnimatePresence mode="wait">
                <motion.div
                  key={`${timePreset}-${customFrom}-${customTo}`}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? undefined : { opacity: 0, y: -4 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.2, ease: 'easeOut' }}
                  className="space-y-5"
                >
                  {/* Kiranism 4-Card KPI Grid with Stagger Motion */}
                  {summaryVisibility.kpis && (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                      <motion.div {...kpiStaggerProps(0)}>
                        <Card gradient className="flex h-full flex-col justify-between p-4 sm:p-5">
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-medium text-muted-foreground">
                                Ventas · {overviewBounds.label}
                              </p>
                              <Badge variant="success" className="gap-1 font-mono-num">
                                <TrendingUp className="h-3 w-3" />
                                <span>{periodMetrics.periodCount} ops</span>
                              </Badge>
                            </div>
                            <p className="font-mono-num mt-2 text-2xl font-semibold tracking-tight text-foreground">
                              {fmt(periodMetrics.periodRevenue)}
                            </p>
                          </div>
                          <p className="mt-4 border-t border-border pt-2.5 text-xs text-muted-foreground">
                            Promedio por operación:{' '}
                            <span className="font-mono-num font-medium text-foreground">
                              {fmt(periodMetrics.avgTicket)}
                            </span>
                          </p>
                        </Card>
                      </motion.div>

                      <motion.div {...kpiStaggerProps(1)}>
                        <Card gradient className="flex h-full flex-col justify-between p-4 sm:p-5">
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-medium text-muted-foreground">
                                Efectivo neto · {overviewBounds.label}
                              </p>
                              <Badge variant="outline">
                                {overviewBounds.isSingleToday ? 'Cajón hoy' : 'Neto período'}
                              </Badge>
                            </div>
                            <p className="font-mono-num mt-2 text-2xl font-semibold tracking-tight text-primary">
                              {fmt(periodMetrics.expectedCashPeriod)}
                            </p>
                          </div>
                          <p className="mt-4 border-t border-border pt-2.5 font-mono-num text-xs text-muted-foreground">
                            {fmt(periodMetrics.periodCashSales)} efvo −{' '}
                            {fmt(periodMetrics.periodCashExpenses)} gastos
                          </p>
                        </Card>
                      </motion.div>

                      <motion.div {...kpiStaggerProps(2)}>
                        <Card gradient className="flex h-full flex-col justify-between p-4 sm:p-5">
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-medium text-muted-foreground">
                                Gastos y pagos · {overviewBounds.label}
                              </p>
                              <Badge variant="warning">Salidas</Badge>
                            </div>
                            <p className="font-mono-num mt-2 text-2xl font-semibold tracking-tight text-amber-600 dark:text-amber-400">
                              {fmt(periodMetrics.periodExpenses)}
                            </p>
                          </div>
                          <p className="mt-4 border-t border-border pt-2.5 text-xs text-muted-foreground">
                            Descontado automático de caja chica
                          </p>
                        </Card>
                      </motion.div>

                      <motion.div {...kpiStaggerProps(3)}>
                        <Card gradient className="flex h-full flex-col justify-between p-4 sm:p-5">
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-xs font-medium text-muted-foreground">
                                Fiado por cobrar
                              </p>
                              <Badge variant="outline" className="font-mono-num">
                                {fiadoAccounts.pending.length}{' '}
                                {fiadoAccounts.pending.length === 1 ? 'cuenta' : 'cuentas'}
                              </Badge>
                            </div>
                            <p className="font-mono-num mt-2 text-2xl font-semibold tracking-tight text-foreground">
                              {fmt(periodMetrics.pendingFiadoTotal)}
                            </p>
                          </div>
                          <p className="mt-4 border-t border-border pt-2.5 text-xs text-muted-foreground">
                            Total abierto en mostrador
                          </p>
                        </Card>
                      </motion.div>
                    </div>
                  )}

                  {/* Charts: Hourly Spline/Bar Chart, Shift Bars, Donut & Top Products */}
                  {loadingSales ? (
                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                      <div className="h-72 animate-pulse rounded-xl border border-border bg-muted/50 lg:col-span-7" />
                      <div className="h-72 animate-pulse rounded-xl border border-border bg-muted/50 lg:col-span-5" />
                    </div>
                  ) : (
                    <SalesCharts
                      sales={overviewSales}
                      profiles={profiles}
                      nowMs={nowMs}
                      periodLabel={overviewBounds.label}
                      aggregateAllDays={!overviewBounds.isSingleToday}
                      visibility={summaryVisibility}
                      currency={voiceConfig.currency}
                    />
                  )}
                </motion.div>
              </AnimatePresence>

              {/* Fiado Ledger */}
              {summaryVisibility.fiado && (
              <Card className="p-4 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-600 dark:text-amber-400">
                      <Wallet className="h-4 w-4" />
                    </div>
                    <div>
                      <h2 className="text-sm font-semibold text-foreground sm:text-base">
                        Quién nos debe hoy (Fiado)
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        Se anota solo cuando dictás “fiado a [Nombre]”. Tocá cobrado cuando te pagan.
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-[0.6875rem] text-muted-foreground">Total pendiente</p>
                    <p className="font-mono-num text-base font-semibold text-foreground">
                      {fmt(fiadoAccounts.totalPending)}
                    </p>
                  </div>
                </div>

                {fiadoAccounts.pending.length === 0 ? (
                  <p className="mt-4 rounded-lg border border-dashed border-border py-5 text-center text-xs text-muted-foreground">
                    Nadie te debe nada ahora mismo. Probá anotar arriba: “anotá 1 Coca fiado a Juan a 1800”.
                  </p>
                ) : (
                  <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                    {fiadoAccounts.pending.map((cust) => {
                      const isBusy = settlingFiadoId === cust.items[0]?.id;
                      return (
                        <div
                          key={cust.customerKey}
                          className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-muted/20 p-4"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="truncate text-sm font-semibold text-foreground">
                                  {cust.customerName}
                                </p>
                                {isOwner && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setManagingCustomer({
                                        customerName: cust.customerName,
                                        customerKey: cust.customerKey,
                                      });
                                      setRenameCustomerInput(cust.customerName);
                                      setCustomerPrivacyResult(null);
                                    }}
                                    aria-label={`Administrar cuenta de ${cust.customerName}`}
                                    className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                                  >
                                    <UserCog className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                {cust.items
                                  .map((i) => `${i.quantity}x ${i.productName}`)
                                  .join(' · ')}
                              </p>
                            </div>
                            <span className="font-mono-num shrink-0 text-sm font-bold text-amber-600 dark:text-amber-400">
                              {fmt(cust.pendingTotal)}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                            <span className="text-[0.6875rem] text-muted-foreground">
                              Marcar cobrado en:
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {SETTLE_PAYMENT_METHODS.map(
                                (method) => (
                                  <button
                                    key={method}
                                    type="button"
                                    disabled={isBusy || isPaused}
                                    onClick={() => handleSettleFiado(cust.items, method)}
                                    className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-[0.6875rem] font-medium text-foreground transition-colors hover:border-primary hover:text-primary disabled:opacity-50"
                                  >
                                    <CheckCircle2 className="h-3 w-3 text-primary" />
                                    <span>{method}</span>
                                  </button>
                                )
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
              )}
            </motion.div>
          )}

          {/* TAB: SALES & EXCEL (Separated Tables + Summaries) */}
          {activeTab === 'sales' && (
            <motion.div
              key="tab-sales"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
            >
              <SalesTablesView
                sales={sales}
                tenantName={session.tenant.name}
                userRole={session.profile.role}
                isPaused={isPaused}
                nowMs={nowMs}
                sourceLabels={SALE_SOURCE_LABELS}
                currency={voiceConfig.currency}
                settlingFiadoId={settlingFiadoId}
                returningEnvaseId={returningEnvaseId}
                onEditSale={openEditModal}
                onDeleteSale={handleDeleteSale}
                onSettleFiado={handleSettleFiado}
                onReturnEnvase={handleReturnEnvase}
                historyComplete={salesHistoryComplete}
                historyLoading={salesHistoryLoading}
                onLoadHistory={handleLoadFullSalesHistory}
                onManageFiadoCustomer={(customerName, customerKey) => {
                  setManagingCustomer({ customerName, customerKey });
                  setRenameCustomerInput(customerName);
                  setCustomerPrivacyResult(null);
                }}
              />
            </motion.div>
          )}

          {/* TAB: MODO MOSTRADOR (Voz/Texto + Caja rápida) */}
          {activeTab === 'counter' && (
            <motion.div
              key="tab-counter"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
              className="space-y-5"
            >
              <Card className="space-y-5 p-4 sm:p-5">
                {/* Voice + Text Capture */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-foreground sm:text-base">
                        Anotá hablando o escribiendo (con confirmación antes de guardar)
                      </h2>
                      <p className="text-xs text-muted-foreground">
                        Decí venta, fiado, cobro, envases prestados/devueltos, proveedor, remito o gasto. Podés dictar varias operaciones seguidas en un solo audio.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {queuedJobs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowQueueModal(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-[0.6875rem] font-semibold text-amber-700 hover:bg-amber-500/25 dark:text-amber-300"
                        >
                          <Clock className="h-3 w-3" />
                          <span className="font-mono-num">{queuedJobs.length} pendientes</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveTab(isOwner ? 'users' : 'sales')}
                        className="text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                      >
                        {isOwner ? 'WhatsApp en Usuarios →' : 'Ver planilla →'}
                      </button>
                    </div>
                  </div>

                  {quotaBanner && (
                    <div className="mt-2.5">
                      <AlertBanner tone="warning">{quotaBanner}</AlertBanner>
                    </div>
                  )}

                  <form onSubmit={handleTextSubmit} className="mt-3.5 flex flex-col gap-2.5 sm:flex-row">
                    <div className="relative flex-1">
                      <label htmlFor="quick-sale-input" className="sr-only">
                        Escribí una operación para confirmar
                      </label>
                      <Input
                        id="quick-sale-input"
                        type="text"
                        disabled={isPaused || processingAudio}
                        value={textInput}
                        onChange={(e) => setTextInput(e.target.value)}
                        placeholder={
                          isPaused
                            ? 'Servicio pausado · Renová desde Suscripción y Respaldo'
                            : 'Ej: fiado a Marta dos Coca de 2,25 · pagué 15.000 al proveedor · devolución de 4 cajones'
                        }
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
                      <Button
                        id="counter-mic-button"
                        type="button"
                        variant={isRecording ? 'danger' : 'primary'}
                        size="md"
                        onClick={() => {
                          if (isOpeningMicRef.current) {
                            pendingStopOnStartRef.current = true;
                          } else if (isRecording) {
                            stopAudioRecording();
                          } else {
                            void startAudioRecording();
                          }
                        }}
                        disabled={submittingSale || processingAudio || isPaused}
                        className="select-none"
                      >
                        {isOpeningMic ? (
                          <>
                            <RefreshCw className="h-4 w-4 animate-spin" />
                            <span>Abriendo mic...</span>
                          </>
                        ) : isRecording ? (
                          <>
                            <MicOff className="h-4 w-4" />
                            <span className="font-mono-num">
                              Detener ({Math.floor(recordingSeconds / 60)}:
                              {String(recordingSeconds % 60).padStart(2, '0')} / 03:00)
                            </span>
                          </>
                        ) : processingAudio ? (
                          <>
                            <RefreshCw className="h-4 w-4 animate-spin" />
                            <span>Procesando audio...</span>
                          </>
                        ) : (
                          <>
                            <Mic className="h-4 w-4" />
                            <span>Tocá para hablar</span>
                          </>
                        )}
                      </Button>

                      <Button
                        type="submit"
                        variant="secondary"
                        size="md"
                        disabled={isPaused || submittingSale || processingAudio || !textInput.trim()}
                      >
                        <Plus className="h-4 w-4" />
                        <span>Preparar</span>
                      </Button>
                    </div>
                  </form>

                  <p className="mt-2 hidden flex-wrap items-center gap-x-3 gap-y-1 text-[0.6875rem] text-muted-foreground md:flex">
                    <span>
                      Atajos en PC:{' '}
                      <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                        Espacio
                      </kbd>{' '}
                      o{' '}
                      <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                        F2
                      </kbd>{' '}
                      para hablar / detener
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold text-foreground">
                        Enter
                      </kbd>{' '}
                      para confirmar tarjetas
                    </span>
                  </p>

                  {isRecording && (
                    <div className="mt-3 rounded-xl border border-primary/30 bg-primary/5 p-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-foreground">
                          Grabando audio (máx. 3 min)...{' '}
                          {lowLevelWarning && (
                            <span className="text-amber-600 dark:text-amber-400">
                              Acercate al micrófono
                            </span>
                          )}
                        </span>
                        <span className="font-mono-num text-muted-foreground">
                          {Math.floor(recordingSeconds / 60)}:
                          {String(recordingSeconds % 60).padStart(2, '0')} / 03:00
                        </span>
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-all duration-75"
                          style={{ width: `${micLevelPct}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Quick Box Frequent Items */}
                <div className="border-t border-border pt-4">
                  <CounterModePanel
                    paymentMethod={counterPaymentMethod}
                    onChangePaymentMethod={setCounterPaymentMethod}
                    currency={voiceConfig.currency}
                    frequentQuickItems={frequentQuickItems}
                    disabled={submittingSale || processingAudio || isPaused}
                    onPrepareQuickItem={handlePrepareQuickItemDraft}
                  />
                </div>

                {renderPendingConfirmationAndFeedback()}
              </Card>
            </motion.div>
          )}

          {/* TAB: ARQUEO DE CAJA */}
          {activeTab === 'cash' && (
            <motion.div
              key="tab-cash"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
            >
              <CashReconciliationPanel
                token={session.token}
                tenantName={session.tenant.name}
                onExported={() => void refreshNotifications()}
              />
            </motion.div>
          )}

          {/* TAB: CONNECTED STOCK (Plan Stock Total) */}
          {activeTab === 'stock' && (
            <motion.div
              key="tab-stock"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
            >
              <StockModulePanel
                planTier={session.tenant.planTier}
                token={session.token}
                role={session.profile.role}
                refreshSignal={stockRefreshSignal}
                onGoToPlans={() => setActiveTab('plans')}
                onStockMutated={() => void refreshNotifications()}
              />
            </motion.div>
          )}

          {/* TAB: BOT ASISTENTE (Plan Bot Asistente & Stock Total) */}
          {activeTab === 'assistant' && (
            <motion.div
              key="tab-assistant"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
            >
              <BotAssistantPanel
                planTier={session.tenant.planTier}
                token={session.token}
                role={session.profile.role}
                onGoToPlans={() => setActiveTab('plans')}
              />
            </motion.div>
          )}

          {/* TAB: REFERRALS (OWNER ONLY · Próximamente) */}
          {activeTab === 'referrals' && isOwner && (
            <motion.div
              key="tab-referrals"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
              className="space-y-5"
            >
              <Card className="border-amber-500/45 bg-amber-500/10 p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300">
                      <Gift className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-amber-500 px-2 py-0.5 text-[0.6875rem] font-bold tracking-wide text-zinc-950 uppercase">
                          Próximamente
                        </span>
                        <h2 className="text-base font-bold text-foreground sm:text-lg">
                          Programa de Referidos TuKiosco
                        </h2>
                      </div>
                      <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-foreground/85 sm:text-sm">
                        Estamos terminando el sistema de recomendación entre colegas del barrio.
                        Muy pronto vas a poder compartir tu enlace desde acá para sumar meses
                        bonificados cada vez que otro kiosco se sume a TuKiosco.
                      </p>
                    </div>
                  </div>
                </div>
              </Card>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <Card className="p-5">
                  <Badge variant="warning">Paso 1 · Pronto</Badge>
                  <h3 className="mt-3 text-sm font-semibold text-foreground">
                    Compartís tu enlace único
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    Se habilitará tu link personal para enviárselo por WhatsApp a otros kioscos o
                    despensas amigas de tu zona.
                  </p>
                </Card>

                <Card className="p-5">
                  <Badge variant="warning">Paso 2 · Pronto</Badge>
                  <h3 className="mt-3 text-sm font-semibold text-foreground">
                    Tu colega activa su mostrador
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    Apenas registra su comercio y carga sus primeras ventas en TuKiosco, el sistema
                    lo valida de forma automática.
                  </p>
                </Card>

                <Card className="p-5">
                  <Badge variant="warning">Beneficio · Pronto</Badge>
                  <h3 className="mt-3 text-sm font-semibold text-foreground">
                    Meses bonificados para ambos
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    Tanto tu negocio como el kiosco invitado recibirán automáticamente 1 mes
                    bonificado en su suscripción.
                  </p>
                </Card>
              </div>
            </motion.div>
          )}

          {/* TAB: NOTIFICATIONS */}
          {activeTab === 'notifications' && (
            <motion.div
              key="tab-notifications"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
            >
              <NotificationsPage
                notifications={notifications}
                nowMs={nowMs}
                onMarkRead={handleMarkNotificationRead}
                onMarkAllRead={handleMarkAllNotificationsRead}
                onNavigateTab={(tab) =>
                  setActiveTab(tab === 'whatsapp' ? (isOwner ? 'users' : 'sales') : tab)
                }
                soundEnabled={soundEnabled}
                onToggleSound={handleToggleNotificationSound}
                browserAlertsEnabled={browserAlertsEnabled}
                browserPermission={browserPermission}
                onEnableOrToggleBrowserAlerts={() => void handleEnableOrToggleBrowserAlerts()}
                onTestAlert={handleTestNotificationAlert}
              />
            </motion.div>
          )}

          {/* TAB: USERS (STRICTLY OWNER ONLY) */}
          {activeTab === 'users' && isOwner && (
            <motion.div
              key="tab-users"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
            >
              <UsersPanel
                profiles={profiles}
                currentProfileId={session.profile.id}
                token={session.token}
                tenantName={session.tenant.name}
                tenantWhatsappPhone={session.tenant.whatsappPhone}
                whatsappSales={whatsappSales}
                currency={voiceConfig.currency}
                onProfilesChange={setProfiles}
              />
            </motion.div>
          )}

          {/* TAB: ARCA INVOICING (OWNER ONLY · Próximamente) */}
          {activeTab === 'arca' && isOwner && (
            <motion.div
              key="tab-arca"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
              className="space-y-5"
            >
              {/* Unmistakable PRÓXIMAMENTE Banner */}
              <Card className="border-amber-500/45 bg-amber-500/10 p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300">
                      <Receipt className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-amber-500 px-2 py-0.5 text-[0.6875rem] font-bold tracking-wide text-zinc-950 uppercase">
                          Próximamente
                        </span>
                        <h2 className="text-base font-bold text-foreground sm:text-lg">
                          Facturación directa con ARCA (ex AFIP)
                        </h2>
                      </div>
                      <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-foreground/85 sm:text-sm">
                        Este módulo se encuentra en homologación oficial con ARCA. Mientras
                        habilitamos la emisión real con Clave Fiscal, ya podés probar acá mismo cómo
                        funciona el armado de Factura C o B usando tus ventas reales del mostrador
                        (modo simulación sin validez fiscal).
                      </p>
                    </div>
                  </div>
                </div>
              </Card>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Left: Interactive Fiscal Config + Real Sale Selector */}
                <Card className="space-y-5 p-5 sm:p-6 lg:col-span-7">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3.5">
                    <div>
                      <h3 className="text-sm font-semibold text-foreground sm:text-base">
                        Configurador y armado de comprobante (Simulación)
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Elegí tus datos de punto de venta y seleccioná una venta de tu caja.
                      </p>
                    </div>
                    <Badge variant="warning">Modo vista previa</Badge>
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                    <div>
                      <FieldLabel htmlFor="arca-iva">Condición IVA</FieldLabel>
                      <Select
                        id="arca-iva"
                        value={arcaTaxMode}
                        onChange={(e) => {
                          const mode = e.target.value as 'monotributo' | 'responsable';
                          setArcaTaxMode(mode);
                          setArcaDocType(mode === 'monotributo' ? 'C' : 'B');
                        }}
                      >
                        <option value="monotributo">Monotributo</option>
                        <option value="responsable">Resp. Inscripto</option>
                      </Select>
                    </div>

                    <div>
                      <FieldLabel htmlFor="arca-pto">Punto de Venta</FieldLabel>
                      <Select
                        id="arca-pto"
                        value={arcaPointOfSale}
                        onChange={(e) => setArcaPointOfSale(e.target.value)}
                      >
                        <option value="0001">0001 · Mostrador</option>
                        <option value="0002">0002 · Caja 2</option>
                        <option value="0003">0003 · TuKiosco</option>
                        <option value="0004">0004 · Turno Noche</option>
                      </Select>
                    </div>

                    <div>
                      <FieldLabel htmlFor="arca-doc-type">Tipo de Comprobante</FieldLabel>
                      <Select
                        id="arca-doc-type"
                        value={arcaDocType}
                        onChange={(e) => setArcaDocType(e.target.value as 'C' | 'B' | 'NC')}
                      >
                        <option value="C">Factura C</option>
                        <option value="B">Factura B</option>
                        <option value="NC">Nota de Crédito C</option>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                    <div>
                      <FieldLabel htmlFor="arca-receiver">Cliente / Receptor</FieldLabel>
                      <Input
                        id="arca-receiver"
                        type="text"
                        value={arcaReceiverName}
                        onChange={(e) => setArcaReceiverName(e.target.value)}
                        placeholder="Consumidor Final"
                      />
                    </div>
                    <div>
                      <FieldLabel htmlFor="arca-doc">DNI o CUIT receptor (opcional)</FieldLabel>
                      <Input
                        id="arca-doc"
                        type="text"
                        value={arcaReceiverDoc}
                        onChange={(e) => setArcaReceiverDoc(e.target.value)}
                        placeholder="Ej: 30-00000000-0 o Sin identificar"
                      />
                    </div>
                  </div>

                  <div className="space-y-3 border-t border-border pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground">
                        ¿Qué querés facturar en la prueba?
                      </span>
                      <div className="flex items-center gap-1 rounded-lg border border-border bg-muted/60 p-1">
                        <button
                          type="button"
                          onClick={() => setArcaSourceMode('single_sale')}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                            arcaSourceMode === 'single_sale'
                              ? 'bg-card text-foreground shadow-xs'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          Una venta de caja
                        </button>
                        <button
                          type="button"
                          onClick={() => setArcaSourceMode('period_bundle')}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                            arcaSourceMode === 'period_bundle'
                              ? 'bg-card text-foreground shadow-xs'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          Resumen ({overviewBounds.label})
                        </button>
                      </div>
                    </div>

                    {arcaSourceMode === 'single_sale' ? (
                      <div>
                        <FieldLabel htmlFor="arca-sale-select">
                          Seleccioná una venta registrada en tu caja
                        </FieldLabel>
                        <Select
                          id="arca-sale-select"
                          value={arcaActiveSale?.id || ''}
                          onChange={(e) => setArcaSelectedSaleId(e.target.value)}
                        >
                          {arcaSaleOptions.length === 0 ? (
                            <option value="">No hay ventas cargadas todavía</option>
                          ) : (
                            arcaSaleOptions.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.quantity}x {s.productName} · {fmt(s.totalPrice)} (
                                {s.paymentMethod})
                              </option>
                            ))
                          )}
                        </Select>
                      </div>
                    ) : (
                      <div className="rounded-xl border border-border bg-muted/25 p-3 text-xs text-muted-foreground">
                        Se incluyen las{' '}
                        <strong className="text-foreground">
                          {overviewSales.filter(isActualSaleItem).length} ventas
                        </strong>{' '}
                        del período <strong className="text-foreground">{overviewBounds.label}</strong>{' '}
                        por un total de{' '}
                        <strong className="font-mono-num text-foreground">
                          {fmt(periodMetrics.periodRevenue)}
                        </strong>{' '}
                        agrupadas para Consumidor Final.
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                    <span className="text-xs text-muted-foreground">
                      Próximamente se emitirá directo con tu Clave Fiscal sin recargar precios.
                    </span>
                    <Button
                      variant="primary"
                      size="md"
                      onClick={() => {
                        setArcaPreviewSeq((n) => n + 1);
                        setArcaGeneratedAt(new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
                      }}
                    >
                      <Receipt className="h-4 w-4" />
                      <span>Generar vista previa de factura</span>
                    </Button>
                  </div>
                </Card>

                {/* Right: Live Simulated Argentine Fiscal Ticket */}
                <Card className="p-5 sm:p-6 lg:col-span-5">
                  {(() => {
                    const periodSalesItems = overviewSales.filter(isActualSaleItem);
                    const ticketRows =
                      arcaSourceMode === 'period_bundle'
                        ? periodSalesItems.slice(0, 5).map((s) => ({
                            id: s.id,
                            label: `${s.quantity}x ${s.productName}`,
                            total: s.totalPrice,
                          }))
                        : arcaActiveSale
                        ? [
                            {
                              id: arcaActiveSale.id,
                              label: `${arcaActiveSale.quantity}x ${arcaActiveSale.productName}`,
                              total: arcaActiveSale.totalPrice,
                            },
                          ]
                        : [
                            {
                              id: 'sample-1',
                              label: '2x Coca Cola 500ml',
                              total: 3600,
                            },
                          ];

                    const ticketTotal =
                      arcaSourceMode === 'period_bundle'
                        ? periodMetrics.periodRevenue
                        : ticketRows.reduce((sum, r) => sum + r.total, 0);

                    const letter = arcaDocType === 'B' ? 'B' : 'C';
                    const docTitle =
                      arcaDocType === 'NC'
                        ? 'Nota de Crédito C'
                        : arcaDocType === 'B'
                        ? 'Factura B'
                        : 'Factura C';
                    const compNumber = `${arcaPointOfSale}-${String(arcaPreviewSeq).padStart(8, '0')}`;
                    const qrPattern = [
                      1, 1, 1, 0, 1, 1, 1,
                      1, 0, 1, 1, 1, 0, 1,
                      1, 1, 1, 0, 1, 1, 1,
                      0, 1, 0, 1, 0, 1, 0,
                      1, 1, 1, 1, 0, 1, 1,
                      1, 0, 1, 0, 1, 0, 1,
                      1, 1, 1, 0, 1, 1, 0,
                    ];

                    return (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-semibold text-foreground">
                              Comprobante de vista previa
                            </h3>
                            <p className="text-xs text-muted-foreground">
                              {arcaGeneratedAt
                                ? `Actualizado a las ${arcaGeneratedAt}`
                                : 'Simulación · Próximamente con ARCA real'}
                            </p>
                          </div>
                          <Badge variant="warning">Próximamente</Badge>
                        </div>

                        <div className="mt-4 rounded-xl border border-dashed border-amber-500/45 bg-muted/20 p-4 font-mono-num text-xs">
                          <div className="mb-3 rounded-md bg-amber-500/15 px-2.5 py-1 text-center font-sans text-[0.6875rem] font-bold text-amber-800 dark:text-amber-300">
                            VISTA PREVIA · PRÓXIMAMENTE (SIN VALIDEZ FISCAL)
                          </div>

                          <div className="flex items-start justify-between border-b border-border pb-3">
                            <div>
                              <p className="font-sans text-sm font-bold text-foreground">
                                {session.tenant.name}
                              </p>
                              <p className="text-[0.6875rem] text-muted-foreground">
                                {arcaTaxMode === 'monotributo'
                                  ? 'Responsable Monotributo'
                                  : 'IVA Responsable Inscripto'}
                              </p>
                              <p className="text-[0.6875rem] text-muted-foreground">
                                {docTitle} · N° {compNumber}
                              </p>
                            </div>
                            <span className="rounded-md border border-border bg-card px-2.5 py-1 text-base font-bold text-foreground">
                              {letter}
                            </span>
                          </div>

                          <div className="border-b border-border py-2 font-sans text-[0.6875rem] text-muted-foreground">
                            <p>
                              <strong className="text-foreground">Receptor:</strong>{' '}
                              {arcaReceiverName.trim() || 'Consumidor Final'}
                            </p>
                            {arcaReceiverDoc.trim() && (
                              <p>
                                <strong className="text-foreground">Doc / CUIT:</strong>{' '}
                                {arcaReceiverDoc.trim()}
                              </p>
                            )}
                          </div>

                          <div className="space-y-1.5 border-b border-border py-3">
                            {ticketRows.map((row) => (
                              <div key={row.id} className="flex justify-between gap-2">
                                <span className="truncate font-sans text-muted-foreground">
                                  {row.label}
                                </span>
                                <span className="shrink-0 font-semibold text-foreground">
                                  {fmt(row.total)}
                                </span>
                              </div>
                            ))}
                            {arcaSourceMode === 'period_bundle' && periodSalesItems.length > 5 && (
                              <p className="font-sans text-[0.6875rem] text-muted-foreground">
                                + {periodSalesItems.length - 5} ventas más incluidas en el total...
                              </p>
                            )}
                          </div>

                          <div className="flex items-center justify-between py-3">
                            <span className="font-sans text-xs font-semibold text-foreground">
                              TOTAL DEL COMPROBANTE
                            </span>
                            <span className="text-base font-bold text-primary">
                              {fmt(ticketTotal)}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-2.5">
                            <div className="space-y-0.5 text-[0.625rem] text-muted-foreground">
                              <p className="font-semibold text-foreground">
                                CAE de muestra: 7451{String(arcaPreviewSeq).padStart(10, '0')}
                              </p>
                              <p>Emisión real ARCA · Próximamente</p>
                            </div>
                            <svg
                              viewBox="0 0 70 70"
                              className="h-11 w-11 shrink-0 rounded bg-white p-1"
                              role="img"
                              aria-label="Código QR ilustrativo de factura ARCA"
                            >
                              {qrPattern.map((filled, idx) =>
                                filled ? (
                                  <rect
                                    key={idx}
                                    x={(idx % 7) * 10}
                                    y={Math.floor(idx / 7) * 10}
                                    width="9"
                                    height="9"
                                    fill="#18181b"
                                  />
                                ) : null
                              )}
                            </svg>
                          </div>
                        </div>

                        <div className="mt-4 flex justify-end">
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => window.print()}
                          >
                            <Printer className="h-3.5 w-3.5" />
                            <span>Imprimir vista previa</span>
                          </Button>
                        </div>
                      </>
                    );
                  })()}
                </Card>
              </div>
            </motion.div>
          )}

          {/* TAB: PLANS & TIERS */}
          {activeTab === 'plans' && isOwner && (
            <motion.div
              key="tab-plans"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
            >
              <PlansModule
                tenant={session.tenant}
                role={session.profile.role}
                authToken={session.token}
                onChangePlan={handleChangePlan}
                onNavigateTab={(tab) => setActiveTab(tab)}
                onTransferNotified={() => void refreshNotifications()}
              />
            </motion.div>
          )}

          {/* TAB: SUBSCRIPTION & FULL EXCEL BACKUP */}
          {activeTab === 'subscription' && isOwner && (
            <motion.div
              key="tab-subscription"
              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
              className="space-y-5"
            >
              {subFeedback && (
                <AlertBanner tone={subFeedback.type}>{subFeedback.message}</AlertBanner>
              )}

              {/* Prominent Paused Service Notice OR Active Plan Banner */}
              <Card
                className={`p-5 sm:p-6 ${
                  isPaused ? 'border-amber-500/40 bg-amber-500/5' : ''
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div
                      className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        isPaused
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          : 'bg-primary/10 text-primary'
                      }`}
                    >
                      {isPaused ? (
                        <PauseCircle className="h-5 w-5" />
                      ) : (
                        <ShieldCheck className="h-5 w-5" />
                      )}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold text-foreground sm:text-lg">
                          {isPaused
                            ? 'Tu servicio está pausado'
                            : 'Tu servicio de TuKiosco está activo'}
                        </h2>
                        <Badge variant={isPaused ? 'warning' : 'success'}>
                          {isPaused ? 'Servicio pausado' : 'Activo'}
                        </Badge>
                      </div>
                      <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-muted-foreground sm:text-sm">
                        {isPaused
                          ? 'No se están permitiendo cargas nuevas sobre la caja, pero toda tu historia sigue guardada. Podés bajar tus datos completos en Excel ahora mismo o renovar para volver a operar.'
                          : 'Tu comercio recibe audios, carga ventas al instante y guarda tu historial sin límites. Podés descargar tu respaldo completo en Excel en cualquier momento; si tu plan vence, la caja pasa a modo solo lectura sin borrar tus registros.'}
                      </p>
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                        {(() => {
                          const planDef = getPlanDefinition(session.tenant.planTier);
                          const cycle = normalizeBillingCycle(session.tenant.billingCycle);
                          const cycleOpt = getBillingCycleOption(cycle);
                          const pricing = calculatePlanPricing(planDef.priceArs, cycle);
                          return (
                            <span className="rounded-md border border-border bg-muted/40 px-2.5 py-1 font-semibold text-foreground">
                              {planDef.name} · {cycleOpt.shortLabel} ·{' '}
                              {formatPlanPriceArs(pricing.effectiveMonthlyArs)}/mes
                              {pricing.months > 1
                                ? ` (Total ${formatPlanPriceArs(pricing.totalArs)})`
                                : ''}
                            </span>
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() => setActiveTab('plans')}
                          className="font-semibold text-primary underline underline-offset-2 hover:opacity-85"
                        >
                          Ver descuentos o cambiar de plan →
                        </button>
                      </div>
                      {isPaused && session.tenant.pausedAt && (
                        <p className="mt-1.5 font-mono-num text-[0.6875rem] text-muted-foreground">
                          Vencido el{' '}
                          {new Date(session.tenant.pausedAt).toLocaleDateString('es-AR')}
                        </p>
                      )}
                    </div>
                  </div>

                  {isOwner && isPaused && (
                    <Button
                      variant="primary"
                      size="md"
                      disabled={subUpdating}
                      onClick={() => {
                        if (tenantIsBasePlan) {
                          void handleSubscriptionChange();
                        } else {
                          setActiveTab('plans');
                        }
                      }}
                    >
                      <PlayCircle className="h-4 w-4" />
                      <span>
                        {subUpdating
                          ? 'Reactivando...'
                          : tenantIsBasePlan
                          ? 'Reactivar Plan Base'
                          : 'Renovar plan y avisar pago'}
                      </span>
                    </Button>
                  )}
                </div>
              </Card>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                {/* Full Excel Backup Card */}
                <Card
                  className={`flex flex-col justify-between p-5 sm:p-6 ${
                    isPaused ? 'lg:col-span-7' : 'lg:col-span-12'
                  }`}
                >
                  <div>
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <FileSpreadsheet className="h-4 w-4" />
                      </div>
                      <div>
                        <h3 className="text-base font-semibold text-foreground">
                          Descargá toda tu información en Excel
                        </h3>
                        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                          Bajá en un clic una planilla ordenada con 4 solapas: historial completo de
                          ventas y gastos, ranking de lo más vendido, fiados pendientes de cobro y
                          nómina de tu equipo con horarios.
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <div className="rounded-lg border border-border bg-muted/20 p-3">
                        <p className="text-[0.6875rem] text-muted-foreground">Movimientos</p>
                        <p className="font-mono-num mt-0.5 text-base font-bold text-foreground">
                          {sales.length}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border bg-muted/20 p-3">
                        <p className="text-[0.6875rem] text-muted-foreground">Fiados abiertos</p>
                        <p className="font-mono-num mt-0.5 text-base font-bold text-foreground">
                          {fiadoAccounts.pending.length}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border bg-muted/20 p-3">
                        <p className="text-[0.6875rem] text-muted-foreground">Equipo</p>
                        <p className="font-mono-num mt-0.5 text-base font-bold text-foreground">
                          {profiles.length}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border bg-muted/20 p-3">
                        <p className="text-[0.6875rem] text-muted-foreground">Formato</p>
                        <p className="mt-0.5 text-base font-bold text-primary">Excel</p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                    <span className="text-xs text-muted-foreground">
                      Incluye ventas históricas, gastos y fiados por cliente.
                    </span>
                    <Button
                      variant="primary"
                      size="md"
                      disabled={exportingBackup}
                      onClick={handleFullBackupExport}
                    >
                      <Download className="h-4 w-4" />
                      <span>
                        {exportingBackup
                          ? 'Preparando Excel...'
                          : 'Descargar toda mi información en Excel'}
                      </span>
                    </Button>
                  </div>
                </Card>

                {/* Owner Renewal Card (shown only when subscription is expired/read-only) */}
                {isPaused && (
                  <Card className="flex flex-col justify-between p-5 sm:p-6 lg:col-span-5">
                    <div>
                      <h3 className="text-base font-semibold text-foreground">
                        Renovación de cuenta
                      </h3>
                      <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                        Tu cuenta no se borra. Para volver a operar, transferí el
                        monto del plan y avisá el pago; al validarlo recuperás la
                        carga por voz y WhatsApp.
                      </p>
                    </div>

                    <div className="mt-5 border-t border-border pt-4">
                      {!isOwner ? (
                        <AlertBanner tone="info">
                          Solo el perfil Dueño puede renovar la suscripción del comercio.
                        </AlertBanner>
                      ) : (
                        <Button
                          variant="primary"
                          size="md"
                          fullWidth
                          disabled={subUpdating}
                          onClick={() => {
                            if (tenantIsBasePlan) {
                              void handleSubscriptionChange();
                            } else {
                              setActiveTab('plans');
                            }
                          }}
                        >
                          <PlayCircle className="h-4 w-4" />
                          <span>
                            {subUpdating
                              ? 'Reactivando...'
                              : tenantIsBasePlan
                              ? 'Reactivar Plan Base'
                              : 'Renovar plan y avisar pago'}
                          </span>
                        </Button>
                      )}
                    </div>
                  </Card>
                )}
              </div>

              <BankTransferCard
                planTier={getPlanDefinition(session.tenant.planTier).id}
                billingCycle={normalizeBillingCycle(session.tenant.billingCycle)}
                kioscoName={session.tenant.name}
                authToken={session.token}
                role={session.profile.role}
                onNotified={() => void refreshNotifications()}
              />
            </motion.div>
          )}

          {/* TAB: CONFIGURATION WITH TOP SUB-SECTIONS */}
          {activeTab === 'settings' && (() => {
            const SETTINGS_SECTIONS: Array<{
              id: 'resumen' | VoiceSettingsSection;
              step: string;
              label: string;
              title: string;
              description: string;
              icon: typeof SlidersHorizontal;
            }> = [
              {
                id: 'resumen',
                step: '01',
                label: 'Resumen',
                title: 'Pantalla de Resumen',
                description:
                  'Elegí qué tarjetas, gráficos y bloques aparecen al abrir tu panel principal.',
                icon: SlidersHorizontal,
              },
              {
                id: 'envases',
                step: '02',
                label: 'Moneda y envases',
                title: 'Moneda y equivalencias de envases',
                description:
                  'Configurá tu moneda y cuántas unidades trae cada cajón, pack o canasta.',
                icon: Package,
              },
              {
                id: 'voz',
                step: '03',
                label: 'Voz y glosario',
                title: 'Anotador de voz y glosario',
                description:
                  'Controlá el consumo de transcripción, topes en USD y palabras propias del mostrador.',
                icon: Mic,
              },
            ];
            const activeZone =
              SETTINGS_SECTIONS.find((s) => s.id === settingsSection) || SETTINGS_SECTIONS[0];

            return (
              <motion.div
                key="tab-settings"
                initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
                className="space-y-6"
              >
                {/* Top Subtítulos Navigation: comfortable stacked/3-col responsive bar */}
                <div className="space-y-3">
                  <div
                    role="tablist"
                    aria-label="Secciones de configuración"
                    className="grid grid-cols-1 gap-1.5 rounded-xl border border-border bg-muted/45 p-1.5 sm:grid-cols-3"
                  >
                    {SETTINGS_SECTIONS.map((sec) => {
                      const Icon = sec.icon;
                      const isSelected = settingsSection === sec.id;
                      return (
                        <button
                          key={sec.id}
                          type="button"
                          role="tab"
                          id={`settings-tab-${sec.id}`}
                          aria-selected={isSelected}
                          aria-controls={`settings-panel-${sec.id}`}
                          onClick={() => setSettingsSection(sec.id)}
                          className={`flex min-h-11 items-center justify-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-all sm:justify-start sm:px-3 ${
                            isSelected
                              ? 'border-border bg-card text-foreground shadow-xs'
                              : 'border-transparent text-muted-foreground hover:bg-card/60 hover:text-foreground'
                          }`}
                        >
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isSelected ? 'text-primary' : 'text-muted-foreground'
                            }`}
                          />
                          <span className="whitespace-nowrap">{sec.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Active Zone Banner */}
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-1 pb-3">
                    <div>
                      <h2 className="text-base font-semibold text-foreground sm:text-lg">
                        <span className="font-mono-num mr-2 text-xs font-semibold text-primary">
                          {activeZone.step}.
                        </span>
                        {activeZone.title}
                      </h2>
                      <p className="mt-0.5 text-xs text-muted-foreground sm:text-sm">
                        {activeZone.description}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Active Zone Content */}
                <div
                  role="tabpanel"
                  id={`settings-panel-${activeZone.id}`}
                  aria-labelledby={`settings-tab-${activeZone.id}`}
                >
                  {settingsSection === 'resumen' ? (
                    <SummaryConfigurator
                      visibility={summaryVisibility}
                      onToggleWidget={handleToggleSummaryWidget}
                      onResetAll={handleResetSummaryVisibility}
                      onGoToOverview={() => setActiveTab('overview')}
                    />
                  ) : (
                    <VoiceSettingsPanel
                      activeSection={settingsSection}
                      config={voiceConfig}
                      usage={voiceUsage}
                      userRole={session.profile.role}
                      groqConfigured={groqConfigured}
                      onSaveConfig={handleSaveVoiceConfig}
                    />
                  )}
                </div>
              </motion.div>
            );
          })()}
        </main>

        {/* Mobile Slide-Up Administration Drawer */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <div className="fixed inset-0 z-50 flex flex-col justify-end lg:hidden">
              <motion.button
                type="button"
                aria-label="Cerrar menú móvil"
                onClick={() => setMobileMenuOpen(false)}
                initial={prefersReducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={prefersReducedMotion ? undefined : { opacity: 0 }}
                className="absolute inset-0 bg-black/50 backdrop-blur-xs"
              />
              <motion.div
                role="dialog"
                aria-modal="true"
                aria-label="Menú de administración"
                initial={prefersReducedMotion ? false : { y: '100%' }}
                animate={{ y: 0 }}
                exit={prefersReducedMotion ? undefined : { y: '100%' }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.22, ease: 'easeOut' }}
                className="relative z-10 rounded-t-2xl border-t border-border bg-card p-4 pb-6 shadow-2xl"
              >
                <div className="mb-3 flex items-center justify-between border-b border-border pb-3">
                  <div>
                    <p className="text-sm font-semibold text-foreground">Administración</p>
                    <p className="text-xs text-muted-foreground">{session.tenant.name}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="Cerrar menú"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="max-h-[60vh] space-y-1.5 overflow-y-auto">
                  {mobileDrawerItems.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-3 text-left text-sm transition-all ${
                          active
                            ? 'sidebar-nav-item-active font-bold'
                            : 'border-transparent font-semibold text-foreground hover:bg-muted/60'
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          <Icon
                            className={`h-4 w-4 ${
                              active ? 'text-primary' : item.iconTone
                            }`}
                          />
                          <span>{item.label}</span>
                        </span>
                        {item.badgeText && (
                          <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[0.6875rem] font-semibold text-amber-700 dark:text-amber-300">
                            {item.badgeText}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 border-t border-border pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setShowGuideModal(true);
                    }}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 py-2.5 text-xs font-medium text-foreground hover:bg-accent"
                  >
                    <BookOpen className="sidebar-icon-tone-2 h-4 w-4" />
                    <span>Guía rápida</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setSupportFeedback(null);
                      setShowSupportModal(true);
                    }}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 py-2.5 text-xs font-medium text-foreground hover:bg-accent"
                  >
                    <Headphones className="sidebar-icon-tone-3 h-4 w-4" />
                    <span>Soporte 24/7</span>
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Clean 5-Action Mobile Bottom Navigation */}
        <nav
          aria-label="Navegación móvil"
          className="fixed right-0 bottom-0 left-0 z-40 grid min-h-16 grid-cols-5 border-t border-border bg-background/95 py-1.5 backdrop-blur-md lg:hidden"
        >
          {mobileBottomOperacionItems.map((item) => {
            const Icon = item.icon;
            const active = !mobileMenuOpen && activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setActiveTab(item.id);
                }}
                className={`relative flex min-w-0 flex-col items-center justify-center gap-1 px-1 text-[0.6875rem] font-medium transition-colors ${
                  active ? 'text-primary' : 'text-muted-foreground'
                }`}
              >
                <div className="relative">
                  <Icon className="h-5 w-5" />
                  {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                    <span className="font-mono-num absolute -top-1.5 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[0.5625rem] font-bold text-destructive-foreground shadow-xs">
                      {item.badgeCount > 9 ? '9+' : item.badgeCount}
                    </span>
                  )}
                </div>
                <span className="whitespace-nowrap">{item.shortLabel}</span>
              </button>
            );
          })}

          <button
            type="button"
            aria-expanded={mobileMenuOpen}
            onClick={() => setMobileMenuOpen((v) => !v)}
            className={`relative flex min-w-0 flex-col items-center justify-center gap-1 px-1 text-[0.6875rem] font-medium transition-colors ${
              mobileMenuOpen || mobileDrawerItems.some((a) => a.id === activeTab)
                ? 'text-primary'
                : 'text-muted-foreground'
            }`}
          >
            <div className="relative">
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              {!mobileMenuOpen && mobileDrawerItems.some((a) => a.id === activeTab) && (
                <span className="absolute -top-0.5 -right-1 h-2 w-2 rounded-full bg-primary" />
              )}
            </div>
            <span className="whitespace-nowrap">Menú</span>
          </button>
        </nav>
      </div>

      {/* Edit Sale Modal */}
      <Modal
        open={Boolean(editingSale && editDraft)}
        onClose={() => setEditingSale(null)}
        title="Editar ítem registrado"
        titleId="edit-sale-title"
        closeLabel="Cerrar edición"
        size="sm"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setEditingSale(null)}>
              Cancelar
            </Button>
            <Button type="submit" form="edit-sale-form" variant="primary" size="sm">
              Guardar cambios
            </Button>
          </>
        }
      >
        {editDraft && (
          <form id="edit-sale-form" onSubmit={saveEditModal} className="space-y-3.5">
            {editError && (
              <AlertBanner tone="error" role="alert">
                {editError}
              </AlertBanner>
            )}

            <div>
              <FieldLabel htmlFor="edit-prod">Producto</FieldLabel>
              <Input
                id="edit-prod"
                type="text"
                required
                value={editDraft.productName}
                onChange={(e) =>
                  setEditDraft({ ...editDraft, productName: e.target.value })
                }
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="edit-qty">Cantidad</FieldLabel>
                <Input
                  id="edit-qty"
                  type="number"
                  inputMode="decimal"
                  min={0.001}
                  step="0.01"
                  required
                  value={editDraft.quantity}
                  onChange={(e) =>
                    setEditDraft({
                      ...editDraft,
                      quantity: Math.max(
                        0.001,
                        Math.round((Number(e.target.value) || 1) * 1000) / 1000
                      ),
                    })
                  }
                  className="font-mono-num"
                />
              </div>
              <div>
                <FieldLabel htmlFor="edit-price">Precio Unitario ($)</FieldLabel>
                <Input
                  id="edit-price"
                  type="number"
                  min={0}
                  required
                  value={editDraft.unitPrice}
                  onChange={(e) =>
                    setEditDraft({
                      ...editDraft,
                      unitPrice: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="font-mono-num"
                />
              </div>
            </div>

            <div>
              <FieldLabel htmlFor="edit-payment">Medio de pago</FieldLabel>
              <Select
                id="edit-payment"
                value={editDraft.paymentMethod}
                onChange={(e) =>
                  setEditDraft({
                    ...editDraft,
                    paymentMethod: e.target.value as PaymentMethod,
                  })
                }
              >
                <option value="Efectivo">Efectivo</option>
                <option value="Mercado Pago">Mercado Pago</option>
                <option value="Transferencia">Transferencia</option>
                <option value="Tarjeta">Tarjeta</option>
                <option value="Fiado">Fiado</option>
              </Select>
              {editingSale?.paymentMethodInferred && (
                <p className="mt-1 text-[0.6875rem] text-amber-600 dark:text-amber-400">
                  Este medio se asumió porque no lo dictaste. Al guardar queda confirmado.
                </p>
              )}
            </div>
          </form>
        )}
      </Modal>

      {/* Guía rápida de uso Modal (palabras clave de voz + guardado en base de datos) */}
      <Modal
        open={showGuideModal}
        onClose={() => setShowGuideModal(false)}
        title="Guía de uso · Palabras clave de voz y base de datos"
        titleId="guide-modal-title"
        closeLabel="Cerrar guía de uso"
        size="lg"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setShowGuideModal(false);
                setShowSupportModal(true);
              }}
              className="font-semibold text-primary underline underline-offset-2 hover:opacity-85"
            >
              ¿Tenés dudas? Hablá con Soporte 24/7 →
            </button>
            <Button variant="primary" size="sm" onClick={() => setShowGuideModal(false)}>
              Entendido
            </Button>
          </div>
        }
      >
        <div className="space-y-4 text-xs leading-relaxed text-muted-foreground">
          <p className="rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-foreground">
            Dictá en <strong>Modo Mostrador</strong> (botón <strong>Anotar producto</strong>) o
            por WhatsApp. El modelo de voz detecta la operación por sus palabras clave, prepara la
            tarjeta de revisión y <strong>solo guarda en la base cuando tocás Confirmar</strong>.
          </p>

          <div>
            <h3 className="mb-2 text-xs font-semibold text-foreground">
              1. Operaciones que detecta el modelo de voz y dónde se guardan
            </h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="rounded-xl border border-border bg-muted/20 p-3">
                <p className="font-semibold text-foreground">
                  Venta común · <span className="font-normal text-muted-foreground">Guarda en Ventas</span>
                </p>
                <p className="mt-1">
                  Palabras: decí producto + cantidad + precio, o{' '}
                  <strong className="text-foreground">vendí, anotá, registrá, a, por, cada una (c/u), en total</strong>.
                  Si decís <em>en total</em>, divide por la cantidad.
                </p>
                <p className="font-mono-num mt-1.5 text-[0.6875rem] text-foreground">
                  “2 cocas de 2,25 a 3200 cada una”
                </p>
              </div>

              <div className="rounded-xl border border-border bg-muted/20 p-3">
                <p className="font-semibold text-foreground">
                  Fiado · <span className="font-normal text-muted-foreground">Guarda en Quién nos debe hoy</span>
                </p>
                <p className="mt-1">
                  Palabras:{' '}
                  <strong className="text-foreground">fiado a [nombre], fiao, cuenta corriente, anotale a [nombre], anotado</strong>.
                  Guarda cliente y deuda sin sumar caja cobrada.
                </p>
                <p className="font-mono-num mt-1.5 text-[0.6875rem] text-foreground">
                  “fiado a la señora Marta dos Coca de 2,25 a 3200”
                </p>
              </div>

              <div className="rounded-xl border border-border bg-muted/20 p-3">
                <p className="font-semibold text-foreground">
                  Cobro de fiado · <span className="font-normal text-muted-foreground">Suma al cierre</span>
                </p>
                <p className="mt-1">
                  Palabras:{' '}
                  <strong className="text-foreground">cobrale a [nombre], me pagó [nombre], saldó, pagó el fiado, de su cuenta</strong>.
                  Guarda cliente, monto y medio de cobro.
                </p>
                <p className="font-mono-num mt-1.5 text-[0.6875rem] text-foreground">
                  “Marta me pagó 5000 del fiado por transferencia”
                </p>
              </div>

              <div className="rounded-xl border border-border bg-muted/20 p-3">
                <p className="font-semibold text-foreground">
                  Préstamo de envases · <span className="font-normal text-muted-foreground">Solo clientes</span>
                </p>
                <p className="mt-1">
                  Palabras:{' '}
                  <strong className="text-foreground">me debe, se llevó, presté, préstamo</strong> +{' '}
                  <strong className="text-foreground">envases, retornables, cajón/es, canasta, botellón, sifón, botellas</strong>.
                </p>
                <p className="font-mono-num mt-1.5 text-[0.6875rem] text-foreground">
                  “Juan se llevó 2 cajones de cerveza”
                </p>
              </div>

              <div className="rounded-xl border border-border bg-muted/20 p-3">
                <p className="font-semibold text-foreground">
                  Devolución de envases · <span className="font-normal text-muted-foreground">Descuenta pendientes</span>
                </p>
                <p className="mt-1">
                  Palabras:{' '}
                  <strong className="text-foreground">devolvió, devolución, trajo, me trajo</strong> +{' '}
                  <strong className="text-foreground">envases, cajones, canastas, botellones, sifones</strong>.
                  Salda préstamos del cliente por orden.
                </p>
                <p className="font-mono-num mt-1.5 text-[0.6875rem] text-foreground">
                  “devolución de 4 cajones de Marta”
                </p>
              </div>

              <div className="rounded-xl border border-border bg-muted/20 p-3">
                <p className="font-semibold text-foreground">
                  Pago a proveedor · <span className="font-normal text-muted-foreground">Guarda comprobante</span>
                </p>
                <p className="mt-1">
                  Palabras:{' '}
                  <strong className="text-foreground">pagué, aboné, le di, entregué</strong> +{' '}
                  <strong className="text-foreground">proveedor, distribuidora, reparto, mayorista</strong> +{' '}
                  <strong className="text-foreground">factura / remito N°</strong>.
                </p>
                <p className="font-mono-num mt-1.5 text-[0.6875rem] text-foreground">
                  “pagué 15 mil al proveedor de lácteos factura 0004-1234”
                </p>
              </div>

              <div className="rounded-xl border border-border bg-muted/20 p-3">
                <p className="font-semibold text-foreground">
                  Compra con remito · <span className="font-normal text-muted-foreground">Proveedores y Gastos</span>
                </p>
                <p className="mt-1">
                  Palabras:{' '}
                  <strong className="text-foreground">recibí mercadería, recepción, bajó mercadería, compra con remito, remito [N°]</strong>.
                  Guarda la recepción sin restar caja.
                </p>
                <p className="font-mono-num mt-1.5 text-[0.6875rem] text-foreground">
                  “recibí mercadería de Coca Cola remito 8821”
                </p>
              </div>

              <div className="rounded-xl border border-border bg-muted/20 p-3">
                <p className="font-semibold text-foreground">
                  Gasto suelto · <span className="font-normal text-muted-foreground">Resta del cajón</span>
                </p>
                <p className="mt-1">
                  Palabras:{' '}
                  <strong className="text-foreground">pagué, gasté, saqué de caja, caja chica, gasto suelto</strong>.
                  Descuenta del efectivo esperado sin inflar ventas.
                </p>
                <p className="font-mono-num mt-1.5 text-[0.6875rem] text-foreground">
                  “gasté 3500 de hielo en efectivo”
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-xl border border-border bg-muted/20 p-3">
              <p className="font-semibold text-foreground">
                2. Medios de pago detectados
              </p>
              <ul className="mt-1.5 space-y-1">
                <li>
                  <strong className="text-foreground">Efectivo:</strong> <em>efectivo</em> (o por defecto si no nombrás otro).
                </li>
                <li>
                  <strong className="text-foreground">Mercado Pago:</strong> <em>mercado pago, mp, qr</em>.
                </li>
                <li>
                  <strong className="text-foreground">Transferencia:</strong> <em>transferencia, transf, alias, cbu, cvu, ualá, brubank, modo, naranja x</em>.
                </li>
                <li>
                  <strong className="text-foreground">Tarjeta:</strong> <em>tarjeta, débito, crédito, posnet</em>.
                </li>
                <li>
                  <strong className="text-foreground">Fiado:</strong> <em>fiado, fiao, cuenta corriente, anotado</em>.
                </li>
              </ul>
            </div>

            <div className="rounded-xl border border-border bg-muted/20 p-3">
              <p className="font-semibold text-foreground">
                3. Números, packs y guardado seguro
              </p>
              <ul className="mt-1.5 space-y-1">
                <li>
                  <strong className="text-foreground">Pesos y fiambres:</strong> entiende gramos y kilos fraccionados (<em>700 gramos de salame a 5600</em>, <em>un kilo y medio de pan</em>).
                </li>
                <li>
                  <strong className="text-foreground">Números argentinos:</strong> entiende <em>dos lucas</em>, <em>dos lucas y media</em> ($2.500), <em>quince mil</em> ($15.000) y litros (<em>2,25</em>).
                </li>
                <li>
                  <strong className="text-foreground">Packs y envases:</strong> reconoce <em>cajón, pack, docena, canasta, botellón y sifón</em> según tu <strong>Configuración</strong>.
                </li>
                <li>
                  <strong className="text-foreground">Múltiples ítems:</strong> separá varias operaciones en un audio diciendo <em>“y”</em> o haciendo una breve pausa.
                </li>
                <li>
                  <strong className="text-foreground">Sin inventar datos:</strong> si falta monto o cliente lo marca en rojo hasta que lo completes y confirmes.
                </li>
              </ul>
            </div>
          </div>
        </div>
      </Modal>

      {/* Soporte 24/7 Modal (WhatsApp + Email) */}
      <Modal
        open={showSupportModal}
        onClose={() => setShowSupportModal(false)}
        title="Soporte 24/7 · TuKiosco"
        subtitle="Respondemos a cualquier hora por WhatsApp o por email."
        titleId="support-modal-title"
        closeLabel="Cerrar soporte"
        size="sm"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <a
              href={`mailto:${encodeURIComponent(
                supportConfig.supportEmail
              )}?subject=${encodeURIComponent(
                supportSubject.trim() || `Soporte TuKiosco · ${session.tenant.name}`
              )}&body=${encodeURIComponent(
                `Kiosco: ${session.tenant.name}\nUsuario: ${session.profile.fullName}\n\n${supportMessage}`
              )}`}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Abrir en mi email</span>
            </a>

            <Button
              type="submit"
              form="support-modal-form"
              variant="primary"
              size="sm"
              disabled={supportSending}
            >
              <Send className="h-3.5 w-3.5" />
              <span>{supportSending ? 'Enviando...' : 'Enviar por Email'}</span>
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-muted-foreground">
            Escribinos a cualquier hora si necesitás ayuda para vincular WhatsApp, cargar tus turnos
            o descargar tu cierre. Respondemos 24/7 por WhatsApp y por email.
          </p>

          <a
            href={
              supportConfig.whatsappDigits
                ? `https://wa.me/${supportConfig.whatsappDigits}?text=${encodeURIComponent(
                    `Hola! Necesito ayuda con TuKiosco (${session.tenant.name} · ${session.profile.fullName}): ${
                      supportMessage.trim() || 'Consulta desde el tablero.'
                    }`
                  )}`
                : `https://wa.me/?text=${encodeURIComponent(
                    `Hola! Necesito ayuda con TuKiosco (${session.tenant.name} · ${session.profile.fullName}): ${
                      supportMessage.trim() || 'Consulta desde el tablero.'
                    }`
                  )}`
            }
            target="_blank"
            rel="noopener noreferrer"
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
          >
            <MessageSquare className="h-4 w-4" />
            <span>Enviar mensaje por WhatsApp 24/7</span>
          </a>

          <div className="relative flex items-center py-1">
            <div className="grow border-t border-border" />
            <span className="mx-3 shrink text-[0.6875rem] text-muted-foreground">
              o mandanos el mismo mensaje por email
            </span>
            <div className="grow border-t border-border" />
          </div>

          <form id="support-modal-form" onSubmit={handleSupportSubmit} className="space-y-3">
            {supportFeedback && (
              <AlertBanner tone={supportFeedback.type}>{supportFeedback.message}</AlertBanner>
            )}

            <div>
              <FieldLabel htmlFor="sup-subject">Asunto (opcional)</FieldLabel>
              <Input
                id="sup-subject"
                type="text"
                placeholder="Ej: Consulta sobre carga por audio o Excel"
                value={supportSubject}
                onChange={(e) => setSupportSubject(e.target.value)}
              />
            </div>

            <div>
              <FieldLabel htmlFor="sup-msg">Tu mensaje para soporte</FieldLabel>
              <Textarea
                id="sup-msg"
                required
                rows={4}
                placeholder="Contanos qué pasó o qué necesitás configurar en tu kiosco..."
                value={supportMessage}
                onChange={(e) => setSupportMessage(e.target.value)}
              />
            </div>
          </form>
        </div>
      </Modal>

      {/* Offline / Error Audio Queue Modal */}
      <Modal
        open={showQueueModal}
        onClose={() => setShowQueueModal(false)}
        title={`Cola local de audios (${queuedJobs.length} pendientes)`}
        subtitle="Audios guardados en este navegador cuando se corta la conexión."
        titleId="queue-modal-title"
        closeLabel="Cerrar cola"
        size="md"
        footer={
          <Button variant="primary" size="sm" onClick={() => setShowQueueModal(false)}>
            Cerrar
          </Button>
        }
      >
        <div className="space-y-3 text-xs">
          {queuedJobs.length === 0 ? (
            <p className="py-4 text-center text-muted-foreground">
              No hay audios pendientes en este dispositivo.
            </p>
          ) : (
            queuedJobs.map((job) => (
              <div
                key={job.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/20 p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-foreground">
                    Audio {Math.max(1, job.durationSeconds)}s · {job.status}
                  </p>
                  {job.transcript && (
                    <p className="mt-0.5 truncate text-muted-foreground">“{job.transcript}”</p>
                  )}
                  {job.lastError && (
                    <p className="mt-0.5 text-amber-600 dark:text-amber-400">{job.lastError}</p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {job.status === 'ready_review' && job.operations && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        setPendingOps(job.operations || []);
                        setPendingRawTranscript(job.transcript || '');
                        setPendingQueueJobId(job.id);
                        setPendingSource('web_audio');
                        setShowQueueModal(false);
                      }}
                    >
                      Revisar
                    </Button>
                  )}
                  {job.status !== 'ready_review' && job.status !== 'transcribing' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={processingAudio}
                      onClick={() => {
                        setShowQueueModal(false);
                        void processQueuedAudioJob(job);
                      }}
                    >
                      Reintentar
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => void deleteQueueJobState(job.id)}
                    aria-label="Descartar audio pendiente"
                    className="rounded-lg border border-border bg-background p-1.5 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </Modal>

      {/* Owner Fiado Customer Rename / Privacy Modal */}
      <Modal
        open={Boolean(managingCustomer)}
        onClose={() => setManagingCustomer(null)}
        title={`Cliente fiado: ${managingCustomer?.customerName || ''}`}
        subtitle="Unificá el nombre o exportá/borrá sus registros según Ley 25.326."
        titleId="manage-customer-title"
        closeLabel="Cerrar cliente"
        size="sm"
        footer={
          <Button variant="secondary" size="sm" onClick={() => setManagingCustomer(null)}>
            Cerrar
          </Button>
        }
      >
        {managingCustomer && (
          <div className="space-y-4 text-xs">
            {customerPrivacyResult && (
              <AlertBanner tone="success">{customerPrivacyResult}</AlertBanner>
            )}
            <form onSubmit={handleRenameFiadoCustomer} className="space-y-2.5">
              <FieldLabel htmlFor="rename-fiado-input">
                Renombrar o unificar cliente manualmente
              </FieldLabel>
              <Input
                id="rename-fiado-input"
                type="text"
                required
                value={renameCustomerInput}
                onChange={(e) => setRenameCustomerInput(e.target.value)}
                placeholder="Ej: Marta Pérez"
              />
              <Button type="submit" variant="primary" size="sm" fullWidth>
                Guardar nombre unificado
              </Button>
            </form>

            <div className="space-y-2 border-t border-border pt-3">
              <p className="font-semibold text-foreground">Privacidad y exportación (AR)</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleCustomerPrivacyAction(false)}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Exportar JSON</span>
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={() => void handleCustomerPrivacyAction(true)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Exportar y borrar</span>
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Floating Cross-Browser & Mobile Emergent Notification Popups */}
      <NotificationToasts
        toasts={toastNotifications}
        nowMs={nowMs}
        onDismiss={dismissToastNotification}
        onOpenNotification={(note, targetTab) => {
          dismissToastNotification(note.id);
          if (!note.read && !note.id.startsWith('test-')) {
            void handleMarkNotificationRead(note.id);
          }
          setActiveTab(targetTab === 'whatsapp' ? (isOwner ? 'users' : 'sales') : targetTab);
        }}
      />

      {/* Floating Bot Asistente Quick Chat Widget */}
      <FloatingBotWidget
        planTier={session.tenant.planTier}
        token={session.token}
        hidden={activeTab === 'assistant' || mobileMenuOpen}
        onGoToPlans={() => setActiveTab('plans')}
        onExpandToTab={() => setActiveTab('assistant')}
      />

      {/* Change Calculator Modal (triggered from header icon or cash confirmation cards) */}
      <ChangeCalculatorModal
        open={showChangeCalcModal}
        onClose={() => setShowChangeCalcModal(false)}
        currency={voiceConfig.currency}
        pendingCashTotal={pendingCashTotal}
      />
    </div>
  );
}
