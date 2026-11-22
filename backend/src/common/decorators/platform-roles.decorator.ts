import { SetMetadata } from '@nestjs/common';
import { Role } from '../../database/entities/enums.js';

export const PLATFORM_ROLES_KEY = 'platformRoles';
export const PlatformRoles = (...roles: Role[]) =>
  SetMetadata(PLATFORM_ROLES_KEY, roles);
