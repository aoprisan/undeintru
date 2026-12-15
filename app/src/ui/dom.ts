/** DOM construction helpers and the shared chart scale. */

/**
 * The scale every chart on the page is drawn on.
 *
 * It is fixed rather than fitted to the data on purpose: a domain that shrank
 * to the county's own range would magnify a tenth of a point into half the
 * width of the screen. One to ten is the full admission-grade scale, and
 * keeping it makes two counties — and two visits — comparable by eye.
 */
export const SCALE_MIN = 1;
export const SCALE_MAX = 10;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

export function mustFind(selector: string): HTMLElement {
  const node = document.querySelector<HTMLElement>(selector);
  if (!node) throw new Error(`missing ${selector} mount point`);
  return node;
}

/** Where a media sits on the shared scale, as a percentage of its width. */
export function pos(media: number): number {
  const t = (media - SCALE_MIN) / (SCALE_MAX - SCALE_MIN);
  return Math.min(100, Math.max(0, t * 100));
}
