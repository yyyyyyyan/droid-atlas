/** The part of fontkit that `cards.ts` uses; the package ships no types. */
declare module "fontkit" {
  export interface Glyph { path: { toSVG(): string } }
  export interface Font {
    unitsPerEm: number;
    hasGlyphForCodePoint(codePoint: number): boolean;
    getVariation(axes: Record<string, number>): Font;
    layout(text: string): { glyphs: Glyph[]; positions: { xAdvance: number }[] };
  }
  export function create(bytes: Uint8Array): Font;
}
