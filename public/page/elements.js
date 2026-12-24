// 扩展页面共享控件，业务脚本可在解析页面时直接创建和赋值。
(() => {
  const labels = JSON.parse(document.currentScript.dataset.labels);

  class PageSelect extends HTMLElement {
    static observedAttributes = ['value', 'disabled', 'aria-label', 'name'];
    control = document.createElement('select');
    observer = new MutationObserver(() => this.syncOptions());

    connectedCallback() {
      this.control.className = 'ab-select';
      this.control.onchange = () => { this.value = this.control.value; };
      this.syncOptions();
      this.observer.observe(this, { childList: true });
    }
    disconnectedCallback() { this.observer.disconnect(); }
    syncOptions() {
      if (this.control.parentNode !== this) {
        if (this.children.length) this.control.replaceChildren();
        this.prepend(this.control);
      }
      for (const option of this.querySelectorAll(':scope > option, :scope > optgroup')) this.control.append(option);
      if (this.hasAttribute('value')) this.control.value = this.getAttribute('value');
    }
    attributeChangedCallback(name, _, value) {
      if (name === 'value') this.control.value = value;
      else if (value === null) this.control.removeAttribute(name);
      else this.control.setAttribute(name, value);
    }
    set options(items) {
      this.control.replaceChildren(...items.map(item => {
        const option = new Option(item.label, item.value);
        option.disabled = Boolean(item.disabled);
        return option;
      }));
      this.syncOptions();
    }
    get options() { return this.control.options; }
    set value(value) { this.setAttribute('value', value); }
    get value() { return this.control.value; }
    set disabled(value) { this.toggleAttribute('disabled', value); }
    get disabled() { return this.control.disabled; }
    focus(options) { this.control.focus(options); }
  }

  const escapeHTML = text => text.replace(/[&<>"]/g, char => `&#${char.charCodeAt(0)};`);
  marked.use({ renderer: { html: ({ text }) => escapeHTML(text) } });

  // 模板中的节点不会加载资源或执行脚本；图片只保留说明文字，链接只放行安全协议。
  function renderMarkdown(text) {
    const template = document.createElement('template');
    // 开头的 YAML 属性按代码显示，否则会被当成分隔线和标题。
    template.innerHTML = marked.parse(text.replace(/^---\r?\n(?=[\w-]+:)([\s\S]*?\r?\n)---[ \t]*(?=\r?\n|$)/, '~~~yaml\n$1~~~'));
    for (const image of template.content.querySelectorAll('img')) image.replaceWith(image.alt);
    for (const anchor of template.content.querySelectorAll('a')) {
      if (/^(https?:\/\/|mailto:)/i.test(anchor.getAttribute('href'))) {
        anchor.rel = 'noreferrer';
        anchor.target = '_blank';
      } else anchor.replaceWith(...anchor.childNodes);
    }
    return template.content;
  }

  class PageMarkdown extends HTMLElement {
    static observedAttributes = ['value'];
    connectedCallback() {
      if (this.hasAttribute('value')) this.render();
      else if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
          if (!this.hasAttribute('value')) this.value = this.textContent;
        }, { once: true });
      } else this.value = this.textContent;
    }
    set value(text) { this.setAttribute('value', text); }
    get value() { return this.getAttribute('value') ?? ''; }
    attributeChangedCallback() { if (this.isConnected) this.render(); }
    render() { this.replaceChildren(renderMarkdown(this.value)); }
  }

  class MarkdownEditor extends HTMLElement {
    static observedAttributes = ['value', 'aria-label'];
    input = document.createElement('textarea');
    preview = document.createElement('ab-markdown');
    toolbar = document.createElement('div');
    mobile = matchMedia('(max-width: 767px)');
    resize = () => {
      this.toolbar.children[1].hidden = this.mobile.matches;
      if (this.mobile.matches && this.dataset.mode === 'split') this.show('edit');
    };
    connectedCallback() {
      if (!this.toolbar.children.length) {
        this.toolbar.className = 'ab-editor-tools';
        for (const mode of ['edit', 'split', 'preview']) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'ab-btn';
          button.dataset.mode = mode;
          button.onclick = () => this.show(mode);
          this.toolbar.append(button);
        }
        this.input.className = 'ab-input';
        this.input.oninput = () => { this.preview.value = this.value; };
        this.append(this.toolbar, this.input, this.preview);
        this.show('edit');
      }
      this.unsubscribe = window.AlonaBot.onLocale(locale => {
        const names = labels[locale];
        Array.from(this.toolbar.children).forEach((button, i) => { button.textContent = names[i]; });
        this.input.setAttribute('aria-label', this.getAttribute('aria-label') ?? names[0]);
      });
      this.mobile.addEventListener('change', this.resize);
      this.resize();
    }
    disconnectedCallback() {
      this.unsubscribe();
      this.mobile.removeEventListener('change', this.resize);
    }
    show(mode) {
      this.dataset.mode = mode;
      this.input.hidden = mode === 'preview';
      this.preview.hidden = mode === 'edit';
      for (const button of this.toolbar.children) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    }
    set value(text) { this.input.value = text; this.preview.value = text; }
    get value() { return this.input.value; }
    attributeChangedCallback(name, _, value) {
      if (name === 'value') this.value = value ?? '';
      else this.input.setAttribute('aria-label', value ?? this.toolbar.firstChild?.textContent ?? '');
    }
  }

  customElements.define('ab-select', PageSelect);
  customElements.define('ab-markdown', PageMarkdown);
  customElements.define('ab-markdown-editor', MarkdownEditor);
})();
