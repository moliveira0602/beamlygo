import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export function Modal({ open, onOpenChange, title, children, wide = false, sticky = false, width }: { open: boolean; onOpenChange(o: boolean): void; title: string; children: ReactNode; wide?: boolean; sticky?: boolean; width?: number }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog" aria-describedby={undefined} onInteractOutside={sticky ? (e) => e.preventDefault() : undefined} style={width ? { width: `min(${width}px, 94vw)` } : wide ? { width: "min(680px, 92vw)" } : undefined}>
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

/**
 * Padrão de TODAS as abas (Biblioteca, Bíblia, Multimédia, Dispositivos, Configurações): cabeçalho com o título,
 * separadores e ações à direita, barra de ferramentas opcional e corpo em LARGURA TOTAL (sem colunas estreitas).
 * `flush` entrega o corpo sem margens nem rolagem, para áreas que gerem o seu próprio espaço (listas com painel).
 */
export function Page({ title, tabs, actions, toolbar, flush = false, testId, children }: { title: string; tabs?: ReactNode; actions?: ReactNode; toolbar?: ReactNode; flush?: boolean; testId?: string; children: ReactNode }) {
  return (
    <div className="page" data-testid={testId}>
      <header className="page-head">
        <h2>{title}</h2>
        {tabs}
        {actions && <div className="page-actions">{actions}</div>}
      </header>
      {toolbar && <div className="page-toolbar">{toolbar}</div>}
      <div className={flush ? 'page-flush' : 'page-body'}>{children}</div>
    </div>
  );
}

/** Separadores iguais em todas as abas. `prefix` dá os data-testid (`${prefix}-${id}`). */
export function TabBar<T extends string>({ tabs, value, onChange, prefix }: { tabs: ReadonlyArray<{ id: T; label: string }>; value: T; onChange(id: T): void; prefix: string }) {
  return (
    <div className="page-tabs" role="tablist">
      {tabs.map((x) => (
        <button key={x.id} type="button" role="tab" aria-selected={value === x.id} className="btn" data-testid={`${prefix}-${x.id}`}
          style={{ borderColor: value === x.id ? 'var(--color-brand)' : undefined }} onClick={() => onChange(x.id)}>{x.label}</button>
      ))}
    </div>
  );
}
