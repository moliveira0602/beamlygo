import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export function Modal({ open, onOpenChange, title, children, wide = false }: { open: boolean; onOpenChange(o: boolean): void; title: string; children: ReactNode; wide?: boolean }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog" aria-describedby={undefined} style={wide ? { width: "min(680px, 92vw)" } : undefined}>
          <Dialog.Title style={{ margin: '0 0 12px', fontSize: 16 }}>{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Ícone da interface: traço fino consistente, alinhado com o texto. */
export function Ic({ icon: I, size = 16 }: { icon: LucideIcon; size?: number }) {
  return <I size={size} strokeWidth={1.75} aria-hidden className="ic" />;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="p-6 text-center text-muted">{children}</div>;
}

/** Estado vazio com explicação e uma ação clara (em vez de só "não há nada"). */
export function EmptyState({ icon, title, text, children }: { icon: LucideIcon; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="empty-state" data-testid="empty-state">
      <span className="empty-ic"><Ic icon={icon} size={22} /></span>
      <h3>{title}</h3>
      <p>{text}</p>
      {children && <div className="empty-actions">{children}</div>}
    </div>
  );
}
