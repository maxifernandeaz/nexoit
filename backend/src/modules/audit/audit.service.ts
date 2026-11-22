import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { AuditLog } from '../../database/entities/audit-log.entity.js';

export type RecordAuditEventInput = {
  action: string;
  entityType: string;
  entityId?: string | null;
  actorUserId?: string | null;
  userId?: string | null;
  organizationId?: string | null;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
};

export const MAX_USER_AGENT_CODE_POINTS = 512;

export function truncateUserAgent(
  userAgent: string | null | undefined,
): string | null {
  if (!userAgent) {
    return null;
  }
  const codePoints = Array.from(userAgent);
  if (codePoints.length <= MAX_USER_AGENT_CODE_POINTS) {
    return userAgent;
  }
  return codePoints.slice(0, MAX_USER_AGENT_CODE_POINTS).join('');
}

const ALLOWED_SAFE_METADATA_KEYS = new Set([
  'emailhash',
  'reason',
  'familyid',
  'platform',
  'fromorganizationid',
  'attemptedorganizationid',
]);

const SENSITIVE_KEY_PATTERNS = [
  'password',
  'passwd',
  'token',
  'secret',
  'cookie',
  'authorization',
  'credential',
  'apikey',
  'bearer',
];

export function isProhibitedMetadataKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[-_]/g, '');
  if (ALLOWED_SAFE_METADATA_KEYS.has(normalized)) {
    return false;
  }
  return SENSITIVE_KEY_PATTERNS.some((pattern) =>
    normalized.includes(pattern),
  );
}

export function validateMetadata(metadata: unknown, path = ''): void {
  if (!metadata || typeof metadata !== 'object') {
    return;
  }

  if (Array.isArray(metadata)) {
    for (let i = 0; i < metadata.length; i++) {
      validateMetadata(metadata[i], `${path}[${i}]`);
    }
    return;
  }

  for (const [key, value] of Object.entries(metadata)) {
    const currentPath = path ? `${path}.${key}` : key;
    if (isProhibitedMetadataKey(key)) {
      throw new Error(
        `Metadata contiene una clave prohibida por seguridad: "${currentPath}"`,
      );
    }
    validateMetadata(value, currentPath);
  }
}

@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditLogRepository: Repository<AuditLog>,
  ) {}

  async record(
    input: RecordAuditEventInput,
    manager?: EntityManager,
  ): Promise<AuditLog> {
    if (input.metadata) {
      validateMetadata(input.metadata);
    }

    const repository = manager
      ? manager.getRepository(AuditLog)
      : this.auditLogRepository;

    const auditLog = repository.create({
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      actorUserId: input.actorUserId ?? input.userId ?? null,
      organizationId: input.organizationId ?? null,
      metadata: input.metadata ?? null,
      ipAddress: input.ipAddress ?? null,
      userAgent: truncateUserAgent(input.userAgent),
    });

    return await repository.save(auditLog);
  }
}
