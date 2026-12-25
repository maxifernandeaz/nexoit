import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircleIcon } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { isApiError } from '@/api/error-normalizer';
import type { MembershipRole } from '@/api/generated';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { getCurrentScopeKey, queryKeys } from '@/lib/query-keys';
import { formatRoleLabel } from '@/lib/role-labels';
import { useCreateInvitation } from '../hooks/use-invitations';
import {
  createInvitationSchema,
  type CreateInvitationFormValues,
} from '../schemas/invitation-schema';
import type { CreateInvitationResponse } from '@/api/generated';

export interface InvitationCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organization: TargetOrganizationContext | null;
  roleOptions: readonly MembershipRole[];
  onCreated: (response: CreateInvitationResponse) => void;
}

export function InvitationCreateDialog({
  open,
  onOpenChange,
  organization,
  roleOptions,
  onCreated,
}: InvitationCreateDialogProps) {
  if (!open || !organization) {
    return null;
  }

  return (
    <InvitationCreateDialogContent
      key={organization.id}
      onOpenChange={onOpenChange}
      organization={organization}
      roleOptions={roleOptions}
      onCreated={onCreated}
    />
  );
}

function InvitationCreateDialogContent({
  onOpenChange,
  organization,
  roleOptions,
  onCreated,
}: Omit<InvitationCreateDialogProps, 'open'> & {
  organization: TargetOrganizationContext;
}) {
  const createMutation = useCreateInvitation();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CreateInvitationFormValues>({
    resolver: zodResolver(createInvitationSchema),
    defaultValues: {
      email: '',
      role: roleOptions[0] ?? 'CLIENT_USER',
    },
  });

  const isPending = isSubmitting || createMutation.isPending;

  const onSubmit = async (values: CreateInvitationFormValues) => {
    setFormError(null);

    try {
      const result = await createMutation.mutateAsync({
        organizationId: organization.id,
        email: values.email,
        role: values.role,
      });
      toast.success('Invitación creada correctamente');
      onOpenChange(false);
      onCreated(result);
    } catch (error) {
      if (isApiError(error) && error.status === 404) {
        toast.error(error.message || 'Organización no encontrada');
        await queryClient.invalidateQueries({
          queryKey: queryKeys.invitations.all(getCurrentScopeKey()),
        });
        onOpenChange(false);
        return;
      }

      setFormError(formatApiErrorMessage(error));
    }
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nueva invitación</DialogTitle>
          <DialogDescription>
            Creá una invitación para un usuario en {organization.name}. Se
            generará un token que se muestra una única vez.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={handleSubmit(onSubmit)}
          className="space-y-4"
          noValidate
        >
          {formError && (
            <Alert variant="destructive">
              <AlertCircleIcon className="size-4" />
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="invitation-email">Correo electrónico</Label>
            <Input
              id="invitation-email"
              type="email"
              autoComplete="email"
              disabled={isPending}
              placeholder="usuario@empresa.com"
              aria-invalid={Boolean(errors.email)}
              aria-describedby={
                errors.email ? 'invitation-email-error' : undefined
              }
              {...register('email')}
            />
            {errors.email && (
              <p
                id="invitation-email-error"
                role="alert"
                className="text-destructive text-xs font-medium"
              >
                {errors.email.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="invitation-role">Rol</Label>
            <select
              id="invitation-role"
              disabled={isPending}
              aria-invalid={Boolean(errors.role)}
              aria-describedby={
                errors.role ? 'invitation-role-error' : undefined
              }
              className="border-input bg-bg-surface text-text-primary focus-visible:outline-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
              {...register('role')}
            >
              {roleOptions.map((option) => (
                <option key={option} value={option}>
                  {formatRoleLabel(option)}
                </option>
              ))}
            </select>
            {errors.role && (
              <p
                id="invitation-role-error"
                role="alert"
                className="text-destructive text-xs font-medium"
              >
                {errors.role.message}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? 'Creando...' : 'Crear invitación'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
