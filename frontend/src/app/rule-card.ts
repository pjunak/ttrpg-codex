import { css, html, nothing } from "lit";
import type { AddonLinkState, AddonPreviewState } from "./addon-links-controller.js";
import type { WikiPreview, WikiReference } from "../addons/wiki-links.js";

/** Bubble to the mounted application, which owns the add-on reference resolver. */
export const resolveEvent = "codex-rule-details-resolve";
export const previewEvent = "codex-rule-details-preview";
export interface ResolveDetails {
  reference: WikiReference;
  update(state: AddonLinkState): void;
  dispose?: () => void;
}
export interface PreviewDetails {
  reference: WikiReference;
  update(state: AddonPreviewState): void;
  dispose?: () => void;
}

/** The parts of a card that look the same in a popover and inside an article. */
export const ruleCardStyles = css`
    .card-head{display:flex;align-items:baseline;gap:.6rem}.card-head h3{flex:1;margin:0;font:700 var(--text-lg)/1.2 var(--font-title);color:var(--text-parchment)}.card-head button.close{float:none;margin:-.4rem -.5rem 0 0}
    .kind{font-size:var(--text-xs);color:var(--addon-meta-text);white-space:nowrap}
    .sub{display:flex;flex-wrap:wrap;gap:.35rem;align-items:center;margin:.2rem 0 .6rem;font-size:var(--text-sm)}
    .badge{font-size:var(--text-xs);font-weight:600;line-height:1.5;border:1px solid currentColor;border-radius:var(--radius-pill);padding:0 .55em;white-space:nowrap;color:var(--text-muted)}
    .badge.accent{color:var(--accent-gold)}.badge.positive{color:var(--color-success)}.badge.info{color:var(--color-info)}.badge.special{color:var(--color-mystery)}.badge.danger{color:var(--color-danger)}
    dl.tiles{display:flex;flex-wrap:wrap;gap:1px;margin:0 0 .6rem;background:var(--border-subtle);border:1px solid var(--border-subtle);border-radius:var(--radius);overflow:hidden}
    dl.tiles div{flex:1 1 auto;background:var(--surface-sunken);padding:.35rem .55rem}
    :is(.tiles,.scores,.pairs) dt{font-size:var(--text-xs);color:var(--addon-meta-text)}
    :is(.tiles,.scores) dd{font-weight:600;color:var(--text-parchment);line-height:1.3;overflow-wrap:normal}
    :is(.tiles,.scores,.pairs) small{font-weight:400;font-size:var(--text-xs);color:var(--text-muted)}
    dl.scores{grid-template-columns:repeat(auto-fit,minmax(2.6rem,1fr));gap:.25rem;margin:0 0 .6rem;text-align:center}
    dl.scores div{border:1px solid var(--border-subtle);border-radius:var(--radius-sm);padding:.15rem 0}
    dl.pairs{grid-template-columns:auto minmax(0,1fr);gap:.1rem .6rem;margin:0 0 .6rem;font-size:var(--text-sm)}.pairs dt{padding-top:.1em}.pairs small{display:inline}
    ul.steps{columns:2 10rem;column-gap:1rem;margin:0 0 .6rem;padding:0;list-style:none;font-size:var(--text-sm);line-height:1.45}
    .steps li{break-inside:avoid;display:flex;gap:.4rem}.steps b{color:var(--accent-gold);min-width:1.4em;text-align:right;font-weight:600}
    .body{font-family:var(--font-body);border-top:1px solid var(--border-subtle);padding-top:.5rem}
    .body :is(p,ul,ol,blockquote){margin:0 0 .45rem}.body :is(ul,ol){padding-left:1.2rem}.body strong{color:var(--text-parchment)}
    .body :is(h2,h3,h4){font:600 var(--text-xs)/1.2 var(--font-ui);color:var(--addon-meta-text);margin:.7rem 0 .3rem}
    .body .markdown-table-scroll{overflow-x:auto;margin:0 0 .45rem}.body table{border-collapse:collapse;font-size:var(--text-sm)}.body :is(th,td){border:1px solid var(--border-subtle);padding:.15rem .4rem;text-align:left}
    .card-foot{display:flex;flex-wrap:wrap;gap:.2rem 1rem;border-top:1px solid var(--border-subtle);margin:.5rem 0 0;padding-top:.45rem;font-size:var(--text-sm);color:var(--addon-meta-text)}.card-foot .footnote{margin-left:auto}
`;

/** A provider's card; its Markdown and links go through the host's safe renderer. */
export function renderRuleCard(
  card: WikiPreview,
  title: unknown,
  more: string,
  { close = nothing, back = nothing }: { close?: unknown; back?: unknown } = {},
) {
  const facts = (name: string, items: WikiPreview["tiles"]) =>
    items.length
      ? html`<dl class=${name}>${items.map(
          (fact) =>
            html`<div><dt>${fact.label}</dt><dd>${factValue(fact.value)}${fact.note ? html`<small>${fact.note}</small>` : nothing}</dd></div>`,
        )}</dl>`
      : nothing;
  return html`<div class="card-head">${title}${card.kind ? html`<span class="kind">${card.kind}</span>` : nothing}${close}</div>
    ${back}
    ${
      card.subtitle || card.badges.length
        ? html`<p class="sub">${card.subtitle ? html`<span>${card.subtitle}</span>` : nothing}${card.badges.map((badge) => html`<span class="badge ${badge.tone}">${badge.label}</span>`)}</p>`
        : nothing
    }
    ${facts("tiles", card.tiles)}${facts("scores", card.scores)}
    ${
      card.pairs.length
        ? html`<dl class="pairs">${card.pairs.map((fact) => html`<dt>${fact.label}</dt><dd>${factValue(fact.value)}${fact.note ? html` <small>${fact.note}</small>` : nothing}</dd>`)}</dl>`
        : nothing
    }
    ${
      card.steps.length
        ? html`<ul class="steps">${card.steps.map((fact) => html`<li><b>${fact.label}</b><span>${factValue(fact.value)}</span></li>`)}</ul>`
        : nothing
    }
    ${card.body ? html`<div class="body"><codex-addon-markdown .source=${card.body}></codex-addon-markdown></div>` : nothing}
    ${
      card.more || card.footnote
        ? html`<p class="card-foot">${card.more ? html`<span>${more}</span>` : nothing}${card.footnote ? html`<span class="footnote">${card.footnote}</span>` : nothing}</p>`
        : nothing
    }`;
}
const factLink = /\[\[([^\]|\n]{1,200})\|([^\]\n]{1,300})\]\]/gu;
/** Fact values are plain text whose `[[Label|kind:id]]` references open in the same panel. */
function factValue(value: string): unknown[] {
  const parts: unknown[] = [];
  let at = 0;
  for (const match of value.matchAll(factLink)) {
    const label = match[1]!.trim(),
      hint = match[2]!.trim();
    parts.push(
      value.slice(at, match.index),
      label && hint
        ? html`<codex-addon-rule-details .details=${{ label, wiki: { label, hint } }}></codex-addon-rule-details>`
        : match[0],
    );
    at = match.index + match[0].length;
  }
  parts.push(value.slice(at));
  return parts;
}
