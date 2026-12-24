import { useEffect, useMemo } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  createNewAccountSchema,
  type NewAccountFormValues,
} from '../schemas/new-account-schema';

export interface NewAccountFormProps {
  email: string;
  isSubmitting: boolean;
  passwordClearVersion: number;
  onSubmit: (values: { fullName: string; password: string }) => Promise<void>;
}

export function NewAccountForm({
  email,
  isSubmitting,
  passwordClearVersion,
  onSubmit,
}: NewAccountFormProps) {
  const schema = useMemo(() => createNewAccountSchema({ email }), [email]);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<NewAccountFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      fullName: '',
      password: '',
      confirmPassword: '',
    },
  });

  useEffect(() => {
    if (passwordClearVersion === 0) {
      return;
    }
    setValue('password', '');
    setValue('confirmPassword', '');
  }, [passwordClearVersion, setValue]);

  return (
    <form
      noValidate
      onSubmit={handleSubmit(async (values) => {
        await onSubmit({
          fullName: values.fullName,
          password: values.password,
        });
      })}
      className="space-y-4"
    >
      <div className="space-y-1.5">
        <Label htmlFor="accept-full-name">Nombre completo</Label>
        <Input
          id="accept-full-name"
          type="text"
          autoComplete="name"
          disabled={isSubmitting}
          aria-invalid={errors.fullName ? true : undefined}
          placeholder="Ana García"
          {...register('fullName')}
        />
        {errors.fullName?.message ? (
          <p className="text-xs font-medium text-destructive" role="alert">
            {errors.fullName.message}
          </p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="accept-new-password">Contraseña</Label>
        <Input
          id="accept-new-password"
          type="password"
          autoComplete="new-password"
          disabled={isSubmitting}
          aria-invalid={errors.password ? true : undefined}
          placeholder="Mínimo 12 caracteres"
          {...register('password')}
        />
        {errors.password?.message ? (
          <p className="text-xs font-medium text-destructive" role="alert">
            {errors.password.message}
          </p>
        ) : (
          <p className="text-xs text-text-secondary">
            Mínimo 12 caracteres, combinando al menos 3 de: mayúsculas,
            minúsculas, números y símbolos.
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="accept-confirm-password">Confirmar contraseña</Label>
        <Input
          id="accept-confirm-password"
          type="password"
          autoComplete="new-password"
          disabled={isSubmitting}
          aria-invalid={errors.confirmPassword ? true : undefined}
          placeholder="Repetí la contraseña"
          {...register('confirmPassword')}
        />
        {errors.confirmPassword?.message ? (
          <p className="text-xs font-medium text-destructive" role="alert">
            {errors.confirmPassword.message}
          </p>
        ) : null}
      </div>

      <Button type="submit" disabled={isSubmitting} className="w-full">
        {isSubmitting ? (
          <>
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Creando cuenta...
          </>
        ) : (
          'Crear cuenta y aceptar invitación'
        )}
      </Button>
    </form>
  );
}
