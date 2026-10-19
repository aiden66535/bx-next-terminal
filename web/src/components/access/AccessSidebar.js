import React, {useEffect, useMemo, useState} from 'react';
import {Input, Spin, Tooltip, Tree} from "antd";
import {ChevronDown, MonitorIcon, RefreshCw, SearchIcon, TerminalIcon} from "lucide-react";
import assetApi from "../../api/asset";
import workAssetApi from "../../api/worker/asset";
import {isAdmin} from "../../service/permission";
import strings from "../../utils/strings";
import {assetNodeKey, groupAssets, groupLabel, groupNodeKey} from "./access-tree";

// 只有 ssh 是 Web 终端，其余协议都由 Guacamole 接管
const protocolIcon = (protocol) => protocol === 'ssh'
    ? <TerminalIcon size={14} color={'#4dabf7'}/>
    : <MonitorIcon size={14} color={'#f0883e'}/>;

const toTreeData = (groups) => groups.map(({group, assets}) => ({
    key: groupNodeKey(group),
    selectable: false,
    isLeaf: false,
    title: (
        <span className={'nt-group-node'}>
            <span>{groupLabel(group)}</span>
            <span className={'nt-group-count'}>{assets.length}</span>
        </span>
    ),
    children: assets.map(asset => ({
        key: assetNodeKey(group, asset['id']),
        isLeaf: true,
        asset: asset,
        title: (
            <Tooltip title={`${asset['name']}${asset['ip'] ? ' · ' + asset['ip'] : ''}`}
                     placement={'right'}
                     mouseEnterDelay={0.6}>
                <span className={'nt-asset-node'}>
                    {protocolIcon(asset['protocol'])}
                    <span className={'nt-asset-name'}>{asset['name']}</span>
                    <span className={`nt-asset-dot ${asset['active'] ? 'nt-online' : 'nt-offline'}`}/>
                </span>
            </Tooltip>
        ),
    })),
}));

const AccessSidebar = ({onOpen}) => {

    let [assets, setAssets] = useState([]);
    let [loading, setLoading] = useState(true);
    let [keyword, setKeyword] = useState('');
    let [expandedKeys, setExpandedKeys] = useState([]);
    let [autoExpand, setAutoExpand] = useState(true);
    let [initialized, setInitialized] = useState(false);

    const loadAssets = async () => {
        setLoading(true);
        try {
            const api = isAdmin() ? assetApi : workAssetApi;
            // 1.3.9 的 GET /assets 只返回 id 和 name，分页接口才带 tags/protocol/active
            const data = await api.getPaging({pageIndex: 1, pageSize: 1000});
            setAssets(data['items'] || []);
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => {
        loadAssets();
    }, []);

    const groups = useMemo(() => groupAssets(assets, keyword), [assets, keyword]);
    const treeData = useMemo(() => toTreeData(groups), [groups]);

    // 首次拿到数据后默认展开全部分组；有搜索词时也展开全部命中的分组
    useEffect(() => {
        if (groups.length === 0) {
            return;
        }
        if (strings.hasText(keyword)) {
            setExpandedKeys(groups.map(g => groupNodeKey(g.group)));
            setAutoExpand(true);
            return;
        }
        if (!initialized) {
            setExpandedKeys(groups.map(g => groupNodeKey(g.group)));
            setInitialized(true);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [groups, keyword]);

    const handleSelect = (_, {node}) => {
        if (node['asset']) {
            onOpen(node['asset']);
        }
    }

    return (
        <div className={'nt-sidebar'}>
            <div className={'nt-sidebar-search'}>
                <Input
                    allowClear
                    placeholder={'搜索'}
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    prefix={<SearchIcon size={14}/>}
                    suffix={
                        <Tooltip title={'刷新资产列表'}>
                            <RefreshCw size={13}
                                       style={{cursor: 'pointer'}}
                                       className={loading ? 'nt-spin' : ''}
                                       onClick={loadAssets}/>
                        </Tooltip>
                    }
                />
            </div>
            <div className={'nt-sidebar-tree'}>
                {loading && assets.length === 0 ?
                    <div className={'nt-sidebar-empty'}><Spin size={'small'}/></div> :
                    treeData.length === 0 ?
                        <div className={'nt-sidebar-empty'}>
                            {strings.hasText(keyword) ? '没有匹配的资产' : '没有可用的资产'}
                        </div> :
                        <Tree
                            blockNode
                            treeData={treeData}
                            selectedKeys={[]}
                            expandedKeys={expandedKeys}
                            autoExpandParent={autoExpand}
                            onExpand={(keys) => {
                                setExpandedKeys(keys);
                                setAutoExpand(false);
                            }}
                            onSelect={handleSelect}
                            switcherIcon={<ChevronDown size={14}/>}
                        />
                }
            </div>
        </div>
    );
};

export default AccessSidebar;
