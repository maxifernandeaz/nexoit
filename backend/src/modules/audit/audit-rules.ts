import { InternalServerErrorException } from '@nestjs/common';
import { AuditLog } from '../../database/entities/audit-log.entity.js';
import {
  OrganizationStatus,
  OrganizationType,
  Role,
} from '../../database/entities/enums.js';
import {
  AUDIT_QUERY_ERROR_MESSAGE,
  NON_NEGATIVE_INTEGER_STRING_REGEX,
  REDACTED_VALUE,
  TICKET_COMMENT_ADDED_ACTION,
} from './audit.constants.js';
import { isProhibitedMetadataKey } from './audit.service.js';

export interface AuditLogActorSummary {
  id: string;
  fullName: string;
  isDeleted: boolean;
}

export interface AuditLogOrganizationSummary {
  id: string;
  name: string;
  slug: string;
  type: OrganizationType;
  status: OrganizationStatus;
  isDeleted: boolean;
}

export interface AuditLogResponse {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorUserId: string | null;
  actor: AuditLogActorSummary | null;
  organizationId: string;
  organization: AuditLogOrganizationSummary | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Enmascara una dirección de correo electrónico conservando el primer carácter
 * del local-part seguido de `***@` y el dominio. Ante valores no string, vacíos,
 * espacios, múltiples `@`, ausencia de local-part o dominios malformados devuelve
 * `'[REDACTED]'`.
 */
export function maskEmail(email: unknown): string {
  if (typeof email !== 'string') {
    return REDACTED_VALUE;
  }
  if (email.length === 0 || /\s/.test(email)) {
    return REDACTED_VALUE;
  }

  const parts = email.split('@');
  if (parts.length !== 2) {
    return REDACTED_VALUE;
  }

  const [localPart, domain] = parts;
  if (!localPart || !domain) {
    return REDACTED_VALUE;
  }

  const domainLabels = domain.split('.');
  if (
    domainLabels.length < 2 ||
    domainLabels.some((label) => label.length === 0)
  ) {
    return REDACTED_VALUE;
  }

  const firstChar = Array.from(localPart)[0];
  if (!firstChar) {
    return REDACTED_VALUE;
  }

  return `${firstChar}***@${domain}`;
}

function sanitizeNestedValue(value: unknown, actorRole: Role): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeNestedValue(item, actorRole));
  }
  if (isPlainObject(value)) {
    return sanitizePlainObject(value, actorRole);
  }
  return value;
}

function sanitizePlainObject(
  obj: Record<string, unknown>,
  actorRole: Role,
): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(obj)) {
    if (isProhibitedMetadataKey(key)) {
      continue;
    }

    if (key.toLowerCase() === 'email') {
      if (actorRole === Role.MSP_ADMIN) {
        sanitized[key] = maskEmail(value);
      }
      continue;
    }

    sanitized[key] = sanitizeNestedValue(value, actorRole);
  }

  return sanitized;
}

/**
 * Sanitiza recursivamente `metadata` en lectura sin mutar nunca el objeto
 * original recibido de TypeORM:
 * - Elimina claves prohibidas por `isProhibitedMetadataKey`.
 * - Detecta `email` de forma case-insensitive en cualquier nivel de anidación:
 *   lo omite para `CLIENT_ADMIN` y lo enmascara para `MSP_ADMIN`, preservando `emailHash`.
 */
export function sanitizeAuditMetadata(
  metadata: Record<string, unknown> | null,
  actorRole: Role,
): Record<string, unknown> | null {
  if (!isPlainObject(metadata)) {
    return null;
  }
  return sanitizePlainObject(metadata, actorRole);
}

/**
 * Convierte de forma estricta un resultado crudo de `COUNT(*)` (sin cast `::int`
 * en SQL) a un entero seguro no negativo validando `Number.isSafeInteger()`.
 */
export function toSafeTotalInt(rawCount: unknown): number {
  if (typeof rawCount === 'number') {
    if (!Number.isSafeInteger(rawCount) || rawCount < 0) {
      throw new InternalServerErrorException(AUDIT_QUERY_ERROR_MESSAGE);
    }
    return rawCount === 0 ? 0 : rawCount;
  }

  if (typeof rawCount === 'string') {
    if (!NON_NEGATIVE_INTEGER_STRING_REGEX.test(rawCount)) {
      throw new InternalServerErrorException(AUDIT_QUERY_ERROR_MESSAGE);
    }

    const parsed = Number(rawCount);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      throw new InternalServerErrorException(AUDIT_QUERY_ERROR_MESSAGE);
    }
    return parsed;
  }

  throw new InternalServerErrorException(AUDIT_QUERY_ERROR_MESSAGE);
}

/**
 * Determina si un registro corresponde a un comentario interno de ticket
 * (`ticket.comment_added` con `metadata.isInternal === true`).
 */
export function isInternalTicketCommentAuditLog(
  row: Pick<AuditLog, 'action' | 'metadata'>,
): boolean {
  return (
    row.action === TICKET_COMMENT_ADDED_ACTION &&
    isPlainObject(row.metadata) &&
    row.metadata['isInternal'] === true
  );
}

/**
 * Proyecta un registro `AuditLog` en su respuesta HTTP aplicando control de
 * visibilidad por rol para `ipAddress`, `userAgent` y `metadata`, además de
 * preservar actores y organizaciones con baja lógica (`isDeleted`).
 */
export function toAuditLogResponseDto(
  row: AuditLog,
  actorRole: Role,
): AuditLogResponse {
  if (!row.organizationId) {
    throw new InternalServerErrorException(AUDIT_QUERY_ERROR_MESSAGE);
  }

  const canSeeNetworkMetadata = actorRole === Role.MSP_ADMIN;

  return {
    id: row.id,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId ?? null,
    actorUserId: row.actorUserId ?? null,
    actor: row.actor
      ? {
          id: row.actor.id,
          fullName: row.actor.fullName,
          isDeleted: row.actor.deletedAt !== null,
        }
      : null,
    organizationId: row.organizationId,
    organization: row.organization
      ? {
          id: row.organization.id,
          name: row.organization.name,
          slug: row.organization.slug,
          type: row.organization.type,
          status: row.organization.status,
          isDeleted: row.organization.deletedAt !== null,
        }
      : null,
    metadata: sanitizeAuditMetadata(row.metadata, actorRole),
    ipAddress: canSeeNetworkMetadata ? (row.ipAddress ?? null) : null,
    userAgent: canSeeNetworkMetadata ? (row.userAgent ?? null) : null,
    createdAt: row.createdAt.toISOString(),
  };
}
