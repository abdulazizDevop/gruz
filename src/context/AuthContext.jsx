import React, { createContext, useContext, useState, useEffect, useMemo } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  deleteDoc,
  updateDoc,
  getDocsFromServer,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { DEFAULT_DYNAMIC_LABELS, dedupeRoles } from '../lib/roles';
import { registerFcmToken } from '../lib/notifications';

const AuthContext = createContext();

export const useAuth = () => useContext(AuthContext);

const DEFAULT_USERS = [
  { id: '1', name: 'Асхаб', password: '5055', role: 'superadmin' },
  { id: '2', name: 'Админ 1', password: '123', role: 'admin' },
  { id: '3', name: 'Сборщик 1', password: '123', role: 'Сборщик' },
  { id: '4', name: 'Склад 1', password: '123', role: 'warehouse' },
];

// Both seeds ask the SERVER whether the collection is empty, never the local
// cache. Plain getDocs() falls back to the cache when the backend doesn't
// answer in time, and on a device with an empty cache (new phone, cleared
// storage) that fallback is an empty snapshot — indistinguishable from "the
// database is empty". The app then seeded the defaults again on top of live
// data: 18 extra copies of every default role between April and December
// 2026, and once (2026-05-20) the default users too, which reset user "1" and
// brought back "Админ 1" / "Склад 1" with their factory passwords.
// getDocsFromServer() rejects when the server can't be reached, so a slow or
// offline start now simply skips seeding.
const seedUsersIfEmpty = async () => {
  const snap = await getDocsFromServer(collection(db, 'users'));
  if (!snap.empty) return;
  const batch = writeBatch(db);
  DEFAULT_USERS.forEach(u => {
    batch.set(doc(db, 'users', u.id), u);
  });
  await batch.commit();
};

const seedRolesIfEmpty = async () => {
  const snap = await getDocsFromServer(collection(db, 'roles'));
  if (!snap.empty) return;
  const batch = writeBatch(db);
  DEFAULT_DYNAMIC_LABELS.forEach((label, idx) => {
    // Fixed ids, not Date.now(): if two devices ever seed at the same moment
    // they write the same six documents instead of twelve.
    const id = `role_default_${idx}`;
    batch.set(doc(db, 'roles', id), {
      id,
      key: label,
      label,
      createdAt: new Date().toISOString(),
    });
  });
  await batch.commit();
};

