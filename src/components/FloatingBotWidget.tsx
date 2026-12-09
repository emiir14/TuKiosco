import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  Bot,
  Lock,
  Maximize2,
  MessageCircle,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { hasPlanCapability } from '../lib/plans';
import type { BotChatMessage, PlanTier } from '../types';

interface FloatingBotWidgetProps {
  planTier?: PlanTier;
  token: string;
  hidden?: boolean;
  onGoToPlans: () => void;
  onExpandToTab: () => void;
}

export const FloatingBotWidget: React.FC<FloatingBotWidgetProps> = ({
  planTier,
  token,
  hidden = false,
  onGoToPlans,
  onExpandToTab,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const isUnlocked = hasPlanCapability(planTier, 'bot_chat');
  const hasStock = hasPlanCapability(planTier, 'stock_sync');

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<BotChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const listEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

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
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'No pudimos cargar el historial del bot.');
      }
      setMessages(data.messages || []);
      setHasLoadedOnce(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error de conexión.');
    } finally {
      setLoading(false);
    }
  }, [isUnlocked, token]);

  useEffect(() => {
    if (open && isUnlocked && !hasLoadedOnce) {
      void loadMessages();
    }
  }, [open, isUnlocked, hasLoadedOnce, loadMessages]);

  useEffect(() => {
    if (open && isUnlocked) {
      const id = setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
      return () => clearTimeout(id);
    }
  }, [open, isUnlocked]);

  useEffect(() => {
    if (!open) return;
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [open, messages.length, sending]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (hidden) return null;

  const sendQuestion = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean || sending || !isUnlocked || !token) return;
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
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'No pudimos enviar el mensaje.');
    } finally {
      setSending(false);
    }
  };

  const handleClear = async () => {
    if (!isUnlocked || sending || !token) return;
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

  const quickQuestions = [
    '¿Cuánto vendí hoy?',
    '¿Cuánto efectivo hay en el cajón?',
    '¿Quién debe fiado?',
    hasStock ? '¿Qué productos están con stock bajo?' : '¿Qué es lo más vendido hoy?',
  ];

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.section
            key="floating-bot-dialog"
            role="dialog"
            aria-label="Chat rápido con Bot Asistente"
            initial={prefersReducedMotion ? false : { opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0, y: 10, scale: 0.97 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
            className="fixed inset-x-3 bottom-20 z-50 flex max-h-[calc(100dvh-7.5rem)] flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl sm:inset-x-auto sm:right-5 sm:w-[400px] lg:bottom-20"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
                  <Bot className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-foreground">Bot Asistente</p>
                  <p className="truncate text-[0.6875rem] text-muted-foreground">
                    Consultá tu caja y tus ventas al instante
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {isUnlocked && messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleClear()}
                    title="Limpiar chat"
                    aria-label="Limpiar conversación"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onExpandToTab();
                  }}
                  title="Abrir en pantalla completa"
                  aria-label="Expandir Bot Asistente"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  title="Cerrar chat"
                  aria-label="Cerrar chat rápido"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {!isUnlocked ? (
              <div className="p-5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-muted text-foreground">
                  <Lock className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-bold text-foreground">
                  Activá el chat con tu negocio
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  El Bot Asistente está incluido desde el{' '}
                  <strong className="text-foreground">Plan Bot Asistente ($ 40.000/mes)</strong>{' '}
                  y responde por acá o por WhatsApp con tus números reales.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onGoToPlans();
                  }}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                >
                  <span>Ver Planes y Tiers</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <>
                {/* Preguntas rápidas */}
                <div className="flex flex-wrap gap-1.5 border-b border-border bg-muted/20 px-3.5 py-2.5">
                  {quickQuestions.map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={sending}
                      onClick={() => void sendQuestion(q)}
                      className="rounded-lg border border-border bg-background px-2.5 py-1 text-[0.7rem] font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-accent disabled:opacity-50"
                    >
                      {q}
                    </button>
                  ))}
                </div>

                {/* Historial */}
                <div className="h-72 space-y-2.5 overflow-y-auto px-3.5 py-3 sm:h-80">
                  {loading && messages.length === 0 ? (
                    <p className="py-12 text-center text-xs text-muted-foreground">
                      Cargando conversación...
                    </p>
                  ) : messages.length === 0 ? (
                    <div className="py-10 text-center">
                      <MessageCircle className="mx-auto h-7 w-7 text-muted-foreground/60" />
                      <p className="mt-2 text-xs font-semibold text-foreground">
                        ¿En qué te puedo ayudar hoy?
                      </p>
                      <p className="mt-1 text-[0.7rem] leading-relaxed text-muted-foreground">
                        Preguntame por ventas del día, plata en caja, fiados o lo más vendido.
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
                            className={`max-w-[86%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                              isUser
                                ? 'bg-primary text-primary-foreground'
                                : 'border border-border bg-muted/60 text-foreground'
                            }`}
                          >
                            <div className="mb-0.5 flex items-center gap-1.5 text-[0.625rem] opacity-75">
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
                  {sending && (
                    <div className="flex justify-start">
                      <div className="rounded-xl border border-border bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                        Consultando tus datos...
                      </div>
                    </div>
                  )}
                  <div ref={listEndRef} />
                </div>

                {errorMsg && (
                  <div className="border-t border-destructive/30 bg-destructive/10 px-3.5 py-1.5 text-[0.7rem] font-medium text-destructive">
                    {errorMsg}
                  </div>
                )}

                {/* Composer */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendQuestion(input);
                  }}
                  className="flex items-center gap-2 border-t border-border bg-card p-2.5"
                >
                  <input
                    ref={inputRef}
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="Escribí tu pregunta..."
                    className="min-w-0 flex-1 rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sending || !input.trim()}
                    aria-label="Enviar pregunta"
                    className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Enviar</span>
                  </button>
                </form>
              </>
            )}
          </motion.section>
        )}
      </AnimatePresence>

      {/* Botón flotante derecho */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={open ? 'Cerrar asistente rápido' : 'Abrir asistente: ¿Te puedo ayudar con algo?'}
        className="fixed right-3 bottom-20 z-40 inline-flex items-center gap-2 rounded-full border border-border/80 bg-primary px-3.5 py-2.5 text-xs font-semibold text-primary-foreground shadow-xl transition-all hover:opacity-95 active:scale-[0.98] whitespace-nowrap sm:right-5 lg:bottom-5 sm:px-4 sm:text-sm"
      >
        <Bot className="h-4 w-4 shrink-0" />
        <span>{open ? 'Cerrar asistente' : '¿Te puedo ayudar con algo?'}</span>
      </button>
    </>
  );
};
