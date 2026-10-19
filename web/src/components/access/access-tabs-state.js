/**
 * 标签页的关闭 / 激活计算。
 * 抽成纯函数，既避免在 setState 的 updater 里做副作用，也方便把各个分支都测到。
 */

/**
 * 关闭后应该激活哪个标签：
 *  - 当前激活的还在 -> 保持不变
 *  - 全关光了 -> 空字符串
 *  - preferKey 指定的标签还在 -> 选它（批量关闭时用，即你右键操作的那个）
 *  - 否则按位置选：原激活项右边的；没有右边的就选最后一个（即它左边的）
 */
export const nextActiveKey = (nextTabs, currentKey, {preferKey, removedIndex = 0} = {}) => {
    if (nextTabs.some(tab => tab.key === currentKey)) {
        return currentKey;
    }
    if (nextTabs.length === 0) {
        return '';
    }
    if (preferKey && nextTabs.some(tab => tab.key === preferKey)) {
        return preferKey;
    }
    return (nextTabs[removedIndex] || nextTabs[nextTabs.length - 1]).key;
}

/**
 * @param action 'close' | 'close-others' | 'close-left' | 'close-right' | 'close-all'
 * @returns {{tabs: Array, activeKey: string, changed: boolean}}
 */
export const closeTabs = (tabs, key, currentKey, action = 'close') => {
    const index = tabs.findIndex(tab => tab.key === key);
    if (index < 0) {
        return {tabs, activeKey: currentKey, changed: false};
    }

    let next;
    // 关单个时按位置挑下一个激活项；批量关闭时优先激活被右键的那个标签
    let selection = {preferKey: key};
    switch (action) {
        case 'close':
            next = tabs.filter(tab => tab.key !== key);
            selection = {removedIndex: index};
            break;
        case 'close-others':
            next = tabs.filter(tab => tab.key === key);
            break;
        case 'close-left':
            next = tabs.filter((_, i) => i >= index);
            break;
        case 'close-right':
            next = tabs.filter((_, i) => i <= index);
            break;
        case 'close-all':
            next = [];
            break;
        default:
            return {tabs, activeKey: currentKey, changed: false};
    }

    return {tabs: next, activeKey: nextActiveKey(next, currentKey, selection), changed: true};
}

/** 拖拽排序 */
export const reorderTabs = (tabs, oldIndex, newIndex) => {
    if (oldIndex < 0 || newIndex < 0 || oldIndex >= tabs.length || newIndex >= tabs.length) {
        return tabs;
    }
    const next = tabs.slice();
    const [moved] = next.splice(oldIndex, 1);
    next.splice(newIndex, 0, moved);
    return next;
}
