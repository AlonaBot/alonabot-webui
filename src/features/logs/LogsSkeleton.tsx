import type { JSX } from 'react';
import { useUI } from '../../i18n/UI';
import { useLoadingPlaceholder } from '../../ui/ContentSwap';

interface SkeletonRowSpec {
  readonly sourceWidth: number;
  readonly messageWidth: string;
  readonly opacity: number;
}

/** 模拟真实终端日志的列宽与错落正文节奏，自上而下轻微衰减透明度。 */
const SKELETON_ROWS: readonly SkeletonRowSpec[] = [
  { sourceWidth: 88, messageWidth: '64%', opacity: 1 },
  { sourceWidth: 108, messageWidth: '48%', opacity: 0.94 },
  { sourceWidth: 76, messageWidth: '72%', opacity: 0.88 },
  { sourceWidth: 96, messageWidth: '38%', opacity: 0.82 },
  { sourceWidth: 112, messageWidth: '58%', opacity: 0.76 },
  { sourceWidth: 82, messageWidth: '74%', opacity: 0.68 },
  { sourceWidth: 102, messageWidth: '44%', opacity: 0.6 },
  { sourceWidth: 86, messageWidth: '62%', opacity: 0.52 },
  { sourceWidth: 94, messageWidth: '32%', opacity: 0.44 },
  { sourceWidth: 78, messageWidth: '54%', opacity: 0.36 },
];

export interface LogsSkeletonProps {
  /** 渲染占位行数，默认 10 行。 */
  rows?: number;
}

/**
 * LogsSkeleton 为暗色终端视口渲染低对比半透明日志行骨架。
 *
 * 每行按真实日志列结构排布：等宽时间戳条、错落组件徽标条、级别短条与参差正文条。
 */
export function LogsSkeleton({ rows = SKELETON_ROWS.length }: LogsSkeletonProps): JSX.Element {
  useLoadingPlaceholder();
  const ui = useUI();
  const visibleRows = SKELETON_ROWS.slice(0, Math.max(1, rows));

  return (
    <div
      role="status"
      aria-label={ui.loading}
      className="flex flex-col py-1"
    >
      {visibleRows.map((row, index) => (
        <div
          key={index}
          aria-hidden="true"
          style={{ opacity: row.opacity }}
          className="flex min-h-[26px] items-center gap-2 border-b border-[color-mix(in_srgb,var(--color-console-line)_42%,transparent)] px-1.5 py-1.5 last:border-b-0"
        >
          {/* 展开箭头占位 */}
          <span className="alona-skeleton-console h-2.5 w-2.5 shrink-0 rounded-[3px]" />
          {/* 等宽时间戳条 */}
          <span className="alona-skeleton-console h-3 w-[108px] shrink-0 rounded-[4px]" />
          {/* 组件徽标条（淡强调色呼应日志源列） */}
          <span
            className="alona-skeleton-console-accent h-3 shrink-0 rounded-[4px]"
            style={{ width: `${row.sourceWidth}px` }}
          />
          {/* 日志级别短条 */}
          <span className="alona-skeleton-console h-3 w-[46px] shrink-0 rounded-[4px]" />
          {/* 错落宽度正文条 */}
          <span className="min-w-0 flex-1">
            <span
              className="alona-skeleton-console block h-3 rounded-[4px]"
              style={{ width: row.messageWidth }}
            />
          </span>
        </div>
      ))}
    </div>
  );
}
