import { EntityManager } from 'typeorm';
import {
  OrganizationStatus,
  OrganizationType,
} from '../../entities/enums.js';
import { Organization } from '../../entities/organization.entity.js';
import type { SeedCounter } from '../seed-helpers.js';

export type SeedOrganizationSlug =
  | 'nexoit-msp-alpha'
  | 'client-acme-ar'
  | 'client-clinica-sur'
  | 'client-textil-norte'
  | 'nexoit-msp-beta'
  | 'client-beta-uno';

export type SeededOrganizations = Record<SeedOrganizationSlug, Organization>;

type OrganizationSeedInput = {
  slug: SeedOrganizationSlug;
  name: string;
  type: OrganizationType;
  status: OrganizationStatus;
  parentSlug: SeedOrganizationSlug | null;
};

const ORGANIZATION_DEFINITIONS: readonly OrganizationSeedInput[] = [
  {
    slug: 'nexoit-msp-alpha',
    name: 'NexoOps MSP',
    type: OrganizationType.MSP,
    status: OrganizationStatus.ACTIVE,
    parentSlug: null,
  },
  {
    slug: 'client-acme-ar',
    name: 'Acme Logística S.A.',
    type: OrganizationType.CLIENT,
    status: OrganizationStatus.ACTIVE,
    parentSlug: 'nexoit-msp-alpha',
  },
  {
    slug: 'client-clinica-sur',
    name: 'Clínica del Sur',
    type: OrganizationType.CLIENT,
    status: OrganizationStatus.ACTIVE,
    parentSlug: 'nexoit-msp-alpha',
  },
  {
    slug: 'client-textil-norte',
    name: 'Textil Norte SRL',
    type: OrganizationType.CLIENT,
    status: OrganizationStatus.SUSPENDED,
    parentSlug: 'nexoit-msp-alpha',
  },
  {
    slug: 'nexoit-msp-beta',
    name: 'InfraCloud Partners',
    type: OrganizationType.MSP,
    status: OrganizationStatus.ACTIVE,
    parentSlug: null,
  },
  {
    slug: 'client-beta-uno',
    name: 'Estudio Jurídico Vega',
    type: OrganizationType.CLIENT,
    status: OrganizationStatus.ACTIVE,
    parentSlug: 'nexoit-msp-beta',
  },
];

export async function seedOrganizations(manager: EntityManager): Promise<{
  organizations: SeededOrganizations;
  counter: SeedCounter;
}> {
  const orgRepo = manager.getRepository(Organization);
  const counter: SeedCounter = {
    entity: 'Organization',
    created: 0,
    skipped: 0,
  };

  const result = {} as SeededOrganizations;

  for (const def of ORGANIZATION_DEFINITIONS) {
    const existing = await orgRepo.findOne({
      where: { slug: def.slug },
      withDeleted: true,
    });

    if (existing) {
      result[def.slug] = existing;
      counter.skipped += 1;
      continue;
    }

    const mspId = def.parentSlug ? result[def.parentSlug].id : null;

    const entity = orgRepo.create({
      name: def.name,
      slug: def.slug,
      type: def.type,
      status: def.status,
      mspId,
    });

    result[def.slug] = await orgRepo.save(entity);
    counter.created += 1;
  }

  return { organizations: result, counter };
}
