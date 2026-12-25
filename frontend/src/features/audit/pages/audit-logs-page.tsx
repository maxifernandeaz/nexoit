import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AlertCircleIcon, AlertTriangleIcon } from 'lucide-react';
import { toast } from 'sonner';
import { isApiError } from '@/api/error-normalizer';
import type { AuditLogResponse } from '@/api/generated';
import { PageHeader } from '@/components/shared/page-header';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import { formatApiErrorMessage } from '@/lib/format-api-error';
import { buildPermissionContext } from '@/permissions/permissions';
import { useAuthStore } from '@/stores/auth.store';
import { AUDIT_PAGE_SIZE } from '../api/audit-api';
import { AuditLogDetailSheet } from '../components/audit-log-detail-sheet';
import { AuditLogsTable } from '../components/audit-logs-table';
import { AuditLogsToolbar } from '../components/audit-logs-toolbar';
import { useAuditLogsList } from '../hooks/use-audit-logs';
import { useAuditOrganizationFilter } from '../hooks/use-audit-organization-filter';
import {
  isValidAuditAction,
  isValidAuditEntityId,
  isValidAuditEntityType,
  isValidUuidV4,
  normalizeIsoUtcDateTime,
  validateAuditDateRange,
  validateAuditIsoDateRange,
} from '../lib/audit-formatters';

function parsePageParam(raw: string | null): number {
  if (!raw || !/^\d+$/.test(raw)) {
    return 1;
  }
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 1;
}

function parseTrimmedParam(raw: string | null): string {
  return raw ? raw.trim() : '';
}

function parseActionParam(raw: string | null): string {
  const value = parseTrimmedParam(raw);
  return isValidAuditAction(value) ? value : '';
}

function parseEntityTypeParam(raw: string | null): string {
  const value = parseTrimmedParam(raw);
  return isValidAuditEntityType(value) ? value : '';
}

function parseEntityIdParam(raw: string | null): string {
  const value = parseTrimmedParam(raw);
  return isValidAuditEntityId(value) ? value : '';
}

function parseActorUserIdParam(raw: string | null): string {
  const value = parseTrimmedParam(raw);
  return isValidUuidV4(value) ? value : '';
}

function parseIsoUtcParam(raw: string | null): string {
  const value = parseTrimmedParam(raw);
  if (!value) {
    return '';
  }
  return normalizeIsoUtcDateTime(value) ?? '';
}

