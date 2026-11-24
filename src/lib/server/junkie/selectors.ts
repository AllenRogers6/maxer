export const JUNKIE_CUSTOM_CONTROL_SELECTOR = [
  '[role="textbox"]',
  '[role="searchbox"]',
  '[role="combobox"]',
  '[role="listbox"]',
  '[role="radio"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="spinbutton"]',
  '[role="slider"]',
  '[role="menuitemradio"]',
  '[role="menuitemcheckbox"]',
  '[aria-haspopup="listbox"]',
  '[aria-pressed="true"]',
  '[aria-pressed="false"]',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  'button[aria-haspopup="listbox"]'
].join(', ');

export const JUNKIE_FILE_CONTROL_SELECTOR = 'input[type="file"]';
