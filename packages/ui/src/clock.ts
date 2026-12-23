import { useEffect, useState } from 'react';

/** Hora local em ms, atualizada a cada `everyMs` (para relógios na interface). Só corre enquanto `active`. */
export function useNow(everyMs = 250, active = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs, active]);
  return now;
}
