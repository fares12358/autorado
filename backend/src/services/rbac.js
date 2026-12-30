// Admin roles and permissions. A permission is "<section>.<action>".
// A role lists permissions ("*" = all). An admin account can additionally be limited to some sections.
export const PERMISSIONS = [
  'users.read', 'users.write',
  'stores.read', 'stores.approve',
  'settings.read', 'settings.write',
  'limits.read',
  'admins.manage',
];
export const SECTIONS = [...new Set(PERMISSIONS.map((p) => p.split('.')[0]))];

export function effectivePermissions(role, admin) {
  const base = !role ? [] : role.permissions.includes('*') ? PERMISSIONS : role.permissions.filter((p) => PERMISSIONS.includes(p));
  if (!Array.isArray(admin.sections)) return base;
  return base.filter((p) => admin.sections.includes(p.split('.')[0]));
}

export async function loadAdminAccess(store, admin) {
  const role = admin.roleId ? await store.findOne('roles', { id: admin.roleId }) : null;
  return { role, permissions: effectivePermissions(role, admin) };
}
