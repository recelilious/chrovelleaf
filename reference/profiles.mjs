export const viewport = {width: 1120, height: 780};
export const browserOptions = {
  viewport,
  deviceScaleFactor: 2,
  locale: 'en-US',
  isMobile: false,
  hasTouch: false,
  forcedColors: 'none',
  reducedMotion: 'no-preference'
};

export const themes = ['light', 'dark'];
export const sizes = ['S', 'M', 'L'];
export const orientations = ['horizontal', 'vertical'];
export const swatches = [
  {name: 'normal'},
  {name: 'white', staticColor: 'white', backdrop: '#1e3250'},
  {name: 'black', staticColor: 'black', backdrop: '#f5dcaa'},
  {name: 'auto', staticColor: 'auto'},
  {name: 'auto-on-light', staticColor: 'auto', backdrop: '#f5dcaa'},
  {name: 'auto-on-dark', staticColor: 'auto', backdrop: '#1e3250'}
];
