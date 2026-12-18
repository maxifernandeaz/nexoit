export const AUDIT_ACTION_LABELS = {
  // Autenticación
  'auth.login_succeeded': 'Inicio de sesión exitoso',
  'auth.login_failed': 'Intento de inicio de sesión fallido',
  'auth.organization_selected': 'Selección de organización',
  'auth.refresh_reused': 'Reutilización de token de refresco',
  'auth.cross_tenant_denied': 'Acceso entre organizaciones denegado',
  'auth.logout': 'Cierre de sesión',
  // Organizaciones
  'organization.created': 'Organización creada',
  'organization.updated': 'Organización actualizada',
  'organization.suspended': 'Organización suspendida',
  'organization.reactivated': 'Organización reactivada',
  'organization.deleted': 'Organización eliminada',
  // Invitaciones
  'invitation.created': 'Invitación creada',
  'invitation.revoked': 'Invitación revocada',
  'invitation.accepted': 'Invitación aceptada',
  // Membresías
  'membership.created': 'Membresía creada',
  'membership.role_changed': 'Rol de membresía modificado',
  'membership.deactivated': 'Membresía desactivada',
  'membership.reactivated': 'Membresía reactivada',
  // Usuarios
  'user.profile_updated': 'Perfil de usuario actualizado',
  'user.password_change_failed': 'Cambio de contraseña fallido',
  'user.password_changed': 'Contraseña actualizada',
  'user.deleted': 'Usuario eliminado',
  // Inventario
  'asset.created': 'Activo creado',
  'asset.updated': 'Activo actualizado',
  'asset.status_changed': 'Estado de activo modificado',
  'asset.assigned': 'Activo asignado',
  'asset.unassigned': 'Activo desasignado',
  'asset.deleted': 'Activo eliminado',
  // Tickets
  'ticket.created': 'Ticket creado',
  'ticket.updated': 'Ticket actualizado',
  'ticket.status_changed': 'Estado de ticket modificado',
  'ticket.assigned': 'Ticket asignado',
  'ticket.unassigned': 'Ticket desasignado',
  'ticket.comment_added': 'Comentario agregado en ticket',
  'ticket.deleted': 'Ticket eliminado',
  // Mantenimiento
  'maintenance.created': 'Tarea de mantenimiento creada',
  'maintenance.updated': 'Tarea de mantenimiento actualizada',
  'maintenance.status_changed': 'Estado de mantenimiento modificado',
  'maintenance.assigned': 'Tarea de mantenimiento asignada',
  'maintenance.unassigned': 'Tarea de mantenimiento desasignada',
  'maintenance.completed': 'Tarea de mantenimiento completada',
  'maintenance.recurred': 'Recurrencia de mantenimiento generada',
  'maintenance.deleted': 'Tarea de mantenimiento eliminada',
} as const;

export type KnownAuditAction = keyof typeof AUDIT_ACTION_LABELS;

export interface AuditActionGroup {
  label: string;
  actions: readonly KnownAuditAction[];
}

export const AUDIT_ACTION_GROUPS: readonly AuditActionGroup[] = [
  {
    label: 'Autenticación',
    actions: [
      'auth.login_succeeded',
      'auth.login_failed',
      'auth.organization_selected',
      'auth.refresh_reused',
      'auth.cross_tenant_denied',
      'auth.logout',
    ],
  },
  {
    label: 'Organizaciones',
    actions: [
      'organization.created',
      'organization.updated',
      'organization.suspended',
      'organization.reactivated',
      'organization.deleted',
    ],
  },
  {
    label: 'Invitaciones',
    actions: [
      'invitation.created',
      'invitation.revoked',
      'invitation.accepted',
    ],
  },
  {
    label: 'Membresías',
    actions: [
      'membership.created',
      'membership.role_changed',
      'membership.deactivated',
      'membership.reactivated',
    ],
  },
  {
    label: 'Usuarios',
    actions: [
      'user.profile_updated',
      'user.password_change_failed',
      'user.password_changed',
      'user.deleted',
    ],
  },
  {
    label: 'Inventario',
    actions: [
      'asset.created',
      'asset.updated',
      'asset.status_changed',
      'asset.assigned',
      'asset.unassigned',
      'asset.deleted',
    ],
  },
  {
    label: 'Tickets',
    actions: [
      'ticket.created',
      'ticket.updated',
      'ticket.status_changed',
      'ticket.assigned',
      'ticket.unassigned',
      'ticket.comment_added',
      'ticket.deleted',
    ],
  },
  {
    label: 'Mantenimiento',
    actions: [
      'maintenance.created',
      'maintenance.updated',
      'maintenance.status_changed',
      'maintenance.assigned',
      'maintenance.unassigned',
      'maintenance.completed',
      'maintenance.recurred',
      'maintenance.deleted',
    ],
  },
];

export const AUDIT_ENTITY_TYPE_LABELS = {
  Organization: 'Organización',
  User: 'Usuario',
  RefreshToken: 'Token de refresco',
  Invitation: 'Invitación',
  Membership: 'Membresía',
  Asset: 'Activo',
  Ticket: 'Ticket',
  MaintenanceTask: 'Tarea de mantenimiento',
  AuditLog: 'Registro de auditoría',
} as const;

export type KnownAuditEntityType = keyof typeof AUDIT_ENTITY_TYPE_LABELS;

export const AUDIT_ENTITY_TYPES: readonly KnownAuditEntityType[] = [
  'Organization',
  'User',
  'RefreshToken',
  'Invitation',
  'Membership',
  'Asset',
  'Ticket',
  'MaintenanceTask',
  'AuditLog',
];

export function getAuditActionLabel(action: string): string {
  if (action in AUDIT_ACTION_LABELS) {
    return AUDIT_ACTION_LABELS[action as KnownAuditAction];
  }
  return action;
}

export function getAuditEntityTypeLabel(entityType: string): string {
  if (entityType in AUDIT_ENTITY_TYPE_LABELS) {
    return AUDIT_ENTITY_TYPE_LABELS[entityType as KnownAuditEntityType];
  }
  return entityType;
}
