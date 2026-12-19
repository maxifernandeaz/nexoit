import type { OrganizationOption, UserSummary } from '@/api/generated';
import { ScopeBadge } from '@/components/layout/scope-badge';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { formatOrganizationRole } from '@/features/auth/components/org-selector-list';
import { cn } from '@/lib/utils';

export interface ProfileOrganizationCardProps {
  user: UserSummary;
  activeOrganization: OrganizationOption | null;
  organizations: OrganizationOption[];
}

export function ProfileOrganizationCard({
  user,
  activeOrganization,
  organizations,
}: ProfileOrganizationCardProps) {
  const isPlatformAdmin = user.platformRole === 'PLATFORM_ADMIN';

  return (
    <Card>
      <CardHeader>
        <CardTitle>Organización</CardTitle>
        <CardDescription>
          Contexto de organización asociado a tu cuenta.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-5">
        {isPlatformAdmin ? (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <ScopeBadge scope="PLATFORM" />
              <span className="text-text-primary font-medium">
                Administrador de Plataforma
              </span>
            </div>
            <p className="text-text-secondary text-sm">
              Tu cuenta opera a nivel de plataforma y no tiene una organización
              tenant asociada.
            </p>
          </div>
        ) : (
          <>
            {activeOrganization ? (
              <div className="space-y-2 rounded-lg border border-border bg-bg-subtle/50 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-text-primary font-semibold">
                    {activeOrganization.name}
                  </span>
                  <ScopeBadge scope={activeOrganization.type} />
                  <Badge variant="active">Activa</Badge>
                </div>
                <div className="text-text-secondary flex flex-wrap gap-x-3 gap-y-1 text-xs">
                  <span className="font-mono">{activeOrganization.slug}</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatOrganizationRole(activeOrganization.role)}</span>
                </div>
              </div>
            ) : (
              <p className="text-text-secondary text-sm">
                No tenés una organización activa en esta sesión.
              </p>
            )}

            <div className="space-y-2">
              <h3 className="text-text-primary text-sm font-medium">
                Organizaciones disponibles
              </h3>
              {organizations.length === 0 ? (
                <p className="text-text-secondary text-sm">
                  No tenés organizaciones disponibles.
                </p>
              ) : (
                <ul
                  className="space-y-2"
                  aria-label="Organizaciones disponibles"
                >
                  {organizations.map((organization) => {
                    const isActive = organization.id === activeOrganization?.id;

                    return (
                      <li
                        key={organization.id}
                        aria-current={isActive ? 'true' : undefined}
                        className={cn(
                          'rounded-lg border border-border bg-bg-surface p-3 text-sm',
                          isActive && 'border-primary bg-bg-subtle/60',
                        )}
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-text-primary font-medium">
                            {organization.name}
                          </span>
                          <ScopeBadge scope={organization.type} />
                          {isActive ? (
                            <Badge variant="active">Activa</Badge>
                          ) : null}
                        </div>
                        <div className="text-text-secondary mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                          <span className="font-mono">{organization.slug}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {formatOrganizationRole(organization.role)}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <p className="text-text-secondary text-xs">
              Para cambiar de organización activa, usá el selector del
              encabezado.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
