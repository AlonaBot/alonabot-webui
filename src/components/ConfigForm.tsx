import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, JSX, ReactNode } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Eye, EyeOff, RotateCcw, Search, X } from 'lucide-react';
import { AdminAPIError } from '../api/client';
import type { ConfigOption, OptionsPage } from '../api/config';
import type { ConfigQueue, ConfigValues } from '../features/plugins/configQueue';
import { applyMergePatch, applyPatchToDraftBase } from '../features/plugins/pluginConfig';
import { fieldExamples, fieldText, templateText } from '../i18n/catalog';
import { useUI } from '../i18n/UI';
import { cn } from '../lib/cn';
import { fieldsFromSchema } from '../schema/model';
import type { Field } from '../schema/model';
import { buildPatch, equalConfigValue, isSecretSet, MissingSecretsError } from '../schema/patch';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { Disclosure } from '../ui/Disclosure';
import { Spinner } from '../ui/EmptyState';
import { Input } from '../ui/Input';
import { OptionSelect } from '../ui/NativeAdapters';
import { RangeSlider, Slider } from '../ui/Slider';
import { Switch } from '../ui/Switch';
import { Textarea } from '../ui/Textarea';
import { Tooltip } from '../ui/Tooltip';
import {
  DictSheetControl,
  ObjectListSheetControl,
  TagListControl,
  TemplateListSheetControl,
} from './ConfigCollections';
import {
  ConfigFilterBar,
  ConfigOutlineRail,
  type ConfigFilterMode,
  type ConfigOutlineEntry,
} from './ConfigOutlineRail';
import styles from './ConfigForm.module.css';
import { SecretListControl } from './SecretListControl';

const COMPACT_SEARCH_THRESHOLD = 6;
const DEFAULT_PREVIEW_MAX_LEN = 24;
const HIGHLIGHT_DURATION_MS = 1400;

export type ConfigFormLayout = 'page' | 'compact';

export type ConfigFormProps = {
  autoApply?: ConfigQueue;
  schema: unknown;
  value: unknown;
  messages: Record<string, unknown>;
  /** 页面补丁已并入 draftBase；其余调用方沿用 value 作为补丁基线。 */
  onSubmit: (patch: Record<string, unknown>, draftBase?: Record<string, unknown>) => void;
  draftAction?: (draft: Record<string, unknown>, applyPatch: (patch: Record<string, unknown>) => void) => ReactNode;
  options?: {
    list: (path: string, q: string) => Promise<OptionsPage>;
    resolve: (path: string, values: string[]) => Promise<OptionsPage>;
  };
  exampleImageURL?: (image: string) => string;
  commandPrefix?: string;
  onDiscard?: () => void;
  onReveal?: (path: string[]) => Promise<string>;
  onRevealMany?: (paths: string[][]) => Promise<string[]>;
  secretRevision?: number;
  footer?: ReactNode;
  editablePaths?: readonly string[];
  /** 为真时只直接显示必填项，其余顶层字段收进「高级设置」。用于新建账号这类首次填写的表单。 */
  collapseOptional?: boolean;
  /** page 模式在宽屏呈现横排设置行与右侧粘性导览栏；compact 模式用于抽屉、弹窗与嵌入表单。 */
  layout?: ConfigFormLayout;
  /** 启用筛选条（page 模式下展示在右侧导览栏，compact 模式下字段达到阈值时展示在顶部）。 */
  searchable?: boolean;
  /** 指定底层 <form> 的 id，便于外部对话框或抽屉 footer 通过 form 属性提交。 */
  formId?: string;
  /** 为真时隐藏表单自带的底部提交栏，交由外部容器统一渲染。 */
  hideSubmit?: boolean;
  /** 非默认 Profile 覆盖态时将「已修改」筛选文案显示为「已覆盖」。 */
  profileOverrideMode?: boolean;
};

interface FormContextValue {
  editablePaths?: readonly string[];
  fieldRevisions: Readonly<Record<string, number>>;
  autoApply: boolean;
  layout: ConfigFormLayout;
  options?: {
    list: (path: string, q: string) => Promise<OptionsPage>;
    resolve: (path: string, values: string[]) => Promise<OptionsPage>;
  };
  exampleImageURL?: (image: string) => string;
  commandPrefix?: string;
  onReveal?: (path: string[]) => Promise<string>;
  onRevealMany?: (paths: string[][]) => Promise<string[]>;
  rootEdited: Record<string, unknown>;
  fields: Field[];
  messages: Record<string, unknown>;
  highlightedKey: string | null;
}

const FormContext = createContext<FormContextValue | null>(null);

function getDraftValue(root: Record<string, unknown>, pathStr: string): unknown {
  if (pathStr.endsWith('.$key')) {
    const parentPath = pathStr.slice(0, -5);
    const parentVal = getDraftValue(root, parentPath);
    if (parentVal && typeof parentVal === 'object' && !Array.isArray(parentVal)) {
      return Object.keys(parentVal)[0] ?? '';
    }
    return '';
  }
  const parts = pathStr.split('.');
  let curr: unknown = root;
  for (const part of parts) {
    if (curr === null || typeof curr !== 'object' || !Object.hasOwn(curr as object, part)) {
      return undefined;
    }
    curr = (curr as Record<string, unknown>)[part];
  }
  return curr;
}

function findFieldByPath(fields: Field[], pathStr: string): Field | undefined {
  const parts = pathStr.split('.');
  let currFields: Field[] = fields;
  let result: Field | undefined;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const match = currFields.find(f => f.key === part);
    if (!match) return undefined;
    if (i === parts.length - 1) return match;
    if (match.children) {
      currFields = match.children;
    } else if (match.templates) {
      const nextPart = parts[++i];
      const tmpl = match.templates.find(t => t.key === nextPart);
      if (!tmpl) return undefined;
      currFields = tmpl.children;
    } else {
      return undefined;
    }
  }
  return result;
}

function formatPlaceholderValue(
  value: unknown,
  pathStr: string,
  fields: Field[],
  messages: Record<string, unknown>,
): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    const targetField = findFieldByPath(fields, pathStr);
    if (targetField && targetField.options) {
      const idx = targetField.options.indexOf(value);
      if (idx !== -1) {
        const text = fieldText(messages, targetField);
        return text.labels?.[idx] ?? targetField.labels?.[idx] ?? value;
      }
    }
    return value;
  }
  return '';
}

function checkCondition(condition: Record<string, unknown> | undefined, root: Record<string, unknown>): boolean {
  if (!condition) return true;
  for (const [key, expected] of Object.entries(condition)) {
    const actual = getDraftValue(root, key);
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      return false;
    }
  }
  return true;
}

function replacePlaceholders(
  text: string,
  root: Record<string, unknown>,
  fields: Field[],
  messages: Record<string, unknown>,
): string {
  const sentinels = text.replaceAll('{{', '\uE000').replaceAll('}}', '\uE001');
  const replaced = sentinels.replace(/\{([A-Za-z0-9_.\-$]+)\}/g, (_, fieldPath) => {
    const val = getDraftValue(root, fieldPath);
    return formatPlaceholderValue(val, fieldPath, fields, messages);
  });
  return replaced.replaceAll('\uE000', '{').replaceAll('\uE001', '}');
}

