/** The look of the page, for a screen and for paper. */
export const style = `
:root { --ink: #22282b; --soft: #5c676c; --line: #cfd6d6; --paper: #fbfcfa; --secret: #7b2d43; --wash: #f6ecee; }
* { box-sizing: border-box; }
body { margin: 0 auto; padding: 40px 24px 64px; max-width: 1040px; background: var(--paper); color: var(--ink);
  font: 16px/1.5 "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif; }
h1 { margin: 0; font-size: 52px; line-height: 1.1; font-weight: 600; }
header p { margin: 6px 0 0; color: var(--soft); }
h2 { margin: 44px 0 14px; padding-top: 12px; border-top: 2px solid var(--ink); font-size: 25px; font-weight: 600; }
h3 { margin: 18px 0 4px; font-size: 18px; }
p, ul { margin: 6px 0; }
ul { padding-left: 20px; }
.top { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 28px; margin-top: 24px; }
figure { margin: 0; }
svg { display: block; width: 100%; height: auto; border: 1px solid var(--line); }
dl { display: grid; grid-template-columns: max-content 1fr; gap: 7px 16px; margin: 0; align-content: start; }
dt { color: var(--soft); }
dd { margin: 0; }
section { overflow-wrap: break-word; }
article { break-inside: avoid; margin-bottom: 26px; }
article h3 { margin-top: 0; }
.where { margin-top: 0; color: var(--soft); }
.secret { margin: 8px 0; padding: 6px 12px; background: var(--wash); color: var(--secret); }
header .secret { display: inline-block; margin-top: 14px; }
.secret p, .secret ul { margin: 2px 0; color: inherit; }
table { width: 100%; border-collapse: collapse; }
td { padding: 7px 14px 7px 0; border-bottom: 1px solid var(--line); vertical-align: top; }
td:first-child { width: 1%; min-width: 3em; font-variant-numeric: tabular-nums; }
td strong { display: inline-block; min-width: 11em; }
td p { margin: 0; }
footer { margin-top: 48px; color: var(--soft); font-size: 14px; }
.sea { fill: #dbe7ea; } .land { fill: #f3f1e4; stroke: #7d8a8a; fill-rule: evenodd; } .upland { fill: #dcd8c4; }
.lake { fill: #dbe7ea; stroke: #8fb0ba; fill-rule: evenodd; } .river { fill: none; stroke: #8fb0ba; stroke-width: 1.6; }
.border { fill: none; stroke: #7b2d43; stroke-width: 1.4; stroke-dasharray: 5 4; opacity: 0.55; }
.road { fill: none; stroke: #9a7b4f; stroke-width: 1.5; }
.town { fill: #22282b; stroke: #fbfcfa; stroke-width: 1.5; } .here { fill: #7b2d43; }
.site { fill: #5c676c; } .bar { stroke: #22282b; stroke-width: 2; }
svg text { font-size: 14px; fill: #22282b; paint-order: stroke; stroke: #f3f1e4; stroke-width: 3px; stroke-linejoin: round; }
svg .site-name { font-size: 12px; font-style: italic; fill: #5c676c; }
@media (max-width: 760px) { .top { grid-template-columns: minmax(0, 1fr); } h1 { font-size: 40px; } td strong { min-width: 0; } }
@media print { body { max-width: none; padding: 0; font-size: 11pt; background: none; } tr { break-inside: avoid; } }
`;
