import { BadRequestException, ConflictException } from '@nestjs/common';
import type {
  AssetSpecifications,
  AssetSpecificationValue,
} from '../../database/entities/asset.entity.js';
import { AssetCategory, AssetStatus } from '../../database/entities/enums.js';
import {
  FORBIDDEN_SPECIFICATION_KEYS,
  INACTIVE_STATUS_CANNOT_HAVE_ASSIGNED_USER_MESSAGE,
  MAX_SPECIFICATIONS_BYTES,
  MAX_SPECIFICATIONS_KEYS,
  MAX_SPECIFICATION_KEY_LENGTH,
  MAX_SPECIFICATION_STRING_VALUE_LENGTH,
  MIN_SPECIFICATION_KEY_LENGTH,
  NO_CONTROL_CHARACTERS_REGEX,
  RETIRED_ASSET_CANNOT_REACTIVATE_MESSAGE,
} from './inventory.constants.js';

export type AssetUnassignReason = 'manual_unassign' | 'status_transition';

export type AssetGeneralDataSnapshot = {
  name: string;
  assetTag: string | null;
  category: AssetCategory;
  brand: string | null;
  model: string | null;
  serialNumber: string | null;
  location: string | null;
  notes: string | null;
  specifications: AssetSpecifications | null;
};

export type AssetUpdateSnapshot = AssetGeneralDataSnapshot & {
  status: AssetStatus;
  assignedUserId: string | null;
};

export type AssetUpdateDiff = {
  isNoOp: boolean;
  changedFields: (keyof AssetGeneralDataSnapshot)[];
  statusChanged: boolean;
  assigned: boolean;
  unassigned: boolean;
  unassignReason: AssetUnassignReason | null;
};

const CONTROL_CHARS_ANYWHERE_REGEX = /\p{Cc}/u;

export function normalizeRequiredText(value: string): string {
  return value.trim();
}

export function normalizeOptionalText(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

export function normalizeAssetTag(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  const trimmed = value.trim().toUpperCase();
  return trimmed.length === 0 ? null : trimmed;
}

export function normalizeSearchTerm(
  value: string | undefined,
): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

export function validateAndNormalizeSpecifications(
  input: unknown,
): AssetSpecifications | null | undefined {
  if (input === undefined) {
    return undefined;
  }
  if (input === null) {
    return null;
  }

  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new BadRequestException(
      'specifications debe ser un objeto plano o null',
    );
  }

  const proto = Object.getPrototypeOf(input) as unknown;
  if (proto !== Object.prototype && proto !== null) {
    throw new BadRequestException(
      'specifications debe ser un objeto plano sin prototipo personalizado',
    );
  }

  const keys = Object.getOwnPropertyNames(input);
  if (keys.length > MAX_SPECIFICATIONS_KEYS) {
    throw new BadRequestException(
      `specifications no puede superar las ${MAX_SPECIFICATIONS_KEYS} claves`,
    );
  }

  const record = input as Record<string, unknown>;
  const normalized: AssetSpecifications = {};

  for (const rawKey of keys) {
    if (FORBIDDEN_SPECIFICATION_KEYS.has(rawKey)) {
      throw new BadRequestException(
        `specifications contiene una clave prohibida: ${rawKey}`,
      );
    }

    const trimmedKey = rawKey.trim();
    if (
      trimmedKey.length < MIN_SPECIFICATION_KEY_LENGTH ||
      trimmedKey.length > MAX_SPECIFICATION_KEY_LENGTH
    ) {
      throw new BadRequestException(
        `Cada clave de specifications debe tener entre ${MIN_SPECIFICATION_KEY_LENGTH} y ${MAX_SPECIFICATION_KEY_LENGTH} caracteres`,
      );
    }

    if (FORBIDDEN_SPECIFICATION_KEYS.has(trimmedKey)) {
      throw new BadRequestException(
        `specifications contiene una clave prohibida: ${trimmedKey}`,
      );
    }

    if (!NO_CONTROL_CHARACTERS_REGEX.test(trimmedKey)) {
      throw new BadRequestException(
        'Las claves de specifications no pueden contener caracteres de control',
      );
    }

    if (Object.prototype.hasOwnProperty.call(normalized, trimmedKey)) {
      throw new BadRequestException(
        `specifications contiene claves duplicadas tras normalizar espacios: ${trimmedKey}`,
      );
    }

    const rawValue = record[rawKey];
    normalized[trimmedKey] = validateSpecificationValue(trimmedKey, rawValue);
  }

  const serializedBytes = Buffer.byteLength(
    JSON.stringify(normalized),
    'utf8',
  );
  if (serializedBytes > MAX_SPECIFICATIONS_BYTES) {
    throw new BadRequestException(
      `specifications excede el tamaño máximo permitido de ${MAX_SPECIFICATIONS_BYTES} bytes`,
    );
  }

  return normalized;
}