// 原值跟随编辑对象身份，数组删行或控件隐藏重挂载后仍能找到同一行。
const originalValues = new WeakMap<object, Record<string, unknown> | undefined>();

function editableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(editableValue);
  if (value !== null && typeof value === 'object') {
    const copy = Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, editableValue(entry)]));
    originalValues.set(copy, value as Record<string, unknown>);
    return copy;
  }
  return value;
}

function preserveOriginalIdentity(next: object, previous: object | undefined): void {
  if (previous) {
    originalValues.set(next, originalValues.get(previous));
  }
}

// 合并对象时保留未变的行身份；数组整体替换时，新行用页面结果作为原值。
function mergeEditedValue(before: unknown, after: unknown): unknown {
  if (equalConfigValue(before, after)) return before;
  if (after !== null && typeof after === 'object' && !Array.isArray(after)) {
    const previous = before !== null && typeof before === 'object' && !Array.isArray(before) ? (before as Record<string, unknown>) : {};
    return Object.fromEntries(
      Object.entries(after).map(([key, value]) => [
        key,
        mergeEditedValue(Object.hasOwn(previous, key) ? previous[key] : undefined, value),
      ]),
    );
  }
  return editableValue(after);
}

function submissionFields(
  value: Record<string, unknown>,
  fields: Field[],
  replacing: boolean,
  original = originalValues.get(value),
): Record<string, unknown> {
  const result: Record<string, unknown> = Object.assign(Object.create(null), replacing ? original : value);
  for (const field of fields) {
    if (
      field.invisible ||
      (field.condition &&
        !Object.entries(field.condition).every(
          ([key, expected]) => Object.hasOwn(value, key) && JSON.stringify(value[key]) === JSON.stringify(expected),
        ))
    ) {
      continue;
    }
    const previous = original && Object.hasOwn(original, field.key) ? original[field.key] : undefined;
    if (Object.hasOwn(value, field.key)) result[field.key] = submissionValue(value[field.key], field, replacing, previous);
    else delete result[field.key];
  }
  return result;
}

function submissionTemplate(
  value: Record<string, unknown>,
  field: Field,
  replacing: boolean,
  original = originalValues.get(value),
): Record<string, unknown> {
  const result: Record<string, unknown> = Object.assign(Object.create(null), replacing ? original : value);
  for (const template of field.templates ?? []) {
    delete result[template.key];
    const previous = original && Object.hasOwn(original, template.key) ? original[template.key] : undefined;
    if (Object.hasOwn(value, template.key)) {
      result[template.key] = submissionFields(
        value[template.key] as Record<string, unknown>,
        template.children,
        replacing,
        previous as Record<string, unknown> | undefined,
      );
    }
  }
  return result;
}

function submissionValue(value: unknown, field: Field, replacing: boolean, original: unknown): unknown {
  if (value === null || value === undefined || field.secret) return value;
  switch (field.type) {
    case 'object':
      return submissionFields(value as Record<string, unknown>, field.children ?? [], replacing, original as Record<string, unknown> | undefined);
    case 'list':
      return field.children ? (value as Record<string, unknown>[]).map(row => submissionFields(row, field.children ?? [], true)) : value;
    case 'template':
      return submissionTemplate(value as Record<string, unknown>, field, replacing, original as Record<string, unknown> | undefined);
    case 'template_list':
      return (value as Record<string, unknown>[]).map(row => submissionTemplate(row, field, true));
    default:
      return value;
  }
}

function valuePath(path: string[]): string {
  return '/' + path.map(part => part.replaceAll('~', '~0').replaceAll('/', '~1')).join('/');
}

/** isFieldCustomized 判断字段值是否偏离 Schema 声明的默认值；密钥与无默认值的必填字段返回 false。 */
export function isFieldCustomized(field: Field, value: unknown): boolean {
  if (field.secret || value === undefined || value === null) return false;
  if (field.type === 'object') {
    const record = typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
    return (field.children ?? []).some(child => !child.invisible && isFieldCustomized(child, record[child.key]));
  }
  if (field.required && !Object.hasOwn(field, 'defaultValue')) return false;
  return !(Object.hasOwn(field, 'defaultValue') && JSON.stringify(value) === JSON.stringify(field.defaultValue));
}

/** formatDefaultPreview 生成「恢复默认」图标按钮的简洁默认值预览文案。 */
export function formatDefaultPreview(
  field: Field,
  messages: Record<string, unknown>,
  ui: Readonly<Record<string, string>>,
): string {
  if (!Object.hasOwn(field, 'defaultValue')) {
    return ui.restoreDefault;
  }
  const def = field.defaultValue;
  const text = fieldText(messages, field);
  let rendered: string;

  if (def === null || def === undefined || def === '') {
    rendered = ui.defaultEmpty;
  } else if (typeof def === 'boolean') {
    rendered = def ? ui.boolOn : ui.boolOff;
  } else if (typeof def === 'number') {
    rendered = String(def);
  } else if (typeof def === 'string') {
    const idx = field.options ? field.options.indexOf(def) : -1;
    const label = idx !== -1 ? (text.labels?.[idx] ?? field.labels?.[idx] ?? def) : def;
    rendered = label.length > DEFAULT_PREVIEW_MAX_LEN ? `${label.slice(0, DEFAULT_PREVIEW_MAX_LEN)}…` : label;
  } else if (Array.isArray(def)) {
    rendered = field.slider?.range ? def.join(' – ') : def.length === 0 ? ui.defaultEmpty : ui.collectionCount.replace('{count}', String(def.length));
  } else if (typeof def === 'object') {
    const size = Object.keys(def as Record<string, unknown>).length;
    rendered = size === 0 ? ui.defaultEmpty : ui.collectionCount.replace('{count}', String(size));
  } else {
    rendered = String(def);
  }

  return ui.restoreDefaultWithValue.replace('{value}', rendered);
}

function fieldCollectionCount(field: Field, value: unknown): number | undefined {
  if (field.type === 'template_list' || (field.type === 'list' && !field.options && !field.optionsFrom)) {
    return Array.isArray(value) ? value.length : 0;
  }
  if (field.type === 'dict') {
    return value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value).length : 0;
  }
  return undefined;
}

function fieldMatchesQuery(field: Field, messages: Record<string, unknown>, query: string): boolean {
  if (!query) return true;
  const text = fieldText(messages, field);
  const haystack = [field.key, text.description, text.hint].filter(Boolean).join(' ').toLowerCase();
  if (haystack.includes(query)) return true;
  if (field.type === 'object' && field.children) {
    return field.children.some(child => !child.invisible && fieldMatchesQuery(child, messages, query));
  }
  return false;
}

type FieldProps = {
  field: Field;
  value: unknown;
  original: unknown;
  path: string[];
  messages: Record<string, unknown>;
  missing: string[];
  onChange: (value: unknown) => void;
};

function optionsPath(path: string[]): string {
  return path.filter((_, index) => index % 2 === 0).join('.');
}

