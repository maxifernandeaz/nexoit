import { useState } from 'react';
import { SearchIcon } from 'lucide-react';
import { FilterToolbar } from '@/components/shared/filter-toolbar';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { TargetOrganizationSelector } from '@/features/organizations/components/target-organization-selector';
import type { TargetOrganizationContext } from '@/features/organizations/hooks/use-target-organizations';
import type { AuditOrganizationFilterValue } from '../hooks/use-audit-organization-filter';
import {
  AUDIT_ACTION_GROUPS,
  AUDIT_ENTITY_TYPES,
  getAuditActionLabel,
  getAuditEntityTypeLabel,
} from '@/lib/audit-labels';
import {
  isValidAuditAction,
  isValidAuditEntityId,
  isValidAuditEntityType,
  isValidUuidV4,
  isoUtcToDateTimeLocal,
} from '../lib/audit-formatters';

export interface AuditLogsToolbarProps {
  isMspSession: boolean;
  isMspAdmin: boolean;
  selectedOrganization: AuditOrganizationFilterValue | null;
  selectedOrganizationIdForQuery: string | undefined;
  isResolvingOrganization: boolean;
  onOrganizationSelect: (organization: TargetOrganizationContext) => void;
  onClearOrganization: () => void;
  action: string;
  onActionChange: (value: string) => void;
  entityType: string;
  onEntityTypeChange: (value: string) => void;
  entityId: string;
  onEntityIdChange: (value: string) => void;
  actorUserId: string;
  onActorUserIdChange: (value: string) => void;
  from: string;
  to: string;
  onDateRangeChange: (from: string, to: string) => void;
  dateRangeError: string | null;
  appliedFrom: string;
  appliedTo: string;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
}

