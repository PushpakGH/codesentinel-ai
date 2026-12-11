const { palettes, defaultBlocks, componentFits, recommendDesign, fontChoices, spacingChoices,
  radiusChoices, navigationChoices, motionChoices } = require('../registry/designBlocks');

const typography = {
  modern: { display: 'system-ui, sans-serif', body: 'system-ui, sans-serif', weight: 780 },
  editorial: { display: 'Georgia, "Times New Roman", serif', body: 'system-ui, sans-serif', weight: 500 },
  technical: { display: '"Cascadia Mono", Consolas, monospace', body: 'system-ui, sans-serif', weight: 690 }
};
const spacing = {
  compact: { width: '74rem', gap: '1rem', section: '2rem', gutter: '1.5rem' },
  balanced: { width: '72rem', gap: '1.35rem', section: '3.6rem', gutter: '2rem' },
  spacious: { width: '80rem', gap: '1.75rem', section: '5rem', gutter: '2.5rem' }
};
const radius = { crisp: '.2rem', soft: '.75rem', round: '1.4rem' };

function luminance(hex) {
  const channels = hex.slice(1).match(/../g).map(part => {
    const value = Number.parseInt(part, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
}

function contrast(first, second) {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}

function normalizeDesign(value, layout, hasDatabase) {
  const fallback = recommendDesign('', layout, hasDatabase).design;
  if (value === undefined) return fallback;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Choose a valid design.');
  const design = { ...fallback };
  const choices = { palette: Object.keys(palettes), typography: fontChoices, spacing: spacingChoices,
    radius: radiusChoices, navigation: navigationChoices, motion: motionChoices };
  for (const [key, options] of Object.entries(choices)) {
    if (value[key] === undefined) continue;
    if (!options.includes(value[key])) throw new Error(`Unknown design ${key}.`);
    design[key] = value[key];
  }
  if (value.accent !== undefined) {
    if (typeof value.accent !== 'string' || !/^#[a-f\d]{6}$/i.test(value.accent)) throw new Error('Use a six-digit hex accent color.');
    const palette = palettes[design.palette];
    if (contrast(value.accent, palette.canvas) < 4.5 || contrast(value.accent, palette.panel) < 4.5) {
      throw new Error('Choose an accent with at least 4.5:1 contrast against both palette surfaces.');
    }
    design.accent = value.accent.toLowerCase();
  }
  if (typeof value.rationale === 'string' && value.rationale.trim() && value.rationale.length <= 200 && !/\p{Cc}/u.test(value.rationale)) {
    design.rationale = value.rationale.trim();
  }
  return design;
}

function normalizeComponent(name, slot, fallback = defaultBlocks[slot]) {
  if (name === undefined) return fallback;
  if (!componentFits(name, slot)) throw new Error(`Choose a build-ready registry component for ${slot}.`);
  return name;
}

function normalizeColumns(columns, slot) {
  if (columns === undefined) return;
  if (!['features', 'metrics', 'steps', 'composition'].includes(slot) || !Number.isInteger(columns) || columns < 2 || columns > 4) {
    throw new Error('Grid columns must be 2, 3, or 4 and used on a grid section.');
  }
  return columns;
}

function designRules(design) {
  const { label, ...colors } = palettes[design.palette];
  const accent = design.accent || colors.accent;
  const buttonInk = contrast(accent, '#ffffff') >= contrast(accent, '#000000') ? '#ffffff' : '#000000';
  const type = typography[design.typography];
  const rhythm = spacing[design.spacing];
  return `.site {
  --canvas: ${colors.canvas}; --panel: ${colors.panel}; --ink: ${colors.ink}; --muted: ${colors.muted};
  --line: ${colors.line}; --accent: ${accent}; --on-accent: ${buttonInk}; --focus: ${accent};
  --effect: ${colors.effect}; --error: ${colors.error}; --radius: ${radius[design.radius]};
  --display-font: ${type.display}; --body-font: ${type.body}; --display-weight: ${type.weight};
  --shell-width: ${rhythm.width}; --gutter: ${rhythm.gutter}; --section-gap: ${rhythm.section}; --tile-gap: ${rhythm.gap};
}\n`;
}

module.exports = { normalizeDesign, normalizeComponent, normalizeColumns, designRules };