export function OptionsFromControl({
  field,
  value,
  onChange,
  attributes,
  optionsAPI,
}: {
  field: Field;
  value: unknown;
  onChange: (value: unknown) => void;
  attributes: Record<string, unknown>;
  optionsAPI: NonNullable<ConfigFormProps['options']>;
}): JSX.Element {
  const ui = useUI();
  const many = field.type === 'list';
  const selected = many ? ((value ?? []) as string[]) : typeof value === 'string' && value ? [value] : [];
  const selectedKey = JSON.stringify(selected);
  const path = optionsPath(field.schemaPath);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<OptionsPage>({ options: [], more: false });
  const [resolved, setResolved] = useState<ConfigOption[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [degraded, setDegraded] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setDegraded(false);
    setError(null);
  }, [optionsAPI, path]);

  useEffect(() => {
    let active = true;
    setResolved(null);
    setResolveError(null);
    const values = JSON.parse(selectedKey) as string[];
    if (values.length) {
      void optionsAPI
        .resolve(path, values)
        .then(result => {
          if (active) setResolved(result.options);
        })
        .catch((caught: unknown) => {
          if (!active) return;
          setResolveError(caught instanceof Error ? caught.message : String(caught));
          if (caught instanceof AdminAPIError && caught.code === 'UNAVAILABLE') setDegraded(true);
        });
    }
    return () => {
      active = false;
    };
  }, [optionsAPI, path, selectedKey]);

  useEffect(() => {
    if (!open || degraded) return;
    let active = true;
    setLoading(true);
    setError(null);
    setPage({ options: [], more: false });
    void optionsAPI
      .list(path, query)
      .then(result => {
        if (active) setPage(result);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setError(caught instanceof Error ? caught.message : String(caught));
        if (caught instanceof AdminAPIError && caught.code === 'UNAVAILABLE') setDegraded(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, query, optionsAPI, path, degraded]);

  function choose(next: string): void {
    onChange(many ? (selected.includes(next) ? selected.filter(entry => entry !== next) : [...selected, next]) : next);
    if (!many) setOpen(false);
    setQuery('');
  }

  function label(stored: string): string {
    if (!resolved) return stored;
    const option = resolved.find(entry => entry.value === stored);
    return option ? option.label : `${ui.optionNotFound}: ${stored}`;
  }

  return (
    <div className="options-from-control w-full">
      {resolveError && (
        <p role="alert" className="form-error-inline m-0">
          {degraded && `${ui.degradedToText}: `}
          {resolveError}
        </p>
      )}
      {error && (
        <p role="alert" className="form-error-inline m-0">
          {degraded && `${ui.degradedToText}: `}
          {error}
        </p>
      )}
      {degraded ? (
        many ? (
          <TagListControl
            id={String(attributes.id ?? path)}
            values={selected}
            required={field.required}
            label={field.description ?? field.key}
            onChange={onChange}
          />
        ) : (
          <Input
            {...attributes}
            required={field.required}
            value={selected[0] ?? ''}
            onChange={event => onChange(event.currentTarget.value)}
          />
        )
      ) : (
        <>
          {many ? (
            selected.length > 0 && (
              <div className="options-chips-list">
                {selected.map(entry => (
                  <span className="option-chip" key={entry}>
                    {label(entry)}
                    <button type="button" aria-label={`${ui.removeRow} ${entry}`} onClick={() => choose(entry)}>
                      <X size={13} />
                    </button>
                  </span>
                ))}
              </div>
            )
          ) : (
            selected.length > 0 && (
              <div className="option-current">
                {selected.map(entry => (
                  <span
                    key={entry}
                    className="inline-flex items-center rounded-md bg-[var(--color-accent-soft)] px-2 py-0.5 text-xs font-medium text-[var(--color-accent-strong)]"
                  >
                    {label(entry)}
                  </span>
                ))}
              </div>
            )
          )}
          <Popover.Root open={open} onOpenChange={setOpen} modal={false}>
            <Popover.Anchor asChild>
              <div ref={anchorRef} className="options-input-row">
                <Search size={15} className="shrink-0 text-[var(--color-ink-muted)]" aria-hidden="true" />
                <input
                  {...attributes}
                  required={field.required && selected.length === 0}
                  value={query}
                  placeholder={ui.searchOptions}
                  aria-expanded={open}
                  onFocus={() => setOpen(true)}
                  onClick={() => setOpen(true)}
                  onKeyDown={event => {
                    if (event.key === 'Escape' && open) {
                      event.stopPropagation();
                      setOpen(false);
                    }
                  }}
                  onChange={event => {
                    setQuery(event.currentTarget.value);
                    setOpen(true);
                  }}
                />
              </div>
            </Popover.Anchor>
            <Popover.Portal>
              <Popover.Content
                side="bottom"
                align="start"
                sideOffset={6}
                collisionPadding={12}
                avoidCollisions
                className="options-dropdown w-[var(--radix-popover-trigger-width)]"
                onOpenAutoFocus={event => event.preventDefault()}
                onCloseAutoFocus={event => event.preventDefault()}
                onEscapeKeyDown={event => {
                  event.stopPropagation();
                  setOpen(false);
                }}
                onInteractOutside={event => {
                  if (anchorRef.current?.contains(event.target as Node)) {
                    event.preventDefault();
                  }
                }}
              >
                {loading && (
                  <div className="options-loading">
                    <Spinner size={16} />
                  </div>
                )}
                {page.options.map(option => (
                  <button
                    type="button"
                    key={option.value}
                    className="option-item"
                    aria-pressed={selected.includes(option.value)}
                    onClick={() => choose(option.value)}
                  >
                    <span>{option.label}</span>
                    {option.description && <small className="text-[var(--color-ink-muted)]">{option.description}</small>}
                  </button>
                ))}
                {!loading && page.options.length === 0 && <p className="options-empty">{ui.noMatches}</p>}
                {page.more && <p className="options-empty">{ui.searchMoreOptions}</p>}
                {query && !page.options.some(option => option.value === query) && (
                  <button type="button" className="option-item" onClick={() => choose(query)}>
                    <span>
                      {ui.customValue}: <code>{query}</code>
                    </span>
                  </button>
                )}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </>
      )}
    </div>
  );
}

function ExampleImage({ src, image, alt }: { src?: string; image: string; alt?: string }): JSX.Element {
  const ui = useUI();
  const [failed, setFailed] = useState(false);
  if (!src) return <span className="example-image-alt">{alt ?? image}</span>;
  return !failed ? (
    <img src={src} alt={alt ?? ''} className="example-image" onError={() => setFailed(true)} />
  ) : (
    <span className="example-image-alt" role="status">
      {ui.imageLoadFailed}: {alt ?? image}
    </span>
  );
}

function shouldUseSplitLayout(field: Field, isTopLevel: boolean, hasExamples: boolean, hasObviousHint: boolean): boolean {
  if (!isTopLevel || hasExamples || hasObviousHint) return false;
  switch (field.type) {
    case 'bool':
    case 'int':
    case 'float':
      return true;
    case 'string':
      return !field.editorMode;
    case 'list':
      return !field.children && !field.options;
    default:
      return false;
  }
}

function localDateTime(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
}

function withLocalOffset(value: string): string {
  const date = new Date(value);
  const offset = -date.getTimezoneOffset();
  const hours = String(Math.floor(Math.abs(offset) / 60)).padStart(2, '0');
  const minutes = String(Math.abs(offset) % 60).padStart(2, '0');
  return `${localDateTime(date)}${offset < 0 ? '-' : '+'}${hours}:${minutes}`;
}

function FieldControl({ field, value, original, path, messages, missing, onChange }: FieldProps): JSX.Element {
  const ui = useUI();
  const id = useId();
  const formContext = useContext(FormContext);
  const [showSecret, setShowSecret] = useState(false);
  const [revealed, setRevealed] = useState<string>();
  const [revealing, setRevealing] = useState(false);
  const [revealError, setRevealError] = useState<string | null>(null);

  const isTopLevel = path.length === 1;
  const dottedPath = path.join('.');
  const editable =
    !formContext?.editablePaths ||
    formContext.editablePaths.some(marked => dottedPath === marked || dottedPath.startsWith(marked + '.'));
  const group = field.type === 'object' && formContext?.editablePaths?.some(marked => marked.startsWith(dottedPath + '.'));
  const text = fieldText(messages, field);
  const missingValue = missing.includes(valuePath(path));
  const attributes = {
    id,
    'aria-describedby': text.hint ? `${id}-hint` : undefined,
    'aria-invalid': missingValue || undefined,
  };
  let control: ReactNode;

  const handleRevealInto = async (): Promise<void> => {
    if (!formContext?.onReveal) return;
    setRevealing(true);
    setRevealError(null);
    try {
      const plaintext = await formContext.onReveal(path);
      if (formContext.autoApply) setRevealed(plaintext);
      else onChange(plaintext);
      setShowSecret(true);
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        setRevealError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setRevealing(false);
    }
  };

  if (value === null) {
    control = (
      <div className="default-pending" role="status">
        <p className="m-0 text-xs text-[var(--color-ink-muted)]">{ui.defaultPending}</p>
        <Button size="sm" variant="secondary" onClick={() => onChange(editableValue(original))}>
          {ui.undoReset}
        </Button>
      </div>
    );
  } else if (field.secret) {
    // 一个密码框加显示开关：留空保持已保存的值，输入即替换。
    const stored = isSecretSet(original) || (typeof original === 'string' && original.length > 0);
    const secretText = revealed ?? (typeof value === 'string' ? value : '');
    const toggle = async (): Promise<void> => {
      if (!showSecret && secretText === '' && stored && formContext?.onReveal) {
        await handleRevealInto();
        return;
      }
      setRevealed(undefined);
      setShowSecret(!showSecret);
    };
    control = (
      <div className="secret-control w-full">
        <div className="secret-input">
          <Input
            {...attributes}
            type={showSecret ? 'text' : 'password'}
            mono
            autoComplete="new-password"
            required={field.required && !stored}
            value={secretText}
            placeholder={stored ? ui.secretKeepPlaceholder : undefined}
            className="pr-10"
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              const next = event.currentTarget.value;
              setRevealed(undefined);
              // 清空输入时恢复为已保存的值，而不是提交空字符串。
              onChange(next === '' && stored ? original : next);
            }}
          />
          <button
            type="button"
            className="secret-toggle"
            aria-label={showSecret ? ui.hideSecret : ui.showSecret}
            aria-pressed={showSecret}
            disabled={revealing}
            onClick={() => void toggle()}
          >
            {showSecret ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </div>
        {revealError && (
          <p role="alert" className="form-error-inline">
            {revealError}
          </p>
        )}
      </div>
    );
  } else {
    switch (field.type) {
      case 'template':
        control = <SingleTemplateControl {...{ field, value, original, path, messages, missing, onChange }} id={id} />;
        break;
      case 'template_list':
        control = (
          <TemplateListSheetControl
            id={id}
            field={field}
            values={(value ?? []) as Record<string, unknown>[]}
            path={path}
            messages={messages}
            disabled={!editable}
            templateDefaults={templateDefaults}
            getOriginal={row => originalValues.get(row)}
            preserveOriginal={preserveOriginalIdentity}
            hasMissingInRow={index => missing.some(entry => entry.startsWith(valuePath([...path, String(index)]) + '/'))}
            renderTemplateFields={({ template, value: innerValue, original: innerOriginal, path: innerPath, onChange: innerChange }) => (
              <Fields
                key={template.key}
                fields={template.children}
                value={innerValue ?? {}}
                original={innerOriginal}
                path={innerPath}
                messages={messages}
                missing={missing}
                onChange={next => innerChange(next as Record<string, unknown>)}
              />
            )}
            onChange={onChange}
          />
        );
        break;
      case 'list':
        if (field.optionsFrom && formContext?.options) {
          control = (
            <OptionsFromControl
              field={field}
              value={value}
              onChange={onChange}
              attributes={{ id }}
              optionsAPI={formContext.options}
            />
          );
        } else if (field.options) {
          const options = field.options;
          const values = (value ?? []) as unknown[];
          control = (
            <div id={id} className="option-checks" role="group" aria-label={text.description}>
              {options.map((option, index) => (
                <Checkbox
                  key={option}
                  label={text.labels?.[index] ?? option}
                  checked={values.includes(option)}
                  // 按选项顺序写回，结果与原多选框一致。
                  onCheckedChange={on => onChange(options.filter(entry => (entry === option ? on : values.includes(entry))))}
                />
              ))}
              {field.required && values.length === 0 && (
                <input required value="" aria-label={ui.emptyCollection} onChange={() => {}} className="visually-hidden" />
              )}
            </div>
          );
        } else if (
          field.children?.length === 1 &&
          field.children[0].secret &&
          field.children[0].type === 'string' &&
          formContext?.onRevealMany
        ) {
          control = (
            <SecretListControl
              id={id}
              description={text.description}
              field={field.children[0]}
              value={(value ?? []) as Record<string, unknown>[]}
              path={path}
              onChange={onChange}
              onRevealMany={formContext.onRevealMany}
            />
          );
        } else if (field.children) {
          control = (
            <ObjectListSheetControl
              id={id}
              field={field}
              values={(value ?? []) as Record<string, unknown>[]}
              path={path}
              messages={messages}
              missing={missing}
              disabled={!editable}
              createEmptyRow={() => templateDefaults(field.children ?? [])}
              getOriginal={row => originalValues.get(row)}
              preserveOriginal={preserveOriginalIdentity}
              hasMissingInRow={index => missing.some(entry => entry.startsWith(valuePath([...path, String(index)]) + '/'))}
              renderRowFields={({ fields: rowFields, value: rowValue, original: rowOriginal, path: rowPath, onChange: rowChange }) => (
                <Fields
                  fields={rowFields}
                  value={rowValue}
                  original={rowOriginal}
                  path={rowPath}
                  messages={messages}
                  missing={missing}
                  onChange={next => rowChange(next as Record<string, unknown>)}
                />
              )}
              onChange={onChange}
            />
          );
        } else {
          control = (
            <TagListControl
              id={id}
              values={((value ?? []) as unknown[]).map(entry => String(entry))}
              required={field.required}
              disabled={!editable}
              label={text.description ?? field.key}
              onChange={onChange}
            />
          );
        }
        break;
      case 'dict':
        control = (
          <DictSheetControl
            id={id}
            field={field}
            value={(value ?? {}) as Record<string, unknown>}
            messages={messages}
            disabled={!editable}
            onChange={onChange}
          />
        );
        break;
      case 'object':
        control = (
          <div className="config-nested-fields">
            <Fields
              fields={field.children ?? []}
              value={value as Record<string, unknown>}
              original={original as Record<string, unknown>}
              path={path}
              messages={messages}
              missing={missing}
              onChange={onChange}
            />
          </div>
        );
        break;
      case 'bool':
        control = (
          <Switch
            id={id}
            aria-describedby={attributes['aria-describedby']}
            checked={value === true}
            onCheckedChange={onChange}
          />
        );
        break;
      case 'int':
      case 'float':
        if (field.slider?.range) {
          control = (
            <RangeSlider
              {...attributes}
              min={field.slider.min}
              max={field.slider.max}
              step={field.slider.step ?? (field.type === 'int' ? 1 : 'any')}
              labels={[ui.rangeLower.replace('{field}', text.description), ui.rangeUpper.replace('{field}', text.description)]}
              value={(value ?? field.defaultValue) as [number, number]}
              onChange={onChange}
            />
          );
        } else if (field.slider) {
          control = (
            <Slider
              {...attributes}
              className="max-w-none"
              min={field.slider.min}
              max={field.slider.max}
              step={field.slider.step ?? (field.type === 'int' ? 1 : 'any')}
              required={value !== undefined}
              value={value === undefined ? '' : (value as number | '')}
              onChange={next => onChange(next)}
            />
          );
        } else {
          control = (
            <Input
              {...attributes}
              type="number"
              className="tabular-nums"
              required={value !== undefined}
              value={value === undefined ? '' : (value as number | string)}
              step={field.type === 'int' ? 1 : 'any'}
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                onChange(event.currentTarget.value === '' ? '' : event.currentTarget.valueAsNumber)
              }
            />
          );
        }
        break;
      case 'date':
      case 'time':
      case 'datetime': {
        const stored = typeof value === 'string' ? value : '';
        const datetime = field.type === 'datetime';
        control = (
          <Input
            {...attributes}
            type={datetime ? 'datetime-local' : field.type}
            step={datetime ? 1 : field.type === 'time' ? 60 : undefined}
            required={field.required}
            value={datetime && stored ? localDateTime(new Date(stored)) : stored}
            onChange={event => {
              const next = event.currentTarget.value;
              onChange(datetime && next ? withLocalOffset(next) : next);
            }}
          />
        );
        break;
      }
      case 'string':
      case 'text':
        if (field.type === 'string' && field.optionsFrom && formContext?.options) {
          control = (
            <OptionsFromControl
              field={field}
              value={value}
              onChange={onChange}
              attributes={attributes}
              optionsAPI={formContext.options}
            />
          );
        } else if (field.editorMode || field.type === 'text') {
          control = (
            <div className="w-full space-y-1.5">
              {field.editorMode && (
                <span className="editor-language block font-mono text-[11px]">
                  {ui.codeLanguage}: {field.editorLanguage}
                </span>
              )}
              <Textarea
                {...attributes}
                mono={Boolean(field.editorMode)}
                className={field.editorMode ? 'code-editor' : undefined}
                required={field.required}
                value={typeof value === 'string' ? value : ''}
                spellCheck={!field.editorMode}
                onChange={(event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.currentTarget.value)}
              />
            </div>
          );
        } else if (field.options) {
          control = (
            <OptionSelect
              {...attributes}
              className="w-full"
              required={field.required}
              value={typeof value === 'string' ? value : ''}
              onChange={(event: ChangeEvent<HTMLSelectElement>) => onChange(event.currentTarget.value)}
            >
              {!field.options.includes(value as string) && <option value="" />}
              {field.options.map((option, index) => (
                <option key={option} value={option}>
                  {text.labels?.[index] ?? option}
                </option>
              ))}
            </OptionSelect>
          );
        } else {
          control = (
            <Input
              {...attributes}
              type="text"
              required={field.required}
              value={typeof value === 'string' ? value : ''}
              onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.currentTarget.value)}
            />
          );
        }
        break;
      default:
        throw new Error(`unsupported form control: ${field.type}`);
    }
  }

  const rawExamples = formContext ? fieldExamples(messages, field) : [];
  const visibleExamples = rawExamples.filter(ex => checkCondition(ex.condition, formContext?.rootEdited ?? {}));

  // 只有值不同于缺省值时才给出「恢复默认」；密钥与对象容器不显示行级重置按钮。
  const customized = field.type !== 'object' && isFieldCustomized(field, value);
  const resetTooltip = customized ? formatDefaultPreview(field, messages, ui) : ui.restoreDefault;
  const fromPage = isTopLevel && formContext && Object.hasOwn(formContext.fieldRevisions, field.key);
  const highlighted = isTopLevel && formContext?.highlightedKey === field.key;

  const titleNode = (
    <span className={styles.titleLine}>
      {field.type === 'object' ? (
        <span className={styles.label}>{text.description}</span>
      ) : (
        <label htmlFor={id} className={styles.label}>
          {text.description}
        </label>
      )}
      {field.required && <span className="required-mark">· {ui.required}</span>}
      {fromPage && <span className={styles.updated}>{ui.accountConfigFieldChanged}</span>}
      {customized && (
        <>
          <span className={styles.modifiedDot} aria-hidden="true" />
          <Tooltip content={resetTooltip} side="top">
            <button
              type="button"
              className={styles.resetButton}
              disabled={!editable}
              aria-label={resetTooltip}
              onClick={() => {
                setShowSecret(false);
                onChange(null);
              }}
            >
              <RotateCcw size={13} aria-hidden="true" />
            </button>
          </Tooltip>
        </>
      )}
    </span>
  );

  const hintNode = text.hint ? (
    <p id={`${id}-hint`} className={field.obviousHint ? 'field-hint obvious-hint' : styles.hint}>
      {text.hint}
    </p>
  ) : null;

  const examplesNode =
    visibleExamples.length > 0 ? (
      <div className="field-examples w-full" aria-label={ui.examples}>
        {visibleExamples.map((ex, index) => {
          const formattedInput = replacePlaceholders(
            ex.input,
            formContext?.rootEdited ?? {},
            formContext?.fields ?? [],
            messages,
          );
          const fullInput = `${formContext?.commandPrefix ?? ''}${formattedInput}`;
          return (
            <div key={index} className="field-example-item">
              <div className="example-input">
                <span className="example-prompt">&gt;</span>
                <code>{fullInput}</code>
              </div>
              <div className="example-reply">
                {typeof ex.reply === 'string' ? (
                  <div className="example-text">
                    {replacePlaceholders(ex.reply, formContext?.rootEdited ?? {}, formContext?.fields ?? [], messages)}
                  </div>
                ) : Array.isArray(ex.reply) ? (
                  <div className="example-segments">
                    {ex.reply.map((seg, segIdx) => {
                      if ('text' in seg) {
                        return (
                          <div key={segIdx} className="example-text">
                            {replacePlaceholders(seg.text, formContext?.rootEdited ?? {}, formContext?.fields ?? [], messages)}
                          </div>
                        );
                      }
                      const imageSrc = formContext?.exampleImageURL ? formContext.exampleImageURL(seg.image) : '';
                      return <ExampleImage key={`${segIdx}:${imageSrc}`} src={imageSrc} image={seg.image} alt={seg.alt} />;
                    })}
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    ) : null;

  const errorNode = missingValue ? (
    <p role="alert" className="form-error-inline">
      {ui.missingSecrets} {valuePath(path)}
    </p>
  ) : null;

  if (field.type === 'object') {
    return (
      <fieldset
        data-config-field={isTopLevel ? field.key : undefined}
        data-highlighted={highlighted || undefined}
        className={cn('config-group', isTopLevel && styles.fieldRow, !isTopLevel && styles.nestedRow)}
        disabled={!editable && !group}
      >
        <div className="rounded-xl border border-[var(--color-line)] bg-[color-mix(in_srgb,var(--color-surface-2)_40%,var(--color-surface))] px-4 py-3.5">
          <legend className="mb-1.5 px-0 text-[13.5px] font-semibold text-[var(--color-ink)]">{titleNode}</legend>
          {hintNode}
          <div className="mt-2">{control}</div>
          {examplesNode}
          {errorNode}
        </div>
      </fieldset>
    );
  }

  const isBoolRow = field.type === 'bool' && value !== null && !field.obviousHint && visibleExamples.length === 0;
  const isSplit =
    !isBoolRow &&
    formContext?.layout === 'page' &&
    shouldUseSplitLayout(field, isTopLevel, visibleExamples.length > 0, field.obviousHint);

  return (
    <fieldset
      data-config-field={isTopLevel ? field.key : undefined}
      data-highlighted={highlighted || undefined}
      className={cn(
        'config-field',
        styles.fieldRow,
        !isTopLevel && styles.nestedRow,
        isTopLevel && formContext?.layout === 'compact' && styles.compactRow,
      )}
      disabled={!editable && !group}
    >
      {isBoolRow ? (
        <div className={styles.boolLayout}>
          <div className={styles.meta}>
            {titleNode}
            {hintNode}
          </div>
          <div className={styles.boolControl}>{control}</div>
        </div>
      ) : isSplit ? (
        <div className={styles.splitLayout}>
          <div className={styles.meta}>
            {titleNode}
            {hintNode}
          </div>
          <div className={styles.control}>{control}</div>
        </div>
      ) : (
        <div className={styles.fullLayout}>
          <div className={styles.meta}>
            {titleNode}
            {hintNode}
          </div>
          <div className={styles.control}>{control}</div>
        </div>
      )}
      {examplesNode}
      {errorNode}
    </fieldset>
  );
}

function Fields({
  fields,
  value = {},
  original,
  path,
  messages,
  missing,
  onChange,
}: {
  fields: Field[];
  value: Record<string, unknown>;
  original: Record<string, unknown> | undefined;
  path: string[];
  messages: Record<string, unknown>;
  missing: string[];
  onChange: (value: unknown) => void;
}): JSX.Element {
  const formContext = useContext(FormContext);
  return (
    <div className={styles.fieldList}>
      {fields
        .filter(
          field =>
            !field.invisible &&
            (!field.condition ||
              Object.entries(field.condition).every(
                ([key, expected]) => Object.hasOwn(value, key) && JSON.stringify(value[key]) === JSON.stringify(expected),
              )),
        )
        .map(field => (
          <FieldControl
            key={
              path.length === 0 && formContext && Object.hasOwn(formContext.fieldRevisions, field.key)
                ? `${field.key}:${formContext.fieldRevisions[field.key]}`
                : field.key
            }
            field={field}
            value={Object.hasOwn(value, field.key) ? value[field.key] : undefined}
            original={original && Object.hasOwn(original, field.key) ? original[field.key] : undefined}
            path={[...path, field.key]}
            messages={messages}
            missing={missing}
            onChange={next => {
              const updated = { ...value, [field.key]: next };
              originalValues.set(updated, original);
              onChange(updated);
            }}
          />
        ))}
    </div>
  );
}

/** ConfigForm 将完整编辑状态绑定到当前读取的配置和 Schema。 */
export function ConfigForm(props: ConfigFormProps): JSX.Element {
  const [source, setSource] = useState({ value: props.value, schema: props.schema, revision: 0 });
  if (source.value !== props.value || source.schema !== props.schema) {
    // 输入快照变化时在渲染子控件前切换版本，避免旧行与新补丁基线配对。
    setSource({ value: props.value, schema: props.schema, revision: source.revision + 1 });
  }
  return <FormEditor key={props.autoApply ? 'auto' : source.revision} {...props} />;
}

function editablePatch(patch: Record<string, unknown>, paths: readonly string[], prefix = ''): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(patch).flatMap(([key, value]) => {
      const path = prefix ? prefix + '.' + key : key;
      if (paths.some(marked => path === marked || path.startsWith(marked + '.'))) return [[key, value]];
      if (!paths.some(marked => marked.startsWith(path + '.')) || value === null || typeof value !== 'object' || Array.isArray(value)) {
        return [];
      }
      const nested = editablePatch(value as Record<string, unknown>, paths, path);
      return Object.keys(nested).length ? [[key, nested]] : [];
    }),
  );
}

function FormEditor(props: ConfigFormProps): JSX.Element {
  const ui = useUI();
  const layout: ConfigFormLayout = props.layout ?? 'compact';
  const fields = useMemo(() => fieldsFromSchema(props.schema), [props.schema]);
  const [edited, setEdited] = useState(() => editableValue(props.value) as Record<string, unknown>);
  const [external, setExternal] = useState<{ base: Record<string, unknown>; revisions: Record<string, number> }>();
  const base = external?.base ?? props.value;
  const [error, setError] = useState<Error | null>(null);
  const [resetVersion, setResetVersion] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<ConfigFilterMode>('all');
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [highlightedKey, setHighlightedKey] = useState<string | null>(null);
  const highlightTimer = useRef<number | undefined>(undefined);
  const secretRevision = useRef(props.secretRevision);
  useEffect(() => {
    if (secretRevision.current === props.secretRevision) return;
    secretRevision.current = props.secretRevision;
    setEdited(previous => {
      const next = { ...previous };
      for (const field of fields) {
        if (field.type === 'list' && field.children?.length === 1 && field.children[0].secret) {
          next[field.key] = editableValue((base as Record<string, unknown>)[field.key]);
        }
      }
      return next;
    });
    setResetVersion(previous => previous + 1);
  }, [props.secretRevision, fields, base]);

  const missing = error instanceof MissingSecretsError ? error.paths : [];
  const isDirty = useMemo(() => JSON.stringify(edited) !== JSON.stringify(props.value), [edited, props.value]);
  const optionalUpdated = fields.some(
    field => !field.required && !field.invisible && external && Object.hasOwn(external.revisions, field.key),
  );

  const visibleTopFields = useMemo(
    () =>
      fields.filter(
        field =>
          !field.invisible &&
          (!field.condition ||
            Object.entries(field.condition).every(
              ([key, expected]) => Object.hasOwn(edited, key) && JSON.stringify(edited[key]) === JSON.stringify(expected),
            )),
      ),
    [fields, edited],
  );

  const modifiedTopCount = useMemo(
    () => visibleTopFields.filter(field => isFieldCustomized(field, edited[field.key])).length,
    [visibleTopFields, edited],
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteringActive = Boolean(normalizedQuery) || filterMode === 'modified';

  const filteredTopFields = useMemo(() => {
    if (!filteringActive) return visibleTopFields;
    return visibleTopFields.filter(field => {
      if (filterMode === 'modified' && !isFieldCustomized(field, edited[field.key])) return false;
      return fieldMatchesQuery(field, props.messages, normalizedQuery);
    });
  }, [visibleTopFields, filteringActive, filterMode, edited, props.messages, normalizedQuery]);

  const outlineEntries = useMemo<ConfigOutlineEntry[]>(
    () =>
      filteredTopFields.map(field => ({
        key: field.key,
        label: fieldText(props.messages, field).description ?? field.key,
        modified: isFieldCustomized(field, edited[field.key]),
        count: fieldCollectionCount(field, edited[field.key]),
      })),
    [filteredTopFields, props.messages, edited],
  );

  const showOutlineRail = layout === 'page' && !props.collapseOptional && visibleTopFields.length > 0;
  const showCompactFilter =
    Boolean(props.searchable) &&
    !props.collapseOptional &&
    (layout === 'page' || visibleTopFields.length >= COMPACT_SEARCH_THRESHOLD);

  const element = useRef<HTMLFormElement>(null);
  const typing = useRef(false);

  useEffect(() => {
    if (!showOutlineRail || typeof IntersectionObserver === 'undefined') return;
    const container = element.current;
    if (!container) return;
    const nodes = Array.from(container.querySelectorAll<HTMLElement>('[data-config-field]'));
    if (nodes.length === 0) return;

    const isInnerScroll = typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches;
    const visibleSet = new Set<string>();
    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          const key = (entry.target as HTMLElement).dataset.configField;
          if (!key) continue;
          if (entry.isIntersecting) visibleSet.add(key);
          else visibleSet.delete(key);
        }
        const firstVisible = outlineEntries.find(item => visibleSet.has(item.key));
        if (firstVisible) setActiveKey(firstVisible.key);
      },
      { root: isInnerScroll ? container : null, rootMargin: '-4% 0px -65% 0px', threshold: 0 },
    );

    for (const node of nodes) observer.observe(node);
    return () => observer.disconnect();
  }, [showOutlineRail, outlineEntries]);

  useEffect(() => {
    return () => {
      if (highlightTimer.current !== undefined) window.clearTimeout(highlightTimer.current);
    };
  }, []);

  const jumpToField = (key: string): void => {
    const container = element.current;
    const target = container?.querySelector<HTMLElement>(`[data-config-field="${CSS.escape(key)}"]`);
    if (!container || !target) return;
    if (layout === 'page' && container.scrollHeight > container.clientHeight + 2) {
      const offset = target.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop - 8;
      container.scrollTo({ top: Math.max(0, offset), behavior: 'smooth' });
    } else {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    setActiveKey(key);
    setHighlightedKey(key);
    if (highlightTimer.current !== undefined) window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(() => setHighlightedKey(null), HIGHLIGHT_DURATION_MS);
  };

  const formContextValue = useMemo<FormContextValue>(
    () => ({
      editablePaths: props.editablePaths,
      fieldRevisions: external?.revisions ?? {},
      autoApply: !!props.autoApply,
      layout,
      options: props.options,
      exampleImageURL: props.exampleImageURL,
      commandPrefix: props.commandPrefix,
      onReveal: props.onReveal,
      onRevealMany: props.onRevealMany,
      rootEdited: edited,
      fields,
      messages: props.messages,
      highlightedKey,
    }),
    [
      props.autoApply,
      props.editablePaths,
      layout,
      props.options,
      props.exampleImageURL,
      props.commandPrefix,
      props.onReveal,
      props.onRevealMany,
      edited,
      fields,
      props.messages,
      external,
      highlightedKey,
    ],
  );

  function applyDraftPatch(patch: Record<string, unknown>): void {
    const next = mergeEditedValue(edited, applyMergePatch(edited, patch)) as Record<string, unknown>;
    const revisions = { ...external?.revisions };
    for (const key of Object.keys(patch)) {
      if (!equalConfigValue(edited[key], next[key])) {
        Object.defineProperty(revisions, key, {
          value: (Object.hasOwn(revisions, key) ? revisions[key] : 0) + 1,
          enumerable: true,
          configurable: true,
        });
      }
    }
    // 页面有权限改隐藏字段和删除字段；以合入页面结果后的配置为表单补丁基线。
    setExternal({ base: applyPatchToDraftBase(base as Record<string, unknown>, edited, patch), revisions });
    setEdited(next);
    setError(null);
  }

  function change(input: unknown): void {
    const next = input as ConfigValues;
    setEdited(next);
    setError(null);
    const queue = props.autoApply;
    if (!queue) return;
    const key = Object.keys(next).find(name => next[name] !== edited[name]);
    if (key === undefined) return;
    const delayed = typing.current;
    queue.change(
      key,
      {
        patch(previous) {
          if (!element.current?.reportValidity()) return {};
          try {
            const patch = buildPatch(previous, submissionFields(next, fields, false), fields.filter(field => field.key === key));
            return props.editablePaths ? editablePatch(patch, props.editablePaths) : patch;
          } catch (caught) {
            if (!(caught instanceof Error)) throw caught;
            setError(caught);
            return {};
          }
        },
        accept(saved) {
          setEdited(draft => (draft[key] === next[key] ? { ...draft, [key]: editableValue(saved[key]) } : draft));
        },
      },
      delayed,
    );
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (props.autoApply) return props.autoApply.flush();
    if (!event.currentTarget.reportValidity()) return;
    let patch: Record<string, unknown>;
    try {
      patch = buildPatch(base, submissionFields(edited, fields, false), fields);
      if (props.editablePaths) patch = editablePatch(patch, props.editablePaths);
    } catch (caught) {
      if (!(caught instanceof Error)) throw caught;
      setError(caught);
      return;
    }
    setError(null);
    props.onSubmit(patch, external?.base);
  }

  const modifiedLabel = props.profileOverrideMode ? ui.configFilterOverridden : ui.configFilterModified;

  return (
    <FormContext.Provider value={formContextValue}>
      <div className={cn(styles.root, layout === 'page' && styles.pageRoot)}>
        {props.draftAction?.(edited, applyDraftPatch)}

        <div className={cn(styles.pageGrid, showOutlineRail && styles.pageGridWithRail)}>
          <form
            id={props.formId}
            ref={element}
            className={cn('min-w-0', layout === 'page' && styles.pageForm)}
            onInputCapture={event => {
              const target = event.target;
              typing.current =
                target instanceof HTMLTextAreaElement ||
                (target instanceof HTMLInputElement && !['checkbox', 'radio', 'range'].includes(target.type));
              queueMicrotask(() => {
                typing.current = false;
              });
            }}
            onBlur={() => props.autoApply?.flush()}
            onSubmit={submit}
            onInvalidCapture={event => {
              let details = (event.target as HTMLElement).closest('details');
              while (details) {
                details.open = true;
                details = details.parentElement?.closest('details') ?? null;
              }
            }}
          >
            {showCompactFilter && (
              <ConfigFilterBar
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                filterMode={filterMode}
                onFilterModeChange={setFilterMode}
                totalCount={visibleTopFields.length}
                modifiedCount={modifiedTopCount}
                modifiedLabel={modifiedLabel}
                className={cn(styles.compactFilter, layout === 'compact' && styles.stickyCompactFilter)}
              />
            )}

            {props.collapseOptional ? (
              <>
                <Fields
                  key={resetVersion}
                  fields={fields.filter(field => field.required)}
                  value={edited}
                  original={base as Record<string, unknown>}
                  path={[]}
                  messages={props.messages}
                  missing={missing}
                  onChange={next => {
                    setEdited(next as Record<string, unknown>);
                    setError(null);
                  }}
                />
                {fields.some(field => !field.required && !field.invisible) && (
                  <div className="mt-3">
                    <Disclosure
                      key={optionalUpdated ? 'updated' : 'normal'}
                      summary={ui.advancedSettings}
                      defaultOpen={optionalUpdated}
                    >
                      <Fields
                        key={resetVersion}
                        fields={fields.filter(field => !field.required)}
                        value={edited}
                        original={base as Record<string, unknown>}
                        path={[]}
                        messages={props.messages}
                        missing={missing}
                        onChange={next => {
                          setEdited(next as Record<string, unknown>);
                          setError(null);
                        }}
                      />
                    </Disclosure>
                  </div>
                )}
              </>
            ) : filteredTopFields.length === 0 && filteringActive ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--color-line)] px-4 py-10 text-center">
                <p className="m-0 text-sm text-[var(--color-ink-muted)]">{ui.noMatchingConfigFields}</p>
                <Button
                  size="sm"
                  variant="soft"
                  onClick={() => {
                    setSearchQuery('');
                    setFilterMode('all');
                  }}
                >
                  {ui.clearFilter}
                </Button>
              </div>
            ) : (
              <Fields
                key={resetVersion}
                fields={filteringActive ? filteredTopFields : fields}
                value={edited}
                original={base as Record<string, unknown>}
                path={[]}
                messages={props.messages}
                missing={missing}
                onChange={change}
              />
            )}

            {error && (
              <div role="alert" className="form-error mt-4">
                <div>
                  <p className="m-0 font-semibold">
                    {error instanceof MissingSecretsError ? ui.missingSecrets : ui.patchError}
                  </p>
                  <pre className="mt-1 mb-0 whitespace-pre-wrap font-mono text-xs">{error.message}</pre>
                </div>
              </div>
            )}

            {props.autoApply || props.hideSubmit ? null : props.onDiscard ? (
              isDirty && (
                <div className="alona-glass-elevated sticky bottom-4 z-20 mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[color-mix(in_srgb,var(--color-accent)_35%,var(--color-glass-border))] px-4 py-3 shadow-[var(--shadow-glow-accent)]">
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--color-ink)]">
                    <span className="h-2 w-2 rounded-full bg-[var(--color-accent)]" aria-hidden="true" />
                    {ui.unsavedChanges}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      className="discard-button"
                      disabled={!isDirty}
                      onClick={() => {
                        setEdited(editableValue(props.value) as Record<string, unknown>);
                        setExternal(undefined);
                        setError(null);
                        setResetVersion(version => version + 1);
                        props.onDiscard?.();
                      }}
                    >
                      {ui.discard}
                    </button>
                    <button type="submit" className="save-button" disabled={!isDirty}>
                      {ui.save}
                    </button>
                  </div>
                </div>
              )
            ) : (
              <div className="mt-5 flex items-center justify-end gap-2">
                {props.footer ?? (
                  <button type="submit" className="save-button">
                    {ui.save}
                  </button>
                )}
              </div>
            )}
          </form>

          {showOutlineRail && (
            <div className={styles.outlineRail}>
              <ConfigOutlineRail
                entries={outlineEntries}
                activeKey={activeKey ?? outlineEntries[0]?.key ?? null}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                filterMode={filterMode}
                onFilterModeChange={setFilterMode}
                totalCount={visibleTopFields.length}
                modifiedCount={modifiedTopCount}
                modifiedLabel={modifiedLabel}
                onJump={jumpToField}
              />
            </div>
          )}
        </div>
      </div>
    </FormContext.Provider>
  );
}

