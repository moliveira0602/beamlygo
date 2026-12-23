import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';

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

export function Empty({ children }: { children: ReactNode }) {
  return <div className="p-6 text-center text-muted">{children}</div>;
}
