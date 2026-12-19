import { useEffect } from 'react';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { toast } from 'sonner';
import type {
  ChangePasswordRequest,
  SessionResponse,
  UpdateProfileRequest,
  UpdateProfileResponse,
} from '@/api/generated';
import { useLogout } from '@/features/auth/hooks/use-logout';
import {
  deriveScopeKey,
  getCurrentScopeKey,
  queryKeys,
} from '@/lib/query-keys';
import { useAuthStore } from '@/stores/auth.store';
import { profileApi } from '../api/profile-api';

function useProfileQueryContext() {
  const status = useAuthStore((state) => state.status);
  const isTransitioningContext = useAuthStore(
    (state) => state.isTransitioningContext,
  );
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const scopeKey = deriveScopeKey({ user, activeOrganization });
  const isEnabled = status === 'authenticated' && !isTransitioningContext;

  return { scopeKey, isEnabled, status, user, activeOrganization };
}

export function useProfileSession(): UseQueryResult<SessionResponse> & {
  scopeKey: string;
} {
  const { scopeKey, isEnabled } = useProfileQueryContext();
  const syncProfileSession = useAuthStore((state) => state.syncProfileSession);

  const query = useQuery({
    queryKey: queryKeys.profile.detail(scopeKey),
    queryFn: () => profileApi.getProfileSession(),
    enabled: isEnabled,
  });

  useEffect(() => {
    if (query.data) {
      syncProfileSession(query.data);
    }
  }, [query.data, syncProfileSession]);

  return Object.assign(query, { scopeKey });
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  const updateUserProfile = useAuthStore((state) => state.updateUserProfile);

  return useMutation({
    mutationFn: (payload: UpdateProfileRequest) =>
      profileApi.updateProfile(payload),
    onSuccess: (updated: UpdateProfileResponse) => {
      updateUserProfile(updated);
      const scopeKey = getCurrentScopeKey();
      queryClient.setQueryData<SessionResponse | undefined>(
        queryKeys.profile.detail(scopeKey),
        (current) =>
          current
            ? {
                ...current,
                user: {
                  ...current.user,
                  id: updated.id,
                  email: updated.email,
                  fullName: updated.fullName,
                  platformRole: updated.platformRole,
                },
              }
            : current,
      );
      toast.success('Perfil actualizado correctamente.');
    },
  });
}

export function useChangePassword() {
  const { logout } = useLogout();

  return useMutation({
    mutationFn: (payload: ChangePasswordRequest) =>
      profileApi.changePassword(payload),
    onSuccess: async () => {
      toast.success(
        'Contraseña actualizada correctamente. Se cerrará tu sesión activa.',
      );
      await logout();
    },
  });
}
