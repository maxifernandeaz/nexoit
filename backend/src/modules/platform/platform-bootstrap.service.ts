import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import bcrypt from 'bcrypt';
import { isEmail } from 'class-validator';
import { DataSource, Repository } from 'typeorm';
import { acquireAdvisoryLocks } from '../../common/utils/advisory-lock.util.js';
import { runWithTransactionRetry } from '../../common/utils/transaction-retry.util.js';
import { Role } from '../../database/entities/enums.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditService } from '../audit/audit.service.js';
import {
  PasswordPolicyContext,
  PasswordPolicyService,
} from '../auth/password-policy.service.js';

export const PLATFORM_ADMIN_BOOTSTRAP_LOCK = 'platform-admin-bootstrap';
export const PLATFORM_ADMIN_CREATED_ACTION = 'platform_admin.created';
export const EMAIL_ALREADY_REGISTERED_MESSAGE =
  'El correo electrónico ya se encuentra registrado';
export const ACTIVE_PLATFORM_ADMIN_EXISTS_MESSAGE =
  'Ya existe un administrador de plataforma activo. No se creó ninguno.';
export const INVALID_EMAIL_MESSAGE = 'El correo electrónico debe ser válido';
export const INVALID_FULL_NAME_MESSAGE =
  'El nombre completo debe tener entre 2 y 120 caracteres, sin caracteres de control.';

const MIN_FULL_NAME_LENGTH = 2;
const MAX_FULL_NAME_LENGTH = 120;
const NO_CONTROL_CHARACTERS_REGEX = /^[^\p{Cc}]+$/u;
const BCRYPT_ROUNDS = 12;
const USER_EMAIL_UNIQUE_CONSTRAINT = 'UQ_97672ac88f789774dd47f7c8be3';

export type CreateFirstPlatformAdminInput = {
  email: string;
  fullName: string;
  password: string;
};

@Injectable()
export class PlatformBootstrapService {
  private readonly logger = new Logger(PlatformBootstrapService.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly passwordPolicyService: PasswordPolicyService,
    private readonly auditService: AuditService,
  ) {}

  normalizeEmail(rawEmail: string): string {
    return rawEmail.trim().toLowerCase();
  }

  validateEmail(rawEmail: string): string {
    const normalizedEmail = this.normalizeEmail(rawEmail);
    if (!isEmail(normalizedEmail)) {
      throw new BadRequestException(INVALID_EMAIL_MESSAGE);
    }
    return normalizedEmail;
  }

  validateFullName(rawFullName: string): string {
    const trimmedFullName = rawFullName.trim();
    if (
      trimmedFullName.length < MIN_FULL_NAME_LENGTH ||
      trimmedFullName.length > MAX_FULL_NAME_LENGTH ||
      !NO_CONTROL_CHARACTERS_REGEX.test(trimmedFullName)
    ) {
      throw new BadRequestException(INVALID_FULL_NAME_MESSAGE);
    }
    return trimmedFullName;
  }

  validatePassword(password: string, context: PasswordPolicyContext): void {
    this.passwordPolicyService.assertValid(password, context);
  }

  async hasActivePlatformAdmin(): Promise<boolean> {
    const count = await this.userRepository.count({
      where: { platformRole: Role.PLATFORM_ADMIN, isActive: true },
      withDeleted: false,
    });
    return count > 0;
  }

  async isEmailRegistered(rawEmail: string): Promise<boolean> {
    const normalizedEmail = this.normalizeEmail(rawEmail);
    const count = await this.userRepository.count({
      where: { email: normalizedEmail },
      withDeleted: true,
    });
    return count > 0;
  }

  async createFirstPlatformAdmin(
    input: CreateFirstPlatformAdminInput,
  ): Promise<User> {
    const email = this.validateEmail(input.email);
    const fullName = this.validateFullName(input.fullName);
    this.validatePassword(input.password, { email, fullName });

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);

    try {
      return await runWithTransactionRetry(() =>
        this.dataSource.transaction(async (manager) => {
          await acquireAdvisoryLocks(manager, [
            PLATFORM_ADMIN_BOOTSTRAP_LOCK,
            `email:${email}`,
          ]);

          const userRepository = manager.getRepository(User);

          const activeAdminCount = await userRepository.count({
            where: { platformRole: Role.PLATFORM_ADMIN, isActive: true },
            withDeleted: false,
          });
          if (activeAdminCount > 0) {
            throw new ConflictException(ACTIVE_PLATFORM_ADMIN_EXISTS_MESSAGE);
          }

          const emailCount = await userRepository.count({
            where: { email },
            withDeleted: true,
          });
          if (emailCount > 0) {
            throw new ConflictException(EMAIL_ALREADY_REGISTERED_MESSAGE);
          }

          const user = userRepository.create({
            email,
            fullName,
            passwordHash,
            platformRole: Role.PLATFORM_ADMIN,
            isActive: true,
            sessionVersion: 0,
          });
          const savedUser = await userRepository.save(user);

          await this.auditService.record(
            {
              action: PLATFORM_ADMIN_CREATED_ACTION,
              entityType: 'User',
              entityId: savedUser.id,
              actorUserId: null,
              organizationId: null,
              metadata: { source: 'cli' },
            },
            manager,
          );

          return savedUser;
        }),
      );
    } catch (error: unknown) {
      if (isUniqueEmailViolation(error)) {
        throw new ConflictException(EMAIL_ALREADY_REGISTERED_MESSAGE);
      }
      if (error instanceof HttpException) {
        throw error;
      }
      this.logger.error('No se pudo crear el administrador de plataforma');
      throw error;
    }
  }
}

function isUniqueEmailViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const record = error as Record<string, unknown>;
  const directCode = typeof record.code === 'string' ? record.code : undefined;
  let driverCode: string | undefined;
  let constraint: string | undefined;

  if (record.driverError && typeof record.driverError === 'object') {
    const driverRecord = record.driverError as Record<string, unknown>;
    if (typeof driverRecord.code === 'string') {
      driverCode = driverRecord.code;
    }
    if (typeof driverRecord.constraint === 'string') {
      constraint = driverRecord.constraint;
    }
  }
  if (typeof record.constraint === 'string') {
    constraint = record.constraint;
  }

  return (
    (directCode ?? driverCode) === '23505' &&
    (constraint === undefined || constraint === USER_EMAIL_UNIQUE_CONSTRAINT)
  );
}
