import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  deleteDoc,
  updateDoc,
  getDoc,
  getDocsFromServer,
  writeBatch,
  runTransaction,
  arrayUnion,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import { useAuth } from './AuthContext';
import { showBrowserNotification, notifyOrderEvent } from '../lib/notifications';

const OrderContext = createContext();

export const useOrders = () => useContext(OrderContext);

const DEFAULT_INVENTORY = [
  { id: 'p1', name: 'Дверь Стандарт', qty: 100, price: 15000 },
  { id: 'p2', name: 'Дверь Люкс', qty: 50, price: 25000 },
  { id: 'p3', name: 'Замок Мастер', qty: 200, price: 2000 },
];

const DEFAULT_WHOLESALERS = [
  { id: 'w1', name: 'Андрей', phone: '+79001234567', info: 'Постоянный клиент' },
  { id: 'w2', name: 'Магомед', phone: '+79007654321', info: 'Оптовик 10%' },
];

const seedOnce = async (collName, defaults) => {
  const flagRef = doc(db, 'meta', 'seedFlags');
  const flagSnap = await getDoc(flagRef);
  const flags = flagSnap.exists() ? flagSnap.data() : {};
  if (flags[collName]) return;

  // Server only — see the note on seedUsersIfEmpty in AuthContext: an empty
  // local cache must never be read as "the collection is empty".
  const snap = await getDocsFromServer(collection(db, collName));
  if (snap.empty) {
    const batch = writeBatch(db);
    defaults.forEach(item => {
      batch.set(doc(db, collName, item.id), item);
    });
    await batch.commit();
  }
  await setDoc(flagRef, { ...flags, [collName]: true }, { merge: true });
};

const ensureMeta = async () => {
  const counterRef = doc(db, 'meta', 'counter');
  const counterSnap = await getDoc(counterRef);
  if (!counterSnap.exists()) {
    await setDoc(counterRef, { nextOrderNumber: 370 });
  }
  const backupRef = doc(db, 'meta', 'backup');
  const backupSnap = await getDoc(backupRef);
  if (!backupSnap.exists()) {
    await setDoc(backupRef, { intervalDays: 1, lastBackup: null });
  }
};

