import { Fragment, type ReactElement, type ReactNode } from 'react';

/** CodeSpan 表示按反引号切分后的单个文本或行内代码片段。 */
export interface CodeSpan {
  readonly code: boolean;
  readonly value: string;
}

/** CodeTextProps 声明行内代码文本渲染组件的入参。 */
export interface CodeTextProps {
  readonly text: string;
  readonly className?: string;
}

/** splitCodeSpans 将成对反引号包裹的非空片段识别为行内代码，未闭合或空反引号原样保留。 */
export function splitCodeSpans(text: string): readonly CodeSpan[] {
  const spans: CodeSpan[] = [];
  for (const part of text.split(/(`[^`]+`)/g)) {
    if (!part) continue;
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      spans.push({ code: true, value: part.slice(1, -1) });
    } else {
      spans.push({ code: false, value: part });
    }
  }
  return spans;
}

/** renderCodeText 将含反引号的文案渲染为带 .alona-code 胶囊装饰的 React 节点列表。 */
export function renderCodeText(text: string): ReactNode[] {
  return splitCodeSpans(text).map((span, index) =>
    span.code ? (
      <code key={index} className="alona-code">
        {span.value}
      </code>
    ) : (
      <Fragment key={index}>{span.value}</Fragment>
    ),
  );
}

/** CodeText 渲染可能穿插反引号行内代码的说明文案。 */
export function CodeText({ text, className }: CodeTextProps): ReactElement {
  const nodes = renderCodeText(text);
  if (className) {
    return <span className={className}>{nodes}</span>;
  }
  return <>{nodes}</>;
}
