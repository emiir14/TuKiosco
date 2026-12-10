import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Lock,
  MessageCircle,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { BusinessAssistantContext } from '../lib/botAssistant';
import { hasPlanCapability } from '../lib/plans';
import { formatARS } from '../lib/analytics';
import type { BotChatMessage, PlanTier, UserRole } from '../types';

interface BotAssistantPanelProps {
  planTier?: PlanTier;
  token: string;
  role?: UserRole;
  onGoToPlans: () => void;
}

export const BotAssistantPanel: React.FC<BotAssistantPanelProps> = ({
  planTier,
  token,
  role,
  onGoToPlans,
}) => {
  const isUnlocked = hasPlanCapability(planTier, 'bot_chat');
  const hasStock = hasPlanCapability(planTier, 'stock_sync');

  const [messages, setMessages] = useState<BotChatMessage[]>([]);
  const [snapshot, setSnapshot] = useState<BusinessAssistantContext | null>(null);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const listEndRef = useRef<HTMLDivElement>(null);

  const loadMessages = useCallback(async () => {
    if (!isUnlocked || !token) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/bot/messages', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        messages?: BotChatMessage[];
        snapshot?: BusinessAssistantContext;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'No pudimos cargar el historial del bot.');
      }
      setMessages(data.messages || []);
      if (data.snapshot) setSnapshot(data.snapshot);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, [isUnlocked, token]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const sendQuestion = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || sending || !isUnlocked) return;
    setSending(true);
    setErrorMsg(null);
    setInput('');
    try {
      const res = await fetch('/api/bot/chat', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ message: clean }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        userMessage?: BotChatMessage;
        assistantMessage?: BotChatMessage;
        snapshot?: BusinessAssistantContext;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'No pudimos responder tu consulta.');
      }
      if (data.userMessage && data.assistantMessage) {
        setMessages((prev) => [...prev, data.userMessage!, data.assistantMessage!]);
      } else {
        await loadMessages();
      }
      if (data.snapshot) setSnapshot(data.snapshot);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No pudimos enviar el mensaje.');
    } finally {
      setSending(false);
    }
  };

  const handleClear = async () => {
    if (!isUnlocked || sending) return;
    try {
      const res = await fetch('/api/bot/messages', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setMessages([]);
      }
    } catch {
      // ignore
    }
  };

  if (!isUnlocked) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <div className="max-w-2xl">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
            <Lock className="h-5 w-5" />
          </div>
          <h2 className="mt-4 text-xl font-bold text-slate-900 dark:text-white">
            Bot Asistente por Chat y WhatsApp
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            En tu Plan Base ($ 30.000/mes) el sistema recibe tus dictados de forma silenciosa.
            Al activar el <strong>Plan Bot Asistente ($ 40.000/mes)</strong> o{' '}
            <strong>Plan Stock Total ($ 70.000/mes)</strong>, podés chatear con el bot desde acá
            o desde WhatsApp para consultar ventas del día, efectivo en caja, fiados y gastos al instante.
          </p>
          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-300">
              “¿Cuánto efectivo tengo en el cajón hoy?”
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-300">
              “¿Quién me debe fiado y cuánto es?”
            </div>
          </div>
          <button
            type="button"
            onClick={onGoToPlans}
            disabled={role !== undefined && role !== 'owner'}
            className={`mt-6 inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
              role !== undefined && role !== 'owner'
                ? 'cursor-not-allowed bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                : 'bg-emerald-600 text-white hover:bg-emerald-700'
            }`}
          >
            {role !== undefined && role !== 'owner'
              ? 'Pedile al dueño que active el plan'
              : 'Ver Planes y Tiers'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </section>
    );
  }

  const quickQuestions = [
    '¿Cuánto vendí hoy y por qué medios de pago?',
    '¿Cuánto efectivo hay en el cajón?',
    '¿Quién debe fiado en este momento?',
    '¿Qué gasté o pagué a proveedores hoy?',
    ...(hasStock
      ? ['¿Qué productos están con stock bajo para reponer?']
      : ['¿Cuál es el producto más vendido de hoy?']),
  ];

  return (
    <div className="space-y-5">
      {/* Encabezado */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Bot Asistente de Tu Negocio
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Consultá datos reales de tu caja acá o mandando una pregunta directo por WhatsApp.
              </p>
            </div>
          </div>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Limpiar chat
            </button>
          )}
        </div>

        {snapshot && (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Ventas hoy</p>
              <p className="mt-1 text-base font-bold text-slate-900 tabular-nums dark:text-white">
                {formatARS(snapshot.todaySalesTotal, 'ARS')}
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Efectivo neto cajón
              </p>
              <p className="mt-1 text-base font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                {formatARS(snapshot.todayCashDrawerNet, 'ARS')}
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Fiados pendientes
              </p>
              <p className="mt-1 text-base font-bold text-amber-700 tabular-nums dark:text-amber-400">
                {formatARS(snapshot.pendingFiadosTotal, 'ARS')}
              </p>
            </div>
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/50">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                {hasStock ? 'Stock bajo' : 'Acumulado 7 días'}
              </p>
              <p className="mt-1 text-base font-bold text-slate-900 tabular-nums dark:text-white">
                {hasStock
                  ? `${snapshot.lowStockItems.length} productos`
                  : formatARS(snapshot.weekSalesTotal, 'ARS')}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Panel de chat */}
      <section className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {/* Sugerencias rápidas */}
        <div className="flex flex-wrap gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/40">
          {quickQuestions.map((q) => (
            <button
              key={q}
              type="button"
              disabled={sending}
              onClick={() => void sendQuestion(q)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-emerald-400 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-emerald-600 dark:hover:text-emerald-300"
            >
              <Sparkles className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
              {q}
            </button>
          ))}
        </div>

        {/* Mensajes */}
        <div className="max-h-[420px] min-h-[260px] space-y-3 overflow-y-auto p-4 sm:p-5">
          {loading && messages.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Cargando conversación...
            </p>
          ) : messages.length === 0 ? (
            <div className="py-10 text-center">
              <MessageCircle className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
              <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                Preguntale al bot por tus ventas, efectivo, fiados o stock.
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                También responde automáticamente cuando escribís o mandás audio desde tu WhatsApp vinculado.
              </p>
            </div>
          ) : (
            messages.map((m) => {
              const isUser = m.role === 'user';
              return (
                <div
                  key={m.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed ${
                      isUser
                        ? 'bg-slate-900 text-white dark:bg-emerald-600'
                        : 'border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-100'
                    }`}
                  >
                    <div className="mb-1 flex items-center gap-2 text-[11px] opacity-75">
                      <span className="font-semibold">
                        {isUser ? m.createdByName || 'Vos' : 'Bot TuKiosco'}
                      </span>
                      {m.channel === 'whatsapp' && <span>· WhatsApp</span>}
                    </div>
                    <p className="whitespace-pre-wrap">{m.content}</p>
                  </div>
                </div>
              );
            })
          )}
          <div ref={listEndRef} />
        </div>

        {errorMsg && (
          <div className="border-t border-rose-200 bg-rose-50 px-4 py-2 text-xs font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendQuestion(input);
          }}
          className="flex items-center gap-2 border-t border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Escribí una pregunta sobre tu negocio (ej. ¿cuánto vendí hoy?)..."
            className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-white"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Send className="h-4 w-4" />
            {sending ? 'Pensando...' : 'Preguntar'}
          </button>
        </form>
      </section>
    </div>
  );
};
