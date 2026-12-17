/**
 * Staff roles: one building block per job. A person holds one or more roles (Admin › Settings › Manage),
 * and gets the menus, dashboard panels and task queues of every role they hold.
 * Ids are stable (stored on staff and tasks); names and descriptions are what staff see.
 * Order = priority: the first role a person holds is shown as their main role.
 */
export interface RoleDef {
  id: string;
  name: string;
  description: string;
  permissions: readonly string[];
}

export const ROLE_DEFS: readonly RoleDef[] = [
  { id: 'owner', name: 'Admin', description: 'Bermi Techs. Everything, including staff, roles, security and system settings.', permissions: ['*'] },
  { id: 'manager', name: 'Management', description: 'Mr UK management. Full access to every part of the admin.', permissions: ['*'] },
  {
    id: 'marketing',
    name: 'Marketing',
    description: 'Campaigns, subscribers, bundles, offers, promo codes, ambassadors, campaign analytics and reports.',
    permissions: ['dashboard', 'marketing', 'marketing.write', 'promos', 'promos.write', 'customers', 'reports'],
  },
  {
    id: 'finance',
    name: 'Finance',
    description: 'Approves payments, issues and settles invoices, Pay Later decisions, payment queries from customers.',
    permissions: ['dashboard', 'orders', 'payments.approve', 'advance', 'advance.write', 'invoices', 'invoices.write', 'customers', 'reports', 'loans', 'tickets', 'tickets.write'],
  },
  {
    id: 'orderdesk',
    name: 'Order desk',
    description: 'Receives new orders, calls the customer, edits and confirms the order, sends the invoice, follows up delivery queries.',
    permissions: ['dashboard', 'orders', 'orders.write', 'orders.confirm', 'invoices', 'customers', 'tickets', 'tickets.write'],
  },
  {
    id: 'warehouse',
    name: 'Storekeeper',
    description: 'Dispatches orders cleared by Finance and marks them delivered on the delivery person’s confirmation.',
    permissions: ['dashboard', 'orders', 'orders.write', 'orders.dispatch', 'inventory'],
  },
  {
    id: 'catalogue',
    name: 'Store control',
    description: 'Manages all products and stock: adds new items, sets stock numbers, brands and categories.',
    permissions: ['dashboard', 'orders', 'products', 'products.write', 'inventory', 'catalog'],
  },
  {
    id: 'website',
    name: 'IT and website',
    description: 'Runs the website content (CMS) and oversees how the site works.',
    permissions: ['dashboard', 'cms', 'cms.write', 'products'],
  },
  {
    id: 'support',
    name: 'Client support',
    description: 'Answers customers: installation, repairs and every query that is not about delivery or payment.',
    permissions: ['dashboard', 'orders', 'customers', 'tickets', 'tickets.write'],
  },
];

export const ROLE_IDS = ROLE_DEFS.map((r) => r.id);

export function roleDef(id: string): RoleDef | undefined {
  return ROLE_DEFS.find((r) => r.id === id);
}

/**
 * Holding role for staff who joined by invite with "assign later": no permissions until an Admin assigns a pack.
 * Not offered as a pack to tick; created on demand (deploy sync and the join action).
 */
export const PENDING_ROLE = { id: 'pending', name: 'Awaiting role', description: 'Joined by invite; an Admin still has to assign a role.', permissions: [] as string[] } as const;

/** Ids for role packs created in the admin: "custom-<slug>". */
export function customRoleId(name: string): string {
  const slug = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `custom-${slug || 'role'}`;
}

/**
 * Main role + others from the roles ticked for a person: built-in packs in registry order, then any custom packs
 * listed in `custom` (alphabetical). Admin covers everything, so it stands alone.
 */
export function splitRoles(ticked: readonly string[], custom: readonly string[] = []): { main: string; extra: string[] } | null {
  const ids = [...ROLE_IDS.filter((id) => ticked.includes(id)), ...[...new Set(ticked)].filter((id) => custom.includes(id) && !ROLE_IDS.includes(id) && id !== PENDING_ROLE.id).sort()];
  if (!ids.length) return null;
  if (ids[0] === 'owner') return { main: 'owner', extra: [] };
  return { main: ids[0]!, extra: ids.slice(1) };
}

// Per-person permission overrides ------------------------------------------------------------

/** The permission that lets someone manage staff, roles and permissions (Admin › Settings). */
export const STAFF_ADMIN_PERMISSION = 'settings';

