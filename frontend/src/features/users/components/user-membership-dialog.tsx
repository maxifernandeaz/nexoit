import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircleIcon } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { isApiError } from '@/api/error-normalizer';
import type { MembershipRole, UserMemberResponse } from '@/api/generated';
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
import { Label } from '@/components/ui/label';
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { getCurrentScopeKey, queryKeys } from '@/lib/query-keys';
import { formatRoleLabel } from '@/lib/role-labels';
import { useUpdateUserMembership } from '../hooks/use-users';
import {
  updateMembershipSchema,
  type UpdateMembershipFormValues,
} from '../schemas/membership-schema';
import type { UpdateMembershipPayload } from '../api/users-api';

export interface UserMembershipDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  member: UserMemberResponse | null;
  organization: TargetOrganizationContext | null;
  roleOptions: readonly MembershipRole[];
}

export function UserMembershipDialog({
  open,
  onOpenChange,
  member,
  organization,
  roleOptions,
}: UserMembershipDialogProps) {
  if (!open || !member || !organization) {
    return null;
  }

  return (
    <UserMembershipDialogContent
      key={member.id}
      onOpenChange={onOpenChange}
      member={member}
      organization={organization}
      roleOptions={roleOptions}
    />
  );
}

function UserMembershipDialogContent({
  onOpenChange,
  member,
  organization,
  roleOptions,
}: Omit<UserMembershipDialogProps, 'open'> & {
  member: UserMemberResponse;
  organization: TargetOrganizationContext;
}) {
  const queryClient = useQueryClient();
  const updateMutation = useUpdateUserMembership();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { isDirty, isSubmitting },
  } = useForm<UpdateMembershipFormValues>({
    resolver: zodResolver(updateMembershipSchema),
    defaultValues: {
      role: member.membership.role,
      isActive: member.membership.isActive,
    },
  });

  const isPending = isSubmitting || updateMutation.isPending;

  const onSubmit = async (values: UpdateMembershipFormValues) => {
    setFormError(null);

    const payload: UpdateMembershipPayload = {
      organizationId: organization.id,
    };
    if (values.role !== member.membership.role) {
      payload.role = values.role;
    }
    if (values.isActive !== member.membership.isActive) {
      payload.isActive = values.isActive;
    }

    if (payload.role === undefined && payload.isActive === undefined) {
      return;
    }

    try {
      await updateMutation.mutateAsync({ id: member.id, payload });
      toast.success('Membresía actualizada correctamente');
      onOpenChange(false);
    } catch (error) {
      if (isApiError(error) && error.status === 404) {
        toast.error(error.message || 'Usuario no encontrado');
        await queryClient.invalidateQueries({
          queryKey: queryKeys.users.all(getCurrentScopeKey()),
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
          <DialogTitle>Editar membresía</DialogTitle>
          <DialogDescription>
            Actualizá el rol y el estado de la membresía de {member.fullName} (
            {member.email}) en la organización seleccionada.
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
            <Label htmlFor="membership-role">Rol</Label>
            <select
              id="membership-role"
              disabled={isPending}
              className="border-input bg-bg-surface text-text-primary focus-visible:outline-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
              {...register('role')}
            >
              {roleOptions.map((option) => (
                <option key={option} value={option}>
                  {formatRoleLabel(option)}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <input
              id="membership-is-active"
              type="checkbox"
              disabled={isPending}
              className="border-input text-primary focus-visible:outline-ring size-4 rounded border accent-current"
              {...register('isActive')}
            />
            <Label htmlFor="membership-is-active">Membresía activa</Label>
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
            <Button type="submit" disabled={isPending || !isDirty}>
              {isPending ? 'Guardando...' : 'Guardar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
