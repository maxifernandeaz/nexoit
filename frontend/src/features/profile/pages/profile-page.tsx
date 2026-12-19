import { AlertCircleIcon } from 'lucide-react';
import { PageHeader } from '@/components/shared/page-header';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { useAuthStore } from '@/stores/auth.store';
import { ChangePasswordCard } from '../components/change-password-card';
import { ProfileDetailsCard } from '../components/profile-details-card';
import { ProfileOrganizationCard } from '../components/profile-organization-card';
import { useProfileSession } from '../hooks/use-profile';

export function ProfilePage() {
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);
  const organizations = useAuthStore((state) => state.organizations);
  const profileSession = useProfileSession();

  if (!user) {
    return null;
  }

  return (
    <section className="space-y-6">
      <PageHeader
        title="Mi perfil"
        description="Consultá y actualizá los datos de tu cuenta y tu contexto de organización."
      />

      {profileSession.isError ? (
        <Alert variant="destructive">
          <AlertCircleIcon className="size-4" aria-hidden="true" />
          <AlertTitle>No pudimos actualizar tu perfil</AlertTitle>
          <AlertDescription className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>
              {formatApiErrorMessage(
                profileSession.error,
                'No pudimos sincronizar tus datos con el servidor.',
              )}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={profileSession.isFetching}
              onClick={() => void profileSession.refetch()}
            >
              Reintentar
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <ProfileDetailsCard
            user={user}
            activeOrganization={activeOrganization}
          />
          <ProfileOrganizationCard
            user={user}
            activeOrganization={activeOrganization}
            organizations={organizations}
          />
        </div>
        <ChangePasswordCard user={user} />
      </div>
    </section>
  );
}
