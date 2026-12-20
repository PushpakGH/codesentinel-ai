/* eslint-env browser */
class StageTrack extends HTMLElement {
  static observedAttributes = ['labels', 'current'];
  connectedCallback() { this.render(); }
  attributeChangedCallback() { if (this.isConnected) this.render(); }
  render() {
    const root = this.shadowRoot || this.attachShadow({ mode: 'open' });
    const labels = (this.getAttribute('labels') || '').split('|').filter(Boolean).slice(0,8);
    const current = Number(this.getAttribute('current') || 0);
    root.innerHTML = '<style>:host{display:block}ol{display:flex;padding:0;list-style:none;margin:0;gap:5px}li{flex:1;min-width:0;font:inherit;font-size:.82rem;overflow-wrap:anywhere;border-top:3px solid #a39c913f;padding:8px 0 0 0}li.done{border-color:currentColor}li[aria-current]{border-color:var(--accent,#b23921);font-weight:700}</style><ol aria-label="Progress"></ol>';
    labels.forEach((label, i) => {
      const item = document.createElement('li');
      if (i === current) item.setAttribute('aria-current', 'step');
      if (i < current) item.className = 'done';
      item.textContent = label;
      root.querySelector('ol').append(item);
    });
  }
}
customElements.define('cs-stage-track', StageTrack);
