import { useRef, useState } from 'react';
import type { JSX } from 'react';
import { Eye, ImageOff, Maximize2, MessageSquare } from 'lucide-react';
import { useUI } from '../i18n/UI';
import type { ExampleSegment, ReplyExample } from '../schema/model';
import { Dialog } from '../ui/Dialog';

/** ConfigFieldExamplesProps 定义字段示例预览组件的输入。 */
export interface ConfigFieldExamplesProps {
  examples: readonly ReplyExample[];
  commandPrefix?: string;
  exampleImageURL?: (image: string) => string;
  formatText: (template: string) => string;
}

/**
 * ExampleImage 渲染单张示例图片；支持点击弹出灯箱查看原图，
 * 缺少地址或加载失败时以占位提示降级。
 */
function ExampleImage({ src, image, alt }: { src?: string; image: string; alt?: string }): JSX.Element {
  const ui = useUI();
  const [failed, setFailed] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  if (!src) {
    return (
      <span className="alona-example-image-fallback">
        <ImageOff size={13} className="alona-example-image-fallback-icon" aria-hidden="true" />
        <span>{alt ?? image}</span>
      </span>
    );
  }

  if (failed) {
    return (
      <span className="alona-example-image-fallback" role="status">
        <ImageOff size={13} className="alona-example-image-fallback-icon" aria-hidden="true" />
        <span>
          {ui.imageLoadFailed}: {alt ?? image}
        </span>
      </span>
    );
  }

  const label = alt ? `${ui.viewFullImage}: ${alt}` : ui.viewFullImage;
  const dialogTitle = alt || image;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="alona-example-image-trigger"
        aria-label={label}
        onClick={() => setLightboxOpen(true)}
      >
        <img src={src} alt={alt ?? ''} className="alona-example-image" onError={() => setFailed(true)} />
        <span className="alona-example-image-zoom-hint" aria-hidden="true">
          <Maximize2 size={13} />
        </span>
      </button>
      <Dialog
        open={lightboxOpen}
        onOpenChange={setLightboxOpen}
        title={dialogTitle}
        size="xl"
        returnFocusRef={triggerRef}
      >
        <img src={src} alt={alt ?? ''} className="alona-example-lightbox-image" />
      </Dialog>
    </>
  );
}

/** ExampleReplyContent 渲染字符串或图文片段数组形式的示例内容。 */
function ExampleReplyContent({
  reply,
  exampleImageURL,
  formatText,
}: {
  reply: string | ExampleSegment[];
  exampleImageURL?: (image: string) => string;
  formatText: (template: string) => string;
}): JSX.Element | null {
  if (typeof reply === 'string') {
    return <div className="alona-example-text">{formatText(reply)}</div>;
  }
  if (!Array.isArray(reply)) {
    return null;
  }
  return (
    <div className="alona-example-segments">
      {reply.map((seg, segIdx) => {
        if ('text' in seg) {
          return (
            <div key={segIdx} className="alona-example-text">
              {formatText(seg.text)}
            </div>
          );
        }
        const imageSrc = exampleImageURL ? exampleImageURL(seg.image) : '';
        return <ExampleImage key={`${segIdx}:${imageSrc}`} src={imageSrc} image={seg.image} alt={seg.alt} />;
      })}
    </div>
  );
}

/**
 * ConfigFieldExamples 以自适应双态渲染配置字段的示例预览：
 * 非空输入呈现为迷你聊天问答气泡，空输入自动退化为纯净的效果展示卡。
 */
export function ConfigFieldExamples({
  examples,
  commandPrefix,
  exampleImageURL,
  formatText,
}: ConfigFieldExamplesProps): JSX.Element | null {
  const ui = useUI();
  if (examples.length === 0) {
    return null;
  }

  const rendered = examples.map(example => ({
    example,
    input: formatText(example.input).trim(),
  }));
  const hasChatTurn = rendered.some(entry => entry.input.length > 0);

  return (
    <div className="alona-field-examples w-full" aria-label={ui.examples}>
      <div className="alona-field-examples-header">
        {hasChatTurn ? <MessageSquare size={12} className="alona-field-examples-icon" aria-hidden="true" /> : <Eye size={12} className="alona-field-examples-icon" aria-hidden="true" />}
        <span>{ui.examples}</span>
      </div>
      <div className="alona-field-examples-list">
        {rendered.map(({ example, input }, index) => (
          <div key={index} className="alona-field-example-item">
            {input.length > 0 ? (
              <div className="alona-example-chat-turn">
                <div className="alona-example-input-row">
                  <code className="alona-example-input-bubble">{`${commandPrefix ?? ''}${input}`}</code>
                </div>
                <div className="alona-example-reply-row">
                  <div className="alona-example-reply-bubble">
                    <ExampleReplyContent
                      reply={example.reply}
                      exampleImageURL={exampleImageURL}
                      formatText={formatText}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="alona-example-showcase">
                <ExampleReplyContent
                  reply={example.reply}
                  exampleImageURL={exampleImageURL}
                  formatText={formatText}
                />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
