import { PRIVACY_SECTIONS, TERMS_SECTIONS } from '../lib/legalContent';
import { Button } from './ui/Button';
import { Modal } from './ui/Modal';

interface LegalModalProps {
  open: boolean;
  initialTab: 'terms' | 'privacy';
  onClose: () => void;
  onSwitchTab: (tab: 'terms' | 'privacy') => void;
}

export function LegalModal({
  open,
  initialTab,
  onClose,
  onSwitchTab,
}: LegalModalProps) {
  const sections = initialTab === 'terms' ? TERMS_SECTIONS : PRIVACY_SECTIONS;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Centro Legal de TuKiosco"
      titleId="legal-modal-title"
      closeLabel="Cerrar ventana legal"
      maxWidthClass="max-w-3xl"
      headerExtra={
        <div className="flex items-center gap-1 rounded-lg bg-muted p-1">
          <button
            type="button"
            onClick={() => onSwitchTab('terms')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              initialTab === 'terms'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Términos y Condiciones
          </button>
          <button
            type="button"
            onClick={() => onSwitchTab('privacy')}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              initialTab === 'privacy'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Política de Privacidad
          </button>
        </div>
      }
      footer={
        <Button variant="primary" size="md" onClick={onClose}>
          Entendido
        </Button>
      }
    >
      <div className="space-y-5 text-sm leading-relaxed text-muted-foreground">
        <p className="text-xs text-muted-foreground">
          {initialTab === 'terms'
            ? 'Última actualización: diciembre de 2026 · Jurisdicción: República Argentina'
            : 'Conforme Ley N.º 25.326 de Protección de los Datos Personales (Argentina)'}
        </p>

        {sections.map((section) => (
          <section key={section.title} className="space-y-2">
            <h3 className="text-base font-semibold text-foreground">{section.title}</h3>
            <p>{section.body}</p>
          </section>
        ))}
      </div>
    </Modal>
  );
}
