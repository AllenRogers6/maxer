import { z } from 'zod';

const envelope = {
  scope: z.literal('maxer-plugin'),
  pluginId: z.string().min(1).max(64)
};

const requestId = z.string().min(1).max(100);

const pluginInboundMessageSchema = z.discriminatedUnion('type', [
  z.object({
    ...envelope,
    type: z.literal('diagnostic'),
    event: z.literal('plugin.error'),
    source: z.string().max(80).optional(),
    exceptionType: z.string().max(100).optional(),
    message: z.string().max(1600).optional(),
    stack: z.string().max(10000).optional()
  }).strict(),
  z.object({
    ...envelope,
    type: z.literal('register-page'),
    page: z.unknown()
  }).strict(),
  z.object({
    ...envelope,
    type: z.literal('rpc'),
    requestId,
    method: z.enum([
      'jobs.save',
      'jobs.hide',
      'data.jobs',
      'data.applications',
      'data.planner',
      'data.networking',
      'storage.get',
      'storage.set',
      'storage.remove',
      'ui.toast',
      'ui.navigate'
    ]),
    args: z.record(z.string(), z.unknown()).optional()
  }).strict(),
  z.object({
    ...envelope,
    type: z.literal('hook-result'),
    requestId,
    result: z.unknown().optional()
  }).strict()
]);

export type PluginInboundMessage = z.infer<typeof pluginInboundMessageSchema>;

export function parsePluginInboundMessage(value: unknown): PluginInboundMessage | null {
  const result = pluginInboundMessageSchema.safeParse(value);
  return result.success ? result.data : null;
}
