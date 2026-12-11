// The Android app's colours (android/.../ui/theme/Theme.kt) and sizes. A 1080p Vega screen is 960 x 540 in React
// Native's units, as a Fire TV is in Android's dp, so the Android TV app's sizes carry over as they are.

export const Palette = {
  background: '#111315',
  elevated: '#191C20',
  elevated2: '#22262B',
  elevated3: '#2C3137',
  border: '#2A2F35',
  text: '#ECEFF3',
  textDim: '#A2ABB5',
  textFaint: '#6F7882',
  accent: '#E5A00D',
  accentText: '#1A1300',
  danger: '#E5534B',
  ok: '#3FB950',
  warn: '#D29922',
} as const;

export const Type = {
  headline: 32,
  title: 20,
  body: 15,
  small: 13,
} as const;

/** The width of a form's column (the Android app's 420 dp). */
export const FORM_WIDTH = 420;
