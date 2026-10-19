import {closeTabs, nextActiveKey, reorderTabs} from "./access-tabs-state";

const T = (...keys) => keys.map(k => ({key: k, title: k}));
const keys = (tabs) => tabs.map(t => t.key);

describe('closeTabs - 关闭单个', () => {
    it('关掉非激活的标签，激活项不变', () => {
        const r = closeTabs(T('a', 'b', 'c'), 'a', 'b', 'close');
        expect(keys(r.tabs)).toEqual(['b', 'c']);
        expect(r.activeKey).toBe('b');
    });

    it('关掉激活的标签，激活它右边的', () => {
        const r = closeTabs(T('a', 'b', 'c'), 'b', 'b', 'close');
        expect(keys(r.tabs)).toEqual(['a', 'c']);
        expect(r.activeKey).toBe('c');
    });

    it('关掉最后一个（激活中），退回到左边的', () => {
        const r = closeTabs(T('a', 'b', 'c'), 'c', 'c', 'close');
        expect(keys(r.tabs)).toEqual(['a', 'b']);
        expect(r.activeKey).toBe('b');
    });

    it('关掉唯一一个标签，激活项清空', () => {
        const r = closeTabs(T('a'), 'a', 'a', 'close');
        expect(r.tabs).toEqual([]);
        expect(r.activeKey).toBe('');
    });

    it('关一个不存在的 key 不产生变化', () => {
        const tabs = T('a', 'b');
        const r = closeTabs(tabs, 'zzz', 'a', 'close');
        expect(r.changed).toBe(false);
        expect(r.tabs).toBe(tabs);
        expect(r.activeKey).toBe('a');
    });
});

describe('closeTabs - 批量关闭', () => {
    it('关闭其他：只留目标，并激活它', () => {
        const r = closeTabs(T('a', 'b', 'c'), 'b', 'a', 'close-others');
        expect(keys(r.tabs)).toEqual(['b']);
        expect(r.activeKey).toBe('b');
    });

    it('关闭左侧：目标及其右边保留', () => {
        const r = closeTabs(T('a', 'b', 'c', 'd'), 'c', 'a', 'close-left');
        expect(keys(r.tabs)).toEqual(['c', 'd']);
        // 原激活的 a 被关掉了，退到剩下的第一个
        expect(r.activeKey).toBe('c');
    });

    it('关闭左侧时若激活项还在，保持不变', () => {
        const r = closeTabs(T('a', 'b', 'c', 'd'), 'c', 'd', 'close-left');
        expect(keys(r.tabs)).toEqual(['c', 'd']);
        expect(r.activeKey).toBe('d');
    });

    it('关闭右侧：目标及其左边保留', () => {
        const r = closeTabs(T('a', 'b', 'c', 'd'), 'b', 'd', 'close-right');
        expect(keys(r.tabs)).toEqual(['a', 'b']);
        expect(r.activeKey).toBe('b');
    });

    it('关闭全部：清空', () => {
        const r = closeTabs(T('a', 'b', 'c'), 'b', 'b', 'close-all');
        expect(r.tabs).toEqual([]);
        expect(r.activeKey).toBe('');
    });

    it('未知 action 不产生变化', () => {
        const tabs = T('a', 'b');
        const r = closeTabs(tabs, 'a', 'a', 'nope');
        expect(r.changed).toBe(false);
        expect(r.tabs).toBe(tabs);
    });
});

describe('nextActiveKey', () => {
    it('激活项仍在列表里就不动', () => {
        expect(nextActiveKey(T('a', 'b'), 'a', {removedIndex: 0})).toBe('a');
    });

    it('空列表返回空串', () => {
        expect(nextActiveKey([], 'a', {removedIndex: 0})).toBe('');
    });

    it('preferKey 还在就优先选它', () => {
        expect(nextActiveKey(T('a', 'b'), 'gone', {preferKey: 'b'})).toBe('b');
    });

    it('preferKey 已经不在了就退回按位置选', () => {
        expect(nextActiveKey(T('a', 'b'), 'gone', {preferKey: 'zzz', removedIndex: 0})).toBe('a');
    });

    it('不传第三个参数也能工作', () => {
        expect(nextActiveKey(T('a', 'b'), 'gone')).toBe('a');
    });
});

describe('reorderTabs', () => {
    it('把第一个拖到最后', () => {
        expect(keys(reorderTabs(T('a', 'b', 'c'), 0, 2))).toEqual(['b', 'c', 'a']);
    });

    it('把最后一个拖到最前', () => {
        expect(keys(reorderTabs(T('a', 'b', 'c'), 2, 0))).toEqual(['c', 'a', 'b']);
    });

    it('相邻交换', () => {
        expect(keys(reorderTabs(T('a', 'b', 'c'), 0, 1))).toEqual(['b', 'a', 'c']);
    });

    it('越界索引原样返回，不抛异常', () => {
        const tabs = T('a', 'b');
        expect(reorderTabs(tabs, -1, 1)).toBe(tabs);
        expect(reorderTabs(tabs, 0, 9)).toBe(tabs);
    });

    it('不修改原数组', () => {
        const tabs = T('a', 'b', 'c');
        reorderTabs(tabs, 0, 2);
        expect(keys(tabs)).toEqual(['a', 'b', 'c']);
    });
});
