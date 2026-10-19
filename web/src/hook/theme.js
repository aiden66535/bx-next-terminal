/**
 * 亮色 / 暗色主题切换。
 *
 * antd 4 没有运行时切换主题的能力，所以暗色时额外加载一份官方的 antd.dark.min.css（放在 public 下），
 * 再用 html[data-theme="dark"] 覆盖项目自己写死的白色背景。
 * mode: 'light' | 'dark' | 'system'（跟随系统）
 */
const STORAGE_KEY = 'nt-theme-mode';
const LINK_ID = 'nt-antd-dark-css';
const listeners = new Set();
let headObserver = null;

// 路由懒加载的 chunk 会在之后往 head 里塞 <style>（里面也有 antd 的浅色规则），
// 排在暗色样式后面就会把它盖掉，所以要始终把暗色样式保持在 head 的最后。
const keepLinkLast = () => {
    const link = document.getElementById(LINK_ID);
    if (link && document.head.lastElementChild !== link) {
        document.head.appendChild(link);
    }
};

export const getThemeMode = () => {
    try {
        return window.localStorage.getItem(STORAGE_KEY) || 'light';
    } catch (e) {
        return 'light';
    }
};

const systemDark = () => window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;

export const isDarkMode = (mode = getThemeMode()) => mode === 'dark' || (mode === 'system' && systemDark());

const apply = () => {
    const dark = isDarkMode();
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    let link = document.getElementById(LINK_ID);
    if (dark && !link) {
        link = document.createElement('link');
        link.id = LINK_ID;
        link.rel = 'stylesheet';
        link.href = `${process.env.PUBLIC_URL || ''}/antd.dark.min.css`;
        document.head.appendChild(link);
    } else if (!dark && link) {
        link.remove();
    }
    if (dark && !headObserver) {
        headObserver = new MutationObserver(keepLinkLast);
        headObserver.observe(document.head, {childList: true});
    } else if (!dark && headObserver) {
        headObserver.disconnect();
        headObserver = null;
    }
    listeners.forEach(fn => fn(getThemeMode()));
};

export const setThemeMode = (mode) => {
    try {
        window.localStorage.setItem(STORAGE_KEY, mode);
    } catch (e) {
        // 写不进去也照样在本次会话内生效
    }
    apply();
};

export const subscribeTheme = (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
};

export const initTheme = () => {
    apply();
    if (window.matchMedia) {
        window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
            if (getThemeMode() === 'system') {
                apply();
            }
        });
    }
};
