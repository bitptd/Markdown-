/**
 * Preload all KaTeX font faces upfront so WebView2 never renders blank glyphs
 * (e.g., \mathbf bold letters, matrix brackets [ ], piecewise { }, \left( \right))
 * when content-visibility: auto skips off-screen blocks prior to printing PDF.
 */
const KATEX_FONT_SPECS = [
  "400 16px KaTeX_Main",
  "700 16px KaTeX_Main",
  "italic 400 16px KaTeX_Main",
  "italic 700 16px KaTeX_Main",
  "italic 400 16px KaTeX_Math",
  "italic 700 16px KaTeX_Math",
  "400 16px KaTeX_AMS",
  "400 16px KaTeX_Size1",
  "400 16px KaTeX_Size2",
  "400 16px KaTeX_Size3",
  "400 16px KaTeX_Size4",
  "400 16px KaTeX_SansSerif",
  "700 16px KaTeX_SansSerif",
  "400 16px KaTeX_Typewriter",
  "400 16px KaTeX_Caligraphic",
  "400 16px KaTeX_Fraktur",
  "400 16px KaTeX_Script",
];

let preloadPromise: Promise<void> | null = null;

export function preloadAllKatexFonts(): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) {
    return Promise.resolve();
  }
  if (!preloadPromise) {
    preloadPromise = Promise.allSettled(
      KATEX_FONT_SPECS.map((spec) => document.fonts.load(spec, "Axb=[]{}()∑∫"))
    )
      .then(() => document.fonts.ready)
      .then(() => undefined);
  }
  return preloadPromise;
}
