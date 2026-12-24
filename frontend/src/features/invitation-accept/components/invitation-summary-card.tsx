import { Building2, CalendarClock, Mail, ShieldCheck } from 'lucide-react';
import type { InvitationPreviewResponse } from '@/api/generated';
import { formatRoleLabel } from '@/lib/role-labels';

export interface InvitationSummaryCardProps {
  preview: InvitationPreviewResponse;
}

function formatExpirationDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }

  return new Intl.DateTimeFormat('es-AR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed);
}

export function InvitationSummaryCard({ preview }: InvitationSummaryCardProps) {
  return (
    <div className="rounded-lg border border-border bg-bg-canvas p-4 text-sm">
      <dl className="space-y-2.5">
        <div className="flex items-start justify-between gap-3">
          <dt className="flex items-center gap-1.5 text-text-secondary">
            <Building2 className="size-4 shrink-0" aria-hidden="true" />
            <span>Organización</span>
          </dt>
          <dd className="text-right font-medium text-text-primary">
            {preview.organizationName}
          </dd>
        </div>

        <div className="flex items-start justify-between gap-3">
          <dt className="flex items-center gap-1.5 text-text-secondary">
            <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
            <span>Rol asignado</span>
          </dt>
          <dd className="text-right font-medium text-text-primary">
            {formatRoleLabel(preview.role)}
          </dd>
        </div>

        <div className="flex items-start justify-between gap-3">
          <dt className="flex items-center gap-1.5 text-text-secondary">
            <Mail className="size-4 shrink-0" aria-hidden="true" />
            <span>Email invitado</span>
          </dt>
          <dd className="text-right font-medium text-text-primary">
            {preview.email}
          </dd>
        </div>

        <div className="flex items-start justify-between gap-3">
          <dt className="flex items-center gap-1.5 text-text-secondary">
            <CalendarClock className="size-4 shrink-0" aria-hidden="true" />
            <span>Vence</span>
          </dt>
          <dd className="text-right text-text-primary">
            {formatExpirationDate(preview.expiresAt)}
          </dd>
        </div>
      </dl>
    </div>
  );
}
