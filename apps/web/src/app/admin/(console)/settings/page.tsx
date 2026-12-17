import { prisma, type Prisma } from '@bt/db';
import { effectivePermissions, fmtDateTime, PENDING_ROLE, PERMISSION_GROUPS, permissionSummary, ROLE_DEFS, rolePermissions, STAFF_ADMIN_PERMISSION } from '@bt/core';
import { createRolePackAction, createStaffAction, resetStaffTotpAction, revokeInviteAction, updateRolePackAction, saveNotificationsAction, saveSecurityAction, setTempPasswordAction, updateStaffAction, updateStaffPermissionsAction } from '@/app/actions/admin';
import { ActBtn } from '@/components/admin/ActBtn';
import { AForm } from '@/components/admin/AForm';
import { Forbidden, Pager, pageParam, Pill } from '@/components/admin/ui';
import { adapterStatus } from '@/server/admin/files';
import { TickIcon } from '@/components/icons';
import { requireStaff, staff2faRequired } from '@/server/auth';
import { PayLaterSwitch } from '@/components/admin/PayLaterSwitch';
import { payLaterAdminStates } from '@/server/paylater';
import { SeasonSwitch } from '@/components/admin/SeasonSwitch';
import { SEASON_BRANDS, seasonAdminStates } from '@/server/season';
import { InviteForm } from '@/components/admin/InviteForm';
import { inviteStatus } from '@/server/invites';

export const metadata = { title: 'Settings and users' };

const PERMS = PERMISSION_GROUPS.flatMap((g) => g.perms);
// Each switch pauses or allows messages for one kind of routed task. Staff choose their own channels
// (SMS, WhatsApp, email) in My account; nothing is sent to anyone who has not opted in.
const NOTIFS: [string, string, string][] = [
  ['orders', 'Orders', 'Warehouse: orders to pack, dispatch or put back. Support: cancelled or unpaid orders'],
  ['bank', 'Pay Later', 'Finance: new applications. Warehouse or support: Azania Bank decisions'],
  ['stock', 'Stock and catalogue', 'Warehouse and catalogue: low stock (6 or fewer), products without a photo'],
  ['tickets', 'Support tickets', 'Support: new tickets (round robin). Manager: tickets waiting over 24 hours'],
  ['marketing', 'Marketing', 'Manager: campaign sent or failed, subscriber milestones'],
  ['daily', 'Daily sales summary', 'Email at 8:00 PM (not sending yet)'],
];
const AUDIT_PER = 100;
const brandText = (b: string[]) => (b.includes('*') ? 'Both brands' : b.map((x) => (x === 'mruk' ? 'Mr UK' : 'Skywood')).join(', ') || 'None');

