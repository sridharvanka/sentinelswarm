import assert from 'node:assert/strict';
import { GET as health } from '../src/app/api/health/route';
import { POST as checkout } from '../src/app/api/store/checkout/route';
import { GET as listTickets } from '../src/app/api/swarm/tickets/route';
import { GET as getTicket, DELETE as deleteTicket } from '../src/app/api/swarm/tickets/[id]/route';
import { POST as run } from '../src/app/api/swarm/tickets/[id]/run/route';
import { POST as merge } from '../src/app/api/swarm/tickets/[id]/merge/route';
import { PRODUCTION_SCENARIOS } from '../src/lib/store/catalog';
import { hasAiGatewayAuth } from '../src/lib/swarm/models';

async function verify() {
  // Explicit opt-in for this local-only handler integration check; no model is called.
  process.env.ENABLE_LOCAL_PATCH_LAB = 'true';
  process.env.NEXT_PUBLIC_ENABLE_LOCAL_PATCH_LAB = 'true';
  process.env.NEXT_PUBLIC_DEMO_MODE = 'local';
  const created: string[] = [];
  const request = (payload: unknown) => new Request('http://127.0.0.1:3000/api/store/checkout', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
  });
  try {
    assert.equal((await health()).status, 200);
    assert.equal((await checkout(request({ items: [] }))).status, 400);
    const healthy = await checkout(request({ items: [{ sku: 'HUB-USBC-09', quantity: 1 }], isGuest: true }));
    assert.equal(healthy.status, 200);
    for (const scenario of PRODUCTION_SCENARIOS) {
      const response = await checkout(request(scenario.payload));
      assert.equal(response.status, 500, scenario.label);
      const result = await response.json();
      assert.ok(`${result.errorName}: ${result.error}`.includes(scenario.expectedError), scenario.label);
      const id = result.ticket.issue_id;
      created.push(id);
      const context = { params: Promise.resolve({ id }) };
      assert.equal((await getTicket(new Request('http://127.0.0.1'), context)).status, 200);
      assert.equal((await merge(new Request('http://127.0.0.1', { method: 'POST' }), context)).status, 409);
      if (!hasAiGatewayAuth()) {
        assert.equal((await run(new Request('http://127.0.0.1', { method: 'POST' }), context)).status, 503);
      }
    }
    const listed = await (await listTickets()).json();
    for (const id of created) assert.ok(listed.tickets.some((ticket: { issue_id: string }) => ticket.issue_id === id));
    console.log('API handlers passed: health, healthy checkout, invalid cart, all 3 crash captures, ticket reads/listing, merge rejection, and missing-key rejection.');
    console.log('Invoked real route handlers directly; no listening server or live AI calls.');
  } finally {
    for (const id of created) await deleteTicket(new Request('http://127.0.0.1', { method: 'DELETE' }), { params: Promise.resolve({ id }) });
  }
}
verify().catch((error) => { console.error(error); process.exitCode = 1; });
