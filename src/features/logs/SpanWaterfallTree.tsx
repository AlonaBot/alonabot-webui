import type { JSX } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  GitBranch,
  History,
  Loader2,
  XCircle,
} from 'lucide-react';
import type { SpanSummary } from '../../api/logs';
import { useUI } from '../../i18n/UI';
import {
  computeSpanBarGeometry,
  formatDurationMs,
  isAbnormalStatus,
  type SpanTreeRow,
  type WaterfallScale,
} from './traceFormat';
import {
  CategoryIcon,
  getCategoryClass,
  getCategoryLabel,
  getStatusLabel,
  getWaterfallBarClass,
} from './traceIcons';

interface SpanWaterfallTreeProps {
  readonly rows: SpanTreeRow[];
  readonly scale: WaterfallScale;
  readonly selectedSpanId: string | null;
  readonly onSelectSpan: (span: SpanSummary) => void;
  readonly onToggleExpand: (span: SpanSummary) => void;
  readonly onLoadMoreChildren: (parentKey: string) => void;
  readonly logsOnly: boolean;
  readonly loading: boolean;
}

export function SpanWaterfallTree(props: SpanWaterfallTreeProps): JSX.Element {
  const {
    rows,
    scale,
    selectedSpanId,
    onSelectSpan,
    onToggleExpand,
    onLoadMoreChildren,
    logsOnly,
    loading,
  } = props;
  const ui = useUI();

  if (logsOnly && rows.length === 0) {
    return (
      <div className="alona-trace-waterfall-section alona-trace-waterfall-logs-only">
        <div className="alona-trace-logs-only-card">
          <History size={16} className="shrink-0 text-[var(--color-accent)]" aria-hidden="true" />
          <span>{ui.logsTraceLogsOnly}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="alona-trace-waterfall-section">
      {/* 吸顶表头与 5 档时间轴标尺 */}
      <div className="alona-trace-wf-header">
        <div className="alona-trace-wf-col-tree">
          <GitBranch size={13} className="text-[var(--color-accent)]" aria-hidden="true" />
          <span>{ui.logsTraceTreeColumn}</span>
        </div>
        <div className="alona-trace-wf-col-axis" aria-hidden="true">
          {scale.ticks.map((tick, idx) => (
            <span key={`${idx}-${tick}`} className="alona-trace-wf-tick">{tick}</span>
          ))}
        </div>
      </div>

      {/* 树节点 + 瀑布条滚动区 */}
      <div className="alona-trace-wf-rows" role="tree" aria-label={ui.logsTraceTreeColumn}>
        {loading && rows.length === 0 ? (
          <div className="alona-trace-wf-loading">
            <Loader2 size={15} className="animate-spin text-[var(--color-accent)]" aria-hidden="true" />
            <span>{ui.logsTraceLoadingDetail}</span>
          </div>
        ) : (
          rows.map((row) => {
            const { span, depth, ancestorHasMore, isLastSibling, isOrphan, hasChildren, expanded, loadingChildren, hasMoreChildren, isRoot } = row;
            const isSelected = selectedSpanId === span.span_id;
            const isAbnormal = isAbnormalStatus(span.status);
            const bar = computeSpanBarGeometry(span, scale);
            const durLabel = formatDurationMs(bar.durationMs);
            const statusChip = isAbnormal ? getStatusLabel(span.status, span.reason, false, ui) : null;

            return (
              <div key={span.span_id}>
                <div
                  role="treeitem"
                  aria-selected={isSelected}
                  aria-expanded={hasChildren ? expanded : undefined}
                  tabIndex={0}
                  className={`alona-trace-wf-row ${isSelected ? 'alona-is-selected' : ''}`}
                  onClick={() => onSelectSpan(span)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectSpan(span);
                    }
                  }}
                >
                  {/* 左列：树形缩进连线 + 折叠钮 + 类别图标徽章 + 操作与来源 */}
                  <div className="alona-trace-wf-tree-cell">
                    {depth > 0 && (
                      <div className="alona-trace-tree-guides" style={{ width: `${depth * 18}px` }} aria-hidden="true">
                        {ancestorHasMore.map((hasLine, levelIdx) =>
                          hasLine ? (
                            <span
                              key={levelIdx}
                              className="alona-trace-guide-v"
                              style={{ left: `${levelIdx * 18 + 7}px` }}
                            />
                          ) : null,
                        )}
                        <span
                          className={`alona-trace-guide-v ${isLastSibling ? 'alona-is-half' : ''}`}
                          style={{ left: `${(depth - 1) * 18 + 7}px` }}
                        />
                        <span
                          className="alona-trace-guide-h"
                          style={{ left: `${(depth - 1) * 18 + 7}px`, width: '11px' }}
                        />
                      </div>
                    )}

                    {hasChildren ? (
                      <button
                        type="button"
                        className="alona-trace-wf-toggle"
                        aria-label={expanded ? ui.logsTraceCollapseSpan : ui.logsTraceExpandSpan}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleExpand(span);
                        }}
                      >
                        {loadingChildren ? (
                          <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                        ) : expanded ? (
                          <ChevronDown size={13} aria-hidden="true" />
                        ) : (
                          <ChevronRight size={13} aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      <span className="alona-trace-wf-toggle-spacer" aria-hidden="true" />
                    )}

                    <span
                      className={`alona-trace-cat-icon-badge ${getCategoryClass(span.category, isAbnormal)}`}
                      title={getCategoryLabel(span.category, ui)}
                      aria-label={getCategoryLabel(span.category, ui)}
                    >
                      <CategoryIcon category={span.category} size={13} />
                    </span>

                    <span className="alona-trace-span-op" title={span.operation || span.name}>
                      {span.operation || span.name}
                    </span>

                    {span.source && (
                      <span className="alona-trace-span-src" title={span.source}>
                        {span.source}
                      </span>
                    )}

                    {statusChip && (
                      <span className={`alona-trace-span-status-tag alona-is-${span.status}`}>
                        {span.status === 'failed' ? (
                          <XCircle size={10} aria-hidden="true" />
                        ) : (
                          <AlertTriangle size={10} aria-hidden="true" />
                        )}
                        <span>{statusChip}</span>
                      </span>
                    )}

                    {isOrphan && (
                      <span className="alona-trace-span-orphan-tag" title={ui.logsTraceOrphanBranch}>
                        <AlertTriangle size={10} aria-hidden="true" />
                        <span>{ui.logsTraceOrphanBranch}</span>
                      </span>
                    )}
                  </div>

                  {/* 右列：比例瀑布条与耗时数字 */}
                  <div className="alona-trace-wf-bar-cell">
                    <div className="alona-trace-wf-track">
                      <div
                        className={`alona-trace-wf-bar ${getWaterfallBarClass(span.category, span.status)}`}
                        style={{
                          left: `${bar.leftPct}%`,
                          width: `${bar.widthPct}%`,
                        }}
                      >
                        {bar.labelInside && (
                          <span className="alona-trace-wf-bar-label alona-is-inside">{durLabel}</span>
                        )}
                      </div>
                      {!bar.labelInside && (
                        <span
                          className={`alona-trace-wf-bar-label ${isAbnormal ? 'alona-is-abnormal' : ''}`}
                          style={
                            bar.labelOnLeft
                              ? { right: `${Math.max(2, 100 - bar.leftPct + 2)}%` }
                              : { left: `${Math.min(92, bar.leftPct + bar.widthPct + 2)}%` }
                          }
                        >
                          {durLabel}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {expanded && hasMoreChildren && (
                  <div className="alona-trace-wf-more-row" style={{ paddingLeft: `${(depth + 1) * 18 + 24}px` }}>
                    <button
                      type="button"
                      className="alona-trace-wf-more-btn"
                      onClick={() => onLoadMoreChildren(isRoot ? '__root__' : span.span_id)}
                    >
                      {ui.logsTraceLoadMoreSpans}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
