import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Columns3,
  MessageSquare,
  MoreVertical,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import { formatARS, getInitials } from '../lib/analytics';
import type { CurrencyCode, SaleItem, TenantProfile, UserRole } from '../types';
import { Button } from './ui/Button';
import { Modal } from './ui/Modal';
import { AlertBanner, Badge, Card, FieldLabel, Input, Select } from './ui/Surface';

interface UsersPanelProps {
  profiles: TenantProfile[];
  currentProfileId: string;
  token: string;
  tenantName: string;
  tenantWhatsappPhone?: string;
  whatsappSales?: SaleItem[];
  currency?: CurrencyCode;
  onProfilesChange: (next: TenantProfile[]) => void;
}

export function UsersPanel({
  profiles,
  currentProfileId,
  token,
  tenantName,
  tenantWhatsappPhone,
  whatsappSales = [],
  currency = 'ARS',
  onProfilesChange,
}: UsersPanelProps) {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [showColsMenu, setShowColsMenu] = useState(false);
  const [visibleCols, setVisibleCols] = useState({
    whatsapp: true,
    shift: true,
    role: true,
    status: true,
  });

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const colsMenuRef = useRef<HTMLDivElement>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (!showColsMenu && !openMenuId) return;
    function onPointerDown(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      if (showColsMenu && colsMenuRef.current && target && !colsMenuRef.current.contains(target)) {
        setShowColsMenu(false);
      }
      if (openMenuId && target && !target.closest('[data-user-row-menu]')) {
        setOpenMenuId(null);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setShowColsMenu(false);
        setOpenMenuId(null);
      }
    }
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showColsMenu, openMenuId]);

  // Add User Modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [addName, setAddName] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [addPassword, setAddPassword] = useState('');
  const [addRole, setAddRole] = useState<UserRole>('operador');
  const [addWhatsapp, setAddWhatsapp] = useState('');
  const [addShiftStart, setAddShiftStart] = useState('13:00');
  const [addShiftEnd, setAddShiftEnd] = useState('20:00');
  const [addLoading, setAddLoading] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Edit User Modal state
  const [editingUser, setEditingUser] = useState<TenantProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('operador');
  const [editWhatsapp, setEditWhatsapp] = useState('');
  const [editShiftStart, setEditShiftStart] = useState('');
  const [editShiftEnd, setEditShiftEnd] = useState('');
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const filteredProfiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return profiles.filter((p) => {
      if (roleFilter !== 'ALL' && p.role !== roleFilter) return false;
      if (statusFilter === 'ACTIVE' && !p.active) return false;
      if (statusFilter === 'INACTIVE' && p.active) return false;
      if (q) {
        const hay = `${p.fullName} ${p.email} ${p.whatsappPhone || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [profiles, search, roleFilter, statusFilter]);

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setAddError(null);
    setAddLoading(true);
    try {
      const res = await fetch('/api/tenants/profiles', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fullName: addName,
          email: addEmail,
          password: addPassword,
          role: addRole,
          whatsappPhone: addWhatsapp,
          shiftStart: addShiftStart,
          shiftEnd: addShiftEnd,
        }),
      });
      const data = (await res.json()) as {
        profile: TenantProfile;
        error?: string;
      };
      if (!res.ok) {
        setAddError(data.error || 'No se pudo crear el usuario.');
        return;
      }
      onProfilesChange([...profiles, data.profile]);
      setShowAddModal(false);
      setAddName('');
      setAddEmail('');
      setAddPassword('');
      setAddWhatsapp('');
      setFeedback({
        type: 'success',
        text: `Usuario ${data.profile.fullName} creado correctamente.`,
      });
    } finally {
      setAddLoading(false);
    }
  }

  function openEditModal(user: TenantProfile) {
    setEditingUser(user);
    setEditName(user.fullName);
    setEditRole(user.role);
    setEditWhatsapp(user.whatsappPhone || '');
    setEditShiftStart(user.shiftStart || '');
    setEditShiftEnd(user.shiftEnd || '');
    setEditError(null);
    setOpenMenuId(null);
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setEditError(null);
    setEditLoading(true);
    try {
      const res = await fetch(`/api/tenants/profiles/${editingUser.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fullName: editName,
          role: editRole,
          whatsappPhone: editWhatsapp,
          shiftStart: editShiftStart,
          shiftEnd: editShiftEnd,
        }),
      });
      const data = (await res.json()) as {
        profile: TenantProfile;
        error?: string;
      };
      if (!res.ok) {
        setEditError(data.error || 'No se pudo actualizar el usuario.');
        return;
      }
      onProfilesChange(
        profiles.map((p) => (p.id === editingUser.id ? data.profile : p))
      );
      setEditingUser(null);
      setFeedback({
        type: 'success',
        text: `Se actualizaron los datos de ${data.profile.fullName}.`,
      });
    } finally {
      setEditLoading(false);
    }
  }

  async function handleToggleActive(user: TenantProfile) {
    setOpenMenuId(null);
    setFeedback(null);
    const res = await fetch(`/api/tenants/profiles/${user.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ active: !user.active }),
    });
    const data = (await res.json()) as {
      profile: TenantProfile;
      error?: string;
    };
    if (!res.ok) {
      setFeedback({
        type: 'error',
        text: data.error || 'No se pudo cambiar el estado.',
      });
      return;
    }
    onProfilesChange(profiles.map((p) => (p.id === user.id ? data.profile : p)));
    setFeedback({
      type: 'success',
      text: data.profile.active
        ? `${data.profile.fullName} volvió a quedar activo.`
        : `${data.profile.fullName} quedó desactivado y no puede ingresar.`,
    });
  }

  async function handleDeleteUser(user: TenantProfile) {
    setOpenMenuId(null);
    setFeedback(null);
    const res = await fetch(`/api/tenants/profiles/${user.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setFeedback({
        type: 'error',
        text: data.error || 'No se pudo eliminar el usuario.',
      });
      return;
    }
    onProfilesChange(profiles.filter((p) => p.id !== user.id));
    setFeedback({
      type: 'success',
      text: `Se eliminó el usuario ${user.fullName}.`,
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold text-foreground sm:text-lg">
              Usuarios y permisos
            </h2>
            <Badge variant="outline" className="gap-1">
              <ShieldCheck className="h-3 w-3 text-primary" />
              <span>Solo dueño</span>
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Administrá las cuentas, roles, turnos y estados de acceso en <strong>{tenantName}</strong>.
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          onClick={() => {
            setAddError(null);
            setShowAddModal(true);
          }}
        >
          <Plus className="h-4 w-4" />
          <span>Agregar usuario</span>
        </Button>
      </div>

      {feedback && <AlertBanner tone={feedback.type}>{feedback.text}</AlertBanner>}

      {/* WhatsApp del equipo integrado en Usuarios */}
      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <MessageSquare className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground sm:text-base">
                  WhatsApp autorizado por usuario
                </h3>
                <Badge variant="outline" className="font-mono-num">
                  {profiles.filter((p) => p.active && p.whatsappPhone).length} activos con WhatsApp
                </Badge>
              </div>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
                Cada integrante que tenga su celular cargado acá envía audios o mensajes a la línea
                oficial de TuKiosco y cada venta queda acreditada a su nombre y turno sin mezclar
                la caja.
              </p>
            </div>
          </div>

          {tenantWhatsappPhone && (
            <div className="rounded-lg border border-border bg-muted/40 px-3.5 py-2">
              <p className="text-[0.6875rem] text-muted-foreground">Línea receptora del kiosco</p>
              <p className="font-mono-num text-sm font-semibold text-primary">
                {tenantWhatsappPhone}
              </p>
            </div>
          )}
        </div>

        {whatsappSales.length > 0 && (
          <div className="mt-4 border-t border-border pt-3.5">
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              Últimos ingresos recibidos por WhatsApp ({whatsappSales.length})
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {whatsappSales.slice(0, 3).map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-border bg-muted/20 p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-foreground">
                      {item.quantity}x {item.productName}
                    </span>
                    <span className="font-mono-num font-semibold text-primary">
                      {formatARS(item.totalPrice, currency)}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[0.6875rem] text-muted-foreground">
                    {item.createdByName}
                    {item.rawTranscript ? ` · “${item.rawTranscript}”` : ''}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card className="overflow-visible p-4 sm:p-5">
        {/* Toolbar matching Kiranism users-table */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative min-w-[210px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-muted-foreground" />
              <Input
                type="search"
                aria-label="Buscar usuarios"
                placeholder="Buscar usuario o email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9"
              />
            </div>

            <div className="w-36">
              <Select
                aria-label="Filtrar por rol"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'ALL' | UserRole)}
              >
                <option value="ALL">Rol: Todos</option>
                <option value="owner">Dueño</option>
                <option value="operador">Cajero</option>
              </Select>
            </div>

            <div className="w-40">
              <Select
                aria-label="Filtrar por estado"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE')
                }
              >
                <option value="ALL">Estado: Todos</option>
                <option value="ACTIVE">Activos</option>
                <option value="INACTIVE">Inactivos</option>
              </Select>
            </div>
          </div>

          <div ref={colsMenuRef} className="relative">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowColsMenu((s) => !s)}
            >
              <Columns3 className="h-3.5 w-3.5" />
              <span>Columnas</span>
            </Button>

            {showColsMenu && (
              <div className="absolute right-0 z-30 mt-1.5 w-44 rounded-lg border border-border bg-popover p-2 text-xs text-popover-foreground shadow-lg">
                {(
                  [
                    { key: 'whatsapp', label: 'WhatsApp' },
                    { key: 'shift', label: 'Turno' },
                    { key: 'role', label: 'Rol' },
                    { key: 'status', label: 'Estado' },
                  ] as const
                ).map((col) => (
                  <label
                    key={col.key}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent"
                  >
                    <input
                      type="checkbox"
                      checked={visibleCols[col.key]}
                      onChange={() =>
                        setVisibleCols((prev) => ({ ...prev, [col.key]: !prev[col.key] }))
                      }
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    <span>{col.label}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Mobile Cards (< md) */}
        <div className="space-y-3 md:hidden">
          {filteredProfiles.map((u) => (
            <div
              key={u.id}
              className="rounded-lg border border-border bg-background/60 p-3.5 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 font-mono-num text-xs font-semibold text-primary">
                    {getInitials(u.fullName, 'US')}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-foreground">{u.fullName}</p>
                    <p className="truncate text-muted-foreground">{u.email}</p>
                  </div>
                </div>
                <Badge variant={u.active ? 'success' : 'secondary'}>
                  {u.active ? 'Activo' : 'Inactivo'}
                </Badge>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">
                    {u.role === 'owner' ? 'Dueño' : 'Cajero'}
                  </Badge>
                  {u.shiftStart && (
                    <span className="font-mono-num text-muted-foreground">
                      {u.shiftStart}–{u.shiftEnd || ''}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <Button variant="secondary" size="sm" onClick={() => openEditModal(u)}>
                    Editar
                  </Button>
                  {u.id !== currentProfileId && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleToggleActive(u)}
                    >
                      {u.active ? 'Desactivar' : 'Activar'}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop DataTable (>= md) */}
        <div className="hidden overflow-x-auto rounded-lg border border-border md:block">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/50 text-xs font-medium text-muted-foreground">
                <th className="px-4 py-3">Nombre</th>
                {visibleCols.whatsapp && <th className="px-4 py-3">WhatsApp</th>}
                {visibleCols.shift && <th className="px-4 py-3">Turno</th>}
                {visibleCols.role && <th className="px-4 py-3">Rol</th>}
                {visibleCols.status && <th className="px-4 py-3">Estado</th>}
                <th className="px-4 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredProfiles.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-10 text-center text-xs text-muted-foreground"
                  >
                    No hay usuarios que coincidan con los filtros.
                  </td>
                </tr>
              ) : (
                filteredProfiles.map((u) => {
                  const isSelf = u.id === currentProfileId;
                  return (
                    <tr key={u.id} className="transition-colors hover:bg-muted/30">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 font-mono-num text-xs font-semibold text-primary">
                            {getInitials(u.fullName, 'US')}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">
                              {u.fullName}{' '}
                              {isSelf && (
                                <span className="text-[0.6875rem] font-normal text-muted-foreground">
                                  (vos)
                                </span>
                              )}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {u.email}
                            </p>
                          </div>
                        </div>
                      </td>

                      {visibleCols.whatsapp && (
                        <td className="px-4 py-3 font-mono-num text-xs text-muted-foreground">
                          {u.whatsappPhone || 'Sin asignar'}
                        </td>
                      )}

                      {visibleCols.shift && (
                        <td className="px-4 py-3 font-mono-num text-xs text-foreground">
                          {u.shiftStart
                            ? `${u.shiftStart} a ${u.shiftEnd || '--:--'}`
                            : 'Libre'}
                        </td>
                      )}

                      {visibleCols.role && (
                        <td className="px-4 py-3">
                          <Badge variant="outline">
                            {u.role === 'owner' ? 'Dueño' : 'Cajero'}
                          </Badge>
                        </td>
                      )}

                      {visibleCols.status && (
                        <td className="px-4 py-3">
                          <Badge variant={u.active ? 'success' : 'secondary'}>
                            {u.active ? 'Activo' : 'Inactivo'}
                          </Badge>
                        </td>
                      )}

                      <td data-user-row-menu className="relative px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenMenuId((cur) => (cur === u.id ? null : u.id))
                          }
                          aria-label={`Acciones para ${u.fullName}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>

                        {openMenuId === u.id && (
                          <div className="absolute right-4 z-30 mt-1 w-44 rounded-lg border border-border bg-popover p-1 text-left text-xs text-popover-foreground shadow-lg">
                            <button
                              type="button"
                              onClick={() => openEditModal(u)}
                              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 hover:bg-accent"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>Editar usuario</span>
                            </button>

                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() => handleToggleActive(u)}
                              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              {u.active ? (
                                <>
                                  <UserX className="h-3.5 w-3.5 text-amber-500" />
                                  <span>Desactivar</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck className="h-3.5 w-3.5 text-primary" />
                                  <span>Activar</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() => handleDeleteUser(u)}
                              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-destructive hover:bg-destructive/10 disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Eliminar</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Modal: Agregar Usuario */}
      <Modal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Agregar usuario al kiosco"
        subtitle="Definí rol, turno y WhatsApp habilitado para dictar ventas."
        titleId="add-user-modal-title"
        closeLabel="Cerrar"
        size="sm"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setShowAddModal(false)}>
              Cancelar
            </Button>
            <Button type="submit" form="usr-add-form" variant="primary" size="sm" disabled={addLoading}>
              <CheckCircle2 className="h-4 w-4" />
              <span>{addLoading ? 'Guardando...' : 'Crear usuario'}</span>
            </Button>
          </>
        }
      >
        <form id="usr-add-form" onSubmit={handleCreateUser} className="space-y-3.5">
          {addError && <AlertBanner tone="error">{addError}</AlertBanner>}

          <div>
            <FieldLabel htmlFor="usr-add-name">Nombre y apellido</FieldLabel>
            <Input
              id="usr-add-name"
              type="text"
              required
              placeholder="Ej: María Turno Mañana"
              value={addName}
              onChange={(e) => setAddName(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="usr-add-email">Email o usuario</FieldLabel>
              <Input
                id="usr-add-email"
                type="text"
                required
                placeholder="maria@kiosco.com"
                value={addEmail}
                onChange={(e) => setAddEmail(e.target.value)}
              />
            </div>
            <div>
              <FieldLabel htmlFor="usr-add-role">Rol</FieldLabel>
              <Select
                id="usr-add-role"
                value={addRole}
                onChange={(e) => setAddRole(e.target.value as UserRole)}
              >
                <option value="operador">Cajero (1h)</option>
                <option value="owner">Dueño (Total)</option>
              </Select>
            </div>
          </div>

          <div>
            <FieldLabel htmlFor="usr-add-wa">WhatsApp autorizado para dictar (opcional)</FieldLabel>
            <Input
              id="usr-add-wa"
              type="tel"
              placeholder="+54 9 11 5555-0000"
              value={addWhatsapp}
              onChange={(e) => setAddWhatsapp(e.target.value)}
              className="font-mono-num"
            />
            <p className="mt-1 text-[0.6875rem] text-muted-foreground">
              Con este número cargado, el integrante puede enviar audios y mensajes por WhatsApp al kiosco.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="usr-add-start">Entrada turno</FieldLabel>
              <Input
                id="usr-add-start"
                type="time"
                value={addShiftStart}
                onChange={(e) => setAddShiftStart(e.target.value)}
                className="font-mono-num"
              />
            </div>
            <div>
              <FieldLabel htmlFor="usr-add-end">Salida turno</FieldLabel>
              <Input
                id="usr-add-end"
                type="time"
                value={addShiftEnd}
                onChange={(e) => setAddShiftEnd(e.target.value)}
                className="font-mono-num"
              />
            </div>
          </div>

          <div>
            <FieldLabel htmlFor="usr-add-pass">Contraseña inicial</FieldLabel>
            <Input
              id="usr-add-pass"
              type="password"
              required
              minLength={6}
              maxLength={128}
              placeholder="Mínimo 6 caracteres"
              value={addPassword}
              onChange={(e) => setAddPassword(e.target.value)}
            />
          </div>
        </form>
      </Modal>

      {/* Modal: Editar Usuario */}
      <Modal
        open={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title="Editar usuario"
        subtitle={editingUser ? editingUser.email : undefined}
        titleId="edit-user-modal-title"
        closeLabel="Cerrar"
        size="sm"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setEditingUser(null)}>
              Cancelar
            </Button>
            <Button type="submit" form="usr-edit-form" variant="primary" size="sm" disabled={editLoading}>
              <span>{editLoading ? 'Guardando...' : 'Guardar cambios'}</span>
            </Button>
          </>
        }
      >
        {editingUser && (
          <form id="usr-edit-form" onSubmit={handleSaveEdit} className="space-y-3.5">
            {editError && <AlertBanner tone="error">{editError}</AlertBanner>}

            <div>
              <FieldLabel htmlFor="usr-edit-name">Nombre</FieldLabel>
              <Input
                id="usr-edit-name"
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
            </div>

            <div>
              <FieldLabel htmlFor="usr-edit-role">Rol</FieldLabel>
              <Select
                id="usr-edit-role"
                value={editRole}
                disabled={editingUser.id === currentProfileId}
                onChange={(e) => setEditRole(e.target.value as UserRole)}
              >
                <option value="operador">Cajero (Edita máx. 1 hora)</option>
                <option value="owner">Dueño (Control total)</option>
              </Select>
            </div>

            <div>
              <FieldLabel htmlFor="usr-edit-wa">WhatsApp autorizado para dictar</FieldLabel>
              <Input
                id="usr-edit-wa"
                type="tel"
                placeholder="+54 9 11 ..."
                value={editWhatsapp}
                onChange={(e) => setEditWhatsapp(e.target.value)}
                className="font-mono-num"
              />
              <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                Si dejás el campo vacío, este usuario solo cargará ventas desde el navegador.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <FieldLabel htmlFor="usr-edit-start">Entrada turno</FieldLabel>
                <Input
                  id="usr-edit-start"
                  type="time"
                  value={editShiftStart}
                  onChange={(e) => setEditShiftStart(e.target.value)}
                  className="font-mono-num"
                />
              </div>
              <div>
                <FieldLabel htmlFor="usr-edit-end">Salida turno</FieldLabel>
                <Input
                  id="usr-edit-end"
                  type="time"
                  value={editShiftEnd}
                  onChange={(e) => setEditShiftEnd(e.target.value)}
                  className="font-mono-num"
                />
              </div>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
