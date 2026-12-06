import type { components } from './openapi';

/**
 * Re-exports semánticos de contratos OpenAPI para el dominio frontend.
 * No editar `openapi.ts` manualmente; regenerar mediante `npm run api:types`.
 */

type RawSchemas = components['schemas'];

export type Role = RawSchemas['OrganizationOptionDto']['role'];
export type PlatformRole = NonNullable<
  RawSchemas['UserSummaryDto']['platformRole']
>;
export type OrganizationType = RawSchemas['OrganizationOptionDto']['type'];
export type OrganizationStatus =
  RawSchemas['OrganizationResponseDto']['status'];

export type UserSummary = RawSchemas['UserSummaryDto'];

export type OrganizationOption = Omit<
  RawSchemas['OrganizationOptionDto'],
  'mspId'
> & {
  mspId: string | null;
};

export type SessionResponse = Omit<
  RawSchemas['SessionResponseDto'],
  'accessToken' | 'expiresIn' | 'activeOrganization' | 'organizations'
> & {
  accessToken: string | null;
  expiresIn: number | null;
  activeOrganization: OrganizationOption | null;
  organizations: OrganizationOption[];
};

export type OrganizationsResponse = {
  organizations: OrganizationOption[];
};

export type OrganizationResponse = RawSchemas['OrganizationResponseDto'];
export type OrganizationListResponse =
  RawSchemas['OrganizationListResponseDto'];
export type DashboardResponse = RawSchemas['DashboardResponseDto'];

export type LoginRequest = RawSchemas['LoginDto'];
export type SelectOrganizationRequest = RawSchemas['SelectOrganizationDto'];
