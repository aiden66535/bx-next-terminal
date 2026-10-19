/**
 * 资产分组逻辑。
 *
 * 1.3.9 的后端没有"资产分组"这个概念，只有 tags（逗号分隔的字符串），
 * 所以这里用 tag 当分组，与 v2 的分组树表现保持一致：
 *   - 一个资产带多个 tag 时，会在每个 tag 下各出现一次
 *   - 没有 tag 的资产落到"未分组"，且始终排在最后
 *   - tag 里的 '-' 是老版本的占位符，要过滤掉
 *
 * 抽成不含 JSX 的纯函数，方便单测。
 */

export const UNGROUPED = '__ungrouped__';

const hasText = (text) => !(text === undefined || text === null || text.length === 0);

export const parseTags = (tags) => {
    if (!hasText(tags)) {
        return [];
    }
    return tags.split(',').filter(tag => tag !== '-' && tag !== '');
}

export const matchAsset = (asset, keyword) => {
    if (!hasText(keyword)) {
        return true;
    }
    const kw = keyword.trim().toLowerCase();
    if (kw === '') {
        return true;
    }
    return (asset['name'] || '').toLowerCase().includes(kw)
        || (asset['ip'] || '').toLowerCase().includes(kw)
        || (asset['tags'] || '').toLowerCase().includes(kw);
}

/**
 * @returns {Array<{group: string, assets: Array}>} 分组已排序，组内资产按名称排序
 */
export const groupAssets = (assets, keyword) => {
    const groups = new Map();
    const push = (groupName, asset) => {
        if (!groups.has(groupName)) {
            groups.set(groupName, []);
        }
        groups.get(groupName).push(asset);
    }

    (assets || []).filter(asset => matchAsset(asset, keyword)).forEach(asset => {
        const tags = parseTags(asset['tags']);
        if (tags.length === 0) {
            push(UNGROUPED, asset);
        } else {
            tags.forEach(tag => push(tag, asset));
        }
    });

    const names = Array.from(groups.keys())
        .filter(name => name !== UNGROUPED)
        .sort((a, b) => a.localeCompare(b));
    if (groups.has(UNGROUPED)) {
        names.push(UNGROUPED);
    }

    return names.map(name => ({
        group: name,
        assets: groups.get(name).slice().sort((a, b) => (a['name'] || '').localeCompare(b['name'] || '')),
    }));
}

export const groupLabel = (group) => group === UNGROUPED ? '未分组' : group;

/** 同一资产可能出现在多个分组下，key 必须带分组前缀才唯一 */
export const assetNodeKey = (group, assetId) => `asset:${group}:${assetId}`;

export const groupNodeKey = (group) => `group:${group}`;
