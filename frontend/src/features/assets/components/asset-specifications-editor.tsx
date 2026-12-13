import { useId, useRef, useState } from 'react';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  getAssetSpecificationsByteSize,
  isForbiddenSpecificationKey,
  isValidSpecificationStringValue,
  SPECIFICATION_KEY_MAX,
  SPECIFICATION_STRING_MAX,
  SPECIFICATIONS_MAX_BYTES,
  SPECIFICATIONS_MAX_KEYS,
  type AssetSpecificationEditorRow,
  type AssetSpecifications,
} from '../schemas/asset-specifications';

const CONTROL_CHARACTERS_REGEX = /\p{Cc}/u;

type SpecificationRowType = AssetSpecificationEditorRow['type'];

interface EditorRow extends AssetSpecificationEditorRow {
  id: string;
}

export interface AssetSpecificationsEditorProps {
  value: AssetSpecifications | null;
  disabled?: boolean;
  error?: string;
  onChange: (value: AssetSpecifications | null) => void;
  onValidityChange?: (isValid: boolean) => void;
}

function toEditorRows(
  specs: AssetSpecifications | null,
  nextId: () => string,
): EditorRow[] {
  if (!specs) {
    return [];
  }

  return Object.entries(specs).map(([key, rawValue]) => {
    if (typeof rawValue === 'number') {
      return {
        id: nextId(),
        key,
        type: 'number',
        value: String(rawValue),
      };
    }

    if (typeof rawValue === 'boolean') {
      return {
        id: nextId(),
        key,
        type: 'boolean',
        value: rawValue ? 'true' : 'false',
      };
    }

    return {
      id: nextId(),
      key,
      type: 'text',
      value: rawValue ?? '',
    };
  });
}

interface RowValidationResult {
  keyError: string | null;
  valueError: string | null;
}

function validateRows(rows: EditorRow[]): {
  rowErrors: Map<string, RowValidationResult>;
  globalError: string | null;
  specifications: AssetSpecifications | null;
  isValid: boolean;
} {
  const rowErrors = new Map<string, RowValidationResult>();
  const keyCounts = new Map<string, number>();

  for (const row of rows) {
    const trimmedKey = row.key.trim();
    if (trimmedKey.length > 0) {
      keyCounts.set(trimmedKey, (keyCounts.get(trimmedKey) ?? 0) + 1);
    }
  }

  const result: AssetSpecifications = {};
  let hasRowError = false;

  for (const row of rows) {
    const trimmedKey = row.key.trim();
    let keyError: string | null = null;
    let valueError: string | null = null;

    if (trimmedKey.length === 0) {
      keyError = 'La clave es obligatoria.';
    } else if (trimmedKey.length > SPECIFICATION_KEY_MAX) {
      keyError = `La clave no puede superar los ${SPECIFICATION_KEY_MAX} caracteres.`;
    } else if (CONTROL_CHARACTERS_REGEX.test(trimmedKey)) {
      keyError = 'La clave contiene caracteres de control no permitidos.';
    } else if (isForbiddenSpecificationKey(trimmedKey)) {
      keyError = 'La clave no está permitida.';
    } else if ((keyCounts.get(trimmedKey) ?? 0) > 1) {
      keyError = 'La clave está repetida.';
    }

    let parsedValue: string | number | boolean = row.value;

    if (row.type === 'number') {
      const trimmedVal = row.value.trim();
      const num = Number(trimmedVal);
      if (trimmedVal === '' || !Number.isFinite(num)) {
        valueError = 'Ingresá un número válido.';
      } else {
        parsedValue = num;
      }
    } else if (row.type === 'boolean') {
      if (row.value !== 'true' && row.value !== 'false') {
        valueError = 'Seleccioná Verdadero o Falso.';
      } else {
        parsedValue = row.value === 'true';
      }
    } else {
      if (row.value.length > SPECIFICATION_STRING_MAX) {
        valueError = `El valor no puede superar los ${SPECIFICATION_STRING_MAX} caracteres.`;
      } else if (!isValidSpecificationStringValue(row.value)) {
        valueError = 'El valor contiene caracteres de control no permitidos.';
      } else {
        parsedValue = row.value;
      }
    }

    if (keyError || valueError) {
      hasRowError = true;
    } else {
      result[trimmedKey] = parsedValue;
    }

    rowErrors.set(row.id, { keyError, valueError });
  }

  let globalError: string | null = null;

  if (rows.length > SPECIFICATIONS_MAX_KEYS) {
    globalError = `No se permiten más de ${SPECIFICATIONS_MAX_KEYS} especificaciones.`;
  } else if (!hasRowError && rows.length > 0) {
    const byteSize = getAssetSpecificationsByteSize(result);
    if (byteSize > SPECIFICATIONS_MAX_BYTES) {
      globalError = `Las especificaciones superan el límite de ${SPECIFICATIONS_MAX_BYTES} bytes (${byteSize} bytes).`;
    }
  }

  const isValid = !hasRowError && globalError === null;
  const specifications =
    rows.length === 0 ? null : isValid ? result : null;

  return { rowErrors, globalError, specifications, isValid };
}