/** schemaDefaults 返回 Schema 声明的缺省值，用作新建配置的初始草稿。 */
export function schemaDefaults(schema: unknown): Record<string, unknown> {
  return templateDefaults(fieldsFromSchema(schema));
}

// 新行与新选模板预填声明过的默认值，读取的配置仍由 SDK 补齐。
function templateDefaults(fields: Field[]): Record<string, unknown> {
  return Object.fromEntries(
    fields.flatMap(field =>
      Object.hasOwn(field, 'defaultValue')
        ? [[field.key, structuredClone(field.defaultValue)]]
        : field.type === 'object'
          ? [[field.key, templateDefaults(field.children ?? [])]]
          : [],
    ),
  );
}

function SingleTemplateControl(props: FieldProps & { id: string }): JSX.Element {
  const ui = useUI();
  const value = props.value as Record<string, unknown> | undefined;
  const templates = props.field.templates ?? [];
  const chosen = templates.find(template => value && Object.hasOwn(value, template.key));
  const original = value && originalValues.get(value);
  const text = chosen && templateText(props.messages, chosen);

  const edit = (next: unknown): void => {
    if (next !== null && typeof next === 'object') {
      preserveOriginalIdentity(next, value);
    }
    props.onChange(next);
  };

  return (
    <div className="space-y-3">
      <OptionSelect
        id={props.id}
        className="w-full"
        aria-label={fieldText(props.messages, props.field).description}
        required={props.field.required}
        value={chosen?.key ?? ''}
        onChange={(event: ChangeEvent<HTMLSelectElement>) => {
          const picked = templates.find(candidate => candidate.key === event.currentTarget.value);
          edit(picked ? { [picked.key]: templateDefaults(picked.children) } : null);
        }}
      >
        <option value="">{ui.chooseTemplate}</option>
        {templates.map(candidate => (
          <option key={candidate.key} value={candidate.key}>
            {templateText(props.messages, candidate).name}
          </option>
        ))}
      </OptionSelect>
      {text?.hint && <p className="field-hint m-0">{text.hint}</p>}
      {chosen && (
        <div className="rounded-xl border border-[var(--color-line)] bg-[color-mix(in_srgb,var(--color-surface-2)_38%,var(--color-surface))] px-3.5 py-2.5">
          <Fields
            key={chosen.key}
            fields={chosen.children}
            value={value?.[chosen.key] as Record<string, unknown>}
            original={(original && Object.hasOwn(original, chosen.key) ? original[chosen.key] : undefined) as Record<string, unknown>}
            path={[...props.path, chosen.key]}
            messages={props.messages}
            missing={props.missing}
            onChange={next => edit({ [chosen.key]: next })}
          />
        </div>
      )}
    </div>
  );
}
