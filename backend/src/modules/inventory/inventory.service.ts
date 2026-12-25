import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import type { AuthContext } from '../../common/types/auth-context.js';
import { acquireAdvisoryLocks } from '../../common/utils/advisory-lock.util.js';
import { runWithTransactionRetry } from '../../common/utils/transaction-retry.util.js';
import { Asset } from '../../database/entities/asset.entity.js';
import {
  OrganizationStatus,
  OrganizationType,
} from '../../database/entities/enums.js';
import { Membership } from '../../database/entities/membership.entity.js';
import { Organization } from '../../database/entities/organization.entity.js';
import { User } from '../../database/entities/user.entity.js';
import { AuditService } from '../audit/audit.service.js';
import {
  AssetResponseDto,
  AssetListResponseDto,
} from './dto/asset-response.dto.js';
import { CreateAssetDto } from './dto/create-asset.dto.js';
import {
  ListAssetsQueryDto,
  validateListAssetsQuery,
} from './dto/list-assets-query.dto.js';
import {
  UpdateAssetDto,
  validateUpdateAssetPayload,
} from './dto/update-asset.dto.js';
import {
  type AssetUpdateSnapshot,
  computeAssetUpdateDiff,
  normalizeAssetTag,
  normalizeOptionalText,
  normalizeRequiredText,
  resolveCreateStatusAndAssignment,
  resolveUpdateStatusAndAssignment,
  validateAndNormalizeSpecifications,
} from './inventory-rules.js';
import {
  type InventoryRequestContext,
  InventoryScopeService,
} from './inventory-scope.service.js';
import {
  ASSET_NOT_FOUND_MESSAGE,
  ASSET_TAG_ALREADY_IN_USE_MESSAGE,
  ASSIGNED_USER_INVALID_MESSAGE,
  DEFAULT_LIMIT,
  DEFAULT_PAGE,
  ORGANIZATION_SUSPENDED_MESSAGE,
  escapeLikePattern,
} from './inventory.constants.js';
import {
  LockSetChangedError,
  isRetryableInventoryError,
  mapInventoryPersistenceError,
} from './inventory.errors.js';

