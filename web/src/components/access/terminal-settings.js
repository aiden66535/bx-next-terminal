/**
 * 终端本地设置（存 localStorage，仅对当前浏览器生效）。
 * 修改后通过 window 事件通知已打开的终端实时应用。
 */
const STORAGE_KEY = 'nt-terminal-settings';
const EVENT_NAME = 'nt-terminal-settings-change';

export const FONT_FAMILIES = {
    'Default': 'monaco, Consolas, "Lucida Console", monospace',
    'Menlo': 'Menlo, monospace',
    'Consolas': 'Consolas, monospace',
    'Courier New': '"Courier New", monospace',
    'Fira Code': '"Fira Code", monospace',
    'JetBrains Mono': '"JetBrains Mono", monospace',
    'Source Code Pro': '"Source Code Pro", monospace',
};

export const THEMES = {
    'default': {name: '默认暗色', theme: {background: '#1b1b1b', foreground: '#d4d4d4', cursor: '#d4d4d4'}},
    'dracula': {name: 'Dracula', theme: {background: '#282a36', foreground: '#f8f8f2', cursor: '#f8f8f2'}},
    'one-dark': {name: 'One Dark', theme: {background: '#282c34', foreground: '#abb2bf', cursor: '#528bff'}},
    'solarized-dark': {name: 'Solarized Dark', theme: {background: '#002b36', foreground: '#839496', cursor: '#93a1a1'}},
    'monokai': {name: 'Monokai', theme: {background: '#272822', foreground: '#f8f8f2', cursor: '#f8f8f0'}},
    'github-light': {name: 'GitHub Light', theme: {background: '#ffffff', foreground: '#24292f', cursor: '#24292f', selection: '#b6d6fd'}},
};

export const DEFAULT_SETTINGS = {
    fontFamily: 'Default',
    fontSize: 14,
    lineHeight: 1,
    copyOnSelect: false,
    rightClickPaste: false,
    interceptSearch: false,
    macOptionIsMeta: false,
    theme: 'default',
};

export const loadSettings = () => {
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        return {...DEFAULT_SETTINGS, ...(raw ? JSON.parse(raw) : {})};
    } catch (e) {
        return {...DEFAULT_SETTINGS};
    }
};

export const saveSettings = (patch) => {
    const next = {...loadSettings(), ...patch};
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (e) {
        // 隐私模式等场景写不进去，本次会话内仍然通过事件生效
    }
    window.dispatchEvent(new CustomEvent(EVENT_NAME, {detail: next}));
    return next;
};

export const subscribeSettings = (listener) => {
    const handler = (e) => listener(e.detail);
    window.addEventListener(EVENT_NAME, handler);
    return () => window.removeEventListener(EVENT_NAME, handler);
};

export const fontFamilyOf = (settings) => FONT_FAMILIES[settings.fontFamily] || FONT_FAMILIES['Default'];
export const themeOf = (settings) => (THEMES[settings.theme] || THEMES['default']).theme;
