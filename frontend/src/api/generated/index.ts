import type { components, operations } from './openapi';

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
export type OrganizationListMeta = RawSchemas['OrganizationListMetaDto'];
export type OrganizationListResponse =
  RawSchemas['OrganizationListResponseDto'];
export type DashboardResponse = RawSchemas['DashboardResponseDto'];

export type LoginRequest = RawSchemas['LoginDto'];
export type SelectOrganizationRequest = RawSchemas['SelectOrganizationDto'];
export type CreateOrganizationRequest = RawSchemas['CreateOrganizationDto'];
export type UpdateOrganizationRequest = RawSchemas['UpdateOrganizationDto'];
export type ListOrganizationsQuery = NonNullable<
  operations['OrganizationsController_list']['parameters']['query']
>;

export type MembershipRole = RawSchemas['UserMembershipDto']['role'];
export type UserMembership = RawSchemas['UserMembershipDto'];
export type UserMemberResponse = RawSchemas['UserMemberResponseDto'];
export type UserListMeta = RawSchemas['UserListMetaDto'];
export type UserListResponse = RawSchemas['UserListResponseDto'];
export type UpdateMembershipRequest = RawSchemas['UpdateMembershipDto'];
export type ListUsersQuery = NonNullable<
  operations['UsersController_list']['parameters']['query']
>;

export type InvitationStatus = RawSchemas['InvitationResponseDto']['status'];
export type InvitationResponse = RawSchemas['InvitationResponseDto'];
export type CreateInvitationRequest = RawSchemas['CreateInvitationDto'];
export type CreateInvitationResponse =
  RawSchemas['CreateInvitationResponseDto'];
export type InvitationListMeta = RawSchemas['InvitationListMetaDto'];
export type InvitationListResponse = RawSchemas['InvitationListResponseDto'];
export type ListInvitationsQuery = NonNullable<
  operations['InvitationsController_list']['parameters']['query']
>;

// Inventario (SPEC 15)
export type AssetCategory = RawSchemas['AssetResponseDto']['category'];
export type AssetStatus = RawSchemas['AssetResponseDto']['status'];
export type AssetOrganizationSummary =
  RawSchemas['AssetOrganizationSummaryDto'];
export type AssetAssignedUserSummary =
  RawSchemas['AssetAssignedUserSummaryDto'];
export type AssetResponse = RawSchemas['AssetResponseDto'];
export type AssetListMeta = RawSchemas['AssetListMetaDto'];
export type AssetListResponse = RawSchemas['AssetListResponseDto'];
export type CreateAssetRequest = RawSchemas['CreateAssetDto'];
export type UpdateAssetRequest = RawSchemas['UpdateAssetDto'];
export type ListAssetsQuery = NonNullable<
  operations['InventoryController_findAll']['parameters']['query']
>;