/** Every permission the admin checks, grouped by area (labels are what staff see). */
export const PERMISSION_GROUPS: readonly { area: string; perms: readonly (readonly [string, string])[] }[] = [
  { area: 'General', perms: [['dashboard', 'Dashboard'], ['tasks.all', "See every team's tasks"], ['reports', 'Reports']] },
  {
    area: 'Orders',
    perms: [
      ['orders', 'Orders'],
      ['orders.write', 'Update orders'],
      ['orders.confirm', 'Confirm orders'],
      ['orders.dispatch', 'Dispatch and deliver'],
    ],
  },
  {
    area: 'Finance',
    perms: [
      ['payments.approve', 'Approve payments'],
      ['invoices', 'Invoices'],
      ['invoices.write', 'Mark paid / void'],
      ['advance', 'Salary Advance'],
      ['advance.write', 'Decide advances'],
      ['loans', 'Pay Later loans dashboard'],
      ['paylater.toggle', 'Switch Pay Later on/off'],
    ],
  },
  {
    area: 'Catalogue',
    perms: [
      ['products', 'Products'],
      ['products.write', 'Edit catalogue'],
      ['inventory', 'Inventory / restock'],
      ['catalog', 'Brands and categories'],
    ],
  },
  { area: 'Customers and support', perms: [['customers', 'Customers'], ['tickets', 'Support tickets'], ['tickets.write', 'Reply to tickets']] },
  {
    area: 'Marketing',
    perms: [
      ['marketing', 'Campaigns and loyalty'],
      ['marketing.write', 'Send campaigns, adjust points'],
      ['promos', 'Promotions'],
      ['promos.write', 'Edit promotions'],
    ],
  },
  { area: 'Website', perms: [['cms', 'Website CMS'], ['cms.write', 'Publish CMS']] },
  { area: 'Administration', perms: [['settings', 'Settings, staff and permissions']] },
];

export const ALL_PERMISSIONS: readonly string[] = PERMISSION_GROUPS.flatMap((g) => g.perms.map(([p]) => p));

export interface PermissionInput {
  /** Permissions of the main role. */
  role: readonly string[];
  /** Permissions of each extra role. */
  extra?: readonly (readonly string[])[];
  /** Added for this person only. */
  grants?: readonly string[];
  /** Removed for this person only. */
  revokes?: readonly string[];
}

/** Permissions from the roles alone (main ∪ extra roles), before per-person changes. */
export function rolePermissions(i: Pick<PermissionInput, 'role' | 'extra'>): string[] {
  return [...new Set([...i.role, ...(i.extra ?? []).flat()])];
}

/**
 * The ONE place effective permissions are worked out: (role ∪ extra roles ∪ grants) − revokes.
 * A removal wins over the role and over an addition. Full access ('*', Admin / Management) cannot be
 * reduced, so an owner can never be locked out by a removal.
 */
export function effectivePermissions(i: PermissionInput): string[] {
  const all = [...new Set([...rolePermissions(i), ...(i.grants ?? [])])];
  if (all.includes('*')) return all;
  const revoked = new Set(i.revokes ?? []);
  return all.filter((p) => !revoked.has(p));
}

export function hasPermission(perms: readonly string[], p: string): boolean {
  return perms.includes('*') || perms.includes(p);
}

export class PermissionChangeError extends Error {}

/**
 * Turn the ticked permissions for a person into stored additions and removals relative to their roles.
 * Unknown permission names are ignored. Full-access roles store nothing. Nobody can remove their own
 * staff-management permission (self = the person editing is the person edited).
 */
export function permissionOverrides(base: readonly string[], ticked: readonly string[], opts: { self?: boolean; current?: readonly string[] } = {}): { grants: string[]; revokes: string[] } {
  if (base.includes('*')) return { grants: [], revokes: [] };
  const known = new Set(ALL_PERMISSIONS);
  const want = new Set(ticked.filter((p) => known.has(p)));
  const grants = ALL_PERMISSIONS.filter((p) => want.has(p) && !base.includes(p));
  const revokes = ALL_PERMISSIONS.filter((p) => !want.has(p) && base.includes(p));
  if (opts.self && hasPermission(opts.current ?? base, STAFF_ADMIN_PERMISSION) && !want.has(STAFF_ADMIN_PERMISSION))
    throw new PermissionChangeError('You cannot remove your own staff-management permission');
  return { grants, revokes };
}

/** "Role: Finance + 2 added, 1 removed" (or just "Role: Finance"). */
export function permissionSummary(roleName: string, grants: readonly string[], revokes: readonly string[]): string {
  const parts = [grants.length ? `${grants.length} added` : '', revokes.length ? `${revokes.length} removed` : ''].filter(Boolean);
  return `Role: ${roleName}${parts.length ? ` + ${parts.join(', ')}` : ''}`;
}
