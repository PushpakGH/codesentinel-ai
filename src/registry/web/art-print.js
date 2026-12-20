/* eslint-env browser */
// A scalable print proof. The illustration contains no external resources.
class ArtPrint extends HTMLElement {
  static observedAttributes = ['motif', 'caption', 'edition'];
  attributeChangedCallback() { if (this.isConnected) this.render(); }
  connectedCallback() { this.render(); }
  render() {
    const root = this.shadowRoot || this.attachShadow({ mode: 'open' });
    const motif = this.getAttribute('motif');
    const layers = Array.from({ length: 12 }, (_, i) => {
      const y = 200 + i * 15;
      return '<path d="M-8 ' + y + 'q65 -68 151 -5t180 -35v32q-90 89 -180 35T-8 ' + (y+30) + 'Z" fill="' +
        (i % 2 ? '#f2e9d1' : '#183c80') + '"/>';
    }).join('');
    const cuts = Array.from({ length: 8 }, (_, i) => '<ellipse cx="150" cy="182" rx="49" ry="155" transform="rotate(' +
      (i * 22.5) + ' 150 182)" fill="none" stroke="#f5e9c8" stroke-width="3"/>').join('');
    const illustrations = {
      tide: '<rect width="300" height="360" fill="#c1d5da"/><circle cx="194" cy="113" r="72" fill="#f54f28"/>' + layers,
      orbit: '<rect width="300" height="360" fill="#e94925"/><circle cx="150" cy="182" r="116" fill="#382934"/>' + cuts,
      grove: '<rect width="300" height="360" fill="#193d35"/><circle cx="215" cy="89" r="65" fill="#e9ba4d"/>' +
        Array.from({ length: 6 }, (_, i) => '<path fill="' + (i % 2 ? '#b0ca9a' : '#ebecd5') + '" transform="translate(0 ' +
          (i*48) + ')" d="M147 125Q15 112 26 0Q144 30 147 125M153 148Q290 132 280 42Q157 50 153 148Z"/>').join('')
    };
    const art = Object.hasOwn(illustrations, motif) ? illustrations[motif] : illustrations.tide;
    root.innerHTML = '<style>:host{display:block;width:100%;aspect-ratio:336/460;container-type:inline-size}svg{display:block;width:100%;height:auto;box-shadow:var(--proof-shadow,0 12px 24px #30291825,0 2px 5px #30291828)}</style>' +
      '<svg xmlns="http://www.w3.org/2000/svg" role="img" viewBox="0 0 336 460"><title></title>' +
      '<defs><clipPath id="trim"><rect width="300" height="360"/></clipPath>' +
      '<filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".64" numOctaves="3" stitchTiles="stitch"/></filter></defs>' +
      '<rect width="336" height="460" fill="#fff9e9"/><g transform="translate(18 18)" clip-path="url(#trim)">' + art + '</g>' +
      '<rect width="336" height="460" opacity=".21" filter="url(#grain)" style="mix-blend-mode:multiply"/>' +
      '<text x="18" y="418" font-family="Georgia,serif" font-style="italic" font-size="26" fill="#201e1a"></text>' +
      '<text x="18" y="441" font-family="monospace" letter-spacing="2" font-size="10" fill="#41392f"></text></svg>';
    const caption = this.getAttribute('caption') || 'Untitled';
    root.querySelector('title').textContent = caption;
    const [title, line] = root.querySelectorAll('text');
    title.textContent = caption.length > 19 ? caption.slice(0,18) + '…' : caption;
    line.textContent = (this.getAttribute('edition') || '').slice(0,31).toUpperCase();
  }
}
customElements.define('cs-art-print', ArtPrint);
