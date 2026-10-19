import {assetNodeKey, groupAssets, groupLabel, parseTags, UNGROUPED} from "./access-tree";

const asset = (name, tags, extra = {}) => ({id: name, name, tags, protocol: 'ssh', active: true, ...extra});

describe('parseTags', () => {
    it('把逗号分隔的 tags 拆开', () => {
        expect(parseTags('bx,cg')).toEqual(['bx', 'cg']);
    });

    it("过滤掉老版本的 '-' 占位符和空串", () => {
        expect(parseTags('-')).toEqual([]);
        expect(parseTags('')).toEqual([]);
        expect(parseTags(undefined)).toEqual([]);
        expect(parseTags('bx,-,')).toEqual(['bx']);
    });
});

describe('groupAssets', () => {
    const assets = [
        asset('web-2', 'bx'),
        asset('web-1', 'bx'),
        asset('db-1', 'cg'),
        asset('lonely', ''),
    ];

    it('按 tag 分组，分组名升序，未分组排最后', () => {
        const groups = groupAssets(assets, '');
        expect(groups.map(g => g.group)).toEqual(['bx', 'cg', UNGROUPED]);
    });

    it('组内资产按名称排序', () => {
        const groups = groupAssets(assets, '');
        expect(groups[0].assets.map(a => a.name)).toEqual(['web-1', 'web-2']);
    });

    it('多 tag 的资产在每个分组下各出现一次，且节点 key 唯一', () => {
        const groups = groupAssets([asset('multi', 'bx,cg')], '');
        expect(groups.map(g => g.group)).toEqual(['bx', 'cg']);
        const keys = groups.flatMap(g => g.assets.map(a => assetNodeKey(g.group, a.id)));
        expect(new Set(keys).size).toBe(keys.length);
    });

    it('搜索命中名称、IP 和 tag', () => {
        const items = [asset('alpha', 'bx', {ip: '10.0.0.9'})];
        expect(groupAssets(items, 'alp')).toHaveLength(1);
        expect(groupAssets(items, '10.0.0.9')).toHaveLength(1);
        expect(groupAssets(items, 'bx')).toHaveLength(1);
        expect(groupAssets(items, 'zzz')).toHaveLength(0);
    });

    it('搜索大小写不敏感', () => {
        expect(groupAssets([asset('Alpha', 'bx')], 'ALPHA')).toHaveLength(1);
    });

    it('空输入不炸', () => {
        expect(groupAssets(undefined, '')).toEqual([]);
        expect(groupAssets([], 'x')).toEqual([]);
    });
});

describe('groupLabel', () => {
    it('未分组显示为中文', () => {
        expect(groupLabel(UNGROUPED)).toBe('未分组');
        expect(groupLabel('bx')).toBe('bx');
    });
});