export function AuditLogsToolbar({
  isMspSession,
  isMspAdmin,
  selectedOrganization,
  selectedOrganizationIdForQuery,
  isResolvingOrganization,
  onOrganizationSelect,
  onClearOrganization,
  action,
  onActionChange,
  entityType,
  onEntityTypeChange,
  entityId,
  onEntityIdChange,
  actorUserId,
  onActorUserIdChange,
  from,
  to,
  onDateRangeChange,
  dateRangeError,
  appliedFrom,
  appliedTo,
  hasActiveFilters,
  onResetFilters,
}: AuditLogsToolbarProps) {
  const [entityIdInput, setEntityIdInput] = useState(entityId);
  const [actorUserIdInput, setActorUserIdInput] = useState(actorUserId);
  const [fromLocal, setFromLocal] = useState(isoUtcToDateTimeLocal(from));
  const [toLocal, setToLocal] = useState(isoUtcToDateTimeLocal(to));

  const [prevEntityId, setPrevEntityId] = useState(entityId);
  if (prevEntityId !== entityId) {
    setPrevEntityId(entityId);
    setEntityIdInput(entityId);
  }

  const [prevActorUserId, setPrevActorUserId] = useState(actorUserId);
  if (prevActorUserId !== actorUserId) {
    setPrevActorUserId(actorUserId);
    setActorUserIdInput(actorUserId);
  }

  const [prevFrom, setPrevFrom] = useState(from);
  const [prevTo, setPrevTo] = useState(to);
  if (prevFrom !== from || prevTo !== to) {
    setPrevFrom(from);
    setPrevTo(to);
    setFromLocal(isoUtcToDateTimeLocal(from));
    setToLocal(isoUtcToDateTimeLocal(to));
  }

  const trimmedEntityId = entityIdInput.trim();
  const entityIdError =
    trimmedEntityId.length > 0 && !isValidAuditEntityId(trimmedEntityId)
      ? 'El ID de entidad no es válido.'
      : null;

  const trimmedActorUserId = actorUserIdInput.trim();
  const actorUserIdError =
    trimmedActorUserId.length > 0 && !isValidUuidV4(trimmedActorUserId)
      ? 'Ingresá un UUID válido (v4) para el actor.'
      : null;

  const commitEntityId = () => {
    const next = entityIdInput.trim();
    if (next === entityId) {
      return;
    }
    if (next.length === 0 || isValidAuditEntityId(next)) {
      onEntityIdChange(next);
    }
  };

  const commitActorUserId = () => {
    const next = actorUserIdInput.trim();
    if (next === actorUserId) {
      return;
    }
    if (next.length === 0 || isValidUuidV4(next)) {
      onActorUserIdChange(next);
    }
  };

  const showOrganizationSelector = isMspSession && isMspAdmin;

  const actionIsKnown =
    action === '' ||
    AUDIT_ACTION_GROUPS.some((g) => g.actions.includes(action as never));
  const entityTypeIsKnown =
    entityType === '' || AUDIT_ENTITY_TYPES.includes(entityType as never);

  const hasDateRangeChanged =
    fromLocal !== isoUtcToDateTimeLocal(appliedFrom) ||
    toLocal !== isoUtcToDateTimeLocal(appliedTo);
  const hasPendingDateRange = !dateRangeError && hasDateRangeChanged;
  const appliedRangeLabel =
    appliedFrom && appliedTo
      ? `${isoUtcToDateTimeLocal(appliedFrom)} a ${isoUtcToDateTimeLocal(appliedTo)}`
      : 'sin rango aplicado';

  return (
    <FilterToolbar
      hasActiveFilters={hasActiveFilters}
      onResetFilters={onResetFilters}
      footer={
        <div className="flex flex-col gap-3">
          {(dateRangeError ||
            entityIdError ||
            actorUserIdError ||
            hasPendingDateRange ||
            (dateRangeError && hasDateRangeChanged)) && (
            <div className="space-y-1" aria-live="polite">
              {dateRangeError ? (
                <p id="audit-date-range-error" className="text-danger text-xs">
                  {dateRangeError}
                </p>
              ) : null}
              {hasPendingDateRange ? (
                <p className="text-text-secondary text-xs">
                  Cambio de fechas pendiente de aplicar. Rango aplicado:{' '}
                  {appliedRangeLabel}.
                </p>
              ) : null}
              {dateRangeError && hasDateRangeChanged ? (
                <p className="text-text-secondary text-xs">
                  Rango aplicado: {appliedRangeLabel}.
                </p>
              ) : null}
              {entityIdError ? (
                <p id="audit-entity-id-error" className="text-danger text-xs">
                  {entityIdError}
                </p>
              ) : null}
              {actorUserIdError ? (
                <p id="audit-actor-id-error" className="text-danger text-xs">
                  {actorUserIdError}
                </p>
              ) : null}
            </div>
          )}

          {(actorUserId || entityId) && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-text-secondary text-xs font-medium">
                Filtros activos:
              </span>
              {actorUserId ? (
                <button
                  type="button"
                  onClick={() => onActorUserIdChange('')}
                  className="border-border bg-bg-subtle text-text-primary hover:bg-bg-muted inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs"
                  aria-label="Quitar filtro por actor"
                >
                  Actor:{' '}
                  <span className="font-mono">{actorUserId.slice(0, 8)}…</span>
                  <span aria-hidden="true">×</span>
                </button>
              ) : null}
              {entityId ? (
                <button
                  type="button"
                  onClick={() => onEntityIdChange('')}
                  className="border-border bg-bg-subtle text-text-primary hover:bg-bg-muted inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs"
                  aria-label="Quitar filtro por entidad"
                >
                  Entidad:{' '}
                  <span className="font-mono">
                    {entityId.length > 18
                      ? `${entityId.slice(0, 18)}…`
                      : entityId}
                  </span>
                  <span aria-hidden="true">×</span>
                </button>
              ) : null}
            </div>
          )}
        </div>
      }
    >
      {showOrganizationSelector && (
        <div className="w-full sm:w-72">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-text-primary text-xs font-medium">
              Organización
            </span>
            {selectedOrganizationIdForQuery ? (
              <button
                type="button"
                onClick={onClearOrganization}
                className="text-primary text-xs font-medium hover:underline"
              >
                Ver todas
              </button>
            ) : null}
          </div>
          <TargetOrganizationSelector
            organization={selectedOrganization}
            canSelect={true}
            isResolving={isResolvingOrganization}
            onSelect={onOrganizationSelect}
            emptyLabel="Todas las organizaciones"
            autoSelectSingle={false}
            label={null}
          />
        </div>
      )}

      <div className="w-full sm:w-64">
        <Label htmlFor="audit-action-filter" className="mb-1.5 block">
          Acción
        </Label>
        <Select
          id="audit-action-filter"
          value={action}
          onChange={(event) => {
            const value = event.target.value;
            if (value === '' || isValidAuditAction(value)) {
              onActionChange(value);
            }
          }}
        >
          <option value="">Todas las acciones</option>
          {!actionIsKnown && action ? (
            <option value={action}>{getAuditActionLabel(action)}</option>
          ) : null}
          {AUDIT_ACTION_GROUPS.map((group) => (
            <optgroup key={group.label} label={group.label}>
              {group.actions.map((item) => (
                <option key={item} value={item}>
                  {getAuditActionLabel(item)}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </div>

      <div className="w-full sm:w-56">
        <Label htmlFor="audit-entity-type-filter" className="mb-1.5 block">
          Tipo de entidad
        </Label>
        <Select
          id="audit-entity-type-filter"
          value={entityType}
          onChange={(event) => {
            const value = event.target.value;
            if (value === '' || isValidAuditEntityType(value)) {
              onEntityTypeChange(value);
            }
          }}
        >
          <option value="">Todos los tipos</option>
          {!entityTypeIsKnown && entityType ? (
            <option value={entityType}>
              {getAuditEntityTypeLabel(entityType)}
            </option>
          ) : null}
          {AUDIT_ENTITY_TYPES.map((item) => (
            <option key={item} value={item}>
              {getAuditEntityTypeLabel(item)}
            </option>
          ))}
        </Select>
      </div>

      <div className="w-full sm:w-64">
        <Label htmlFor="audit-entity-id-filter" className="mb-1.5 block">
          ID de entidad
        </Label>
        <div className="relative">
          <SearchIcon
            aria-hidden="true"
            className="text-text-secondary pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2"
          />
          <Input
            id="audit-entity-id-filter"
            type="text"
            value={entityIdInput}
            onChange={(event) => setEntityIdInput(event.target.value)}
            onBlur={commitEntityId}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commitEntityId();
              }
            }}
            placeholder="ID exacto de la entidad"
            className="pl-9"
            aria-invalid={entityIdError ? true : undefined}
            aria-describedby={
              entityIdError ? 'audit-entity-id-error' : undefined
            }
            autoComplete="off"
            spellCheck={false}
          />
        </div>
      </div>

      <div className="w-full sm:w-72">
        <Label htmlFor="audit-actor-id-filter" className="mb-1.5 block">
          ID de actor
        </Label>
        <Input
          id="audit-actor-id-filter"
          type="text"
          value={actorUserIdInput}
          onChange={(event) => setActorUserIdInput(event.target.value)}
          onBlur={commitActorUserId}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitActorUserId();
            }
          }}
          placeholder="UUID del actor (exacto)"
          aria-invalid={actorUserIdError ? true : undefined}
          aria-describedby={
            actorUserIdError ? 'audit-actor-id-error' : undefined
          }
          autoComplete="off"
          spellCheck={false}
        />
      </div>

      <div className="w-full sm:w-56">
        <Label htmlFor="audit-from-filter" className="mb-1.5 block">
          Desde
        </Label>
        <Input
          id="audit-from-filter"
          type="datetime-local"
          value={fromLocal}
          onChange={(event) => {
            const next = event.target.value;
            setFromLocal(next);
            onDateRangeChange(next, toLocal);
          }}
          aria-invalid={dateRangeError ? true : undefined}
          aria-describedby={
            dateRangeError ? 'audit-date-range-error' : undefined
          }
        />
      </div>

      <div className="w-full sm:w-56">
        <Label htmlFor="audit-to-filter" className="mb-1.5 block">
          Hasta
        </Label>
        <Input
          id="audit-to-filter"
          type="datetime-local"
          value={toLocal}
          onChange={(event) => {
            const next = event.target.value;
            setToLocal(next);
            onDateRangeChange(fromLocal, next);
          }}
          aria-invalid={dateRangeError ? true : undefined}
          aria-describedby={
            dateRangeError ? 'audit-date-range-error' : undefined
          }
        />
      </div>
    </FilterToolbar>
  );
}