/** One tick box per role: a person can hold any combination (main role = the first ticked, in this order). */
function RoleBoxes({ roles, held, legend = 'Roles (tick every job this person does)' }: { roles: { id: string; name: string; description: string }[]; held: string[]; legend?: string }) {
  // Built-in packs in registry order, then packs created in the admin (never the "awaiting role" holder).
  const ordered = [
    ...ROLE_DEFS.map((d) => ({ def: { id: d.id, description: d.description }, live: roles.find((r) => r.id === d.id) })).filter((x) => x.live),
    ...roles.filter((r) => !ROLE_DEFS.some((d) => d.id === r.id) && r.id !== PENDING_ROLE.id).map((r) => ({ def: { id: r.id, description: r.description }, live: r })),
  ];
  return (
    <fieldset className="ad-field" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend style={{ padding: 0, marginBottom: 6 }}>{legend}</legend>
      <div className="ad-stack s8">
        {ordered.map(({ def, live }) => (
          <label key={def.id} className="ad-check" style={{ alignItems: 'flex-start', fontSize: 13 }}>
            <input type="checkbox" name="roles" value={def.id} defaultChecked={held.includes(def.id)} style={{ marginTop: 3 }} />
            <span>
              <b>{live!.name}</b>
              <span className="ad-muted" style={{ display: 'block', fontSize: 11.5 }}>
                {live!.description || def.description || 'Custom role'}
              </span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type RoleRow = { id: string; name: string; permissions: string[] };

/**
 * Per-person permissions: every permission by area, in three states — from the role (ticked, grey),
 * added (ticked) and removed (unticked, struck through). Full-access roles cannot be reduced.
 */
function PermissionsPanel({ u, roles, self }: { u: { id: string; name: string; roleId: string; extraRoles: string[]; grantPermissions: string[]; revokePermissions: string[] }; roles: RoleRow[]; self: boolean }) {
  const held = [u.roleId, ...u.extraRoles].map((id) => roles.find((r) => r.id === id)).filter((r): r is RoleRow => !!r);
  const base = rolePermissions({ role: held[0]?.permissions ?? [], extra: held.slice(1).map((r) => r.permissions) });
  const eff = effectivePermissions({ role: base, grants: u.grantPermissions, revokes: u.revokePermissions });
  const summary = permissionSummary(held.map((r) => r.name).join(' + ') || u.roleId, u.grantPermissions, u.revokePermissions);
  if (base.includes('*'))
    return (
      <p className="ad-muted2" style={{ fontSize: 12.5, margin: 0 }} data-testid="perm-summary">
        {summary}. Full access: permissions cannot be added or removed for this role.
      </p>
    );
  return (
    <details className="ad-more">
      <summary>Permissions</summary>
      <p className="ad-muted2" style={{ fontSize: 12.5, margin: '0 0 8px' }} data-testid="perm-summary">
        {summary}
      </p>
      <AForm action={updateStaffPermissionsAction.bind(null, u.id)} submit="Save permissions" className="ad-stack s8" label={`Permissions for ${u.name}`}>
        {PERMISSION_GROUPS.map((g) => (
          <fieldset key={g.area} className="ad-permgroup">
            <legend>{g.area}</legend>
            {g.perms.map(([p, l]) => {
              const fromRole = base.includes(p);
              const locked = self && p === STAFF_ADMIN_PERMISSION && eff.includes(p);
              return (
                <label key={p} className="ad-check ad-perm" data-base={fromRole ? '1' : '0'}>
                  <input type="checkbox" name="perm" value={p} defaultChecked={eff.includes(p)} disabled={locked} aria-label={l} />
                  {locked && <input type="hidden" name="perm" value={p} />}
                  <span>{l}</span>
                </label>
              );
            })}
          </fieldset>
        ))}
      </AForm>
    </details>
  );
}

/** Create or edit a role pack: name, description and the permissions it gives (only ones the editor holds, unless full access). */
function RolePackForm({ action, role, submit, fullAccess, mine }: { action: (fd: FormData) => Promise<import('@/lib/types').ActionResult<{ message?: string }>>; role?: RoleRow & { description: string }; submit: string; fullAccess: boolean; mine: string[] }) {
  return (
    <div style={{ width: 'min(520px, 80vw)' }}>
      <AForm action={action} submit={submit} className="ad-stack s8" label={role ? `Edit role ${role.name}` : 'New role'} resetOnOk={!role}>
        <label className="ad-field">
          Role name
          <input name="name" required minLength={2} maxLength={40} defaultValue={role?.name ?? ''} />
        </label>
        <label className="ad-field">
          Description (what this job does)
          <input name="description" maxLength={200} defaultValue={role?.description ?? ''} />
        </label>
        {PERMISSION_GROUPS.map((g) => (
          <fieldset key={g.area} className="ad-permgroup">
            <legend>{g.area}</legend>
            {g.perms.map(([p, l]) => {
              const allowed = fullAccess || (p !== STAFF_ADMIN_PERMISSION && mine.includes(p));
              return (
                <label key={p} className="ad-check ad-perm">
                  <input type="checkbox" name="perm" value={p} defaultChecked={role?.permissions.includes(p) ?? p === 'dashboard'} disabled={!allowed} aria-label={l} />
                  {!allowed && role?.permissions.includes(p) && <input type="hidden" name="perm" value={p} />}
                  <span>{l}</span>
                </label>
              );
            })}
          </fieldset>
        ))}
      </AForm>
    </div>
  );
}

function BrandBoxes({ brands }: { brands?: string[] }) {
  const all = !brands || brands.includes('*');
  return (
    <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'flex', gap: 14 }}>
      <legend className="ad-muted" style={{ fontSize: 12, padding: 0 }}>
        Brand access
      </legend>
      {[
        ['mruk', 'Mr UK'],
        ['skywood', 'Skywood'],
      ].map(([k, l]) => (
        <label className="ad-check" key={k}>
          <input type="checkbox" name="brands" value={k} defaultChecked={all || brands!.includes(k!)} /> {l}
        </label>
      ))}
    </fieldset>
  );
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireStaff();
  const canPl = ctx.can('paylater.toggle') || ctx.can('settings');
  if (!ctx.can('settings') && !canPl) return <Forbidden what="settings and users" />;
  const plBrands = (['mruk', 'skywood'] as const).filter((b) => ctx.canBrand(b));
  const plStates = await payLaterAdminStates();
  const payLater = <PayLaterSwitch states={plStates} brands={plBrands} canToggle={canPl} />;
  // Store managers ('paylater.toggle' without 'settings') see only the Pay Later switch.
  if (!ctx.can('settings')) return <div className="ad-stack">{payLater}</div>;
  const sp = await searchParams;
  const actor = (sp.actor ?? '').trim().slice(0, 80);
  const entity = (sp.entity ?? '').trim().slice(0, 40);
  const auditWhere: Prisma.AuditLogWhereInput = { ...(actor ? { actor: { contains: actor, mode: 'insensitive' } } : {}), ...(entity ? { entity: { equals: entity } } : {}) };
  const page = pageParam(sp.page);
  const seasonStates = await seasonAdminStates();
  const seasonBrands = SEASON_BRANDS.filter((b) => ctx.canBrand(b));
  const [staff, allRoles, settings, logs, entities, logTotal, invites] = await Promise.all([
    prisma.staffUser.findMany({ include: { role: true }, orderBy: [{ active: 'desc' }, { name: 'asc' }] }),
    prisma.role.findMany({ orderBy: { id: 'asc' } }),
    prisma.setting.findMany({ where: { key: { in: ['notifications', 'security'] } } }),
    prisma.auditLog.findMany({ where: auditWhere, orderBy: { at: 'desc' }, skip: (page - 1) * AUDIT_PER, take: AUDIT_PER }),
    prisma.auditLog.findMany({ distinct: ['entity'], select: { entity: true }, orderBy: { entity: 'asc' } }),
    prisma.auditLog.count({ where: auditWhere }),
    prisma.staffInvite.findMany({ orderBy: { createdAt: 'desc' }, take: 30 }),
  ]);
  // Registry order (Admin first), then packs created in the admin; the "awaiting role" holder is not a pack.
  const rank = (id: string) => (ROLE_DEFS.some((d) => d.id === id) ? ROLE_DEFS.findIndex((d) => d.id === id) : ROLE_DEFS.length);
  const roles = allRoles.filter((r) => r.id !== PENDING_ROLE.id).sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name));
  const awaiting = staff.filter((u) => u.active && u.roleId === PENDING_ROLE.id).length;
  const fullAccess = ctx.permissions.includes('*');
  const notif = (settings.find((s) => s.key === 'notifications')?.value ?? {}) as Record<string, boolean>;
  const sec = (settings.find((s) => s.key === 'security')?.value ?? {}) as { sessionTimeoutMinutes?: number; backups?: string };
  const adapters = adapterStatus();

  return (
    <div className="ad-stack">
      {payLater}
      <SeasonSwitch states={seasonStates} brands={seasonBrands} />
      <div className="ad-grid2 wide-left">
        <div className="ad-stack">
          <section className="ad-card">
            <h2 className="ad-h">Admin users</h2>
            {awaiting > 0 && (
              <p className="ad-sub" data-testid="awaiting-role" style={{ marginTop: 4 }}>
                <Pill cls="pill-amber">{awaiting} awaiting a role</Pill> Joined by invite: open Manage, tick their roles and save.
              </p>
            )}
            <div className="ad-scroll">
              <table className="ad-table" style={{ marginTop: 10 }}>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Role</th>
                    <th>Brand access</th>
                    <th>2FA</th>
                    <th>Last sign-in</th>
                  </tr>
                </thead>
                <tbody>
                  {staff.map((u) => (
                    <tr key={u.id} style={u.active ? undefined : { opacity: 0.55 }}>
                      <td style={{ verticalAlign: 'top' }}>
                        <div style={{ fontWeight: 600 }}>
                          {u.name}
                          {!u.active && ' (inactive)'}
                        </div>
                        <div className="ad-muted" style={{ fontSize: 11.5 }}>
                          {u.email}
                        </div>
                        <details className="ad-more">
                          <summary>Manage</summary>
                          <div style={{ width: 'min(460px, 70vw)' }}>
                            <AForm action={updateStaffAction.bind(null, u.id)} className="ad-stack s8" label={`Manage ${u.name}`}>
                              <RoleBoxes roles={roles} held={[u.roleId, ...u.extraRoles]} />
                              <BrandBoxes brands={u.brands} />
                              <label className="ad-check">
                                <input type="checkbox" name="active" defaultChecked={u.active} /> Active (can sign in)
                              </label>
                            </AForm>
                            <div style={{ marginTop: 8 }}>
                              <PermissionsPanel u={u} roles={roles} self={u.id === ctx.id} />
                            </div>
                            <div className="ad-row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                              {u.id !== ctx.id && (
                                <ActBtn action={setTempPasswordAction.bind(null, u.id)} className="ad-btn line sm" confirm={`Set a temporary password for ${u.name}? They are signed out and must choose a new password at next sign-in.`} showOk>
                                  Set temporary password
                                </ActBtn>
                              )}
                              {u.totpEnabled && (
                                <ActBtn action={resetStaffTotpAction.bind(null, u.id)} className="ad-btn danger sm" confirm={`Reset two-factor sign-in for ${u.name}? They will enrol a new authenticator at next sign-in.`} showOk>
                                  Reset 2FA
                                </ActBtn>
                              )}
                            </div>
                          </div>
                        </details>
                      </td>
                      <td style={{ verticalAlign: 'top' }}>
                        <Pill cls={u.roleId === PENDING_ROLE.id ? 'pill-amber' : 'pill-navy'}>{u.role.name}</Pill>
                        {u.extraRoles.map((r) => (
                          <Pill key={r} cls="pill-blue">
                            + {roles.find((x) => x.id === r)?.name ?? r}
                          </Pill>
                        ))}
                        {(u.grantPermissions.length > 0 || u.revokePermissions.length > 0) && (
                          <div className="ad-muted2" style={{ fontSize: 11.5, marginTop: 4 }}>
                            {[u.grantPermissions.length ? `${u.grantPermissions.length} added` : '', u.revokePermissions.length ? `${u.revokePermissions.length} removed` : ''].filter(Boolean).join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="ad-muted2" style={{ verticalAlign: 'top' }}>
                        {brandText(u.brands)}
                      </td>
                      <td style={{ verticalAlign: 'top' }}>
                        {u.totpEnabled ? <Pill cls="pill-green">On</Pill> : <Pill cls="pill-amber">Not set up</Pill>}
                        {u.mustChangePassword && (
                          <div style={{ marginTop: 4 }}>
                            <Pill cls="pill-amber">Temp. password</Pill>
                          </div>
                        )}
                      </td>
                      <td className="ad-muted2" style={{ verticalAlign: 'top', fontSize: 12.5 }}>
                        {u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'Never'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <details className="ad-more" style={{ marginTop: 10 }}>
              <summary>+ Invite by link</summary>
              <p className="ad-muted2" style={{ fontSize: 12.5, margin: '0 0 8px' }}>
                The person opens the link, chooses their own password{staff2faRequired() ? ' and sets up the authenticator app' : ''}. One use only.
              </p>
              <InviteForm>
                <label className="ad-field">
                  Name
                  <input name="name" required minLength={2} maxLength={80} />
                </label>
                <label className="ad-field">
                  Work email (optional, locks the account to it)
                  <input name="email" type="email" maxLength={160} />
                </label>
                <label className="ad-field">
                  Link expires after
                  <select name="days" defaultValue="7" className="ad-input">
                    <option value="1">1 day</option>
                    <option value="3">3 days</option>
                    <option value="7">7 days</option>
                    <option value="14">14 days</option>
                  </select>
                </label>
                <BrandBoxes />
                <div className="full" style={{ gridColumn: '1 / -1' }}>
                  <RoleBoxes roles={roles} held={[]} legend="Roles to give (or tick “assign later”)" />
                  <label className="ad-check" style={{ marginTop: 8 }}>
                    <input type="checkbox" name="assignLater" /> Assign later (no access until an Admin gives a role)
                  </label>
                </div>
              </InviteForm>
            </details>
            {invites.length > 0 && (
              <details className="ad-more" style={{ marginTop: 6 }}>
                <summary>Invite links ({invites.filter((i) => inviteStatus(i) === 'pending').length} pending)</summary>
                <div className="ad-scroll">
                  <table className="ad-table" style={{ fontSize: 12.5 }} data-testid="invites">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Roles</th>
                        <th>Status</th>
                        <th>Expires</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {invites.map((i) => {
                        const st = inviteStatus(i);
                        return (
                          <tr key={i.id} data-status={st}>
                            <td>
                              {i.name}
                              {i.email && (
                                <div className="ad-muted" style={{ fontSize: 11.5 }}>
                                  {i.email}
                                </div>
                              )}
                            </td>
                            <td className="ad-muted2">{i.roles.length ? i.roles.map((r) => allRoles.find((x) => x.id === r)?.name ?? r).join(' + ') : 'Assign later'}</td>
                            <td>
                              <Pill cls={st === 'pending' ? 'pill-blue' : st === 'used' ? 'pill-green' : 'pill-grey'}>{st === 'pending' ? 'Pending' : st === 'used' ? 'Used' : st === 'expired' ? 'Expired' : 'Revoked'}</Pill>
                            </td>
                            <td className="ad-muted2" style={{ whiteSpace: 'nowrap' }}>
                              {fmtDateTime(i.usedAt ?? i.expiresAt)}
                            </td>
                            <td>
                              {st === 'pending' && (
                                <ActBtn action={revokeInviteAction.bind(null, i.id)} className="ad-btn line sm" confirm={`Revoke the invite for ${i.name}? The link stops working.`} showOk>
                                  Revoke
                                </ActBtn>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </details>
            )}
            <details className="ad-more" style={{ marginTop: 6 }}>
              <summary>+ Add user with a temporary password</summary>
              <AForm action={createStaffAction} submit="Create user" className="ad-form" resetOnOk label="Invite user">
                <label className="ad-field">
                  Full name
                  <input name="name" required maxLength={80} />
                </label>
                <label className="ad-field">
                  Work email
                  <input name="email" type="email" required maxLength={160} />
                </label>
                <div className="full" style={{ gridColumn: '1 / -1' }}>
                  <RoleBoxes roles={roles} held={[]} />
                </div>
                <BrandBoxes />
              </AForm>
            </details>
          </section>
          <section className="ad-card">
            <h2 className="ad-h">Integrations</h2>
            <div className="ad-intgrid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 12 }}>
              {adapters.map((a) => (
                <div key={a.key} style={{ borderRadius: 14, border: '1px solid #ECEDF2', padding: 14 }}>
                  <div className="ad-between">
                    <b style={{ fontSize: 14 }}>{a.name}</b>
                    <Pill cls={a.mode === 'live' ? 'pill-green' : a.mode === 'out of scope' ? 'pill-grey' : 'pill-amber'}>{a.mode === 'out of scope' ? 'Out of scope this phase' : a.mode === 'live' ? 'Live' : a.mode === 'local' ? 'Local disk' : a.mode === 'stub' ? 'Not connected (Textify API details pending)' : 'Mock'}</Pill>
                  </div>
                  <div className="ad-muted2" style={{ fontSize: 12.5, marginTop: 4 }}>
                    {a.desc}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
        <div className="ad-stack">
          <section className="ad-card">
            <h2 className="ad-h">Notifications</h2>
            <AForm action={saveNotificationsAction} submit="Save notifications" label="Notifications">
              {NOTIFS.map(([k, l, d]) => (
                <label className="ad-toggle" key={k}>
                  <span>
                    <b>{l}</b>
                    <small>{d}</small>
                  </span>
                  <input type="checkbox" name={k} defaultChecked={notif[k] ?? k !== 'daily'} />
                  <span className="sw" aria-hidden="true" />
                </label>
              ))}
            </AForm>
          </section>
          <section className="ad-card">
            <h2 className="ad-h">Security</h2>
            <AForm action={saveSecurityAction} submit="Save security" className="ad-stack s8" label="Security">
              <label className="ad-field">
                Staff session timeout (minutes of inactivity)
                <input name="sessionTimeoutMinutes" type="number" min={5} max={480} defaultValue={sec.sessionTimeoutMinutes ?? 30} required />
              </label>
              <p className="ad-muted2" style={{ fontSize: 12, margin: 0 }}>
                {staff2faRequired()
                  ? 'Two-factor sign-in (authenticator app) is required for every staff member.'
                  : 'Two-factor sign-in is switched OFF on this server (STAFF_2FA_REQUIRED=false): staff sign in with email and password only. Remove the setting to require the authenticator app again.'}
              </p>
            </AForm>
            <div className="ad-stack s8" style={{ marginTop: 14, fontSize: 13.5 }}>
              <div className="ad-kv">
                <span>Password lockout</span>
                <span>5 failed attempts · 15 minutes</span>
              </div>
              <div className="ad-kv">
                <span>Last penetration test</span>
                <span>Scheduled for Phase 5</span>
              </div>
              <div className="ad-kv">
                <span>Backups</span>
                <span>{sec.backups === 'daily' ? 'Daily · encrypted (managed Postgres)' : (sec.backups ?? 'Not configured')}</span>
              </div>
            </div>
          </section>
        </div>
      </div>

      <section className="ad-card">
        <h2 className="ad-h">Roles and permissions</h2>
        <div className="ad-scroll">
          <table className="ad-table" style={{ marginTop: 10, fontSize: 12.5 }}>
            <thead>
              <tr>
                <th>Permission</th>
                {roles.map((r) => (
                  <th key={r.id} className="c">
                    {r.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {PERMS.map(([p, l]) => (
                <tr key={p}>
                  <td>
                    {l} <span className="mono ad-muted" style={{ fontSize: 11 }}>{p}</span>
                  </td>
                  {roles.map((r) => {
                    const on = r.permissions.includes('*') || r.permissions.includes(p);
                    return (
                      <td key={r.id} className="c" aria-label={on ? 'Allowed' : 'Not allowed'} style={{ color: on ? '#16825D' : '#C8CBD8', fontWeight: 700 }}>
                        {on ? <TickIcon size={16} strokeWidth={2.4} /> : '–'}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ad-muted2" style={{ fontSize: 12.5, margin: '10px 0 6px' }}>
          Each role is a pack of menus and dashboard panels. Edit a pack to change it for everyone holding it, or add and remove single permissions for one person under Admin users › Manage.
        </p>
        <div className="ad-row" style={{ flexWrap: 'wrap', alignItems: 'flex-start', gap: 8 }}>
          {roles
            .filter((r) => !r.permissions.includes('*'))
            .map((r) => (
              <details key={r.id} className="ad-more">
                <summary>Edit {r.name}</summary>
                <RolePackForm action={updateRolePackAction.bind(null, r.id)} role={r} submit="Save role" fullAccess={fullAccess} mine={ctx.permissions} />
              </details>
            ))}
          <details className="ad-more">
            <summary>+ New role</summary>
            <RolePackForm action={createRolePackAction} submit="Create role" fullAccess={fullAccess} mine={ctx.permissions} />
          </details>
        </div>
      </section>

      <section className="ad-card">
        <div className="ad-between">
          <div>
            <h2 className="ad-h">Audit log</h2>
            <p className="ad-sub">Newest first. Every admin change is recorded; no personal data is stored in the diff.</p>
          </div>
          <form action="/admin/settings" className="ad-row" role="search">
            <input className="ad-input" name="actor" defaultValue={actor} placeholder="Actor email" aria-label="Filter by actor" style={{ width: 200 }} />
            <select className="ad-input" name="entity" defaultValue={entity} aria-label="Filter by entity" style={{ width: 190 }}>
              <option value="">All entities</option>
              {entities.map((e) => (
                <option key={e.entity}>{e.entity}</option>
              ))}
            </select>
            <button className="ad-btn line" type="submit">
              Filter
            </button>
          </form>
        </div>
        <div className="ad-scroll">
          <table className="ad-table" style={{ marginTop: 10, fontSize: 12.5 }}>
            <thead>
              <tr>
                <th>When</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Entity</th>
                <th>Details</th>
                <th>IP</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="ad-muted2" style={{ whiteSpace: 'nowrap' }}>
                    {fmtDateTime(l.at)}
                  </td>
                  <td>{l.actor}</td>
                  <td className="mono" style={{ fontSize: 11.5 }}>
                    {l.action}
                  </td>
                  <td>
                    {l.entity} <span className="mono ad-muted" style={{ fontSize: 11 }}>{l.entityId}</span>
                  </td>
                  <td className="mono ad-muted2" style={{ fontSize: 11, maxWidth: 360, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={l.diff ? JSON.stringify(l.diff) : ''}>
                    {l.diff ? JSON.stringify(l.diff) : ''}
                  </td>
                  <td className="ad-muted" style={{ fontSize: 11.5 }}>
                    {l.ip}
                  </td>
                </tr>
              ))}
              {!logs.length && (
                <tr>
                  <td colSpan={6} className="ad-empty">
                    No entries
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Pager page={page} per={AUDIT_PER} total={logTotal} href={(n) => `/admin/settings?${new URLSearchParams({ ...(actor ? { actor } : {}), ...(entity ? { entity } : {}), page: String(n) })}`} />
      </section>
    </div>
  );
}
