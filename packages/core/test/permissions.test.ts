import { describe, expect, it } from 'vitest';
import { ALL_PERMISSIONS, effectivePermissions, hasPermission, permissionOverrides, permissionSummary, PermissionChangeError, ROLE_DEFS, roleDef } from '../src';

const finance = roleDef('finance')!.permissions;
const support = roleDef('support')!.permissions;

describe('effectivePermissions', () => {
  it('unions the main role, extra roles and grants', () => {
    const p = effectivePermissions({ role: finance, extra: [support], grants: ['cms'] });
    expect(p).toEqual(expect.arrayContaining([...finance, ...support, 'cms']));
    expect(new Set(p).size).toBe(p.length);
  });
  it('a removal wins over the role and over an addition', () => {
    const p = effectivePermissions({ role: finance, grants: ['cms'], revokes: ['loans', 'cms'] });
    expect(p).not.toContain('loans');
    expect(p).not.toContain('cms');
    expect(p).toContain('invoices');
  });
  it('removals cannot reduce full access (owner / manager)', () => {
    const p = effectivePermissions({ role: ['*'], revokes: ['settings', 'orders'] });
    expect(hasPermission(p, 'settings')).toBe(true);
    expect(hasPermission(p, 'orders')).toBe(true);
  });
  it('a grant only adds that one permission', () => {
    expect(hasPermission(effectivePermissions({ role: support, grants: ['reports'] }), 'reports')).toBe(true);
    expect(hasPermission(effectivePermissions({ role: support }), 'reports')).toBe(false);
  });
});

describe('permissionOverrides', () => {
  it('stores additions and removals relative to the roles', () => {
    const ticked = [...finance.filter((p) => p !== 'loans'), 'cms'];
    expect(permissionOverrides(finance, ticked)).toEqual({ grants: ['cms'], revokes: ['loans'] });
  });
  it('ignores unknown permission names', () => {
    expect(permissionOverrides(support, [...support, 'root', '*']).grants).toEqual([]);
  });
  it('stores nothing for full-access roles', () => {
    expect(permissionOverrides(['*'], [])).toEqual({ grants: [], revokes: [] });
  });
  it('nobody can remove their own staff-management permission', () => {
    const base = [...finance, 'settings'];
    expect(() => permissionOverrides(base, finance, { self: true })).toThrow(PermissionChangeError);
    expect(permissionOverrides(base, finance).revokes).toEqual(['settings']);
    // Held only through a grant: still cannot remove it from yourself.
    expect(() => permissionOverrides(finance, finance, { self: true, current: [...finance, 'settings'] })).toThrow(PermissionChangeError);
  });
  it('every role permission is listed in the permission groups', () => {
    for (const r of ROLE_DEFS) for (const p of r.permissions) if (p !== '*') expect(ALL_PERMISSIONS).toContain(p);
  });
});

describe('permissionSummary', () => {
  it('reads like the staff page', () => {
    expect(permissionSummary('Finance', ['cms', 'reports'], ['loans'])).toBe('Role: Finance + 2 added, 1 removed');
    expect(permissionSummary('Finance', [], [])).toBe('Role: Finance');
    expect(permissionSummary('Finance', [], ['loans'])).toBe('Role: Finance + 1 removed');
  });
});
