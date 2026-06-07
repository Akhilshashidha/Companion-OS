export type TitleFormat = 'uppercase' | 'lowercaseTilde' | 'capitalized';

export interface PopoverTheme {
  name: string;
  popoverBg: string;
  popoverBorder: string;
  popoverBorderWidth: number;
  popoverCornerRadius: number;
  titleBarBg: string;
  titleText: string;
  titleFontFamily: string;
  titleFontSize: number;
  titleFontWeight: number;
  titleFormat: TitleFormat;
  separatorColor: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  fontBoldWeight: number;
  textPrimary: string;
  textDim: string;
  accentColor: string;
  errorColor: string;
  successColor: string;
  inputBg: string;
  inputCornerRadius: number;
  bubbleBg: string;
  bubbleBorder: string;
  bubbleText: string;
  bubbleCompletionBorder: string;
  bubbleCompletionText: string;
  bubbleFontFamily: string;
  bubbleFontSize: number;
  bubbleCornerRadius: number;
}

export const THEMES: PopoverTheme[] = [
  {
    name: 'Sunny Light',
    popoverBg: 'rgba(255, 255, 255, 0.98)',
    popoverBorder: 'rgba(225, 228, 232, 0.9)',
    popoverBorderWidth: 1.5,
    popoverCornerRadius: 16,
    titleBarBg: 'rgba(249, 250, 252, 1)',
    titleText: 'rgb(55, 60, 70)',
    titleFontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
    titleFontSize: 12,
    titleFontWeight: 600,
    titleFormat: 'lowercaseTilde',
    separatorColor: 'rgba(225, 228, 232, 0.7)',
    fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
    fontSize: 12,
    fontWeight: 400,
    fontBoldWeight: 600,
    textPrimary: 'rgb(28, 32, 40)',
    textDim: 'rgb(138, 144, 156)',
    accentColor: 'rgb(88, 168, 116)',
    errorColor: 'rgb(218, 50, 38)',
    successColor: 'rgb(42, 158, 72)',
    inputBg: 'rgba(247, 248, 250, 1)',
    inputCornerRadius: 10,
    bubbleBg: 'rgba(255, 255, 255, 0.95)',
    bubbleBorder: 'rgba(195, 210, 200, 0.8)',
    bubbleText: 'rgb(125, 138, 128)',
    bubbleCompletionBorder: 'rgba(42, 158, 72, 0.7)',
    bubbleCompletionText: 'rgb(38, 135, 60)',
    bubbleFontFamily: 'system-ui, sans-serif',
    bubbleFontSize: 11,
    bubbleCornerRadius: 12,
  },
  {
    name: 'Midnight',
    popoverBg: 'rgba(18, 18, 18, 0.96)',
    popoverBorder: 'rgba(255, 102, 0, 0.7)',
    popoverBorderWidth: 1.5,
    popoverCornerRadius: 12,
    titleBarBg: 'rgba(26, 26, 26, 1)',
    titleText: 'rgb(255, 102, 0)',
    titleFontFamily: '"Cascadia Mono", "SF Mono", Consolas, monospace',
    titleFontSize: 10,
    titleFontWeight: 700,
    titleFormat: 'uppercase',
    separatorColor: 'rgba(255, 102, 0, 0.3)',
    fontFamily: '"Cascadia Mono", "SF Mono", Consolas, monospace',
    fontSize: 11.5,
    fontWeight: 400,
    fontBoldWeight: 500,
    textPrimary: '#ffffff',
    textDim: 'rgba(153, 153, 153, 1)',
    accentColor: 'rgb(255, 102, 0)',
    errorColor: 'rgb(255, 77, 51)',
    successColor: 'rgb(102, 166, 102)',
    inputBg: 'rgb(31, 31, 31)',
    inputCornerRadius: 4,
    bubbleBg: 'rgba(26, 26, 26, 0.92)',
    bubbleBorder: 'rgba(255, 102, 0, 0.6)',
    bubbleText: 'rgba(179, 179, 179, 1)',
    bubbleCompletionBorder: 'rgba(77, 204, 77, 0.7)',
    bubbleCompletionText: 'rgb(77, 217, 77)',
    bubbleFontFamily: 'monospace',
    bubbleFontSize: 10,
    bubbleCornerRadius: 12,
  },
  {
    name: 'Moss',
    popoverBg: 'rgba(209, 214, 199, 0.98)',
    popoverBorder: 'rgba(140, 148, 128, 0.8)',
    popoverBorderWidth: 2,
    popoverCornerRadius: 10,
    titleBarBg: 'rgba(184, 191, 173, 1)',
    titleText: 'rgb(38, 43, 31)',
    titleFontFamily: 'Georgia, "Times New Roman", serif',
    titleFontSize: 11,
    titleFontWeight: 700,
    titleFormat: 'capitalized',
    separatorColor: 'rgba(140, 148, 128, 0.5)',
    fontFamily: 'Georgia, serif',
    fontSize: 11,
    fontWeight: 400,
    fontBoldWeight: 700,
    textPrimary: 'rgb(26, 31, 20)',
    textDim: 'rgb(89, 97, 77)',
    accentColor: 'rgb(51, 56, 38)',
    errorColor: 'rgb(153, 38, 26)',
    successColor: 'rgb(38, 102, 38)',
    inputBg: 'rgba(224, 230, 214, 1)',
    inputCornerRadius: 3,
    bubbleBg: 'rgba(209, 214, 199, 0.95)',
    bubbleBorder: 'rgba(140, 148, 128, 0.7)',
    bubbleText: 'rgb(102, 107, 97)',
    bubbleCompletionBorder: 'rgba(51, 128, 51, 0.7)',
    bubbleCompletionText: 'rgb(38, 102, 38)',
    bubbleFontFamily: 'Georgia, serif',
    bubbleFontSize: 10,
    bubbleCornerRadius: 8,
  },
  {
    name: 'Peach',
    popoverBg: 'rgba(255, 247, 235, 0.97)',
    popoverBorder: 'rgba(242, 140, 166, 0.8)',
    popoverBorderWidth: 2.5,
    popoverCornerRadius: 24,
    titleBarBg: 'rgba(250, 237, 224, 1)',
    titleText: 'rgb(217, 89, 115)',
    titleFontFamily: 'system-ui, -apple-system, sans-serif',
    titleFontSize: 12,
    titleFontWeight: 800,
    titleFormat: 'lowercaseTilde',
    separatorColor: 'rgba(242, 140, 166, 0.25)',
    fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
    fontSize: 12,
    fontWeight: 400,
    fontBoldWeight: 600,
    textPrimary: 'rgb(51, 46, 56)',
    textDim: 'rgb(128, 120, 133)',
    accentColor: 'rgb(217, 89, 115)',
    errorColor: 'rgb(230, 77, 51)',
    successColor: 'rgb(77, 184, 128)',
    inputBg: 'rgba(255, 250, 242, 1)',
    inputCornerRadius: 14,
    bubbleBg: 'rgba(255, 242, 230, 0.95)',
    bubbleBorder: 'rgba(242, 140, 166, 0.6)',
    bubbleText: 'rgb(140, 128, 133)',
    bubbleCompletionBorder: 'rgba(77, 191, 128, 0.7)',
    bubbleCompletionText: 'rgb(51, 153, 102)',
    bubbleFontFamily: 'system-ui, sans-serif',
    bubbleFontSize: 11,
    bubbleCornerRadius: 14,
  },
];

export function getTheme(name?: string): PopoverTheme {
  return THEMES.find((t) => t.name === name) ?? THEMES[0];
}

export function withCharacterColor(theme: PopoverTheme, color: string): PopoverTheme {
  if (theme.name === 'Peach') {
    return { ...theme, popoverBorder: color, titleText: color, accentColor: color, bubbleBorder: color };
  }
  if (theme.name === 'Sunny Light') {
    return { ...theme, accentColor: color };
  }
  return theme;
}
