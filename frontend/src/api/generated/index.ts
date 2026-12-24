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
export type PreviewInvitationRequest = RawSchemas['PreviewInvitationDto'];
export type InvitationPreviewResponse =
  RawSchemas['InvitationPreviewResponseDto'];
export type AcceptInvitationRequest = RawSchemas['AcceptInvitationDto'];
export type AcceptInvitationResponse = RawSchemas['UserMemberResponseDto'];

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

// Tickets (SPEC 16)
export type TicketStatus = RawSchemas['TicketResponseDto']['status'];
export type TicketPriority = RawSchemas['TicketResponseDto']['priority'];
export type TicketCategory = RawSchemas['TicketResponseDto']['category'];
export type TicketOrganizationSummary =
  RawSchemas['TicketOrganizationSummaryDto'];
export type TicketUserSummary = RawSchemas['TicketUserSummaryDto'];
export type TicketAssetSummary = RawSchemas['TicketAssetSummaryDto'];
export type TicketResponse = RawSchemas['TicketResponseDto'];
export type TicketListMeta = RawSchemas['TicketListMetaDto'];
export type TicketListResponse = RawSchemas['TicketListResponseDto'];
export type CreateTicketRequest = RawSchemas['CreateTicketDto'];
export type UpdateTicketRequest = RawSchemas['UpdateTicketDto'];
export type ListTicketsQuery = NonNullable<
  operations['TicketsController_findAll']['parameters']['query']
>;
export type TicketCommentResponse = RawSchemas['TicketCommentResponseDto'];
export type TicketCommentListResponse =
  RawSchemas['TicketCommentListResponseDto'];
export type CreateTicketCommentRequest = RawSchemas['CreateTicketCommentDto'];
export type ListTicketCommentsQuery = NonNullable<
  operations['TicketsController_listComments']['parameters']['query']
>;

// Mantenimiento preventivo (SPEC 17)
export type MaintenanceStatus =
  RawSchemas['MaintenanceTaskResponseDto']['status'];
export type MaintenancePriority =
  RawSchemas['MaintenanceTaskResponseDto']['priority'];
export type MaintenanceFrequency =
  RawSchemas['MaintenanceTaskResponseDto']['frequency'];
export type MaintenanceOrganizationSummary =
  RawSchemas['MaintenanceOrganizationSummaryDto'];
export type MaintenanceUserSummary = RawSchemas['MaintenanceUserSummaryDto'];
export type MaintenanceAssetSummary = RawSchemas['MaintenanceAssetSummaryDto'];
export type MaintenanceTaskResponse = RawSchemas['MaintenanceTaskResponseDto'];
export type MaintenanceTaskListMeta = RawSchemas['MaintenanceTaskListMetaDto'];
export type MaintenanceTaskListResponse =
  RawSchemas['MaintenanceTaskListResponseDto'];
export type CreateMaintenanceTaskRequest =
  RawSchemas['CreateMaintenanceTaskDto'];
export type UpdateMaintenanceTaskRequest =
  RawSchemas['UpdateMaintenanceTaskDto'];
export type ListMaintenanceTasksQuery = NonNullable<
  operations['MaintenanceController_findAll']['parameters']['query']
>;

// Dashboard operativo (SPEC 18)
export type DashboardScope = DashboardResponse['scope'];
export type DashboardOrganizationsSummary =
  RawSchemas['DashboardOrganizationsSummaryDto'];
export type DashboardAssetsSummary = RawSchemas['DashboardAssetsSummaryDto'];
export type DashboardAssetsByStatus = RawSchemas['DashboardAssetsByStatusDto'];
export type DashboardAssetsByCategory =
  RawSchemas['DashboardAssetsByCategoryDto'];
export type DashboardTicketsSummary = RawSchemas['DashboardTicketsSummaryDto'];
export type DashboardTicketsByStatus =
  RawSchemas['DashboardTicketsByStatusDto'];
export type DashboardTicketsByPriority =
  RawSchemas['DashboardTicketsByPriorityDto'];
export type DashboardMaintenanceSummary =
  RawSchemas['DashboardMaintenanceSummaryDto'];
export type DashboardMaintenanceByStatus =
  RawSchemas['DashboardMaintenanceByStatusDto'];
export type DashboardMaintenanceByPriority =
  RawSchemas['DashboardMaintenanceByPriorityDto'];
export type GetDashboardQuery = NonNullable<
  operations['DashboardController_getSummary']['parameters']['query']
>;

// Auditoría (SPEC 19)
export type AuditLogActorSummary = RawSchemas['AuditLogActorSummaryDto'];
export type AuditLogOrganizationSummary =
  RawSchemas['AuditLogOrganizationSummaryDto'];
export type AuditLogResponse = RawSchemas['AuditLogResponseDto'];
export type AuditLogListMeta = RawSchemas['AuditLogListMetaDto'];
export type AuditLogListResponse = RawSchemas['AuditLogListResponseDto'];
export type ListAuditLogsQuery = NonNullable<
  operations['AuditController_findAll']['parameters']['query']
>;

// Perfil propio (SPEC 20)
export type UpdateProfileRequest = RawSchemas['UpdateProfileDto'];
export type UpdateProfileResponse = RawSchemas['UpdateProfileResponseDto'];
export type ChangePasswordRequest = RawSchemas['ChangePasswordDto'];
