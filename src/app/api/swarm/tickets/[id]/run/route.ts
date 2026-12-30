import { localLabUnavailable } from '@/lib/public-demo';
import { acquireRepoOperation } from '@/lib/repo/operation-lock';
import { hasAiGatewayAuth } from '@/lib/swarm/models';
import { getTicketState } from '@/lib/db/store';
import { executeSwarmPipeline } from '@/lib/swarm/orchestrator';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const unavailable = localLabUnavailable();
  if (unavailable) return unavailable;
  const { id } = await context.params;
  const ticket = await getTicketState(id);

  if (!ticket) {
    return new Response(JSON.stringify({ error: `Ticket ${id} not found` }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const apiKeyOverride = request.headers.get('x-openai-key') || request.headers.get('x-ai-gateway-key') || undefined;
  if (!hasAiGatewayAuth(apiKeyOverride)) {
    return Response.json({ error: 'Add your OpenAI API key using the AI Key button, or set OPENAI_API_KEY in .env.local.' }, { status: 503 });
  }
  if (ticket.status === 'MERGED') return Response.json({ error: 'This ticket has already been merged.' }, { status: 409 });
  const release = acquireRepoOperation(`run:${id}`);
  if (!release) return Response.json({ error: 'Another repository operation is running. Try again after it finishes.' }, { status: 409 });
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (eventName: string, data: unknown) => {
        try {
          controller.enqueue(
            encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`)
          );
        } catch {
          // Client disconnected
        }
      };

      try {
        const finalState = await executeSwarmPipeline(
          ticket,
          {
            onEvent: (event) => send('swarm_event', event),
            onStateUpdate: (state) => send('state_update', state),
          },
          apiKeyOverride
        );
        send('done', finalState);
      } catch (err) {
        send('swarm_error', {
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        release();
        try {
          controller.close();
        } catch {
          // Already closed
        }
      }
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
