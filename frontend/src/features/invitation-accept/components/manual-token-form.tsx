import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  manualTokenSchema,
  type ManualTokenFormValues,
} from '../schemas/token-schema';

export interface ManualTokenFormProps {
  onSubmitToken: (token: string) => void;
}

export function ManualTokenForm({ onSubmitToken }: ManualTokenFormProps) {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ManualTokenFormValues>({
    resolver: zodResolver(manualTokenSchema),
    defaultValues: {
      token: '',
    },
  });

  return (
    <form
      noValidate
      onSubmit={handleSubmit((values) => onSubmitToken(values.token))}
      className="space-y-4"
    >
      <div className="space-y-1.5">
        <Label htmlFor="invitation-token-input">Token de invitación</Label>
        <Input
          id="invitation-token-input"
          type="text"
          autoComplete="off"
          spellCheck={false}
          placeholder="Pegá el token de 43 caracteres"
          aria-invalid={errors.token ? true : undefined}
          className="font-mono text-xs"
          {...register('token')}
        />
        {errors.token?.message ? (
          <p className="text-xs font-medium text-destructive" role="alert">
            {errors.token.message}
          </p>
        ) : null}
      </div>

      <Button type="submit" className="w-full">
        Validar invitación
      </Button>
    </form>
  );
}
