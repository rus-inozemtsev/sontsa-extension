/**
 * @see https://developer.mozilla.org/en-US/docs/Web/API/Navigator/languages
 * @see https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage
 */

/** Texts of the window. */
export type Messages = {
  feature: string;
  languages: string;
  preparing: string;
  capturing: (index: number, count: number) => string;
  open: string;
  save: string;
  copy: string;
  cancel: string;
  again: string;
  install: string;
  opening: string;
  saved: string;
  copied: string;
  preview: string;
  cut: string;
  forbidden: string;
  failed: string;
  actionFailed: string;
  notInstalled: string;
  update: (version: string) => string;
};

const en: Messages = {
  feature: "Whole page",
  languages: "Language",
  preparing: "Loading the whole page…",
  capturing: (index, count) => `Capturing ${index} of ${count}…`,
  open: "Open in Sontsa",
  save: "Save",
  copy: "Copy",
  cancel: "Cancel",
  again: "Try again",
  install: "Get Sontsa for Mac",
  opening: "Opening Sontsa…",
  saved: "Saved to Downloads",
  copied: "Copied",
  preview: "Picture of the page",
  cut: "The page is too long for one picture, so its end is missing.",
  forbidden:
    "The browser does not let extensions capture this page. Open a website and try again.",
  failed: "The page could not be captured. Do not switch tabs and try again.",
  actionFailed: "It did not work. Try again.",
  notInstalled:
    "Sontsa 0.4.0 or newer was not found. Install or update it, open it once and try again.",
  update: (version) => `New version ${version}`,
};

const be: Messages = {
  feature: "Старонка цалкам",
  languages: "Мова",
  preparing: "Загружаем усю старонку…",
  capturing: (index, count) => `Здымаем ${index} з ${count}…`,
  open: "Адкрыць у Sontsa",
  save: "Захаваць",
  copy: "Скапіяваць",
  cancel: "Скасаваць",
  again: "Паспрабаваць яшчэ раз",
  install: "Спампаваць Sontsa для Mac",
  opening: "Адкрываем Sontsa…",
  saved: "Захавана ў «Спампоўкі»",
  copied: "Скапіявана",
  preview: "Здымак старонкі",
  cut: "Старонка задоўгая для аднаго здымка, таму яе канец не ўвайшоў.",
  forbidden:
    "Браўзер не дазваляе пашырэнням здымаць гэтую старонку. Адкрыйце які-небудзь сайт і паспрабуйце яшчэ раз.",
  failed:
    "Не ўдалося зняць старонку. Не пераключайце ўкладкі і паспрабуйце яшчэ раз.",
  actionFailed: "Не атрымалася. Паспрабуйце яшчэ раз.",
  notInstalled:
    "Не знайшлі Sontsa 0.4.0 або навейшую. Усталюйце ці абнавіце яе, адкрыйце адзін раз і паспрабуйце зноў.",
  update: (version) => `Новая версія ${version}`,
};

const ru: Messages = {
  feature: "Страница целиком",
  languages: "Язык",
  preparing: "Загружаем всю страницу…",
  capturing: (index, count) => `Снимаем ${index} из ${count}…`,
  open: "Открыть в Sontsa",
  save: "Сохранить",
  copy: "Скопировать",
  cancel: "Отмена",
  again: "Попробовать ещё раз",
  install: "Скачать Sontsa для Mac",
  opening: "Открываем Sontsa…",
  saved: "Сохранено в «Загрузки»",
  copied: "Скопировано",
  preview: "Снимок страницы",
  cut: "Страница слишком длинная для одного снимка, поэтому её конец не вошёл.",
  forbidden:
    "Браузер не разрешает расширениям снимать эту страницу. Откройте какой-нибудь сайт и попробуйте ещё раз.",
  failed:
    "Не удалось снять страницу. Не переключайте вкладки и попробуйте ещё раз.",
  actionFailed: "Не получилось. Попробуйте ещё раз.",
  notInstalled:
    "Не нашли Sontsa 0.4.0 или новее. Установите или обновите её, откройте один раз и попробуйте снова.",
  update: (version) => `Новая версия ${version}`,
};

/** Texts by the codes of their languages, in the order of the switcher. */
export const LANGUAGES = { en, be, ru };

/** Code of a supported language. */
export type Language = keyof typeof LANGUAGES;

/** Key of the chosen language in the storage. */
const STORAGE_KEY = "language";

function isLanguage(code: string | null): code is Language {
  return code !== null && code in LANGUAGES;
}

/** Returns the chosen language, otherwise the first supported one of the browser, otherwise English. */
export function loadLanguage(): Language {
  const codes = [
    localStorage.getItem(STORAGE_KEY),
    ...navigator.languages.map((name) => name.split("-")[0]),
  ];
  return codes.find(isLanguage) ?? "en";
}

/** Remembers the chosen language. */
export function saveLanguage(language: Language) {
  localStorage.setItem(STORAGE_KEY, language);
}
