export const SYSTEM_ROLES = [
  { key: 'admin', label: 'Админ' },
  { key: 'warehouse', label: 'Склад' },
];

export const DEFAULT_DYNAMIC_LABELS = [
  'Проектировщик',
  'Оператор лазера',
  'Оператор листогиба',
  'Сварщик',
  'Маляр',
  'Сборщик',
];

// One role per key. The `roles` collection once held 18 copies of every
// default role (see seedRolesIfEmpty in AuthContext for how they got there),
// and the admin saw "Маляр" eighteen times in a row. Users point at a role by
// `key`, never by document id, so any one document per key is as good as
// another; we keep the oldest so the result is the same on every device.
// Even after the stray copies are removed this stays: a device still running
// an old build can write new ones until it updates.
export const dedupeRoles = (list = []) => {
  const byKey = new Map();
  for (const role of list) {
    const key = role?.key ?? role?.label;
    if (!key) continue;
    const kept = byKey.get(key);
    const older =
      !kept ||
      (role.createdAt || '') < (kept.createdAt || '') ||
      ((role.createdAt || '') === (kept.createdAt || '') && String(role.id) < String(kept.id));
    if (older) byKey.set(key, role);
  }
  return [...byKey.values()];
};

const NON_PRODUCTION_KEYS = new Set(['admin', 'superadmin', 'warehouse']);

export const isProductionRole = (roleKey) => !!roleKey && !NON_PRODUCTION_KEYS.has(roleKey);

export const isAdminRole = (roleKey) => roleKey === 'admin' || roleKey === 'superadmin';

export const getRoleLabel = (roleKey, dynamicRoles = []) => {
  if (!roleKey) return 'Сотрудник';
  if (roleKey === 'superadmin') return 'Главный';
  const inSystem = SYSTEM_ROLES.find((r) => r.key === roleKey);
  if (inSystem) return inSystem.label;
  const inDynamic = dynamicRoles.find((r) => r.key === roleKey);
  if (inDynamic) return inDynamic.label;
  return roleKey;
};

export const getAllRoles = (dynamicRoles = []) => {
  const dynamic = dynamicRoles
    .map((r) => ({ key: r.key, label: r.label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ru'));
  return [SYSTEM_ROLES[0], ...dynamic, SYSTEM_ROLES[1]];
};
