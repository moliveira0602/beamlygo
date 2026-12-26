/** Chamadas ao Supabase com a chave publicável. Partilhado pelo estado da instalação e pela ativação. */
export interface TelemetryConfig { url: string; publishableKey: string; /** site que envia o aviso por email */ site?: string }

export function createCloud(config: TelemetryConfig | undefined, doFetch: typeof fetch = fetch) {
  return {
    configured: !!config?.url && !!config.publishableKey,
    async rpc(name: string, body: unknown): Promise<unknown> {
      const res = await doFetch(`${config!.url.replace(/\/$/, '')}/rest/v1/rpc/${name}`, {
        method: 'POST', headers: { apikey: config!.publishableKey, 'content-type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
      });
      const text = await res.text();
      let data: unknown = null;
      try { data = text ? JSON.parse(text) : null; } catch { /* resposta que não é JSON */ }
      if (!res.ok) throw new Error((data as { message?: string } | null)?.message === 'try_later' ? 'try_later' : `HTTP ${res.status}`);
      return data;
    },
    /** Pede ao site que avise a equipa. true: avisado (agora ou antes). */
    async notify(id: string, secret: string): Promise<boolean> {
      if (!config?.site) return true;
      const res = await doFetch(`${config.site}/ativacao.php`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, secret }), signal: AbortSignal.timeout(20_000),
      });
      return res.ok;
    },
  };
}
export type Cloud = ReturnType<typeof createCloud>;