export function AuditLogsPage() {
  const [searchParams, setSearchParams] = useSearchParams();

  const authStatus = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const activeOrganization = useAuthStore((state) => state.activeOrganization);

  const rawOrganizationId = searchParams.get('organizationId');
  const page = parsePageParam(searchParams.get('page'));
  const action = parseActionParam(searchParams.get('action'));
  const entityType = parseEntityTypeParam(searchParams.get('entityType'));
  const entityId = parseEntityIdParam(searchParams.get('entityId'));
  const actorUserId = parseActorUserIdParam(searchParams.get('actorUserId'));
  const from = parseIsoUtcParam(searchParams.get('from'));
  const to = parseIsoUtcParam(searchParams.get('to'));

  const [detailAuditLogId, setDetailAuditLogId] = useState<string | null>(null);
  const [dateRangeManualError, setDateRangeManualError] = useState<
    string | null
  >(null);

  const orgFilter = useAuditOrganizationFilter(rawOrganizationId);

  const sessionCtx = useMemo(
    () =>
      buildPermissionContext({
        status: authStatus,
        user,
        activeOrganization,
      }),
    [authStatus, user, activeOrganization],
  );
  const isMspAdmin = sessionCtx.role === 'MSP_ADMIN';

  const updateSearchParams = useCallback(
    (updater: (next: URLSearchParams) => void) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          updater(next);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  useEffect(() => {
    if (!orgFilter.shouldClearOrganizationParam || !rawOrganizationId) {
      return;
    }
    if (orgFilter.shouldShowInvalidOrganizationNotice) {
      toast.info(
        'La organización indicada en la URL no es válida. Se quitó el filtro.',
      );
    } else if (orgFilter.shouldShowOutOfScopeOrganizationNotice) {
      toast.info(
        'La organización indicada no está disponible o está fuera de tu alcance. Se quitó el filtro.',
      );
    } else {
      toast.info(
        'La organización indicada no está disponible. Se quitó el filtro.',
      );
    }
    updateSearchParams((next) => {
      next.delete('organizationId');
      next.delete('page');
    });
  }, [
    orgFilter.shouldClearOrganizationParam,
    orgFilter.shouldShowInvalidOrganizationNotice,
    orgFilter.shouldShowOutOfScopeOrganizationNotice,
    rawOrganizationId,
    updateSearchParams,
  ]);

  useEffect(() => {
    if (orgFilter.canSelectOrganization) {
      return;
    }
    if (!rawOrganizationId) {
      return;
    }
    updateSearchParams((next) => {
      next.delete('organizationId');
    });
  }, [orgFilter.canSelectOrganization, rawOrganizationId, updateSearchParams]);

  useEffect(() => {
    const nextDeletes = new Set<string>();

    const rawAction = searchParams.get('action');
    if (rawAction !== null && parseActionParam(rawAction) === '') {
      nextDeletes.add('action');
    }

    const rawEntityType = searchParams.get('entityType');
    if (rawEntityType !== null && parseEntityTypeParam(rawEntityType) === '') {
      nextDeletes.add('entityType');
    }

    const rawEntityId = searchParams.get('entityId');
    if (rawEntityId !== null && parseEntityIdParam(rawEntityId) === '') {
      nextDeletes.add('entityId');
    }

    const rawActorUserId = searchParams.get('actorUserId');
    if (
      rawActorUserId !== null &&
      parseActorUserIdParam(rawActorUserId) === ''
    ) {
      nextDeletes.add('actorUserId');
    }

    const rawPage = searchParams.get('page');
    if (rawPage !== null) {
      const trimmed = rawPage.trim();
      if (!/^\d+$/.test(trimmed) || Number.parseInt(trimmed, 10) < 1) {
        nextDeletes.add('page');
      }
    }

    const rawFrom = searchParams.get('from');
    const rawTo = searchParams.get('to');
    const hasFromParam = rawFrom !== null && rawFrom.trim().length > 0;
    const hasToParam = rawTo !== null && rawTo.trim().length > 0;
    const parsedFrom = parseIsoUtcParam(rawFrom);
    const parsedTo = parseIsoUtcParam(rawTo);

    if (rawFrom !== null && !hasFromParam) {
      nextDeletes.add('from');
    }
    if (rawTo !== null && !hasToParam) {
      nextDeletes.add('to');
    }
    if (hasFromParam && !parsedFrom) {
      nextDeletes.add('from');
    }
    if (hasToParam && !parsedTo) {
      nextDeletes.add('to');
    }

    const hasValidFrom = parsedFrom.length > 0;
    const hasValidTo = parsedTo.length > 0;
    if (hasValidFrom !== hasValidTo) {
      if (hasValidFrom) nextDeletes.add('from');
      if (hasValidTo) nextDeletes.add('to');
    } else if (hasValidFrom && hasValidTo) {
      const validation = validateAuditIsoDateRange(parsedFrom, parsedTo);
      if (!validation.ok) {
        nextDeletes.add('from');
        nextDeletes.add('to');
      }
    }

    if (nextDeletes.size === 0) {
      return;
    }

    updateSearchParams((next) => {
      for (const key of nextDeletes) {
        next.delete(key);
      }
    });
  }, [searchParams, updateSearchParams]);

  const effectiveDateRange = useMemo(() => {
    if (!from && !to) {
      return {
        from: undefined as string | undefined,
        to: undefined as string | undefined,
        error: null as string | null,
      };
    }
    if ((from && !to) || (!from && to)) {
      return {
        from: undefined,
        to: undefined,
        error:
          'El rango de fechas indicado en la URL está incompleto y no se aplicó.',
      };
    }
    const validation = validateAuditIsoDateRange(from, to);
    if (!validation.ok) {
      return {
        from: undefined,
        to: undefined,
        error: `El rango de fechas indicado en la URL no es válido y no se aplicó. ${validation.error}`,
      };
    }
    return { from: validation.from, to: validation.to, error: null };
  }, [from, to]);

  const dateRangeError = dateRangeManualError ?? effectiveDateRange.error;

  const listParams = useMemo(() => {
    const params: {
      page: number;
      limit: number;
      organizationId?: string;
      actorUserId?: string;
      action?: string;
      entityType?: string;
      entityId?: string;
      from?: string;
      to?: string;
    } = {
      page,
      limit: AUDIT_PAGE_SIZE,
    };

    if (orgFilter.selectedOrganizationIdForQuery) {
      params.organizationId = orgFilter.selectedOrganizationIdForQuery;
    }
    if (actorUserId) {
      params.actorUserId = actorUserId;
    }
    if (action) {
      params.action = action;
    }
    if (entityType) {
      params.entityType = entityType;
    }
    if (entityId) {
      params.entityId = entityId;
    }
    if (effectiveDateRange.from && effectiveDateRange.to) {
      params.from = effectiveDateRange.from;
      params.to = effectiveDateRange.to;
    }

    return params;
  }, [
    page,
    orgFilter.selectedOrganizationIdForQuery,
    actorUserId,
    action,
    entityType,
    entityId,
    effectiveDateRange.from,
    effectiveDateRange.to,
  ]);

  const canQuery =
    !orgFilter.isResolving &&
    !orgFilter.isError &&
    !orgFilter.shouldClearOrganizationParam;

  const auditLogsQuery = useAuditLogsList(listParams, canQuery);

  useEffect(() => {
    if (!orgFilter.canSelectOrganization) {
      return;
    }
    const selectedOrgId = orgFilter.selectedOrganizationIdForQuery;
    if (!selectedOrgId) {
      return;
    }
    if (!auditLogsQuery.isError) {
      return;
    }
    if (
      !isApiError(auditLogsQuery.error) ||
      auditLogsQuery.error.status !== 404
    ) {
      return;
    }
    if (orgFilter.shouldClearOrganizationParam) {
      return;
    }
    toast.info(
      'La organización seleccionada no está disponible. Se quitó el filtro.',
    );
    updateSearchParams((next) => {
      next.delete('organizationId');
      next.delete('page');
    });
  }, [
    auditLogsQuery.isError,
    auditLogsQuery.error,
    orgFilter.canSelectOrganization,
    orgFilter.selectedOrganizationIdForQuery,
    orgFilter.shouldClearOrganizationParam,
    updateSearchParams,
  ]);

  const handlePageChange = useCallback(
    (nextPage: number) => {
      const safePage = nextPage >= 1 ? Math.floor(nextPage) : 1;
      updateSearchParams((next) => {
        if (safePage <= 1) {
          next.delete('page');
        } else {
          next.set('page', String(safePage));
        }
      });
    },
    [updateSearchParams],
  );

  const handleResetToFirstPage = useCallback(() => {
    handlePageChange(1);
  }, [handlePageChange]);

  const handleOrganizationSelect = useCallback(
    (organization: TargetOrganizationContext) => {
      updateSearchParams((next) => {
        next.set('organizationId', organization.id);
        next.delete('page');
      });
    },
    [updateSearchParams],
  );

  const handleClearOrganization = useCallback(() => {
    updateSearchParams((next) => {
      next.delete('organizationId');
      next.delete('page');
    });
  }, [updateSearchParams]);

  const handleActionChange = useCallback(
    (value: string) => {
      updateSearchParams((next) => {
        if (value) {
          next.set('action', value);
        } else {
          next.delete('action');
        }
        next.delete('page');
      });
    },
    [updateSearchParams],
  );

  const handleEntityTypeChange = useCallback(
    (value: string) => {
      updateSearchParams((next) => {
        if (value) {
          next.set('entityType', value);
        } else {
          next.delete('entityType');
        }
        next.delete('page');
      });
    },
    [updateSearchParams],
  );

  const handleEntityIdChange = useCallback(
    (value: string) => {
      updateSearchParams((next) => {
        if (value) {
          next.set('entityId', value);
        } else {
          next.delete('entityId');
        }
        next.delete('page');
      });
    },
    [updateSearchParams],
  );

  const handleActorUserIdChange = useCallback(
    (value: string) => {
      updateSearchParams((next) => {
        if (value) {
          next.set('actorUserId', value);
        } else {
          next.delete('actorUserId');
        }
        next.delete('page');
      });
    },
    [updateSearchParams],
  );

  const handleDateRangeChange = useCallback(
    (nextFromLocal: string, nextToLocal: string) => {
      if (!nextFromLocal && !nextToLocal) {
        setDateRangeManualError(null);
        updateSearchParams((next) => {
          next.delete('from');
          next.delete('to');
          next.delete('page');
        });
        return;
      }

      if (!nextFromLocal || !nextToLocal) {
        setDateRangeManualError(
          'Seleccioná ambas fechas (Desde y Hasta) para filtrar por rango. Se mantiene el rango aplicado anteriormente.',
        );
        return;
      }

      const validation = validateAuditDateRange(nextFromLocal, nextToLocal);
      if (!validation.ok) {
        const baseError = validation.error ?? 'Rango de fechas inválido.';
        setDateRangeManualError(
          `${baseError} Se mantiene el rango aplicado anteriormente.`,
        );
        return;
      }

      setDateRangeManualError(null);
      updateSearchParams((next) => {
        next.set('from', validation.from);
        next.set('to', validation.to);
        next.delete('page');
      });
    },
    [updateSearchParams],
  );

  const handleResetFilters = useCallback(() => {
    setDateRangeManualError(null);
    setSearchParams(new URLSearchParams(), { replace: true });
  }, [setSearchParams]);

  const handleViewDetail = useCallback((item: AuditLogResponse) => {
    setDetailAuditLogId(item.id);
  }, []);

  const handleFilterByEntityId = useCallback(
    (value: string) => {
      handleEntityIdChange(value);
    },
    [handleEntityIdChange],
  );

  const handleFilterByActorUserId = useCallback(
    (value: string) => {
      handleActorUserIdChange(value);
    },
    [handleActorUserIdChange],
  );

  const hasActiveFilters = Boolean(
    orgFilter.selectedOrganizationIdForQuery ||
    action ||
    entityType ||
    entityId ||
    actorUserId ||
    from ||
    to,
  );

  const subtitle = orgFilter.isMspSession
    ? 'Consultá el registro inmutable de eventos de tu MSP y de sus empresas cliente.'
    : 'Consultá el registro inmutable de eventos de tu organización.';

  return (
    <section className="space-y-6">
      <PageHeader title="Auditoría" description={subtitle} />

      {orgFilter.isError ? (
        <Alert variant="destructive">
          <AlertCircleIcon className="size-4" />
          <AlertTitle>
            No pudimos resolver la organización seleccionada
          </AlertTitle>
          <AlertDescription className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <span>{formatApiErrorMessage(orgFilter.error)}</span>
            <Button variant="outline" size="sm" onClick={orgFilter.retry}>
              Reintentar
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {!orgFilter.isError && orgFilter.isResolving ? (
        <Alert className="border-border bg-bg-subtle text-text-secondary">
          <AlertTriangleIcon className="size-4" />
          <AlertTitle>Resolviendo organización</AlertTitle>
          <AlertDescription>
            Estamos validando la organización seleccionada antes de cargar la
            auditoría.
          </AlertDescription>
        </Alert>
      ) : null}

      <AuditLogsToolbar
        isMspSession={orgFilter.isMspSession}
        isMspAdmin={orgFilter.isMspAdmin}
        selectedOrganization={orgFilter.selectedOrganization}
        selectedOrganizationIdForQuery={
          orgFilter.selectedOrganizationIdForQuery
        }
        isResolvingOrganization={orgFilter.isResolving}
        onOrganizationSelect={handleOrganizationSelect}
        onClearOrganization={handleClearOrganization}
        action={action}
        onActionChange={handleActionChange}
        entityType={entityType}
        onEntityTypeChange={handleEntityTypeChange}
        entityId={entityId}
        onEntityIdChange={handleEntityIdChange}
        actorUserId={actorUserId}
        onActorUserIdChange={handleActorUserIdChange}
        from={from}
        to={to}
        onDateRangeChange={handleDateRangeChange}
        dateRangeError={dateRangeError}
        appliedFrom={effectiveDateRange.from ?? ''}
        appliedTo={effectiveDateRange.to ?? ''}
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
      />

      <AuditLogsTable
        items={auditLogsQuery.data?.items ?? []}
        meta={auditLogsQuery.data?.meta}
        page={page}
        isMspSession={orgFilter.isMspSession}
        showIpColumn={isMspAdmin}
        hasActiveFilters={hasActiveFilters}
        isLoading={
          auditLogsQuery.isLoading || (orgFilter.isResolving && canQuery)
        }
        isError={auditLogsQuery.isError}
        error={auditLogsQuery.error}
        onRetry={() => void auditLogsQuery.refetch()}
        onPageChange={handlePageChange}
        onResetToFirstPage={handleResetToFirstPage}
        onViewDetail={handleViewDetail}
        onFilterByEntityId={handleFilterByEntityId}
        onFilterByActorUserId={handleFilterByActorUserId}
      />

      <AuditLogDetailSheet
        auditLogId={detailAuditLogId}
        open={detailAuditLogId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDetailAuditLogId(null);
          }
        }}
        isMspAdmin={isMspAdmin}
        onFilterByActor={(nextActorUserId) =>
          handleActorUserIdChange(nextActorUserId)
        }
        onFilterByEntity={(nextEntityId) => handleEntityIdChange(nextEntityId)}
      />
    </section>
  );
}
