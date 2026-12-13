import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import {
  UserPlus, Search, Shield, Trash2, X, Eye, EyeOff, Package, ShoppingCart, Wrench, Settings, AlertCircle, Plus, Briefcase, Edit2, Hash, Check
} from 'lucide-react';
import { useOrders } from '../context/OrderContext';
import { required, minLength } from '../lib/validation';
import { getAllRoles, getRoleLabel } from '../lib/roles';
import { SECTIONS, FEATURE_FLAGS, getDefaultPermissions, getPermissions } from '../lib/permissions';

const AdminManagement = () => {
  const { users, roles, addUser, deleteUser, updateUser, currentUser, updateSelf, addRole, deleteRole, countUsersByRole } = useAuth();
  const { nextOrderNumber, setNextOrderNumberValue } = useOrders();
  const allRoles = getAllRoles(roles);
  const [newRoleLabel, setNewRoleLabel] = useState('');
  const [roleError, setRoleError] = useState('');
  // Label of the role that was just added — drives the green confirmation
  // line and the highlight on the new row.
  const [roleAdded, setRoleAdded] = useState('');
  // Example for the placeholder: a role that isn't in the list yet. It used to
  // be a fixed "Подготовщик", which already exists — following the hint got
  // the admin a "duplicate" error.
  const roleExample =
    ['Упаковщик', 'Грузчик', 'Стекольщик', 'Монтажник', 'Шлифовщик'].find(
      (name) => !roles.some((r) => (r.label || '').toLowerCase() === name.toLowerCase()),
    ) || 'Новая должность';
  const [counterInput, setCounterInput] = useState('');
  const [counterSaving, setCounterSaving] = useState(false);
  const [counterSuccess, setCounterSuccess] = useState(false);
  const [counterError, setCounterError] = useState('');

  useEffect(() => {
    setCounterInput(String(nextOrderNumber || ''));
  }, [nextOrderNumber]);

  const handleCounterSave = async (e) => {
    e.preventDefault();
    setCounterError('');
    setCounterSuccess(false);
    const n = parseInt(counterInput, 10);
    if (!Number.isFinite(n) || n < 1) {
      setCounterError('Введите положительное число');
      return;
    }
    setCounterSaving(true);
    try {
      await setNextOrderNumberValue(n);
      setCounterSuccess(true);
      setTimeout(() => setCounterSuccess(false), 2500);
    } catch {
      setCounterError('Не удалось сохранить');
    } finally {
      setCounterSaving(false);
    }
  };
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState(null);
  const [showPasswords, setShowPasswords] = useState({});
  const [searchTerm, setSearchTerm] = useState('');
  const [formData, setFormData] = useState({
    name: '',
    password: '',
    role: 'admin',
    permissions: getDefaultPermissions('admin'),
  });
  const [formErrors, setFormErrors] = useState({});

  const [profileData, setProfileData] = useState({ name: currentUser?.name || '', password: '' });
  const [profileSuccess, setProfileSuccess] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [showProfilePassword, setShowProfilePassword] = useState(false);

  const handleProfileSave = (e) => {
    e.preventDefault();
    setProfileError('');
    const updates = {};
    const trimmedName = profileData.name.trim();
    const trimmedPw = profileData.password.trim();

    if (trimmedName) {
      if (trimmedName.length < 2) {
        setProfileError('Имя: минимум 2 символа');
        return;
      }
      const duplicate = users.find(u => u.id !== currentUser.id && u.name.toLowerCase() === trimmedName.toLowerCase());
      if (duplicate) {
        setProfileError('Имя уже занято другим сотрудником');
        return;
      }
      updates.name = trimmedName;
    }
    if (trimmedPw) {
      if (trimmedPw.length < 3) {
        setProfileError('Пароль: минимум 3 символа');
        return;
      }
      updates.password = trimmedPw;
    }
    if (Object.keys(updates).length > 0) {
      updateSelf(updates);
      setProfileSuccess(true);
      setProfileData(prev => ({ ...prev, password: '' }));
      setTimeout(() => setProfileSuccess(false), 3000);
    }
  };

  const filteredUsers = users.filter(u => u.name.toLowerCase().includes(searchTerm.toLowerCase()));
  const togglePasswordVisibility = (id) => setShowPasswords(prev => ({ ...prev, [id]: !prev[id] }));

  const validateNewUser = (data) => {
    const errs = {};
    const nameErr = required(data.name, 'Имя') || minLength(data.name, 2, 'Имя');
    if (nameErr) errs.name = nameErr;
    else {
      const dup = users.find(u => u.name.toLowerCase() === data.name.trim().toLowerCase());
      if (dup) errs.name = 'Имя уже занято';
    }
    const pwErr = required(data.password, 'Пароль') || minLength(data.password, 3, 'Пароль');
    if (pwErr) errs.password = pwErr;
    return errs;
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const errs = editingUserId
      ? (() => {
          const x = {};
          const nameErr = required(formData.name, 'Имя') || minLength(formData.name, 2, 'Имя');
          if (nameErr) x.name = nameErr;
          else {
            const dup = users.find(u => u.id !== editingUserId && u.name.toLowerCase() === formData.name.trim().toLowerCase());
            if (dup) x.name = 'Имя уже занято';
          }
          if (formData.password && formData.password.length < 3) x.password = 'Пароль: минимум 3 символа';
          return x;
        })()
      : validateNewUser(formData);
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    const payload = {
      name: formData.name.trim(),
      role: formData.role,
      permissions: formData.permissions,
    };
    if (formData.password?.trim()) payload.password = formData.password.trim();

    if (editingUserId) {
      updateUser(editingUserId, payload);
    } else {
      addUser({ ...payload, password: formData.password.trim() });
    }
    closeModal();
  };

  const openCreate = () => {
    setEditingUserId(null);
    setFormData({ name: '', password: '', role: 'admin', permissions: getDefaultPermissions('admin') });
    setFormErrors({});
    setIsModalOpen(true);
  };

  const openEdit = (u) => {
    if (u.role === 'superadmin') return;
    setEditingUserId(u.id);
    setFormData({
      name: u.name,
      password: '',
      role: u.role,
      permissions: getPermissions(u),
    });
    setFormErrors({});
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingUserId(null);
    setFormData({ name: '', password: '', role: 'admin', permissions: getDefaultPermissions('admin') });
    setFormErrors({});
  };

  const updateForm = (key, value) => {
    if (key === 'role') {
      setFormData(prev => ({ ...prev, role: value, permissions: getDefaultPermissions(value) }));
    } else {
      setFormData(prev => ({ ...prev, [key]: value }));
    }
    if (formErrors[key]) setFormErrors(prev => ({ ...prev, [key]: null }));
  };

  const handleAddRole = (e) => {
    e.preventDefault();
    setRoleError('');
    const label = newRoleLabel.trim();
    if (!label) {
      setRoleError('Введите название');
      return;
    }
    if (label.length < 2) {
      setRoleError('Минимум 2 символа');
      return;
    }
    let saved;
    try {
      ({ saved } = addRole(label));
    } catch (err) {
      const code = err?.message || '';
      if (code === 'DUPLICATE') setRoleError(`Должность «${label}» уже есть в списке`);
      else if (code === 'RESERVED') setRoleError('Это системная роль, выберите другое имя');
      else if (code === 'TOO_SHORT') setRoleError('Минимум 2 символа');
      else setRoleError('Не удалось сохранить');
      return;
    }
    // The role is already in the list (Firestore applies the write locally
    // first), so the form is cleared and confirmed right away. Waiting for
    // the server here left the input filled and the button disabled for as
    // long as the connection took.
    setNewRoleLabel('');
    setRoleAdded(label);
    setTimeout(() => setRoleAdded((cur) => (cur === label ? '' : cur)), 4000);
    saved.catch(() => {
      setRoleAdded('');
      setRoleError(`Не удалось сохранить «${label}» — проверьте интернет и попробуйте ещё раз`);
    });
  };

  const handleDeleteRole = async (role) => {
    const usedBy = countUsersByRole(role.key);
    if (usedBy > 0) {
      window.alert(`Нельзя удалить: эту должность занимает ${usedBy} сотруд.`);
      return;
    }
    if (!window.confirm(`Удалить должность "${role.label}"?`)) return;
    try {
      await deleteRole(role.id);
    } catch {
      window.alert('Не удалось удалить должность');
    }
  };

  const togglePermission = (key) => {
    setFormData(prev => {
      const has = prev.permissions.includes(key);
      return {
        ...prev,
        permissions: has ? prev.permissions.filter(p => p !== key) : [...prev.permissions, key],
      };
    });
  };

  const resetPermissionsToRole = () => {
    setFormData(prev => ({ ...prev, permissions: getDefaultPermissions(prev.role) }));
  };

  const getRoleIcon = (role) => {
    switch (role) {
      case 'superadmin': return <Shield className="text-[#e8de8c]" size={16} />;
      case 'admin': return <ShoppingCart className="text-blue-400" size={16} />;
      case 'warehouse': return <Package className="text-amber-400" size={16} />;
      default: return <Wrench className="text-emerald-400" size={16} />;
    }
  };

  return (
    <div className="space-y-6 pb-20">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Управление</h1>
          <p className="text-gray-500 text-sm mt-1">Персонал и настройки</p>
        </div>
        <button onClick={openCreate}
          className="px-4 py-2.5 bg-[#e8de8c] hover:bg-[#d4cb7a] text-black font-semibold rounded-xl transition-colors flex items-center gap-2 text-sm">
          <UserPlus size={16} /> Создать аккаунт
        </button>
      </div>

      {/* Profile card */}
      <div className="bg-[#111114] border border-white/[0.06] rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-white/[0.06] flex items-center gap-3">
          <div className="w-9 h-9 bg-[#e8de8c]/10 rounded-xl flex items-center justify-center text-[#e8de8c]">
            <Settings size={18} />
          </div>
          <div>
            <h2 className="font-semibold">Мой профиль</h2>
            <p className="text-xs text-gray-500">Изменить свои данные</p>
          </div>
        </div>
        <form onSubmit={handleProfileSave} className="p-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-xs text-gray-500 font-medium mb-1 block">Имя входа</label>
              <input type="text" value={profileData.name}
                onChange={(e) => setProfileData({ ...profileData, name: e.target.value })}
                className="w-full bg-white/[0.04] border border-white/[0.06] rounded-xl py-3 px-4 focus:outline-none focus:border-[#e8de8c]/30 text-sm" />
            </div>
            <div>
              <label className="text-xs text-gray-500 font-medium mb-1 block">Новый пароль</label>
              <div className="relative">
                <input type={showProfilePassword ? 'text' : 'password'} value={profileData.password}
                  onChange={(e) => setProfileData({ ...profileData, password: e.target.value })}
                  className="w-full bg-white/[0.04] border border-white/[0.06] rounded-xl py-3 pl-4 pr-10 focus:outline-none focus:border-[#e8de8c]/30 text-sm" placeholder="Новый пароль..." />
                <button type="button" onClick={() => setShowProfilePassword(v => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500 hover:text-white">
                  {showProfilePassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-3 flex-wrap">
            <button type="submit" className="px-6 py-2.5 bg-[#e8de8c] hover:bg-[#d4cb7a] text-black font-semibold rounded-xl text-sm transition-colors">
              Сохранить
            </button>
            {profileSuccess && (
              <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-emerald-400 text-sm font-medium">
                Сохранено
              </motion.span>
            )}
            {profileError && (
              <span className="text-red-400 text-sm font-medium flex items-center gap-1">
                <AlertCircle size={13} /> {profileError}
              </span>
            )}
          </div>
        </form>
      </div>

      {/* Roles management */}
      <div className="bg-[#111114] border border-white/[0.06] rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-white/[0.06] flex items-center gap-3">
          <div className="w-9 h-9 bg-[#e8de8c]/10 rounded-xl flex items-center justify-center text-[#e8de8c]">
            <Briefcase size={18} />
          </div>
          <div>
            <h2 className="font-semibold">Должности</h2>
            <p className="text-xs text-gray-500">Добавьте свои роли — они появятся в списке при создании сотрудника</p>
          </div>
        </div>
        <div className="p-5 space-y-4">
          {/* Messages sit under the whole row, not inside the input column:
              there they wrapped into a narrow strip and stretched the button
              to the height of the text. */}
          <form onSubmit={handleAddRole}>
            <div className="flex gap-2">
              <input
                type="text"
                value={newRoleLabel}
                onChange={(e) => { setNewRoleLabel(e.target.value); if (roleError) setRoleError(''); }}
                placeholder={`Например: ${roleExample}`}
                aria-label="Название должности"
                className={`flex-1 min-w-0 bg-white/[0.04] border rounded-xl py-3 px-4 focus:outline-none text-sm ${
                  roleError ? 'border-red-500/50' : 'border-white/[0.06] focus:border-[#e8de8c]/30'
                }`}
              />
              <button
                type="submit"
                disabled={!newRoleLabel.trim()}
                className="px-5 py-3 bg-[#e8de8c] hover:bg-[#d4cb7a] disabled:opacity-50 text-black font-semibold rounded-xl text-sm flex items-center gap-2 shrink-0"
              >
                <Plus size={16} /> Добавить
              </button>
            </div>
            {roleError && (
              <p role="alert" className="text-xs text-red-400 mt-2 flex items-start gap-1.5">
                <AlertCircle size={13} className="shrink-0 mt-px" /> {roleError}
              </p>
            )}
            {roleAdded && !roleError && (
              <p role="status" className="text-xs text-emerald-400 mt-2 flex items-start gap-1.5">
                <Check size={13} className="shrink-0 mt-px" /> Должность «{roleAdded}» добавлена
              </p>
            )}
          </form>

          {roles.length === 0 ? (
            <p className="text-sm text-gray-600 text-center py-4">Пока нет должностей</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {[...roles].sort((a, b) => (a.label || '').localeCompare(b.label || '', 'ru')).map((role) => {
                const used = countUsersByRole(role.key);
                return (
                  <div
                    key={role.id}
                    className={`flex items-center justify-between gap-2 p-3 bg-white/[0.03] border rounded-xl transition-colors ${
                      roleAdded && role.label === roleAdded ? 'border-emerald-400/50' : 'border-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Wrench size={14} className="text-emerald-400 shrink-0" />
                      <span className="text-sm font-medium truncate">{role.label}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className={`text-[10px] px-2 py-0.5 rounded-full ${
                        used > 0 ? 'bg-blue-500/10 text-blue-400' : 'bg-white/[0.04] text-gray-500'
                      }`}>
                        {used > 0 ? `${used} чел.` : '—'}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDeleteRole(role)}
                        disabled={used > 0}
                        title={used > 0 ? 'Удалите сначала сотрудников с этой должностью' : 'Удалить'}
                        className="p-1.5 hover:bg-red-500/10 text-gray-500 hover:text-red-400 disabled:opacity-30 disabled:cursor-not-allowed rounded-lg"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Order counter */}
      <div className="bg-[#111114] border border-white/[0.06] rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-white/[0.06] flex items-center gap-3">
          <div className="w-9 h-9 bg-[#e8de8c]/10 rounded-xl flex items-center justify-center text-[#e8de8c]">
            <Hash size={18} />
          </div>
          <div>
            <h2 className="font-semibold">Нумерация заказов</h2>
            <p className="text-xs text-gray-500">Номер, который получит следующий созданный заказ</p>
          </div>
        </div>
        <form onSubmit={handleCounterSave} className="p-5 flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
          <div className="flex-1">
            <label className="text-xs text-gray-500 font-medium mb-1 block">Следующий номер заказа</label>
            <input
              type="number"
              min="1"
              step="1"
              value={counterInput}
              onChange={(e) => { setCounterInput(e.target.value); if (counterError) setCounterError(''); if (counterSuccess) setCounterSuccess(false); }}
              className={`w-full bg-white/[0.04] border rounded-xl py-3 px-4 focus:outline-none text-sm ${
                counterError ? 'border-red-500/50' : 'border-white/[0.06] focus:border-[#e8de8c]/30'
              }`}
            />
            {counterError && (
              <p className="text-[11px] text-red-400 mt-1 flex items-center gap-1">
                <AlertCircle size={11} /> {counterError}
              </p>
            )}
          </div>
          <button
            type="submit"
            disabled={counterSaving || String(nextOrderNumber) === String(counterInput).trim()}
            className="px-6 py-3 bg-[#e8de8c] hover:bg-[#d4cb7a] disabled:opacity-50 text-black font-semibold rounded-xl text-sm shrink-0"
          >
            {counterSaving ? 'Сохранение...' : 'Сохранить'}
          </button>
          {counterSuccess && (
            <span className="text-emerald-400 text-sm font-medium flex items-center gap-1 self-center">
              ✓ Сохранено
            </span>
          )}
        </form>
      </div>

      {/* Users table */}
      <div className="bg-[#111114] border border-white/[0.06] rounded-2xl overflow-hidden">
        <div className="p-5 border-b border-white/[0.06] flex items-center justify-between">
          <div className="relative max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-600" size={16} />
            <input type="text" placeholder="Поиск..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-white/[0.04] border border-white/[0.06] rounded-xl py-2.5 pl-9 pr-4 focus:outline-none focus:border-[#e8de8c]/30 text-sm" />
          </div>
          <span className="text-xs text-gray-500">{users.length} сотрудников</span>
        </div>

        <div className="overflow-x-auto">
        <table className="w-full text-left min-w-[640px]">
          <thead>
            <tr className="border-b border-white/[0.04]">
              <th className="px-5 py-3 text-xs font-medium text-gray-500">Сотрудник</th>
              <th className="px-5 py-3 text-xs font-medium text-gray-500">Роль</th>
              <th className="px-5 py-3 text-xs font-medium text-gray-500">Пароль</th>
              <th className="px-5 py-3 text-xs font-medium text-gray-500 text-right">Действия</th>
            </tr>
          </thead>
          <tbody>
            {filteredUsers.map((u) => (
              <tr key={u.id} className="border-b border-white/[0.03] hover:bg-white/[0.02] transition-colors group">
                <td className="px-5 py-4">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 bg-white/[0.04] rounded-lg flex items-center justify-center text-gray-400 font-semibold group-hover:bg-[#e8de8c]/10 group-hover:text-[#e8de8c] transition-colors">
                      {u.name[0]}
                    </div>
                    <span className="font-medium">{u.name}</span>
                  </div>
                </td>
                <td className="px-5 py-4">
                  <div className="flex items-center gap-2">
                    {getRoleIcon(u.role)}
                    <span className="text-sm text-gray-400">{getRoleLabel(u.role, roles)}</span>
                  </div>
                </td>
                <td className="px-5 py-4">
                  <div className="flex items-center gap-2">
                    <code className="text-sm text-gray-400 bg-white/[0.04] px-2 py-1 rounded-lg font-mono">
                      {showPasswords[u.id] ? u.password : '••••'}
                    </code>
                    <button onClick={() => togglePasswordVisibility(u.id)} className="text-gray-500 hover:text-white p-1">
                      {showPasswords[u.id] ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </td>
                <td className="px-5 py-4 text-right">
                  {u.role !== 'superadmin' && (
                    <div className="flex items-center justify-end gap-1">
                      <button
                        onClick={() => openEdit(u)}
                        className="p-2 hover:bg-white/[0.06] rounded-lg text-gray-500 hover:text-blue-400 transition-colors"
                      >
                        <Edit2 size={16} />
                      </button>
                      <button
                        onClick={() => {
                          if (window.confirm(`Удалить сотрудника "${u.name}"?`)) deleteUser(u.id);
                        }}
                        className="p-2 hover:bg-red-500/10 rounded-lg text-gray-500 hover:text-red-400 transition-colors"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {/* Modal */}
      <AnimatePresence>
        {isModalOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-6">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setIsModalOpen(false)} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-md bg-[#111114] border border-white/10 rounded-2xl shadow-2xl relative z-10">
              <form onSubmit={handleSubmit} className="flex flex-col max-h-[90vh]">
                <div className="p-5 border-b border-white/[0.06] flex items-center justify-between shrink-0">
                  <h2 className="text-lg font-bold">{editingUserId ? 'Редактировать сотрудника' : 'Новый пользователь'}</h2>
                  <button type="button" onClick={closeModal} className="p-1.5 hover:bg-white/5 rounded-lg"><X size={20} /></button>
                </div>
                <div className="p-5 space-y-4 overflow-y-auto">
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Имя <span className="text-red-400">*</span></label>
                    <input type="text" value={formData.name} onChange={(e) => updateForm('name', e.target.value)}
                      className={`w-full bg-white/[0.04] border rounded-xl p-3 focus:outline-none text-sm ${
                        formErrors.name ? 'border-red-500/50' : 'border-white/[0.06] focus:border-[#e8de8c]/30'
                      }`} placeholder="Имя сотрудника" />
                    {formErrors.name && (
                      <p className="text-[11px] text-red-400 mt-1 flex items-center gap-1">
                        <AlertCircle size={11} /> {formErrors.name}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">
                      Пароль {editingUserId ? <span className="text-gray-600 normal-case">(оставьте пустым, чтобы не менять)</span> : <span className="text-red-400">*</span>}
                    </label>
                    <input type="text" value={formData.password} onChange={(e) => updateForm('password', e.target.value)}
                      className={`w-full bg-white/[0.04] border rounded-xl p-3 focus:outline-none text-sm ${
                        formErrors.password ? 'border-red-500/50' : 'border-white/[0.06] focus:border-[#e8de8c]/30'
                      }`} placeholder={editingUserId ? '••••••••' : 'Пароль (минимум 3 символа)'} />
                    {formErrors.password && (
                      <p className="text-[11px] text-red-400 mt-1 flex items-center gap-1">
                        <AlertCircle size={11} /> {formErrors.password}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-1 block">Роль</label>
                    <select value={formData.role} onChange={(e) => updateForm('role', e.target.value)}
                      className="w-full bg-white/[0.04] border border-white/[0.06] rounded-xl p-3 focus:outline-none focus:border-[#e8de8c]/30 text-sm text-gray-300 appearance-none">
                      {allRoles.map(r => (
                        <option key={r.key} value={r.key}>{r.label}</option>
                      ))}
                    </select>
                    <p className="text-[10px] text-gray-600 mt-1">При смене роли разделы автоматически подстраиваются</p>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-xs text-gray-500 font-medium">Доступные разделы</label>
                      <button
                        type="button"
                        onClick={resetPermissionsToRole}
                        className="text-[10px] text-[#e8de8c] hover:underline"
                      >
                        Сбросить к роли
                      </button>
                    </div>
                    <div className="space-y-1.5 bg-white/[0.02] rounded-xl p-3 border border-white/[0.04]">
                      {SECTIONS.map(s => {
                        const checked = formData.permissions.includes(s.key);
                        return (
                          <label
                            key={s.key}
                            className="flex items-center gap-3 p-2 rounded-lg hover:bg-white/[0.04] cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => togglePermission(s.key)}
                              className="sr-only"
                            />
                            <div className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors ${
                              checked ? 'bg-[#e8de8c] border-[#e8de8c]' : 'bg-white/[0.04] border-white/10'
                            }`}>
                              {checked && (
                                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                                  <path d="M2.5 6L5 8.5L9.5 4" stroke="#111114" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                              )}
                            </div>
                            <span className={`text-sm ${checked ? 'text-white' : 'text-gray-400'}`}>{s.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs text-gray-500 font-medium mb-2 block">Дополнительные права</label>
                    <div className="space-y-1.5 bg-white/[0.02] rounded-xl p-3 border border-white/[0.04]">
                      {FEATURE_FLAGS.map(f => {
                        const checked = formData.permissions.includes(f.key);
                        return (
                          <label
                            key={f.key}
                            className="flex items-start gap-3 p-2 rounded-lg hover:bg-white/[0.04] cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => togglePermission(f.key)}
                              className="sr-only"
                            />
                            <div className={`w-5 h-5 rounded-md border flex items-center justify-center transition-colors shrink-0 mt-0.5 ${
                              checked ? 'bg-[#e8de8c] border-[#e8de8c]' : 'bg-white/[0.04] border-white/10'
                            }`}>
                              {checked && (
                                <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                                  <path d="M2.5 6L5 8.5L9.5 4" stroke="#111114" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                </svg>
                              )}
                            </div>
                            <span className={`text-sm leading-snug ${checked ? 'text-white' : 'text-gray-400'}`}>{f.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <div className="p-5 border-t border-white/[0.06] flex gap-3 shrink-0">
                  <button type="button" onClick={closeModal}
                    className="flex-1 bg-white/[0.04] hover:bg-white/[0.08] text-white font-medium py-3 rounded-xl text-sm">Отмена</button>
                  <button type="submit"
                    className="flex-[2] bg-[#e8de8c] hover:bg-[#d4cb7a] text-black font-semibold py-3 rounded-xl text-sm">
                    {editingUserId ? 'Сохранить' : 'Создать'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default AdminManagement;
