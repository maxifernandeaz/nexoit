import { AlertCircle, Info, Loader2, RefreshCw } from 'lucide-react';
import { Link } from 'react-router';
import { ROUTE_PATHS } from '@/app/router/route-paths';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useAuthStore } from '@/stores/auth.store';
import { ExistingAccountForm } from '../components/existing-account-form';
import { InvitationAcceptedCard } from '../components/invitation-accepted-card';
import { InvitationSummaryCard } from '../components/invitation-summary-card';
import { ManualTokenForm } from '../components/manual-token-form';
import { NewAccountForm } from '../components/new-account-form';
import { useInvitationAcceptFlow } from '../hooks/use-invitation-accept-flow';

export function InvitationAcceptPage() {
  const authStatus = useAuthStore((state) => state.status);
  const sessionUser = useAuthStore((state) => state.user);
  const {
    step,
    preview,
    previewError,
    acceptError,
    switchedToExistingNotice,
    passwordClearVersion,
    isPreviewPending,
    isAcceptPending,
    submitManualToken,
    resetToken,
    retryPreview,
    submitAccept,
  } = useInvitationAcceptFlow();

  const hasOpenSession =
    authStatus === 'authenticated' || authStatus === 'pending_organization';
  const sessionEmail = sessionUser?.email?.trim() ?? '';
  const hasDifferentSessionEmail =
    hasOpenSession &&
    sessionEmail.length > 0 &&
    preview !== null &&
    sessionEmail.toLowerCase() !== preview.email.trim().toLowerCase();

  return (
    <div className="grid min-h-screen grid-cols-1 bg-bg-surface lg:grid-cols-2">
      <div className="flex flex-col justify-between bg-bg-surface px-6 py-8 sm:px-12 lg:px-16">
        <header className="flex items-center gap-2.5">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground shadow-xs">
            N
          </div>
          <span className="text-lg font-semibold tracking-tight text-text-primary">
            NexoIT
          </span>
        </header>

        <main className="mx-auto my-auto w-full max-w-sm py-12">
          <div className="mb-7 space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight text-text-primary">
              Aceptar invitación
            </h1>
            <p className="text-sm text-text-secondary">
              Validá tu invitación para sumarte a la organización.
            </p>
          </div>

          {step === 'missing_token' ? (
            <ManualTokenForm onSubmitToken={submitManualToken} />
          ) : null}

          {step === 'invalid_token' ? (
            <div className="space-y-4">
              <Alert variant="destructive">
                <AlertCircle className="size-4" aria-hidden="true" />
                <AlertTitle>Token inválido</AlertTitle>
                <AlertDescription>
                  El formato del token de invitación no es válido.
                </AlertDescription>
              </Alert>

              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={resetToken}
              >
                Ingresar otro token
              </Button>
            </div>
          ) : null}

          {step === 'validating' ? (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-col items-center gap-3 rounded-lg border border-border bg-bg-canvas py-10 text-center"
            >
              <Loader2
                className="size-7 animate-spin text-ring"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-text-secondary">
                Validando invitación...
              </p>
            </div>
          ) : null}

          {step === 'preview_error' && previewError ? (
            <div className="space-y-4">
              <Alert variant="destructive">
                <AlertCircle className="size-4" aria-hidden="true" />
                <AlertTitle>No pudimos validar la invitación</AlertTitle>
                <AlertDescription>{previewError.message}</AlertDescription>
              </Alert>

              <div className="flex flex-col gap-2">
                {previewError.kind !== 'not_found' ? (
                  <Button
                    type="button"
                    onClick={retryPreview}
                    disabled={isPreviewPending}
                    className="w-full"
                  >
                    <RefreshCw
                      className={
                        isPreviewPending ? 'size-4 animate-spin' : 'size-4'
                      }
                      aria-hidden="true"
                    />
                    Reintentar
                  </Button>
                ) : null}

                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={resetToken}
                >
                  Ingresar otro token
                </Button>
              </div>
            </div>
          ) : null}

          {step === 'valid' && preview ? (
            <div className="space-y-5">
              <InvitationSummaryCard preview={preview} />

              {hasDifferentSessionEmail ? (
                <Alert variant="warning">
                  <Info className="size-4" aria-hidden="true" />
                  <AlertTitle>Sesión activa con otro email</AlertTitle>
                  <AlertDescription>
                    {`Tenés la sesión de ${sessionEmail} y esta invitación es para ${preview.email}`}
                  </AlertDescription>
                </Alert>
              ) : null}

              {switchedToExistingNotice ? (
                <Alert variant="warning">
                  <Info className="size-4" aria-hidden="true" />
                  <AlertTitle>Cuenta existente detectada</AlertTitle>
                  <AlertDescription>
                    {switchedToExistingNotice}
                  </AlertDescription>
                </Alert>
              ) : null}

              {acceptError && acceptError.kind !== 'invalid_credentials' ? (
                <Alert variant="destructive">
                  <AlertCircle className="size-4" aria-hidden="true" />
                  <AlertTitle>
                    {acceptError.kind === 'uncertain'
                      ? 'Error de confirmación'
                      : 'No pudimos aceptar la invitación'}
                  </AlertTitle>
                  <AlertDescription className="space-y-2">
                    {acceptError.kind === 'not_found' ? (
                      <>
                        <p>{acceptError.message}</p>
                        <p>Si ya la habías enviado, probá iniciar sesión.</p>
                      </>
                    ) : acceptError.messages.length > 1 ? (
                      <ul className="list-disc pl-4">
                        {acceptError.messages.map((msg) => (
                          <li key={msg}>{msg}</li>
                        ))}
                      </ul>
                    ) : (
                      <p>{acceptError.message}</p>
                    )}

                    {acceptError.kind === 'not_found' ||
                    acceptError.kind === 'conflict' ? (
                      <div className="pt-1 flex flex-wrap gap-2">
                        <Button asChild size="sm" variant="outline">
                          <Link to={ROUTE_PATHS.LOGIN}>
                            Ir a iniciar sesión
                          </Link>
                        </Button>
                        {acceptError.kind === 'not_found' ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={resetToken}
                          >
                            Ingresar otro token
                          </Button>
                        ) : null}
                      </div>
                    ) : null}
                  </AlertDescription>
                </Alert>
              ) : null}

              {preview.existingUser ? (
                <ExistingAccountForm
                  isSubmitting={isAcceptPending}
                  passwordClearVersion={passwordClearVersion}
                  serverPasswordError={
                    acceptError?.kind === 'invalid_credentials'
                      ? acceptError.message
                      : null
                  }
                  onSubmit={async (values) => {
                    await submitAccept(values);
                  }}
                />
              ) : (
                <NewAccountForm
                  email={preview.email}
                  isSubmitting={isAcceptPending}
                  passwordClearVersion={passwordClearVersion}
                  onSubmit={async (values) => {
                    await submitAccept(values);
                  }}
                />
              )}
            </div>
          ) : null}

          {step === 'accepted' && preview ? (
            <InvitationAcceptedCard
              organizationName={preview.organizationName}
            />
          ) : null}
        </main>

        <footer className="text-xs text-text-secondary">
          © {new Date().getFullYear()} NexoIT · Plataforma MSP
        </footer>
      </div>

      <aside
        aria-label="Información de la plataforma NexoIT"
        className="relative hidden flex-col justify-between overflow-hidden bg-[#0f172a] p-12 text-slate-100 lg:flex"
      >
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern
              id="nexoit-invitation-grid"
              width="40"
              height="40"
              patternUnits="userSpaceOnUse"
            >
              <path
                d="M 40 0 L 0 0 0 40"
                fill="none"
                stroke="#334155"
                strokeWidth="1"
              />
            </pattern>
          </defs>
          <rect
            width="100%"
            height="100%"
            fill="url(#nexoit-invitation-grid)"
          />
        </svg>

        <div className="relative z-10 max-w-md space-y-3">
          <p className="text-xs font-semibold uppercase tracking-widest text-blue-400">
            Acceso por invitación
          </p>
          <h2 className="text-2xl font-semibold tracking-tight text-white">
            Sumate al espacio de trabajo de tu organización
          </h2>
          <p className="text-sm leading-relaxed text-slate-300">
            Verificá los datos de tu invitación y completá el acceso para
            comenzar a operar en NexoIT.
          </p>
        </div>

        <p className="relative z-10 text-xs text-slate-400">
          Acceso protegido por invitación de un solo uso.
        </p>
      </aside>
    </div>
  );
}