function validateSpecificationValue(
  key: string,
  value: unknown,
): AssetSpecificationValue {
  if (value === null || typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new BadRequestException(
        `El valor de specifications["${key}"] debe ser un número finito`,
      );
    }
    return value;
  }

  if (typeof value === 'string') {
    if (value.length > MAX_SPECIFICATION_STRING_VALUE_LENGTH) {
      throw new BadRequestException(
        `El valor de specifications["${key}"] no puede superar ${MAX_SPECIFICATION_STRING_VALUE_LENGTH} caracteres`,
      );
    }
    if (CONTROL_CHARS_ANYWHERE_REGEX.test(value)) {
      throw new BadRequestException(
        `El valor de specifications["${key}"] no puede contener caracteres de control`,
      );
    }
    return value;
  }

  throw new BadRequestException(
    `El valor de specifications["${key}"] debe ser string, number, boolean o null`,
  );
}

export function assertValidStatusTransition(
  currentStatus: AssetStatus,
  nextStatus: AssetStatus | undefined,
): void {
  if (nextStatus === undefined || nextStatus === currentStatus) {
    return;
  }

  if (currentStatus === AssetStatus.RETIRED) {
    throw new ConflictException(RETIRED_ASSET_CANNOT_REACTIVATE_MESSAGE);
  }
}

export function resolveCreateStatusAndAssignment(
  statusInput: AssetStatus | undefined,
  assignedUserIdInput: string | null | undefined,
): { status: AssetStatus; assignedUserId: string | null } {
  const status = statusInput ?? AssetStatus.ACTIVE;
  const assignedUserId = assignedUserIdInput ?? null;

  if (
    (status === AssetStatus.IN_STOCK || status === AssetStatus.RETIRED) &&
    assignedUserId !== null
  ) {
    throw new BadRequestException(
      INACTIVE_STATUS_CANNOT_HAVE_ASSIGNED_USER_MESSAGE,
    );
  }

  return { status, assignedUserId };
}

export function resolveUpdateStatusAndAssignment(
  currentStatus: AssetStatus,
  currentAssignedUserId: string | null,
  nextStatusInput: AssetStatus | undefined,
  nextAssignedUserIdInput: string | null | undefined,
): { status: AssetStatus; assignedUserId: string | null } {
  assertValidStatusTransition(currentStatus, nextStatusInput);

  const resultingStatus = nextStatusInput ?? currentStatus;

  if (
    resultingStatus === AssetStatus.IN_STOCK ||
    resultingStatus === AssetStatus.RETIRED
  ) {
    if (
      nextAssignedUserIdInput !== undefined &&
      nextAssignedUserIdInput !== null
    ) {
      throw new BadRequestException(
        INACTIVE_STATUS_CANNOT_HAVE_ASSIGNED_USER_MESSAGE,
      );
    }
    return {
      status: resultingStatus,
      assignedUserId: null,
    };
  }

  return {
    status: resultingStatus,
    assignedUserId:
      nextAssignedUserIdInput !== undefined
        ? nextAssignedUserIdInput
        : currentAssignedUserId,
  };
}

export function areSpecificationsEqual(
  a: AssetSpecifications | null,
  b: AssetSpecifications | null,
): boolean {
  if (a === b) {
    return true;
  }
  if (a === null || b === null) {
    return false;
  }

  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) {
    return false;
  }

  return keysA.every(
    (key) => Object.prototype.hasOwnProperty.call(b, key) && a[key] === b[key],
  );
}

const GENERAL_SCALAR_FIELDS: (keyof Omit<
  AssetGeneralDataSnapshot,
  'specifications'
>)[] = [
  'name',
  'assetTag',
  'category',
  'brand',
  'model',
  'serialNumber',
  'location',
  'notes',
];

export function computeAssetUpdateDiff(
  current: AssetUpdateSnapshot,
  next: AssetUpdateSnapshot,
  explicitAssignedUserIdInput: string | null | undefined,
): AssetUpdateDiff {
  const changedFields: (keyof AssetGeneralDataSnapshot)[] = [];

  for (const field of GENERAL_SCALAR_FIELDS) {
    if (current[field] !== next[field]) {
      changedFields.push(field);
    }
  }

  if (!areSpecificationsEqual(current.specifications, next.specifications)) {
    changedFields.push('specifications');
  }

  const statusChanged = current.status !== next.status;
  const assigned =
    next.assignedUserId !== null &&
    current.assignedUserId !== next.assignedUserId;
  const unassigned =
    current.assignedUserId !== null && next.assignedUserId === null;

  let unassignReason: AssetUnassignReason | null = null;
  if (unassigned) {
    unassignReason =
      explicitAssignedUserIdInput === null
        ? 'manual_unassign'
        : 'status_transition';
  }

  const isNoOp =
    changedFields.length === 0 &&
    !statusChanged &&
    current.assignedUserId === next.assignedUserId;

  return {
    isNoOp,
    changedFields,
    statusChanged,
    assigned,
    unassigned,
    unassignReason,
  };
}
