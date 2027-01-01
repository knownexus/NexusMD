/** Whether a path is an SVG file, by its extension. */
export const isSvgPath = path => /\.svg$/i.test(String(path ?? ''))

/**
 * An SVG's text as a data URL for an <img>. Only ever give it to an <img>: there, scripts in the SVG do not run and
 * it loads nothing from outside, which matters because repository files may be someone else's.
 */
export const svgDataUrl = text =>
  // A broken character (half a surrogate pair) would make encodeURIComponent throw.
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '\ufffd'))}`
