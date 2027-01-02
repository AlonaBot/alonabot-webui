import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type JSX, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { useUI } from '@i18n/UI';
import { cn } from '@/lib/cn';
import { addLeaveGuard } from '@/shell/router';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { toast } from '@/ui/toast';

/** 一份本地草稿。save 返回 false 表示没有保存成功，原因由草稿所在界面显示。 */
export interface Draft {
  readonly save: () => Promise<boolean>;
  readonly discard: () => void | Promise<void>;
}

/** 同一界面里的草稿共用一条保存栏和一次离开确认。 */
export interface DraftScope {
  readonly dirty: boolean;
  readonly busy: boolean;
  /** 正在保存；放弃修改时只有 busy 为 true。 */
  readonly saving: boolean;
  readonly asking: boolean;
  /** 登记有未保存修改的草稿，返回注销函数。 */
  readonly add: (draft: Draft) => () => void;
  readonly save: () => Promise<void>;
  readonly discard: () => Promise<void>;
  /** 没有未保存修改时立即执行 action，否则先询问；保存成功或放弃修改后才执行。 */
  readonly guard: (action: () => unknown) => unknown;
  readonly cancel: () => void;
}

const DraftScopeContext = createContext<DraftScope | null>(null);

/** useDraftScope 创建草稿范围，并让站内导航、前进后退与关闭页面都先询问。 */
export function useDraftScope(): DraftScope {
  const drafts = useRef(new Set<Draft>());
  const proceed = useRef<(() => void) | null>(null);
  const settling = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [running, setRunning] = useState<'save' | 'discard' | null>(null);
  const [asking, setAsking] = useState(false);

  const add = useCallback((draft: Draft) => {
    drafts.current.add(draft);
    setDirty(true);
    return () => {
      drafts.current.delete(draft);
      setDirty(drafts.current.size > 0);
    };
  }, []);

  const ask = useCallback((action: () => void) => {
    proceed.current = action;
    setAsking(true);
  }, []);
  const cancel = useCallback(() => {
    proceed.current = null;
    setAsking(false);
  }, []);
  const guard = useCallback((action: () => unknown) => (drafts.current.size > 0 ? ask(action) : action()), [ask]);

  useEffect(() => addLeaveGuard({ pending: () => drafts.current.size > 0, ask }), [ask]);

  const settle = useCallback(async (kind: 'save' | 'discard', run: (draft: Draft) => Promise<boolean>) => {
    if (settling.current) return;
    settling.current = true;
    setRunning(kind);
    // 失败的草稿重新读取配置时会短暂注销，能否离开以每份草稿的结果为准。
    let settled = true;
    for (const draft of [...drafts.current]) {
      // 立即移出集合，后续动作里的导航不会因界面尚未重绘而再次询问。
      try {
        if (await run(draft)) drafts.current.delete(draft);
        else settled = false;
      } catch (error) {
        settled = false;
        toast.error(error);
      }
    }
    settling.current = false;
    setRunning(null);
    setDirty(drafts.current.size > 0);
    const action = proceed.current;
    cancel();
    if (settled && drafts.current.size === 0) action?.();
  }, [cancel]);

  const save = useCallback(() => {
    // 先关闭询问，表单才能把焦点移到未通过校验的字段。
    flushSync(() => setAsking(false));
    return settle('save', draft => draft.save());
  }, [settle]);

  const discard = useCallback(() => settle('discard', async draft => {
    await draft.discard();
    return true;
  }), [settle]);

  return useMemo(
    () => ({ dirty, busy: running !== null, saving: running === 'save', asking, add, save, discard, guard, cancel }),
    [dirty, running, asking, add, save, discard, guard, cancel],
  );
}

