import bcrypt from 'bcryptjs';

// Creates or resets an admin with the full-access "Owner" role.
export async function seedAdmin(store, cfg, email, password) {
  let role = await store.findOne('roles', { name: 'Owner' });
  if (!role) role = await store.insert('roles', { name: 'Owner', permissions: ['*'], createdAt: new Date() });
  const passwordHash = await bcrypt.hash(password, cfg.bcryptRounds);
  const existing = await store.findOne('admins', { email });
  if (existing) await store.update('admins', { id: existing.id }, { passwordHash, roleId: role.id, sections: null, status: 'active' });
  else await store.insert('admins', { email, passwordHash, roleId: role.id, sections: null, status: 'active', createdAt: new Date() });
  return !!existing;
}
