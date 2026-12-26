import { useState, type JSX } from 'react';
import { Settings } from 'lucide-react';
import { useDraft } from '@/components/UnsavedChanges';
import { useUI } from '@i18n/UI';
import { currentFontSize, maxFontSize, minFontSize, saveFontSize } from '@/theme/fontSize';
import { Button } from '@/ui/Button';
import { Slider } from '@/ui/Slider';
import { TabBar } from '@/ui/Tabs';
import { toast } from '@/ui/toast';
import { Row } from './Row';

/** 字体大小设置：调整时只改变预览，保存后应用到整个 WebUI。 */
export function FontSizeSetting(): JSX.Element {
  const ui = useUI();
  const [saved, setSaved] = useState(currentFontSize);
  const [size, setSize] = useState(saved);
  useDraft(size !== saved, {
    save: async () => {
      try {
        saveFontSize(size);
      } catch (error) {
        toast.error(error);
        return false;
      }
      setSaved(size);
      return true;
    },
    discard: () => setSize(saved),
  });

  return (
    <>
      <Row setting="fontSize">
        <TabBar
          variant="pill"
          value={String(size)}
          onValueChange={value => setSize(Number(value))}
          aria-label={ui.fontSize}
          items={[
            { value: '13', label: ui.fontSizeSmall },
            { value: '14', label: ui.fontSizeStandard },
            { value: '16', label: ui.fontSizeLarge },
            { value: '18', label: ui.fontSizeExtraLarge },
          ]}
        />
        <Slider
          className="w-60"
          aria-label={ui.fontSize}
          value={size}
          min={minFontSize}
          max={maxFontSize}
          onChange={setSize}
          formatValue={value => `${value}px`}
        />
      </Row>
      {/* 预览内容按草稿字号与当前字号之比缩放，不受已保存字号影响 */}
      <div className="overflow-hidden rounded-xl border border-[var(--color-line)] bg-[var(--color-bg)]">
        <div inert role="img" aria-label={ui.fontSizePreview} className="flex flex-col gap-3 p-4" style={{ zoom: size / saved }}>
          <strong className="flex items-center gap-2 text-lg font-bold"><Settings size={18} />{ui.settings}</strong>
          <div className="flex items-center justify-between gap-3">
            <span className="min-w-0">
              <span className="block text-sm font-semibold">{ui.uiLanguage}</span>
              <span className="block text-xs text-[var(--color-ink-muted)]">{ui.uiLanguageDesc}</span>
            </span>
            <Button size="sm" variant="primary">{ui.refresh}</Button>
          </div>
        </div>
      </div>
    </>
  );
}
