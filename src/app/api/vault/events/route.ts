import { getVault } from '@/lib/vault/service';
import { noVault } from '@/lib/vault/http';

export const dynamic = 'force-dynamic';

/**
 * Server-Sent Events: one `data: <VaultEvent JSON>` per external change.
 * Comment lines (`: connected`, `: ping`) keep proxies/EventSource alive.
 */
export async function GET(): Promise<Response> {
  const svc = await getVault();
  if (!svc) return noVault();

  const encoder = new TextEncoder();
  let unsubscribe: () => void = () => {};
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          // stream already closed by the client
        }
      };
      send(': connected\n\n');
      unsubscribe = svc.subscribe((event) => send(`data: ${JSON.stringify(event)}\n\n`));
      heartbeat = setInterval(() => send(': ping\n\n'), 25_000);
      (heartbeat as unknown as { unref?: () => void }).unref?.();
    },
    cancel() {
      unsubscribe();
      if (heartbeat) clearInterval(heartbeat);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
