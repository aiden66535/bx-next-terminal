import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useSearchParams} from "react-router-dom";
import {Panel, PanelGroup, PanelResizeHandle} from "react-resizable-panels";
import {message, Tooltip} from "antd";
import {Palette, PanelLeftClose, PanelLeftOpen, Settings} from "lucide-react";
import {SystemSettings, ThemeSettings} from "./SettingsPanels";
import AccessSidebar from "./AccessSidebar";
import AccessTabs from "./AccessTabs";
import AccessTerminal from "./AccessTerminal";
import {closeTabs, reorderTabs} from "./access-tabs-state";
import Logo from "../../images/logo.png";
import "./AccessPage.css";

const SIDEBAR_DEFAULT_SIZE = 16;
const SIDEBAR_MIN_SIZE = 10;
const SIDEBAR_MAX_SIZE = 30;

let tabSeq = 0;
const nextTabKey = (assetId) => `${Date.now()}_${tabSeq++}_${assetId}`;

const AccessPage = () => {

    let [tabs, setTabs] = useState([]);
    let [activeKey, setActiveKey] = useState('');
    let [collapsed, setCollapsed] = useState(false);
    const [searchParams, setSearchParams] = useSearchParams();
    const sidebarRef = useRef(null);
    const tabsRef = useRef(tabs);
    tabsRef.current = tabs;
    const activeKeyRef = useRef(activeKey);
    activeKeyRef.current = activeKey;

    useEffect(() => {
        document.title = 'Next Terminal｜接入';
    }, []);

    // 从资产列表点“接入”过来时带着 assetId，直接开一个标签
    useEffect(() => {
        const assetId = searchParams.get('assetId');
        if (!assetId) {
            return;
        }
        const protocol = searchParams.get('protocol') || 'ssh';
        const asset = {
            id: assetId,
            name: searchParams.get('assetName') || assetId,
            protocol: protocol,
            active: true, // URL 里没有在线状态，不弹离线提示
        };
        // 参数用完就清掉，否则刷新页面会重复打开、关掉的标签也会“复活”
        setSearchParams({}, {replace: true});
        if (protocol !== 'ssh') {
            // 非 ssh 直接跳到 Guacamole 页面，不能用 window.open（会被浏览器当弹窗拦掉）
            window.location.replace(guacdUrl(asset));
            return;
        }
        openAsset(asset);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // 有活动会话时离开页面给个提示
    useEffect(() => {
        const handler = (e) => {
            if (tabsRef.current.length === 0) {
                return;
            }
            const msg = '还有正在进行的会话，确定要离开吗？';
            (e || window.event).returnValue = msg;
            return msg;
        };
        window.addEventListener('beforeunload', handler);
        return () => window.removeEventListener('beforeunload', handler);
    }, []);

    const handleStatus = useCallback((key, status) => {
        setTabs(prev => prev.map(tab => tab.key === key ? {...tab, status} : tab));
    }, []);

    const guacdUrl = (asset) =>
        `#/guacd?assetId=${asset['id']}&assetName=${encodeURIComponent(asset['name'])}&protocol=${asset['protocol']}`;

    const openAsset = (asset) => {
        // 1.3.9 里只有 ssh 走 Web 终端，rdp / vnc / telnet / kubernetes 都是 Guacamole 协议，
        // 走 /sessions/:id/ssh 这条 websocket 是连不上的。
        if (asset['protocol'] !== 'ssh') {
            // 非 ssh 暂时仍开独立窗口，后续再把 Guacamole 也并进标签页
            window.open(guacdUrl(asset));
            return;
        }
        if (!asset['active']) {
            message.warning(`${asset['name']} 当前处于离线状态，仍将尝试连接`);
        }
        const key = nextTabKey(asset['id']);
        setTabs(prev => [...prev, {
            key: key,
            title: asset['name'],
            assetId: asset['id'],
            protocol: asset['protocol'],
            status: 'connecting',
        }]);
        setActiveKey(key);
    }

    // 系统设置 / 主题设置：全局只开一个，已存在就直接切过去
    const openSpecial = (type, title) => {
        const existing = tabsRef.current.find(tab => tab.type === type);
        if (existing) {
            setActiveKey(existing.key);
            return;
        }
        const key = `${type}_${Date.now()}`;
        setTabs(prev => [...prev, {key, title, type}]);
        setActiveKey(key);
    }

    const closeTab = (key) => {
        const result = closeTabs(tabsRef.current, key, activeKeyRef.current, 'close');
        if (!result.changed) {
            return;
        }
        setTabs(result.tabs);
        setActiveKey(result.activeKey);
    }

    const closeMany = (action, key) => {
        const result = closeTabs(tabsRef.current, key, activeKeyRef.current, action);
        if (!result.changed) {
            return;
        }
        setTabs(result.tabs);
        setActiveKey(result.activeKey);
    }

    const handleReorder = (oldIndex, newIndex) => {
        setTabs(prev => reorderTabs(prev, oldIndex, newIndex));
    }

    const toggleSidebar = () => {
        const panel = sidebarRef.current;
        if (!panel) {
            return;
        }
        if (panel.isCollapsed()) {
            panel.expand();
        } else {
            panel.collapse();
        }
    }

    const renderTab = (tab, isActive) => tab.type === 'settings' ? <SystemSettings/> :
        tab.type === 'theme' ? <ThemeSettings/> : (
        <AccessTerminal assetId={tab.assetId}
                        active={isActive}
                        onStatus={(status) => handleStatus(tab.key, status)}/>
    );

    return (
        <div className={'nt-access'}>
            <div className={'nt-access-header'}>
                <div className={'nt-logo'}>
                    <img src={Logo} alt={'logo'}/>
                    <span>NEXT TERMINAL</span>
                </div>
                <Tooltip title={collapsed ? '展开侧边栏' : '收起侧边栏'} placement={'bottom'}>
                    <button className={'nt-icon-btn'} onClick={toggleSidebar}>
                        {collapsed ? <PanelLeftOpen size={16}/> : <PanelLeftClose size={16}/>}
                    </button>
                </Tooltip>
                <Tooltip title={'主题设置'} placement={'bottom'}>
                    <button className={'nt-icon-btn'} onClick={() => openSpecial('theme', '主题设置')}>
                        <Palette size={16}/>
                    </button>
                </Tooltip>
                <Tooltip title={'系统设置'} placement={'bottom'}>
                    <button className={'nt-icon-btn'} onClick={() => openSpecial('settings', '系统设置')}>
                        <Settings size={16}/>
                    </button>
                </Tooltip>
                <div className={'nt-spacer'}/>
            </div>

            <div className={'nt-access-body'}>
                <PanelGroup direction={'horizontal'} autoSaveId={'nt-access-layout'}>
                    <Panel ref={sidebarRef}
                           defaultSize={SIDEBAR_DEFAULT_SIZE}
                           minSize={SIDEBAR_MIN_SIZE}
                           maxSize={SIDEBAR_MAX_SIZE}
                           collapsible
                           collapsedSize={0}
                           onCollapse={() => setCollapsed(true)}
                           onExpand={() => setCollapsed(false)}>
                        <AccessSidebar onOpen={openAsset}/>
                    </Panel>

                    <PanelResizeHandle className={'nt-resize-handle'}/>

                    <Panel minSize={30}>
                        <AccessTabs tabs={tabs}
                                    activeKey={activeKey}
                                    onActivate={setActiveKey}
                                    onClose={closeTab}
                                    onCloseMany={closeMany}
                                    onReorder={handleReorder}
                                    renderTab={renderTab}/>
                    </Panel>
                </PanelGroup>
            </div>
        </div>
    );
};

export default AccessPage;
