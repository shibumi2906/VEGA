export interface LanguageFrame {
  locale: string;
  text: string;
  widthMm: number;
  heightMm: number;
  fontSizePt: number;
}
export const escapeText = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
export function isolatedText(text: string) {
  const expression = /(https?:\/\/[^\s]+|[0-9][0-9.,:/+-]*)/gu;
  let from = 0,
    out = '';
  for (const match of text.matchAll(expression)) {
    out +=
      escapeText(text.slice(from, match.index)) +
      '<bdi dir="ltr">' +
      escapeText(match[0]) +
      '</bdi>';
    from = match.index + match[0].length;
  }
  return out + escapeText(text.slice(from));
}
export function languageHtml(input: LanguageFrame) {
  if (
    !/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(input.locale) ||
    typeof input.text !== 'string' ||
    input.text.length > 100000 ||
    /[\u202a-\u202e\u2066-\u2069]/u.test(input.text)
  )
    throw new Error('LANGUAGE_FRAME_INVALID');
  for (const [value, min, max] of [
    [input.widthMm, 10, 1000],
    [input.heightMm, 10, 1000],
    [input.fontSizePt, 6, 72],
  ] as const)
    if (!Number.isFinite(value) || value < min || value > max)
      throw new Error('LANGUAGE_FRAME_BOUNDS');
  const direction = input.locale.startsWith('ar') ? 'rtl' : 'ltr';
  const primary =
    input.locale === 'hi'
      ? 'NotoSansDevanagari'
      : input.locale === 'am'
        ? 'NotoSansEthiopic'
        : input.locale === 'th'
          ? 'NotoSansThai'
          : ['zh-Hans', 'ja', 'ko'].includes(input.locale)
            ? 'NotoSansCJKsc-Regular'
            : input.locale === 'ar'
              ? 'NotoNaskhArabic-Regular'
              : 'NotoSans';
  return `<!doctype html><html lang="${input.locale}" dir="${direction}"><meta charset="utf-8"><style>@page{size:${input.widthMm + 20}mm ${input.heightMm + 20}mm;margin:10mm}*{box-sizing:border-box}body{margin:0}#language-frame{width:${input.widthMm}mm;height:${input.heightMm}mm;white-space:pre-wrap;overflow-wrap:anywhere;word-break:normal;line-break:auto;font:${input.fontSizePt}pt/1.5 "${primary}",NotoSans,NotoNaskhArabic-Regular,NotoSansDevanagari,NotoSansEthiopic,NotoSansThai,NotoSansCJKsc-Regular}bdi{unicode-bidi:isolate}</style><div id="language-frame">${isolatedText(input.text)}</div></html>`;
}
