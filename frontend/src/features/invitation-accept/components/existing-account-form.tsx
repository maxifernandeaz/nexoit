import { useEffect } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  existingAccountSchema,
  type ExistingAccountFormValues,
} from '../schemas/existing-account-schema';

export interface ExistingAccountFormProps {
  isSubmitting: boolean;
  passwordClearVersion: number;
  serverPasswordError?: string | null;
  onSubmit: (values: { password: string }) => Promise<void>;
}

export function ExistingAccountForm({
  isSubmitting,
  passwordClearVersion,
  serverPasswordError,
  onSubmit,
}: ExistingAccountFormProps) {
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<ExistingAccountFormValues>({
    resolver: zodResolver(existingAccountSchema),
    defaultValues: {
      password: '',
    },
  });

  useEffect(() => {
    if (passwordClearVersion === 0) {
      return;
    }
    setValue('password', '');
  }, [passwordClearVersion, setValue]);

  const passwordErrorMessage =
    errors.password?.message ?? serverPasswordError ?? null;

  return (
    <form
      noValidate
      onSubmit={handleSubmit(async (values) => {
        await onSubmit({ password: values.password });
      })}
      className="space-y-4"
    >
      <div className="space-y-1.5">
        <Label htmlFor="accept-existing-password">Contraseña actual</Label>
        <Input
          id="accept-existing-password"
          type="password"
          autoComplete="current-password"
          disabled={isSubmitting}
          aria-invalid={passwordErrorMessage ? true : undefined}
          placeholder="Ingresá tu contraseña actual"
          {...register('password')}
        />
        {passwordErrorMessage ? (
          <p className="text-xs font-medium text-destructive" role="alert">
            {passwordErrorMessage}
          </p>
        ) : null}
      </div>

      <Button type="submit" disabled={isSubmitting} className="w-full">
        {isSubmitting ? (
          <>
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Aceptando invitación...
          </>
        ) : (
          'Aceptar invitación'
        )}
      </Button>
    </form>
  );
}