export const AuthProvider = ({ children }) => {
  const [users, setUsers] = useState([]);
  // Every document in `roles`, copies included — deleteRole needs them all.
  const [roleDocs, setRoleDocs] = useState([]);
  // What the UI works with: one role per key.
  const roles = useMemo(() => dedupeRoles(roleDocs), [roleDocs]);
  const [loaded, setLoaded] = useState(false);

  const [currentUser, setCurrentUser] = useState(() => {
    const saved = localStorage.getItem('doorman_currentUser');
    return saved ? JSON.parse(saved) : null;
  });

  useEffect(() => {
    seedUsersIfEmpty().catch(err => console.error('Seed users failed', err));
    seedRolesIfEmpty().catch(err => console.error('Seed roles failed', err));

    const unsubUsers = onSnapshot(
      collection(db, 'users'),
      snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id }));
        setUsers(list);
        setLoaded(true);
      },
      err => {
        // Never leave the Login page wedged on "Загрузка базы данных…"
        // just because Firestore hiccuped. Flip loaded so the form is at
        // least submittable — login() will fall back to whatever `users`
        // state we have (possibly stale from persistent cache).
        console.warn('[auth] users onSnapshot error:', err);
        setLoaded(true);
      },
    );
    const unsubRoles = onSnapshot(
      collection(db, 'roles'),
      snap => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id }));
        setRoleDocs(list);
      },
      err => console.warn('[auth] roles onSnapshot error:', err),
    );
    return () => {
      unsubUsers();
      unsubRoles();
    };
  }, []);

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem('doorman_currentUser', JSON.stringify(currentUser));
      const fresh = users.find(u => u.id === currentUser.id);
      if (fresh) {
        // Compare every field that gates UI behaviour, not just
        // name/password/role — new mark_ready permission was invisible to
        // workers whose superadmin toggled it because permissions changes
        // weren't in the diff check. Now they pick it up on the next
        // users snapshot, no re-login needed.
        const currentPerms = JSON.stringify(currentUser.permissions ?? null);
        const freshPerms = JSON.stringify(fresh.permissions ?? null);
        if (
          fresh.name !== currentUser.name ||
          fresh.password !== currentUser.password ||
          fresh.role !== currentUser.role ||
          currentPerms !== freshPerms ||
          fresh.fcmToken !== currentUser.fcmToken
        ) {
          setCurrentUser(fresh);
        }
      }
      // Register this device's FCM token against the logged-in user so the
      // backend can reach them with push. Safe to run repeatedly — no-op
      // when the token hasn't changed.
      registerFcmToken(currentUser.id).catch((err) =>
        console.warn('[auth] fcm register failed:', err),
      );
    } else {
      localStorage.removeItem('doorman_currentUser');
    }
  }, [currentUser, users]);

  const login = (name, password) => {
    // Null-safe compare: a single doc in `users` with a missing `name` or
    // `password` (partial write, hand-created doc, half-finished admin
    // edit) used to make `u.name.toLowerCase()` throw for every user whose
    // doc sits after it in the array — which is why Asxab (id="1", found
    // first) could log in but later-registered workers couldn't.
    const target = (name || '').toLowerCase();
    const user = users.find(
      u => (u?.name ?? '').toLowerCase() === target && (u?.password ?? '') === password,
    );
    if (user) {
      setCurrentUser(user);
      return true;
    }
    return false;
  };

  const logout = () => {
    setCurrentUser(null);
  };

  const addUser = async (userData) => {
    const id = Date.now().toString();
    const newUser = { ...userData, id };
    await setDoc(doc(db, 'users', id), newUser);
  };

  const deleteUser = async (id) => {
    if (id === '1') return;
    await deleteDoc(doc(db, 'users', id));
  };

  const updateUser = async (id, updates) => {
    await updateDoc(doc(db, 'users', id), updates);
  };

  const updateSelf = async (updates) => {
    if (!currentUser) return;
    await updateUser(currentUser.id, updates);
    setCurrentUser(prev => ({ ...prev, ...updates }));
  };

  // Synchronous on purpose. Validation throws right away; the write itself is
  // returned as `saved` instead of being awaited. Firestore shows the new
  // role in the list immediately from its local cache, but the promise only
  // settles when the server confirms — on a slow connection that took long
  // enough for the form to sit there with a disabled button and the text
  // still in the input, which read as "it won't add".
  const addRole = (rawLabel) => {
    const label = (rawLabel || '').trim();
    if (!label) throw new Error('EMPTY_LABEL');
    if (label.length < 2) throw new Error('TOO_SHORT');
    const normalized = label.toLowerCase();
    const existsSystem = ['admin', 'warehouse', 'superadmin', 'главный', 'админ', 'склад']
      .includes(normalized);
    if (existsSystem) throw new Error('RESERVED');
    const existsDynamic = roles.some(r => (r.label || '').toLowerCase() === normalized);
    if (existsDynamic) throw new Error('DUPLICATE');
    const id = `role_${Date.now()}`;
    const saved = setDoc(doc(db, 'roles', id), {
      id,
      key: label,
      label,
      createdAt: new Date().toISOString(),
    });
    return { id, saved };
  };

  const deleteRole = async (id) => {
    const role = roles.find(r => r.id === id);
    if (!role) return;
    const usedBy = users.filter(u => u.role === role.key).length;
    if (usedBy > 0) throw new Error(`IN_USE:${usedBy}`);
    // Remove every document with this key, not just the one on screen:
    // otherwise a hidden copy takes its place and the role "won't delete".
    const copies = roleDocs.filter(r => (r.key ?? r.label) === role.key);
    const batch = writeBatch(db);
    copies.forEach(r => batch.delete(doc(db, 'roles', r.id)));
    await batch.commit();
  };

  const countUsersByRole = (roleKey) => users.filter(u => u.role === roleKey).length;

  return (
    <AuthContext.Provider
      value={{
        currentUser, users, roles, loaded,
        login, logout,
        addUser, deleteUser, updateUser, updateSelf,
        addRole, deleteRole, countUsersByRole,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
