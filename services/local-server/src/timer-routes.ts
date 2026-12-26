import type { FastifyInstance, RouteShorthandOptions } from 'fastify';
import { z } from 'zod';
import { MAX_TIMER_SECONDS, TIMER_LABEL_MAX } from '@beamly/core';
import type { LiveService } from './live-service';

/** Gestão dos cronómetros (criar, editar, apagar, projetar). Iniciar/pausar/repor vão também por WebSocket (o Remote usa-os). */
export function registerTimerRoutes(c: { app: FastifyInstance; live: LiveService; operatorOnly: RouteShorthandOptions }) {
  const { app, live } = c;
  const guard = c.operatorOnly;
  const idParam = z.object({ id: z.string().max(64) });
  const changed = () => live.broadcastTimers();

  app.get('/api/timers', guard, async () => live.timers.dtos());

  app.post('/api/timers', guard, async (req, reply) => {
    const b = z.object({
      label: z.string().trim().min(1).max(TIMER_LABEL_MAX), mode: z.enum(['down', 'up']),
      durationSeconds: z.number().int().min(0).max(MAX_TIMER_SECONDS).default(0),
    }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'bad_request' });
    const r = live.timers.create(b.data);
    if (r === 'limit') return reply.code(409).send({ error: 'limit' });
    if (r === 'invalid') return reply.code(400).send({ error: 'bad_request' });
    changed();
    return reply.code(201).send({ id: r.id });
  });

  app.patch('/api/timers/:id', guard, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const b = z.object({ label: z.string().trim().min(1).max(TIMER_LABEL_MAX).optional(), durationSeconds: z.number().int().min(1).max(MAX_TIMER_SECONDS).optional() }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'bad_request' });
    const r = live.timers.update(id, b.data);
    if (r === 'invalid') return reply.code(400).send({ error: 'bad_request' });
    if (!r) return reply.code(404).send({ error: 'not_found' });
    changed();
    return { ok: true };
  });

  app.delete('/api/timers/:id', guard, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    if (!live.timers.remove(id)) return reply.code(404).send({ error: 'not_found' });
    changed();
    return { ok: true };
  });

  app.post('/api/timers/:id/project', guard, async (req, reply) => {
    const { id } = idParam.parse(req.params);
    const b = z.object({ on: z.boolean() }).safeParse(req.body);
    if (!b.success) return reply.code(400).send({ error: 'bad_request' });
    const lock = b.data.on && live.locked();
    if (lock) return reply.code(403).send({ error: lock });
    if (!live.timers.project(id, b.data.on)) return reply.code(404).send({ error: 'not_found' });
    changed();
    return { ok: true };
  });
}