/** DraftScopeProvider 向子界面提供草稿范围，并渲染离开确认；inline 时由子界面用 LeavePrompt 就地询问，不再弹出对话框。 */
export function DraftScopeProvider({ scope, inline = false, children }: { scope: DraftScope; inline?: boolean; children: ReactNode }): JSX.Element {
  const ui = useUI();
  return (
    <DraftScopeContext.Provider value={scope}>
      {children}
      {!inline && <Dialog
        open={scope.asking}
        onOpenChange={open => { if (!open) scope.cancel(); }}
        size="sm"
        raised
        title={ui.leaveUnsavedTitle}
        description={ui.leaveUnsavedDesc}
        footer={
          <>
            <Button variant="ghost" className="mr-auto" onClick={scope.cancel}>{ui.keepEditing}</Button>
            <Button variant="danger" disabled={scope.busy} onClick={scope.discard}>{ui.discardChanges}</Button>
            <Button variant="primary" loading={scope.saving} disabled={scope.busy} onClick={scope.save}>{ui.saveChanges}</Button>
          </>
        }
      />}
    </DraftScopeContext.Provider>
  );
}

/** LeavePrompt 在弹窗底部询问如何处理未保存的修改，只在 scope.asking 期间渲染。 */
export function LeavePrompt({ scope }: { scope: DraftScope }): JSX.Element {
  const ui = useUI();
  return (
    <div role="alert" className="flex w-full flex-wrap items-center justify-end gap-2">
      <span className="mr-auto text-sm font-medium text-[var(--color-warning-ink)]">{ui.leaveUnsavedTitle}</span>
      <Button variant="ghost" onClick={scope.cancel}>{ui.keepEditing}</Button>
      <Button variant="danger" disabled={scope.busy} onClick={scope.discard}>{ui.discardChanges}</Button>
      <Button variant="primary" loading={scope.busy} onClick={scope.save}>{ui.saveChanges}</Button>
    </div>
  );
}

/** useCurrentDraftScope 返回所在界面的草稿范围。 */
export function useCurrentDraftScope(): DraftScope {
  const scope = useContext(DraftScopeContext);
  if (!scope) throw new Error('DraftScopeProvider is missing');
  return scope;
}

/** useDraft 在 dirty 期间把草稿登记到所在界面，由保存栏与离开确认统一处理。 */
export function useDraft(dirty: boolean, draft: Draft): void {
  const { add } = useCurrentDraftScope();
  const latest = useRef(draft);
  useLayoutEffect(() => { latest.current = draft; });
  useLayoutEffect(
    () => (dirty ? add({ save: () => latest.current.save(), discard: () => latest.current.discard() }) : undefined),
    [dirty, add],
  );
}

/** DraftSection 为独立的设置区提供离开确认和保存栏。 */
export function DraftSection({ children }: { children: ReactNode }): JSX.Element {
  const scope = useDraftScope();
  return (
    <DraftScopeProvider scope={scope}>
      {children}
      <SaveBar scope={scope} floating />
    </DraftScopeProvider>
  );
}

/** 保存栏下方留有这么多空间时，收起的安装胶囊放得下，不必避让。 */
const DOCK_CLEARANCE = 160;

/** reserveSaveBarSpace 在保存栏停在底部时把它的上沿位置写入 CSS 变量，右下角的悬浮内容据此排到上方。 */
function reserveSaveBarSpace(element: HTMLDivElement): () => void {
  const root = document.documentElement;
  const update = (): void => {
    const { top, bottom } = element.getBoundingClientRect();
    if (window.innerHeight - bottom < DOCK_CLEARANCE) root.style.setProperty('--alona-savebar-top', `${window.innerHeight - top}px`);
    else root.style.removeProperty('--alona-savebar-top');
  };
  // 页面内容增减、窗口缩放和滚动都会移动保存栏。
  const observer = new ResizeObserver(update);
  for (let target: Element | null = element; target; target = target.parentElement) observer.observe(target);
  window.addEventListener('scroll', update, { capture: true, passive: true });
  return () => {
    observer.disconnect();
    window.removeEventListener('scroll', update, { capture: true });
    root.style.removeProperty('--alona-savebar-top');
  };
}