@Injectable()
export class InventoryService {
  private readonly logger = new Logger(InventoryService.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Asset)
    private readonly assetRepository: Repository<Asset>,
    @InjectRepository(Organization)
    private readonly organizationRepository: Repository<Organization>,
    private readonly inventoryScopeService: InventoryScopeService,
    private readonly auditService: AuditService,
  ) {}

  // ─── CREATE ────────────────────────────────────────────────────────

  async create(
    auth: AuthContext,
    dto: CreateAssetDto,
    context?: InventoryRequestContext,
  ): Promise<AssetResponseDto> {
    const isMspSession = auth.orgId === auth.mspId;

    // Resolución de ámbito inicial (fuera de transacción, solo para validar organizationId en CLIENT)
    const initialScope = await this.inventoryScopeService.resolveForMutation(
      auth,
      isMspSession ? dto.organizationId : dto.organizationId,
      { requireActive: true },
      context,
    );

    const clientId = initialScope.targetOrg.id;
    const { status, assignedUserId } = resolveCreateStatusAndAssignment(
      dto.status,
      dto.assignedUserId,
    );

    // Normalizar campos
    const normalizedName = normalizeRequiredText(dto.name);
    const normalizedAssetTag = normalizeAssetTag(dto.assetTag) ?? null;
    const normalizedBrand = normalizeOptionalText(dto.brand) ?? null;
    const normalizedModel = normalizeOptionalText(dto.model) ?? null;
    const normalizedSerialNumber =
      normalizeOptionalText(dto.serialNumber) ?? null;
    const normalizedLocation = normalizeOptionalText(dto.location) ?? null;
    const normalizedNotes = normalizeOptionalText(dto.notes) ?? null;
    const normalizedSpecifications =
      validateAndNormalizeSpecifications(dto.specifications) ?? null;

    // Construir lock keys
    const lockKeys = [`org:${clientId}`];
    if (assignedUserId) {
      lockKeys.push(`user:${assignedUserId}`);
    }

    return runWithTransactionRetry(
      () =>
        this.dataSource.transaction(async (manager) => {
          await acquireAdvisoryLocks(manager, lockKeys);

          // Revalidar ámbito dentro de transacción
          const { targetOrg } =
            await this.inventoryScopeService.resolveForMutation(
              auth,
              clientId,
              { requireActive: true, manager },
              context,
            );

          // Validar assignedUserId
          if (assignedUserId) {
            await this.assertValidAssignedUser(
              manager,
              assignedUserId,
              targetOrg.id,
            );
          }

          // Pre-chequeo unicidad assetTag
          if (normalizedAssetTag) {
            await this.assertAssetTagUnique(
              manager,
              targetOrg.id,
              normalizedAssetTag,
            );
          }

          const assetRepo = manager.getRepository(Asset);
          const asset = assetRepo.create({
            organizationId: targetOrg.id,
            assignedUserId,
            name: normalizedName,
            assetTag: normalizedAssetTag,
            category: dto.category,
            status,
            brand: normalizedBrand,
            model: normalizedModel,
            serialNumber: normalizedSerialNumber,
            location: normalizedLocation,
            notes: normalizedNotes,
            specifications: normalizedSpecifications,
          });

          let savedAsset: Asset;
          try {
            savedAsset = await assetRepo.save(asset);
          } catch (err: unknown) {
            const mapped = mapInventoryPersistenceError(err);
            if (mapped) throw mapped;
            throw err;
          }

          // Auditoría: asset.created
          await this.auditService.record(
            {
              action: 'asset.created',
              entityType: 'Asset',
              entityId: savedAsset.id,
              actorUserId: auth.userId,
              organizationId: targetOrg.id,
              metadata: {
                category: savedAsset.category,
                status: savedAsset.status,
                assetTag: savedAsset.assetTag,
                assignedUserId: savedAsset.assignedUserId,
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );

          // Recargar con relaciones para respuesta
          const loaded = await this.loadAssetWithRelations(
            manager,
            savedAsset.id,
          );
          return this.toAssetResponseDto(loaded);
        }),
      { isRetryable: isRetryableInventoryError },
    );
  }

  // ─── FIND ALL ──────────────────────────────────────────────────────

  async findAll(
    auth: AuthContext,
    query: ListAssetsQueryDto,
    context?: InventoryRequestContext,
  ): Promise<AssetListResponseDto> {
    validateListAssetsQuery(query);

    const scope = await this.inventoryScopeService.resolveForList(
      auth,
      query.organizationId,
      {},
      context,
    );

    if (scope.clientOrgIds.length === 0) {
      return {
        items: [],
        meta: {
          page: query.page ?? DEFAULT_PAGE,
          limit: query.limit ?? DEFAULT_LIMIT,
          total: 0,
          totalPages: 0,
        },
      };
    }

    const page = query.page ?? DEFAULT_PAGE;
    const limit = query.limit ?? DEFAULT_LIMIT;

    const qb = this.assetRepository
      .createQueryBuilder('asset')
      .leftJoinAndSelect('asset.organization', 'organization')
      .leftJoinAndSelect('asset.assignedUser', 'assignedUser')
      .where('asset.deletedAt IS NULL');

    // Filtro por organizaciones en scope
    if (scope.clientOrgIds.length === 1) {
      qb.andWhere('asset.organizationId = :orgId', {
        orgId: scope.clientOrgIds[0],
      });
    } else {
      qb.andWhere('asset.organizationId IN (:...orgIds)', {
        orgIds: scope.clientOrgIds,
      });
    }

    // Filtros opcionales
    if (query.category !== undefined) {
      qb.andWhere('asset.category = :category', { category: query.category });
    }

    if (query.status !== undefined) {
      qb.andWhere('asset.status = :status', { status: query.status });
    }

    if (query.assignedUserId !== undefined) {
      qb.andWhere('asset.assignedUserId = :assignedUserId', {
        assignedUserId: query.assignedUserId,
      });
    }

    if (query.unassigned !== undefined) {
      if (query.unassigned) {
        qb.andWhere('asset.assignedUserId IS NULL');
      } else {
        qb.andWhere('asset.assignedUserId IS NOT NULL');
      }
    }

    if (query.search !== undefined) {
      const escapedSearch = escapeLikePattern(query.search);
      const pattern = `%${escapedSearch}%`;
      qb.andWhere(
        `(
          asset.name ILIKE :searchPattern ESCAPE '\\'
          OR asset.assetTag ILIKE :searchPattern ESCAPE '\\'
          OR asset.serialNumber ILIKE :searchPattern ESCAPE '\\'
          OR asset.brand ILIKE :searchPattern ESCAPE '\\'
          OR asset.model ILIKE :searchPattern ESCAPE '\\'
          OR asset.location ILIKE :searchPattern ESCAPE '\\'
        )`,
        { searchPattern: pattern },
      );
    }

    // Orden determinístico
    qb.orderBy('asset.createdAt', 'DESC').addOrderBy('asset.id', 'ASC');

    // Paginación
    qb.skip((page - 1) * limit).take(limit);

    const [assets, total] = await qb.getManyAndCount();
    const totalPages = total === 0 ? 0 : Math.ceil(total / limit);

    return {
      items: assets.map((asset) => this.toAssetResponseDto(asset)),
      meta: { page, limit, total, totalPages },
    };
  }

  // ─── FIND ONE ──────────────────────────────────────────────────────

  async findOne(
    auth: AuthContext,
    assetId: string,
    context?: InventoryRequestContext,
  ): Promise<AssetResponseDto> {
    const asset = await this.findAssetOrThrow(auth, assetId, {
      requireActiveOrg: false,
      context,
    });

    return this.toAssetResponseDto(asset);
  }

  // ─── UPDATE ────────────────────────────────────────────────────────

  async update(
    auth: AuthContext,
    assetId: string,
    dto: UpdateAssetDto,
    context?: InventoryRequestContext,
  ): Promise<AssetResponseDto> {
    validateUpdateAssetPayload(dto);

    // Lectura inicial para identificar organizationId y previousAssignedUserId candidatos
    const initialAsset = await this.findAssetOrThrow(auth, assetId, {
      requireActiveOrg: true,
      context,
    });

    const clientId = initialAsset.organizationId;
    const previousAssignedUserId = initialAsset.assignedUserId;
    const nextAssignedUserIdInput = dto.assignedUserId;

    // Construir conjunto de locks inicial
    const buildLockKeys = (
      orgId: string,
      prevUserId: string | null,
      newUserIdInput: string | null | undefined,
    ): string[] => {
      const keys: string[] = [`asset:${assetId}`, `org:${orgId}`];
      if (prevUserId) {
        keys.push(`user:${prevUserId}`);
      }
      if (
        newUserIdInput !== undefined &&
        newUserIdInput !== null &&
        newUserIdInput !== prevUserId
      ) {
        keys.push(`user:${newUserIdInput}`);
      }
      return keys;
    };

    const initialLockKeys = buildLockKeys(
      clientId,
      previousAssignedUserId,
      nextAssignedUserIdInput,
    );

    return runWithTransactionRetry(
      () =>
        this.dataSource.transaction(async (manager) => {
          await acquireAdvisoryLocks(manager, initialLockKeys);

          // Recargar el Asset dentro de la transacción con locks adquiridos
          const assetRepo = manager.getRepository(Asset);
          const reloadedAsset = await assetRepo.findOne({
            where: { id: assetId },
            withDeleted: true,
          });

          if (!reloadedAsset || reloadedAsset.deletedAt !== null) {
            throw new NotFoundException(ASSET_NOT_FOUND_MESSAGE);
          }

          // Verificar si el conjunto de locks cambió
          const requiredLockKeys = buildLockKeys(
            reloadedAsset.organizationId,
            reloadedAsset.assignedUserId,
            nextAssignedUserIdInput,
          );

          if (!this.areLockSetsEqual(initialLockKeys, requiredLockKeys)) {
            throw new LockSetChangedError();
          }

          // Revalidar ámbito y estado de CLIENT/MSP
          const isMspSession = auth.orgId === auth.mspId;
          if (isMspSession) {
            const org = await manager.getRepository(Organization).findOne({
              where: { id: reloadedAsset.organizationId },
              withDeleted: false,
            });

            if (
              !org ||
              org.type !== OrganizationType.CLIENT ||
              org.mspId !== auth.mspId
            ) {
              await this.inventoryScopeService.recordCrossTenantDenied(
                auth,
                'Asset',
                assetId,
                context,
              );
              throw new NotFoundException(ASSET_NOT_FOUND_MESSAGE);
            }

            if (org.status !== OrganizationStatus.ACTIVE) {
              throw new ConflictException(ORGANIZATION_SUSPENDED_MESSAGE);
            }
          } else {
            if (reloadedAsset.organizationId !== auth.orgId) {
              await this.inventoryScopeService.recordCrossTenantDenied(
                auth,
                'Asset',
                assetId,
                context,
              );
              throw new NotFoundException(ASSET_NOT_FOUND_MESSAGE);
            }
          }

          // Normalizar campos del DTO
          const normalizedName =
            dto.name !== undefined
              ? normalizeRequiredText(dto.name)
              : undefined;
          const normalizedAssetTag = normalizeAssetTag(dto.assetTag);
          const normalizedBrand = normalizeOptionalText(dto.brand);
          const normalizedModel = normalizeOptionalText(dto.model);
          const normalizedSerialNumber = normalizeOptionalText(
            dto.serialNumber,
          );
          const normalizedLocation = normalizeOptionalText(dto.location);
          const normalizedNotes = normalizeOptionalText(dto.notes);
          const normalizedSpecifications = validateAndNormalizeSpecifications(
            dto.specifications,
          );

          // Resolver status y assignedUserId resultantes
          const {
            status: resultingStatus,
            assignedUserId: resultingAssignedUserId,
          } = resolveUpdateStatusAndAssignment(
            reloadedAsset.status,
            reloadedAsset.assignedUserId,
            dto.status,
            dto.assignedUserId,
          );

          // Validar assignedUserId si cambió a un nuevo usuario
          if (
            resultingAssignedUserId !== null &&
            resultingAssignedUserId !== reloadedAsset.assignedUserId
          ) {
            await this.assertValidAssignedUser(
              manager,
              resultingAssignedUserId,
              reloadedAsset.organizationId,
            );
          }

          // Construir snapshot actual y siguiente
          const currentSnapshot: AssetUpdateSnapshot = {
            name: reloadedAsset.name,
            assetTag: reloadedAsset.assetTag,
            category: reloadedAsset.category,
            brand: reloadedAsset.brand,
            model: reloadedAsset.model,
            serialNumber: reloadedAsset.serialNumber,
            location: reloadedAsset.location,
            notes: reloadedAsset.notes,
            specifications: reloadedAsset.specifications,
            status: reloadedAsset.status,
            assignedUserId: reloadedAsset.assignedUserId,
          };

          const nextSnapshot: AssetUpdateSnapshot = {
            name: normalizedName ?? reloadedAsset.name,
            assetTag:
              normalizedAssetTag !== undefined
                ? normalizedAssetTag
                : reloadedAsset.assetTag,
            category: dto.category ?? reloadedAsset.category,
            brand:
              normalizedBrand !== undefined
                ? normalizedBrand
                : reloadedAsset.brand,
            model:
              normalizedModel !== undefined
                ? normalizedModel
                : reloadedAsset.model,
            serialNumber:
              normalizedSerialNumber !== undefined
                ? normalizedSerialNumber
                : reloadedAsset.serialNumber,
            location:
              normalizedLocation !== undefined
                ? normalizedLocation
                : reloadedAsset.location,
            notes:
              normalizedNotes !== undefined
                ? normalizedNotes
                : reloadedAsset.notes,
            specifications:
              normalizedSpecifications !== undefined
                ? normalizedSpecifications
                : reloadedAsset.specifications,
            status: resultingStatus,
            assignedUserId: resultingAssignedUserId,
          };

          const diff = computeAssetUpdateDiff(
            currentSnapshot,
            nextSnapshot,
            dto.assignedUserId,
          );

          // No-op: no hay cambios
          if (diff.isNoOp) {
            const loaded = await this.loadAssetWithRelations(
              manager,
              reloadedAsset.id,
            );
            return this.toAssetResponseDto(loaded);
          }

          // Pre-chequeo unicidad assetTag si cambió
          if (
            diff.changedFields.includes('assetTag') &&
            nextSnapshot.assetTag !== null
          ) {
            await this.assertAssetTagUnique(
              manager,
              reloadedAsset.organizationId,
              nextSnapshot.assetTag,
              reloadedAsset.id,
            );
          }

          // Aplicar cambios
          reloadedAsset.name = nextSnapshot.name;
          reloadedAsset.assetTag = nextSnapshot.assetTag;
          reloadedAsset.category = nextSnapshot.category;
          reloadedAsset.status = nextSnapshot.status;
          reloadedAsset.assignedUserId = nextSnapshot.assignedUserId;
          reloadedAsset.brand = nextSnapshot.brand;
          reloadedAsset.model = nextSnapshot.model;
          reloadedAsset.serialNumber = nextSnapshot.serialNumber;
          reloadedAsset.location = nextSnapshot.location;
          reloadedAsset.notes = nextSnapshot.notes;
          reloadedAsset.specifications = nextSnapshot.specifications;

          let savedAsset: Asset;
          try {
            savedAsset = await assetRepo.save(reloadedAsset);
          } catch (err: unknown) {
            const mapped = mapInventoryPersistenceError(err);
            if (mapped) throw mapped;
            throw err;
          }

          // Auditoría
          if (diff.changedFields.length > 0) {
            await this.auditService.record(
              {
                action: 'asset.updated',
                entityType: 'Asset',
                entityId: savedAsset.id,
                actorUserId: auth.userId,
                organizationId: reloadedAsset.organizationId,
                metadata: { changedFields: diff.changedFields },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );
          }

          if (diff.statusChanged) {
            await this.auditService.record(
              {
                action: 'asset.status_changed',
                entityType: 'Asset',
                entityId: savedAsset.id,
                actorUserId: auth.userId,
                organizationId: reloadedAsset.organizationId,
                metadata: {
                  previousStatus: currentSnapshot.status,
                  newStatus: nextSnapshot.status,
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );
          }

          if (diff.assigned) {
            await this.auditService.record(
              {
                action: 'asset.assigned',
                entityType: 'Asset',
                entityId: savedAsset.id,
                actorUserId: auth.userId,
                organizationId: reloadedAsset.organizationId,
                metadata: {
                  previousAssignedUserId: currentSnapshot.assignedUserId,
                  newAssignedUserId: nextSnapshot.assignedUserId,
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );
          }

          if (diff.unassigned) {
            await this.auditService.record(
              {
                action: 'asset.unassigned',
                entityType: 'Asset',
                entityId: savedAsset.id,
                actorUserId: auth.userId,
                organizationId: reloadedAsset.organizationId,
                metadata: {
                  previousAssignedUserId: currentSnapshot.assignedUserId,
                  reason: diff.unassignReason,
                },
                ipAddress: context?.ipAddress ?? null,
                userAgent: context?.userAgent ?? null,
              },
              manager,
            );
          }

          const loaded = await this.loadAssetWithRelations(
            manager,
            savedAsset.id,
          );
          return this.toAssetResponseDto(loaded);
        }),
      { isRetryable: isRetryableInventoryError },
    );
  }

  // ─── REMOVE (SOFT DELETE) ──────────────────────────────────────────

  async remove(
    auth: AuthContext,
    assetId: string,
    context?: InventoryRequestContext,
  ): Promise<void> {
    // Lectura inicial para validar existencia y ámbito
    const initialAsset = await this.findAssetOrThrow(auth, assetId, {
      requireActiveOrg: true,
      context,
    });

    const clientId = initialAsset.organizationId;
    const lockKeys = [`asset:${assetId}`, `org:${clientId}`];

    await runWithTransactionRetry(
      () =>
        this.dataSource.transaction(async (manager) => {
          await acquireAdvisoryLocks(manager, lockKeys);

          const assetRepo = manager.getRepository(Asset);
          const asset = await assetRepo.findOne({
            where: { id: assetId },
            withDeleted: true,
          });

          if (!asset || asset.deletedAt !== null) {
            throw new NotFoundException(ASSET_NOT_FOUND_MESSAGE);
          }

          // Revalidar ámbito
          const isMspSession = auth.orgId === auth.mspId;
          if (isMspSession) {
            const org = await manager.getRepository(Organization).findOne({
              where: { id: asset.organizationId },
              withDeleted: false,
            });

            if (
              !org ||
              org.type !== OrganizationType.CLIENT ||
              org.mspId !== auth.mspId
            ) {
              await this.inventoryScopeService.recordCrossTenantDenied(
                auth,
                'Asset',
                assetId,
                context,
              );
              throw new NotFoundException(ASSET_NOT_FOUND_MESSAGE);
            }

            if (org.status !== OrganizationStatus.ACTIVE) {
              throw new ConflictException(ORGANIZATION_SUSPENDED_MESSAGE);
            }
          } else {
            if (asset.organizationId !== auth.orgId) {
              await this.inventoryScopeService.recordCrossTenantDenied(
                auth,
                'Asset',
                assetId,
                context,
              );
              throw new NotFoundException(ASSET_NOT_FOUND_MESSAGE);
            }
          }

          const previousStatus = asset.status;
          const previousAssignedUserId = asset.assignedUserId;

          if (asset.assignedUserId !== null) {
            asset.assignedUserId = null;
          }

          asset.deletedAt = new Date();
          await assetRepo.save(asset);

          await this.auditService.record(
            {
              action: 'asset.deleted',
              entityType: 'Asset',
              entityId: asset.id,
              actorUserId: auth.userId,
              organizationId: asset.organizationId,
              metadata: {
                previousStatus,
                previousAssignedUserId,
                category: asset.category,
                assetTag: asset.assetTag,
              },
              ipAddress: context?.ipAddress ?? null,
              userAgent: context?.userAgent ?? null,
            },
            manager,
          );
        }),
      { isRetryable: isRetryableInventoryError },
    );
  }

  // ─── Helpers privados ────────────────────────────────────────────

  /**
   * Busca un activo por ID, valida ámbito del actor y estado de la CLIENT.
   * Distingue ausencia/eliminación de acceso cross-tenant según la spec.
   */
  private async findAssetOrThrow(
    auth: AuthContext,
    assetId: string,
    options: {
      requireActiveOrg: boolean;
      context?: InventoryRequestContext;
    },
  ): Promise<Asset> {
    // Deniega PLATFORM_ADMIN de entrada
    if (auth.platformRole === 'PLATFORM_ADMIN') {
      throw new NotFoundException(ASSET_NOT_FOUND_MESSAGE);
    }

    const asset = await this.assetRepository.findOne({
      where: { id: assetId },
      withDeleted: true,
      relations: ['organization', 'assignedUser'],
    });

    // No existe o ya eliminado → 404 sin auditoría
    if (!asset || asset.deletedAt !== null) {
      throw new NotFoundException(ASSET_NOT_FOUND_MESSAGE);
    }

    const isMspSession = auth.orgId === auth.mspId;

    if (isMspSession) {
      // Verificar que la organización del activo es CLIENT de este MSP
      const org = asset.organization;
      if (
        !org ||
        org.type !== OrganizationType.CLIENT ||
        org.mspId !== auth.mspId
      ) {
        await this.inventoryScopeService.recordCrossTenantDenied(
          auth,
          'Asset',
          asset.id,
          options.context,
        );
        throw new NotFoundException(ASSET_NOT_FOUND_MESSAGE);
      }

      if (
        options.requireActiveOrg &&
        org.status !== OrganizationStatus.ACTIVE
      ) {
        throw new ConflictException(ORGANIZATION_SUSPENDED_MESSAGE);
      }
    } else {
      // Sesión CLIENT
      if (asset.organizationId !== auth.orgId) {
        await this.inventoryScopeService.recordCrossTenantDenied(
          auth,
          'Asset',
          asset.id,
          options.context,
        );
        throw new NotFoundException(ASSET_NOT_FOUND_MESSAGE);
      }
    }

    return asset;
  }

  /**
   * Valida que el usuario asignado exista, esté activo, no eliminado,
   * y tenga Membership activa en la CLIENT.
   */
  private async assertValidAssignedUser(
    manager: ReturnType<DataSource['createEntityManager']>,
    userId: string,
    clientOrgId: string,
  ): Promise<void> {
    const user = await manager.getRepository(User).findOne({
      where: { id: userId },
      withDeleted: false,
      select: { id: true, isActive: true },
    });

    if (!user || !user.isActive) {
      throw new BadRequestException(ASSIGNED_USER_INVALID_MESSAGE);
    }

    const membership = await manager.getRepository(Membership).findOne({
      where: {
        userId,
        organizationId: clientOrgId,
        isActive: true,
      },
    });

    if (!membership) {
      throw new BadRequestException(ASSIGNED_USER_INVALID_MESSAGE);
    }
  }

  /**
   * Pre-chequeo de unicidad de assetTag en la CLIENT (activos no eliminados).
   */
  private async assertAssetTagUnique(
    manager: ReturnType<DataSource['createEntityManager']>,
    orgId: string,
    assetTag: string,
    excludeAssetId?: string,
  ): Promise<void> {
    const qb = manager
      .getRepository(Asset)
      .createQueryBuilder('asset')
      .where('asset.organizationId = :orgId', { orgId })
      .andWhere('asset.assetTag = :assetTag', { assetTag })
      .andWhere('asset.deletedAt IS NULL');

    if (excludeAssetId) {
      qb.andWhere('asset.id != :excludeId', { excludeId: excludeAssetId });
    }

    const existing = await qb.getOne();
    if (existing) {
      throw new ConflictException(ASSET_TAG_ALREADY_IN_USE_MESSAGE);
    }
  }

  /**
   * Carga un Asset con sus relaciones para construir la respuesta.
   */
  private async loadAssetWithRelations(
    manager: ReturnType<DataSource['createEntityManager']>,
    assetId: string,
  ): Promise<Asset> {
    const asset = await manager.getRepository(Asset).findOne({
      where: { id: assetId },
      relations: ['organization', 'assignedUser'],
      withDeleted: false,
    });

    if (!asset) {
      throw new NotFoundException(ASSET_NOT_FOUND_MESSAGE);
    }

    return asset;
  }

  /**
   * Convierte una entidad Asset (con relaciones cargadas) a AssetResponseDto.
   */
  private toAssetResponseDto(asset: Asset): AssetResponseDto {
    const org = asset.organization;
    const user = asset.assignedUser;

    return {
      id: asset.id,
      organizationId: asset.organizationId,
      organization: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        status: org.status,
      },
      assignedUserId: asset.assignedUserId,
      assignedUser: user
        ? {
            id: user.id,
            email: user.email,
            fullName: user.fullName,
          }
        : null,
      name: asset.name,
      assetTag: asset.assetTag,
      category: asset.category,
      status: asset.status,
      brand: asset.brand,
      model: asset.model,
      serialNumber: asset.serialNumber,
      location: asset.location,
      notes: asset.notes,
      specifications: asset.specifications,
      createdAt: asset.createdAt.toISOString(),
      updatedAt: asset.updatedAt.toISOString(),
    };
  }

  /**
   * Compara dos conjuntos de lock keys normalizados (mismo contenido, sin importar orden).
   */
  private areLockSetsEqual(a: string[], b: string[]): boolean {
    const setA = new Set(a);
    const setB = new Set(b);
    if (setA.size !== setB.size) return false;
    for (const key of setA) {
      if (!setB.has(key)) return false;
    }
    return true;
  }
}
