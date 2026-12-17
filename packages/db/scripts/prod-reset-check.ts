/**
 * Local harness for the one-time production reset (prod-reset-1) in seed.ts. Run against a THROWAWAY database only:
 *   createdb bt_reset_test; DATABASE_URL=…/bt_reset_test prisma db push; tsx src/seed.ts
 *   DATABASE_URL=…/bt_reset_test tsx scripts/prod-reset-check.ts add      # add "real" rows
 *   VERCEL=1 DATABASE_URL=…/bt_reset_test tsx src/seed.ts --tokens       # run the sync
 *   DATABASE_URL=…/bt_reset_test tsx scripts/prod-reset-check.ts verify
 */
import { PrismaClient } from '@prisma/client';

const url = process.env.DATABASE_URL ?? '';
if (!/bt_reset_test/.test(url)) throw new Error('Refusing to run: DATABASE_URL must point at the throwaway bt_reset_test database');
const db = new PrismaClient();

async function add() {
  const p = await db.product.findFirstOrThrow({ where: { brandKey: 'mruk', price: { gt: 0 } } });
  const real = await db.customer.create({ data: { name: 'Real Buyer', phone: '+255700111222', consentAt: new Date(), addresses: { create: { region: 'Arusha', line: 'Plot 12, Sokoine Road', isDefault: true } } } });
  // A seed-phone customer who came back and bought for real (address prefilled from the saved demo address).
  const neema = await db.customer.findUniqueOrThrow({ where: { phone: '+255754000214' } });
  const mk = (number: string, customerId: string, contactName: string, contactPhone: string, addressLine: string) =>
    db.order.create({
      data: { number, brandKey: 'mruk', customerId, contactName, contactPhone, region: 'Arusha', addressLine, channel: 'web', paymentMethod: 'pay_on_delivery', status: 'placed', subtotal: p.price, deliveryFee: 0, total: p.price, consentAt: new Date(), items: { create: { productId: p.id, name: p.name, model: p.model, price: p.price, qty: 1 } }, events: { create: { status: 'placed', note: 'Order placed', actor: 'customer' } }, payments: { create: { method: 'pay_on_delivery', amount: p.price, status: 'pending', reference: '' } }, invoices: { create: { number: `INV-2026-0${number.slice(3)}`, amount: p.price, status: 'issued' } } },
    });
  await mk('MU-10484', real.id, 'Real Buyer', '+255700111222', 'Plot 12, Sokoine Road');
  await mk('MU-10485', neema.id, 'Neema Mushi', '+255754000214', 'Dar es Salaam — demo address');
  await db.ticket.create({ data: { number: 'TK-4104', brandKey: 'mruk', issue: 'Repair', name: 'Real Buyer', phone: '+255700111222', description: 'Real ticket', messages: { create: { author: 'Real Buyer', body: 'Real ticket' } } } });
  await db.subscriber.create({ data: { brandKey: 'mruk', name: 'Real Subscriber', phone: '+255700333444', smsOptIn: true, consentAt: new Date() } });
  await db.staffTask.create({ data: { kind: 'order.confirm', category: 'orders', title: 'Confirm MU-10484', roleId: 'orderdesk', brandKey: 'mruk', entity: 'Order', entityId: 'MU-10484', href: '/admin/orders?q=MU-10484', key: 'test:real-order' } });
  console.log('Added 2 real orders, 1 real customer, 1 ticket, 1 subscriber, 1 task.');
}

async function verify() {
  const out = {
    orders: await db.order.findMany({ select: { number: true }, orderBy: { number: 'asc' } }).then((r) => r.map((o) => o.number)),
    invoices: await db.invoice.count(),
    loans: await db.advanceLoan.count(),
    settlements: await db.loanSettlement.count(),
    tickets: await db.ticket.findMany({ select: { number: true } }).then((r) => r.map((t) => t.number)),
    customers: await db.customer.findMany({ select: { name: true, addresses: { select: { line: true } } } }),
    subscribers: await db.subscriber.findMany({ select: { name: true } }).then((r) => r.map((s) => s.name)),
    campaigns: await db.campaign.count(),
    loyalty: await db.loyaltyLedger.count(),
    tasks: await db.staffTask.findMany({ where: { entity: { in: ['Order', 'Ticket', 'Campaign'] } }, select: { entityId: true } }).then((r) => r.map((t) => t.entityId)),
    otherTasks: await db.staffTask.count({ where: { entity: { notIn: ['Order', 'Ticket', 'Campaign'] } } }),
    counters: await db.counter.findMany({ orderBy: { key: 'asc' } }),
    keep: { products: await db.product.count(), staff: await db.staffUser.count(), roles: await db.role.count(), suppliers: await db.supplier.count(), cms: await db.cmsBlock.count(), promos: await db.promotion.count(), audit: await db.auditLog.count() },
    season: (await db.setting.findUnique({ where: { key: 'season.mruk' } }))?.value,
    resetAudit: await db.auditLog.findMany({ where: { action: 'ops.prod-reset' }, select: { diff: true } }),
  };
  console.log(JSON.stringify(out, null, 1));
}

(process.argv[2] === 'add' ? add() : verify()).finally(() => db.$disconnect());
