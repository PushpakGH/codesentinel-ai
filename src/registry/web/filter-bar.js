/* eslint-env browser */
class FilterBar extends HTMLElement {
  static observedAttributes = ['options', 'value'];
  connectedCallback() { this.render(); }
  attributeChangedCallback() { if (this.isConnected) this.render(); }
  get value() { return this.getAttribute('value') || this.options[0]; }
  set value(value) { this.setAttribute('value', value); }
  get options() { return (this.getAttribute('options') || '').split('|').filter(Boolean).slice(0,12); }
  render() {
    const root = this.shadowRoot || this.attachShadow({ mode: 'open' });
    root.innerHTML = '<style>:host{display:block}div{display:flex;flex-wrap:wrap;gap:4px}button{font:inherit;font-size:.86rem;min-height:38px;border:none;border-radius:5px;padding:6px 12px;color:inherit;cursor:pointer;background:none}button:hover{background:#8882}button[aria-pressed=true]{background:var(--ink,#202824);color:var(--paper,#fff)}button:focus-visible{outline:2px solid var(--accent,#b23921);outline-offset:2px}</style><div role="group" aria-label="Filter"></div>';
    this.options.forEach((name,i) => {
      const button = document.createElement('button');
      button.textContent = name;
      button.type = 'button';
      button.setAttribute('aria-pressed', String(name === this.value));
      button.onclick = () => {
        this.value = name;
        root.querySelectorAll('button')[i]?.focus();
        this.dispatchEvent(new Event('change', { bubbles: true }));
      };
      root.querySelector('div').append(button);
    });
  }
}
customElements.define('cs-filter-bar', FilterBar);