export function AssetSpecificationsEditor({
  value,
  disabled = false,
  error,
  onChange,
  onValidityChange,
}: AssetSpecificationsEditorProps) {
  const baseId = useId();
  const counterRef = useRef(0);
  const nextId = () => {
    counterRef.current += 1;
    return `${baseId}-row-${counterRef.current}`;
  };

  const [rows, setRows] = useState<EditorRow[]>(() =>
    toEditorRows(value, nextId),
  );

  const validation = validateRows(rows);
  const byteSize =
    rows.length === 0
      ? 0
      : validation.specifications
        ? getAssetSpecificationsByteSize(validation.specifications)
        : getAssetSpecificationsByteSize(
            Object.fromEntries(rows.map((r) => [r.key.trim(), r.value])),
          );

  const commitRows = (nextRows: EditorRow[]) => {
    setRows(nextRows);
    const nextValidation = validateRows(nextRows);
    onValidityChange?.(nextValidation.isValid);
    if (nextValidation.isValid) {
      onChange(nextValidation.specifications);
    }
  };

  const handleAddRow = () => {
    if (rows.length >= SPECIFICATIONS_MAX_KEYS || disabled) {
      return;
    }
    commitRows([
      ...rows,
      {
        id: nextId(),
        key: '',
        type: 'text',
        value: '',
      },
    ]);
  };

  const handleRemoveRow = (id: string) => {
    if (disabled) {
      return;
    }
    commitRows(rows.filter((row) => row.id !== id));
  };

  const handleRowChange = (
    id: string,
    patch: Partial<Pick<EditorRow, 'key' | 'type' | 'value'>>,
  ) => {
    if (disabled) {
      return;
    }
    commitRows(
      rows.map((row) => {
        if (row.id !== id) {
          return row;
        }
        const nextRow: EditorRow = { ...row, ...patch };
        if (patch.type && patch.type !== row.type) {
          if (patch.type === 'boolean') {
            nextRow.value = 'true';
          } else if (patch.type === 'number') {
            nextRow.value = '';
          } else {
            nextRow.value = '';
          }
        }
        return nextRow;
      }),
    );
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-text-primary text-sm font-medium">
            Especificaciones técnicas
          </span>
          <p className="text-text-secondary text-xs">
            {rows.length}/{SPECIFICATIONS_MAX_KEYS} claves · {byteSize}/
            {SPECIFICATIONS_MAX_BYTES} bytes
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleAddRow}
          disabled={disabled || rows.length >= SPECIFICATIONS_MAX_KEYS}
        >
          <PlusIcon aria-hidden="true" className="size-4" />
          Agregar especificación
        </Button>
      </div>

      {rows.length === 0 ? (
        <p className="text-text-secondary border-border rounded-md border border-dashed px-3 py-3 text-xs">
          Sin especificaciones técnicas cargadas.
        </p>
      ) : (
        <div className="space-y-2.5">
          {rows.map((row, index) => {
            const rowErr = validation.rowErrors.get(row.id);
            const keyInputId = `${row.id}-key`;
            const typeSelectId = `${row.id}-type`;
            const valueInputId = `${row.id}-value`;

            return (
              <div
                key={row.id}
                className="border-border bg-bg-subtle/40 space-y-2 rounded-md border p-2.5"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-start">
                  <div className="space-y-1 sm:col-span-5">
                    <Label htmlFor={keyInputId} className="text-xs">
                      Clave #{index + 1}
                    </Label>
                    <Input
                      id={keyInputId}
                      value={row.key}
                      onChange={(event) =>
                        handleRowChange(row.id, { key: event.target.value })
                      }
                      placeholder="Ej. ram_gb"
                      disabled={disabled}
                      aria-invalid={Boolean(rowErr?.keyError)}
                    />
                    {rowErr?.keyError && (
                      <p
                        role="alert"
                        className="text-destructive text-xs font-medium"
                      >
                        {rowErr.keyError}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1 sm:col-span-3">
                    <Label htmlFor={typeSelectId} className="text-xs">
                      Tipo
                    </Label>
                    <select
                      id={typeSelectId}
                      value={row.type}
                      onChange={(event) => {
                        const nextType = event.target
                          .value as SpecificationRowType;
                        handleRowChange(row.id, { type: nextType });
                      }}
                      disabled={disabled}
                      className="border-input bg-bg-surface text-text-primary focus-visible:outline-ring flex h-9 w-full rounded-md border px-2.5 py-1 text-sm shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                      <option value="text">Texto</option>
                      <option value="number">Número</option>
                      <option value="boolean">Booleano</option>
                    </select>
                  </div>

                  <div className="space-y-1 sm:col-span-3">
                    <Label htmlFor={valueInputId} className="text-xs">
                      Valor
                    </Label>
                    {row.type === 'boolean' ? (
                      <select
                        id={valueInputId}
                        value={row.value}
                        onChange={(event) =>
                          handleRowChange(row.id, { value: event.target.value })
                        }
                        disabled={disabled}
                        aria-invalid={Boolean(rowErr?.valueError)}
                        className="border-input bg-bg-surface text-text-primary focus-visible:outline-ring flex h-9 w-full rounded-md border px-2.5 py-1 text-sm shadow-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
                      >
                        <option value="true">Verdadero</option>
                        <option value="false">Falso</option>
                      </select>
                    ) : (
                      <Input
                        id={valueInputId}
                        type={row.type === 'number' ? 'number' : 'text'}
                        step={row.type === 'number' ? 'any' : undefined}
                        value={row.value}
                        onChange={(event) =>
                          handleRowChange(row.id, { value: event.target.value })
                        }
                        placeholder={
                          row.type === 'number' ? 'Ej. 16' : 'Ej. DDR5'
                        }
                        disabled={disabled}
                        aria-invalid={Boolean(rowErr?.valueError)}
                      />
                    )}
                    {rowErr?.valueError && (
                      <p
                        role="alert"
                        className="text-destructive text-xs font-medium"
                      >
                        {rowErr.valueError}
                      </p>
                    )}
                  </div>

                  <div className="flex items-end justify-end sm:col-span-1 sm:pt-5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => handleRemoveRow(row.id)}
                      disabled={disabled}
                      aria-label={`Quitar especificación ${row.key.trim() || index + 1}`}
                    >
                      <Trash2Icon aria-hidden="true" className="size-4" />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {(validation.globalError || error) && (
        <p role="alert" className="text-destructive text-xs font-medium">
          {validation.globalError ?? error}
        </p>
      )}
    </div>
  );
}
