const INPUT_DELAY_MS = 800;

export type ConfigValues = Record<string, unknown>;

export interface ConfigEdit {
  patch: (base: ConfigValues) => ConfigValues;
  accept: (value: ConfigValues) => void;
}

/** ConfigQueue 按键合并编辑并串行提交，失败时保留待提交的编辑。 */
export class ConfigQueue<Edit = ConfigEdit> {
  private edits = new Map<string, Edit>();
  private timer?: ReturnType<typeof setTimeout>;
  private running = false;
  private paused = false;
  private checking?: Edit;

  constructor(private commit: (edit: Edit) => Promise<boolean>) {}

  change(key: string, edit: Edit, typing: boolean): void {
    this.edits.set(key, edit);
    clearTimeout(this.timer);
    if (typing) this.timer = setTimeout(() => this.flush(), INPUT_DELAY_MS);
    else this.flush();
  }

  flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.running && !this.paused) void this.drain();
  }

  retry(): void {
    this.paused = false;
    this.flush();
  }

  checkFirst(edit: Edit): void {
    this.checking = edit;
  }

  clear(): void {
    this.edits.clear();
    this.checking = undefined;
    this.paused = false;
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private async drain(): Promise<void> {
    this.running = true;
    if (this.checking) {
      const original = this.checking;
      if (!(await this.commit(original))) {
        this.paused = true;
        this.running = false;
        return;
      }
      this.checking = undefined;
    }
    for (const [key, edit] of this.edits) {
      if (this.timer) break;
      this.edits.delete(key);
      if (!(await this.commit(edit))) {
        if (!this.checking && !this.edits.has(key)) this.edits.set(key, edit);
        this.paused = true;
        break;
      }
    }
    this.running = false;
  }
}