export const OrderProvider = ({ children }) => {
  const { currentUser } = useAuth();

  const [orders, setOrders] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [wholesalers, setWholesalers] = useState([]);
  const [nextOrderNumber, setNextOrderNumber] = useState(370);
  const [backupConfig, setBackupConfigState] = useState({ intervalDays: 1, lastBackup: null });

  const [notifications, setNotifications] = useState([]);

  const prevOrderStatusRef = useRef(new Map());
  const knownOrderIdsRef = useRef(new Set());
  const firstOrderLoadRef = useRef(true);
  const sessionStartRef = useRef(new Date().toISOString());
  const currentUserRef = useRef(currentUser);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  const addNotification = useCallback((notif) => {
    setNotifications(prev => [...prev, notif]);
    setTimeout(() => {
      setNotifications(prev => prev.filter(n => n.id !== notif.id));
    }, 6000);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await Promise.all([
          seedOnce('inventory', DEFAULT_INVENTORY),
          seedOnce('wholesalers', DEFAULT_WHOLESALERS),
          ensureMeta(),
        ]);
      } catch (err) {
        console.error('Seed/meta init failed', err);
      }
    })();

    const unsubs = [];

    unsubs.push(onSnapshot(collection(db, 'orders'), snap => {
      const list = snap.docs.map(d => ({ ...d.data(), id: d.id }));
      // Sort by order code descending (newest at top). Fallback to createdAt
      // only when codes are equal/missing, since createdAt-only sort drifted
      // out of sync with code numbering after manual counter edits.
      list.sort((a, b) => {
        const ca = Number(a.code) || 0;
        const cb = Number(b.code) || 0;
        if (cb !== ca) return cb - ca;
        return (b.createdAt || '').localeCompare(a.createdAt || '');
      });

      const prev = prevOrderStatusRef.current;
      const next = new Map();
      list.forEach(o => next.set(o.id, o.status));

      if (!firstOrderLoadRef.current) {
        list.forEach(o => {
          const prevStatus = prev.get(o.id);
          if (prevStatus && prevStatus !== o.status && o.status === '✅ Сделано') {
            handleReadyTransition(o);
          }
          if (!knownOrderIdsRef.current.has(o.id)) {
            handleNewOrder(o);
          }
        });
      } else {
        list.forEach(o => knownOrderIdsRef.current.add(o.id));
      }
      list.forEach(o => knownOrderIdsRef.current.add(o.id));
      firstOrderLoadRef.current = false;
      prevOrderStatusRef.current = next;

      setOrders(list);
    }));

    unsubs.push(onSnapshot(collection(db, 'inventory'), snap => {
      setInventory(snap.docs.map(d => ({ ...d.data(), id: d.id })));
    }));

    unsubs.push(onSnapshot(collection(db, 'wholesalers'), snap => {
      setWholesalers(snap.docs.map(d => ({ ...d.data(), id: d.id })));
    }));

    unsubs.push(onSnapshot(doc(db, 'meta', 'counter'), snap => {
      if (snap.exists()) setNextOrderNumber(snap.data().nextOrderNumber || 370);
    }));

    unsubs.push(onSnapshot(doc(db, 'meta', 'backup'), snap => {
      if (snap.exists()) setBackupConfigState(snap.data());
    }));

    return () => unsubs.forEach(u => u());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleNewOrder = (order) => {
    const user = currentUserRef.current;
    if (!user) return;
    if (order.adminId === user.id) return;
    if ((order.createdAt || '') < sessionStartRef.current) return;

    const title = `Новый заказ #${order.code}`;
    const who = order.adminName || 'Админ';
    const message = `${who} создал новый заказ.`;

    addNotification({
      id: Date.now() + Math.random(),
      title,
      message,
      type: 'info',
    });

    showBrowserNotification(title, {
      body: message,
      tag: `order-new-${order.id}`,
      requireInteraction: false,
    });
  };

  const handleReadyTransition = (order) => {
    const user = currentUserRef.current;
    if (!user) return;
    const isCreator = order.adminId === user.id;
    const isSuperAdmin = user.role === 'superadmin';
    if (!isCreator && !isSuperAdmin) return;

    const title = `Заказ #${order.code} готов!`;
    const who = order.assemblerName ? order.assemblerName : 'Мастер';
    const message = `${who} завершил работу над заказом.`;

    addNotification({
      id: Date.now() + Math.random(),
      title,
      message,
      targetAdminId: order.adminId,
      type: 'success',
    });

    showBrowserNotification(title, {
      body: message,
      tag: `order-${order.id}`,
      requireInteraction: false,
    });
  };

  const createOrder = async (orderData) => {
    if (!currentUser) throw new Error('Not logged in');
    const id = Date.now().toString();

    const counterRef = doc(db, 'meta', 'counter');
    // Never dispense a code <= an existing one — protects against the counter
    // doc being stale, manually overridden in AdminManagement, or restored
    // from an older backup. Always picks max(counter, highest known code + 1).
    const maxKnownCode = orders.reduce(
      (max, o) => Math.max(max, Number(o.code) || 0),
      369,
    );

    const orderCode = await runTransaction(db, async tx => {
      const snap = await tx.get(counterRef);
      const counterVal = snap.exists() ? snap.data().nextOrderNumber || 370 : 370;
      const next = Math.max(counterVal, maxKnownCode + 1);
      tx.set(counterRef, { nextOrderNumber: next + 1 }, { merge: true });
      return next;
    });

    const newOrder = {
      ...orderData,
      id,
      code: orderCode,
      status: orderData.isUrgent ? '🚨 Срочное' : '💭 В процессе',
      createdAt: new Date().toISOString(),
      adminId: currentUser.id,
      adminName: currentUser.name,
      responseRoom: [],
    };

    await setDoc(doc(db, 'orders', id), newOrder);
    await deductFromInventory(orderData.items || []);

    return newOrder;
  };

  const deductFromInventory = async (items) => {
    const batch = writeBatch(db);
    for (const orderItem of items) {
      const invItem = inventory.find(i => i.id === orderItem.id);
      if (invItem) {
        const newQty = Math.max(0, (invItem.qty || 0) - (orderItem.qty || 0));
        batch.update(doc(db, 'inventory', invItem.id), { qty: newQty });
      }
    }
    await batch.commit();
  };

  const updateOrderStatus = async (orderId, newStatus, userId, userName) => {
    const patch = { status: newStatus };
    if (newStatus === '✅ Сделано') {
      patch.assemblerId = userId || null;
      patch.assemblerName = userName || null;
      patch.readyAt = new Date().toISOString();
    } else {
      patch.assemblerId = null;
      patch.assemblerName = null;
      patch.readyAt = null;
    }
    await updateDoc(doc(db, 'orders', orderId), patch);

    // Ready: fan out a push to the order's admin + superadmins. Fire and
    // forget — the in-app Firestore-listener notification still fires for
    // anyone with the app open regardless.
    if (newStatus === '✅ Сделано') {
      notifyOrderEvent({
        orderId,
        event: 'ready',
        actorName: userName || currentUserRef.current?.name || '',
      });
    }
  };

  const revertReadyStatus = async (orderId) => {
    const order = orders.find(o => o.id === orderId);
    const nextStatus = order?.isUrgent ? '🚨 Срочное' : '💭 В процессе';
    await updateDoc(doc(db, 'orders', orderId), {
      status: nextStatus,
      assemblerId: null,
      assemblerName: null,
      readyAt: null,
    });
  };

  // Per-worker "Готово" marker. Each worker independently adds themselves
  // to the order's readyBy array — the order's overall status doesn't
  // change and the order never leaves Заказы because of a personal
  // marker. Only the логист pressing "Отгрузить" moves the order onward.
  //
  // A matching entry is also written to responseRoom as a reaction
  // chip so it shows up inline in the chat, alongside the older-style
  // "Хасан — ✅ Готово" reactions. Client asked for that placement
  // ("как Хасан Мухаммад, чтобы они отображались") — supervisors read
  // the chat top-to-bottom and want the marker to live there instead of
  // in a separate strip.
  const markReady = async (orderId, user) => {
    if (!user?.id) return;
    const order = orders.find(o => o.id === orderId);
    const already = (order?.readyBy || []).some(r => r.userId === user.id);
    if (already) return;
    const timestamp = new Date().toISOString();
    await updateDoc(doc(db, 'orders', orderId), {
      readyBy: arrayUnion({
        userId: user.id,
        userName: user.name || '',
        timestamp,
      }),
      responseRoom: arrayUnion({
        userId: user.id,
        userName: user.name || '',
        message: '✅ Готово',
        image: null,
        type: 'ready-mark',
        timestamp,
      }),
    });
  };

  const unmarkReady = async (orderId, userId) => {
    if (!userId) return;
    const order = orders.find(o => o.id === orderId);
    if (!order) return;
    const nextReadyBy = (order.readyBy || []).filter(r => r.userId !== userId);
    // Also strip out this user's ready-mark chat entries so the chat
    // matches the underlying state. Legacy plain 'reaction' entries
    // from before this change are left alone — those are chat notes
    // the user chose to keep.
    const nextRoom = (order.responseRoom || []).filter(
      (r) => !(r.userId === userId && r.type === 'ready-mark'),
    );
    await updateDoc(doc(db, 'orders', orderId), {
      readyBy: nextReadyBy,
      responseRoom: nextRoom,
    });
  };

  const updateOrder = async (orderId, patch) => {
    const immutable = ['id', 'code', 'createdAt', 'adminId', 'adminName', 'status', 'responseRoom', 'assemblerId', 'assemblerName', 'readyAt', 'readyBy'];
    const safe = { ...patch };
    immutable.forEach(k => delete safe[k]);
    safe.updatedAt = new Date().toISOString();
    await updateDoc(doc(db, 'orders', orderId), safe);
  };

  const addResponse = async (orderId, message, userId, userName, extra = {}) => {
    await updateDoc(doc(db, 'orders', orderId), {
      responseRoom: arrayUnion({
        userId,
        userName,
        message,
        image: extra.image || null,
        type: extra.type || 'message',
        timestamp: new Date().toISOString(),
      }),
    });
  };

  const removeResponse = async (orderId, timestamp) => {
    const order = orders.find(o => o.id === orderId);
    if (!order) return;
    const nextRoom = (order.responseRoom || []).filter(r => r.timestamp !== timestamp);
    await updateDoc(doc(db, 'orders', orderId), { responseRoom: nextRoom });
  };

  const markShipped = async (orderId) => {
    const orderToShip = orders.find(o => o.id === orderId);
    if (orderToShip) {
      const saleRecord = {
        id: orderToShip.id,
        code: orderToShip.code,
        createdAt: orderToShip.createdAt || null,
        shippedAt: new Date().toISOString(),
        // Client snapshot
        client: orderToShip.client || null,
        clientName: orderToShip.client?.name || '',
        clientPhone: orderToShip.client?.phone || '',
        clientAddress: orderToShip.client?.address || '',
        // Door specs
        model: orderToShip.model || '',
        size: orderToShip.size || '',
        canvas: orderToShip.canvas || '',
        color: orderToShip.color || '',
        casing: orderToShip.casing || '',
        glass: orderToShip.glass || '',
        grille: orderToShip.grille || '',
        hardware: orderToShip.hardware || '',
        threshold: orderToShip.threshold || '',
        crown: orderToShip.crown || '',
        panelOuter: orderToShip.panelOuter || '',
        panelInner: orderToShip.panelInner || '',
        transom: orderToShip.transom || '',
        note: orderToShip.note || '',
        // Payment
        price: orderToShip.price || orderToShip.total || 0,
        advance: orderToShip.advance || 0,
        total: orderToShip.price || orderToShip.total || 0,
        // Team
        adminId: orderToShip.adminId || null,
        adminName: orderToShip.adminName || '',
        assemblerId: orderToShip.assemblerId || null,
        assemblerName: orderToShip.assemblerName || '',
        // Extras
        wholesaler: orderToShip.wholesaler || null,
        photos: orderToShip.photos || [],
        responseRoom: orderToShip.responseRoom || [],
        readyBy: orderToShip.readyBy || [],
        items: (orderToShip.items || []).map(i => ({
          name: i.name,
          qty: i.qty,
          price: i.price,
        })),
      };
      await setDoc(doc(db, 'sales', orderToShip.id), saleRecord);
    }
    await deleteDoc(doc(db, 'orders', orderId));

    notifyOrderEvent({
      orderId,
      event: 'shipped',
      actorName: currentUserRef.current?.name || '',
    });
  };

  const deleteOrder = async (orderId) => {
    await deleteDoc(doc(db, 'orders', orderId));
  };

  const addInventoryItem = async (item) => {
    const id = Date.now().toString();
    await setDoc(doc(db, 'inventory', id), { ...item, id });
  };

  const updateInventoryItem = async (id, updates) => {
    await updateDoc(doc(db, 'inventory', id), updates);
  };

  const deleteInventoryItem = async (id) => {
    await deleteDoc(doc(db, 'inventory', id));
  };

  const addWholesaler = async (wholesaler) => {
    const id = Date.now().toString();
    await setDoc(doc(db, 'wholesalers', id), { ...wholesaler, id });
  };

  const updateWholesaler = async (id, updates) => {
    await updateDoc(doc(db, 'wholesalers', id), updates);
  };

  const deleteWholesaler = async (id) => {
    await deleteDoc(doc(db, 'wholesalers', id));
  };

  const setBackupConfig = async (updates) => {
    const next = typeof updates === 'function' ? updates(backupConfig) : updates;
    await setDoc(doc(db, 'meta', 'backup'), next, { merge: true });
  };

  const setNextOrderNumberValue = async (value) => {
    const n = parseInt(value, 10);
    if (!Number.isFinite(n) || n < 1) throw new Error('INVALID_NUMBER');
    await setDoc(doc(db, 'meta', 'counter'), { nextOrderNumber: n }, { merge: true });
  };

  const contextValue = useMemo(() => ({
    orders,
    inventory,
    wholesalers,
    notifications,
    nextOrderNumber,
    backupConfig,
    createOrder,
    updateOrder,
    updateOrderStatus,
    revertReadyStatus,
    markReady,
    unmarkReady,
    addResponse,
    removeResponse,
    markShipped,
    deleteOrder,
    addInventoryItem,
    updateInventoryItem,
    deleteInventoryItem,
    addWholesaler,
    updateWholesaler,
    deleteWholesaler,
    setBackupConfig,
    setNextOrderNumberValue,
    addNotification,
  }), [orders, inventory, wholesalers, notifications, nextOrderNumber, backupConfig, addNotification]);

  return (
    <OrderContext.Provider
      value={contextValue}
    >
      {children}
    </OrderContext.Provider>
  );
};
