import { ShieldCheck, Activity, Building2 } from 'lucide-react';
import { LoginForm } from '@/features/auth/components/login-form';

export function LoginPage() {
  return (
    <div className="grid min-h-screen grid-cols-1 bg-bg-surface lg:grid-cols-2">
      {/* Panel izquierdo: formulario de autenticación */}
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
              Iniciar sesión
            </h1>
            <p className="text-sm text-text-secondary">
              Accedé a la consola de gestión de tu organización.
            </p>
          </div>

          <LoginForm />
        </main>

        <footer className="text-xs text-text-secondary">
          © {new Date().getFullYear()} NexoIT · Plataforma MSP
        </footer>
      </div>

      {/* Panel derecho: identidad institucional (solo escritorio) */}
      <aside
        aria-label="Información de la plataforma NexoIT"
        className="relative hidden flex-col justify-between overflow-hidden bg-[#0f172a] p-12 text-slate-100 lg:flex"
      >
        {/* Cuadrícula y nodos de red decorativos */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern
              id="nexoit-login-grid"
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
          <rect width="100%" height="100%" fill="url(#nexoit-login-grid)" />
          <g stroke="#60a5fa" strokeWidth="1" strokeOpacity="0.45" fill="none">
            <line x1="12%" y1="14%" x2="48%" y2="24%" />
            <line x1="48%" y1="24%" x2="82%" y2="12%" />
            <line x1="48%" y1="24%" x2="36%" y2="52%" />
            <line x1="82%" y1="12%" x2="76%" y2="48%" />
            <line x1="36%" y1="52%" x2="76%" y2="48%" />
            <line x1="36%" y1="52%" x2="22%" y2="86%" />
            <line x1="76%" y1="48%" x2="68%" y2="88%" />
          </g>
          <g fill="#93c5fd">
            <circle cx="12%" cy="14%" r="3" />
            <circle cx="48%" cy="24%" r="4" />
            <circle cx="82%" cy="12%" r="3" />
            <circle cx="36%" cy="52%" r="3.5" />
            <circle cx="76%" cy="48%" r="3" />
            <circle cx="22%" cy="86%" r="3" />
            <circle cx="68%" cy="88%" r="3" />
          </g>
        </svg>

        <div className="relative z-10">
          <span className="inline-flex items-center gap-2 rounded-full border border-slate-700 bg-slate-900/80 px-3 py-1 text-xs font-medium text-slate-200">
            <span className="size-1.5 rounded-full bg-emerald-400" />
            Plataforma MSP · Multi-organización
          </span>
        </div>

        <div className="relative z-10 max-w-md space-y-6">
          <div className="space-y-3">
            <h2 className="text-3xl leading-tight font-semibold tracking-tight text-white">
              Toda la operación IT de tus clientes, en una sola consola.
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Administración centralizada y segura de inventario IT, tickets de
              soporte, mantenimiento y auditoría por organización.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4 border-t border-slate-800 pt-6">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Building2
                  className="size-3.5 text-blue-400"
                  aria-hidden="true"
                />
                <span>Multi-tenant</span>
              </div>
              <p className="text-xs text-slate-400">
                Aislamiento estricto por empresa cliente.
              </p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <Activity
                  className="size-3.5 text-blue-400"
                  aria-hidden="true"
                />
                <span>Operación MSP</span>
              </div>
              <p className="text-xs text-slate-400">
                Activos, tickets y mantenimientos en orden.
              </p>
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                <ShieldCheck
                  className="size-3.5 text-blue-400"
                  aria-hidden="true"
                />
                <span>Trazabilidad</span>
              </div>
              <p className="text-xs text-slate-400">
                Control de acceso RBAC y auditoría.
              </p>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-slate-400">
          Acceso restringido a usuarios autorizados
        </div>
      </aside>
    </div>
  );
}