/** SaveBar 在有未保存修改时显示提示、放弃与保存；floating 用于随页面滚动仍停在底部的场合。 */
export function SaveBar({ scope, floating = false }: { scope: DraftScope; floating?: boolean }): JSX.Element | null {
  const ui = useUI();
  if (!scope.dirty) return null;
  return (
    <div
      ref={floating ? reserveSaveBarSpace : undefined}
      className={cn(
        'flex w-full flex-wrap items-center justify-between gap-3',
        floating && 'alona-glass-elevated sticky bottom-24 z-20 shrink-0 rounded-2xl px-4 py-3 shadow-[var(--shadow-popover)] md:bottom-4',
      )}
    >
      <span role="status" className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--color-ink)]">
        <span className="h-2 w-2 rounded-full bg-[var(--color-accent)]" aria-hidden="true" />
        {scope.saving ? ui.saving : ui.unsavedChanges}
      </span>
      <div className="ml-auto flex items-center gap-2">
        <Button size="sm" variant="secondary" disabled={scope.busy} onClick={scope.discard}>{ui.discard}</Button>
        <Button size="sm" variant="primary" loading={scope.saving} disabled={scope.busy} onClick={scope.save}>{ui.saveChanges}</Button>
      </div>
    </div>
  );
}

/** 配置表单里的草稿；patch 在校验未通过时于表单内显示原因并返回 null。 */
export interface FormDraft {
  readonly patch: () => Record<string, unknown> | null;
  readonly reset: () => void;
}

/** 配置编辑器持有的表单草稿入口，表单只报告状态，提交由编辑器完成。 */
export interface FormDraftOwner {
  readonly form: RefObject<FormDraft | null>;
  readonly onDirtyChange: (dirty: boolean) => void;
  readonly save: () => void;
}

/** useFormDraft 向编辑器交付最新的表单草稿与修改状态；没有编辑器时不做任何事。 */
export function useFormDraft(owner: FormDraftOwner | undefined, dirty: boolean, form: FormDraft): void {
  const latest = useRef(form);
  latest.current = form;
  const handle = useMemo<FormDraft>(
    () => ({
      patch: () => latest.current.patch(),
      reset: () => latest.current.reset(),
    }),
    [],
  );
  useLayoutEffect(() => {
    if (!owner) return;
    owner.form.current = handle;
    return () => {
      // 仅当仍是本实例注册的句柄时才清理，避免 ContentSwap 新旧表单交接时误清掉新表单句柄。
      if (owner.form.current === handle) {
        owner.form.current = null;
        owner.onDirtyChange(false);
      }
    };
  }, [owner, handle]);
  useLayoutEffect(() => {
    if (!owner || owner.form.current !== handle) return;
    owner.onDirtyChange(dirty);
  }, [owner, handle, dirty]);
}

/** 一张表单里尚未并入的编辑。 */
export interface PendingEdits {
  readonly active: boolean;
  readonly add: (commit: () => boolean) => () => void;
  /** 依次并入全部编辑；某一项未通过校验时返回 false。 */
  readonly commit: () => boolean;
}

const PendingEditsContext = createContext<PendingEdits | null>(null);

/** PendingEditsProvider 收集子控件里尚未并入表单的编辑。 */
export const PendingEditsProvider = PendingEditsContext.Provider;

/** usePendingEdits 管理一张表单里尚未并入的编辑，例如没按回车的标签文字和未点完成的抽屉。 */
export function usePendingEdits(): PendingEdits {
  const commits = useRef(new Set<() => boolean>());
  const [active, setActive] = useState(false);
  const add = useCallback((commit: () => boolean) => {
    commits.current.add(commit);
    setActive(true);
    return () => {
      commits.current.delete(commit);
      setActive(commits.current.size > 0);
    };
  }, []);
  const commit = useCallback(() => [...commits.current].every(entry => {
    let accepted = false;
    // 逐项同步重绘，后一项才能基于前一项的结果合并。
    flushSync(() => { accepted = entry(); });
    return accepted;
  }), []);
  return useMemo(() => ({ active, add, commit }), [active, add, commit]);
}

/** usePendingEdit 在 active 期间把控件内的编辑登记到所在表单。 */
export function usePendingEdit(active: boolean, commit: () => boolean): void {
  const add = useContext(PendingEditsContext)?.add;
  const latest = useRef(commit);
  useLayoutEffect(() => { latest.current = commit; });
  useLayoutEffect(() => (active ? add?.(() => latest.current()) : undefined), [active, add]);
}
