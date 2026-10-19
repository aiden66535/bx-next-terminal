import React, {useEffect, useRef, useState} from 'react';
import {Terminal} from "xterm";
import {FitAddon} from "xterm-addon-fit";
import {SearchAddon} from "xterm-addon-search";
import {Drawer, Dropdown, Input, Menu, message, Select, Space, Tooltip, Typography} from "antd";
import qs from "qs";
import {Activity, Eraser, FolderCode, Folder, Search} from "lucide-react";
import Message from "./Message";
import Stats from "./Stats";
import FileSystem from "../devops/FileSystem";
import request from "../../common/request";
import {wsServer} from "../../common/env";
import {getToken} from "../../utils/utils";
import {isAdmin} from "../../service/permission";
import commandApi from "../../api/command";
import workCommandApi from "../../api/worker/command";
import {fontFamilyOf, loadSettings, subscribeSettings, themeOf} from "./terminal-settings";
import "xterm/css/xterm.css";

const {Text} = Typography;

/**
 * 单个标签页内的终端。
 *
 * 与老的 Term.js 的区别：
 *  - 参数由 props 传入，不再依赖 URL query，因此同一页面可以同时存在多个实例
 *  - 容器用 ref 而不是 document.getElementById('terminal')，避免多实例互相抢 DOM
 *  - 用 ResizeObserver 自适应，拖动分栏、折叠侧边栏都会触发 fit
 *  - 组件卸载时会关闭 websocket
 */
const AccessTerminal = ({assetId, active, onStatus}) => {

    const containerRef = useRef(null);
    const termRef = useRef(null);
    const fitAddonRef = useRef(null);
    const websocketRef = useRef(null);
    const initializedRef = useRef(false);
    const disposedRef = useRef(false);
    const pingIntervalRef = useRef(null);
    const pingSentAtRef = useRef(0);
    const searchAddonRef = useRef(null);
    const osc7DirRef = useRef(null);

    let [session, setSession] = useState({});
    let [commands, setCommands] = useState([]);
    let [fileSystemVisible, setFileSystemVisible] = useState(false);
    let [fileSystemDir, setFileSystemDir] = useState('/');
    let [statsVisible, setStatsVisible] = useState(false);
    let [queryInterval, setQueryInterval] = useState(5000);
    let [settings, setSettings] = useState(loadSettings);
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    let [latency, setLatency] = useState(null);
    let [searchVisible, setSearchVisible] = useState(false);

    const status = (value) => {
        if (onStatus) {
            onStatus(value);
        }
    }

    const writeErrorMessage = (term, msg) => {
        term.writeln(`\x1B[1;3;31m${msg}\x1B[0m `);
    }

    const createSession = async (id) => {
        let result = await request.post(`/sessions?assetId=${id}&mode=native`);
        if (result['code'] !== 1) {
            return [undefined, result['message']];
        }
        return [result['data'], ''];
    }

    const updateSessionStatus = async (sessionId) => {
        let result = await request.post(`/sessions/${sessionId}/connect`);
        if (result['code'] !== 1) {
            message.error(result['message']);
        }
    }

    const getCommands = async () => {
        let items = isAdmin() ? await commandApi.getAll() : await workCommandApi.getAll();
        setCommands(items);
    }

    const fit = () => {
        if (disposedRef.current) {
            return;
        }
        const fitAddon = fitAddonRef.current;
        const term = termRef.current;
        const container = containerRef.current;
        if (!fitAddon || !term || !container) {
            return;
        }
        if (container.clientWidth === 0 || container.clientHeight === 0) {
            return;
        }
        try {
            fitAddon.fit();
        } catch (e) {
            return;
        }
        const websocket = websocketRef.current;
        if (websocket && websocket.readyState === WebSocket.OPEN) {
            websocket.send(new Message(Message.Resize, window.btoa(JSON.stringify({
                cols: term.cols,
                rows: term.rows,
            }))).toString());
        }
    }

    /**
     * 滚动时才显示滚动条。
     * utils 里的 xtermScrollPretty 会遍历页面上所有 .xterm-viewport，
     * 多标签场景下每开一个终端都会给已有终端重复绑一次监听，所以这里只处理自己的容器。
     */
    const scopedScrollPretty = () => {
        const container = containerRef.current;
        if (!container) {
            return;
        }
        const viewport = container.querySelector('.xterm-viewport');
        if (!viewport || viewport.dataset.ntScrollPretty === '1') {
            return;
        }
        viewport.dataset.ntScrollPretty = '1';
        let timer;
        viewport.addEventListener('scroll', () => {
            viewport.toggleAttribute('scroll', true);
            timer && clearTimeout(timer);
            timer = setTimeout(() => viewport.toggleAttribute('scroll'), 500);
        });
    }

    const init = async () => {
        if (disposedRef.current) {
            return;
        }
        const cfg = settingsRef.current;
        const term = new Terminal({
            fontFamily: fontFamilyOf(cfg),
            fontSize: cfg.fontSize,
            lineHeight: cfg.lineHeight,
            macOptionIsMeta: cfg.macOptionIsMeta,
            theme: themeOf(cfg),
        });
        // 拦截 Ctrl/Cmd+F：打开终端内搜索而不是浏览器自带搜索
        term.attachCustomKeyEventHandler((e) => {
            if (settingsRef.current.interceptSearch && e.type === 'keydown'
                && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
                e.preventDefault();
                setSearchVisible(true);
                return false;
            }
            return true;
        });
        term.onSelectionChange(() => {
            if (settingsRef.current.copyOnSelect && term.hasSelection() && navigator.clipboard) {
                navigator.clipboard.writeText(term.getSelection()).catch(() => {
                });
            }
        });
        term.open(containerRef.current);
        const fitAddon = new FitAddon();
        term.loadAddon(fitAddon);
        // OSC 7: file://host/path，shell 配置了才会上报
        term.parser.registerOscHandler(7, (data) => {
            try {
                osc7DirRef.current = decodeURIComponent(new URL(data).pathname);
            } catch (e) {
                // 格式不对就忽略，回退到解析提示符
            }
            return true;
        });
        const searchAddon = new SearchAddon();
        term.loadAddon(searchAddon);
        searchAddonRef.current = searchAddon;
        termRef.current = term;
        fitAddonRef.current = fitAddon;
        try {
            fitAddon.fit();
        } catch (e) {
            // 容器尚未布局完成，ResizeObserver 会补上
        }
        term.focus();

        if (!assetId) {
            writeErrorMessage(term, `参数缺失，无法建立连接。`);
            status('error');
            return;
        }

        status('connecting');
        term.writeln('trying to connect to the server ...');

        let [_session, errMsg] = await createSession(assetId);
        // 建会话是个网络往返，这期间标签可能已经被关掉了。
        // 此时终端已经 dispose，再往里写会抛异常；而且如果继续建 websocket，
        // 这条连接没人负责关闭，后端会留下一个孤儿会话。
        if (disposedRef.current) {
            return;
        }
        if (!_session) {
            writeErrorMessage(term, `创建会话失败，${errMsg}`);
            status('error');
            return;
        }
        setSession(_session);

        const sessionId = _session['id'];
        const params = {
            'cols': term.cols,
            'rows': term.rows,
            'X-Auth-Token': getToken(),
        };
        const webSocket = new WebSocket(`${wsServer}/sessions/${sessionId}/ssh?${qs.stringify(params)}`);
        websocketRef.current = webSocket;

        webSocket.onopen = () => {
            const sendPing = () => {
                if (webSocket.readyState === WebSocket.OPEN) {
                    pingSentAtRef.current = Date.now();
                    webSocket.send(new Message(Message.Ping, "").toString());
                }
            };
            sendPing();
            pingIntervalRef.current = setInterval(sendPing, 5000);
            scopedScrollPretty();
        }

        webSocket.onerror = () => {
            writeErrorMessage(term, `websocket error`);
            status('error');
        }

        webSocket.onclose = () => {
            term.writeln("connection is closed.");
            status('closed');
            if (pingIntervalRef.current) {
                clearInterval(pingIntervalRef.current);
                pingIntervalRef.current = null;
            }
        }

        term.onData(data => {
            if (webSocket.readyState === WebSocket.OPEN) {
                webSocket.send(new Message(Message.Data, data).toString());
            }
        });

        webSocket.onmessage = (e) => {
            let msg = Message.parse(e.data);
            switch (msg['type']) {
                case Message.Connected:
                    term.clear();
                    status('connected');
                    updateSessionStatus(sessionId);
                    getCommands();
                    break;
                case Message.Data:
                    term.write(msg['content']);
                    break;
                case Message.Ping:
                    if (pingSentAtRef.current) {
                        setLatency(Date.now() - pingSentAtRef.current);
                    }
                    break;
                case Message.Closed:
                    term.writeln(`\x1B[1;3;31m${msg['content']}\x1B[0m `);
                    status('closed');
                    webSocket.close();
                    break;
                default:
                    break;
            }
        }
    }

    useEffect(() => {
        if (initializedRef.current) {
            return;
        }
        initializedRef.current = true;
        init();

        return () => {
            // 必须先置位：init() 可能还卡在 await 上，靠这个标记让它中止
            disposedRef.current = true;
            if (pingIntervalRef.current) {
                clearInterval(pingIntervalRef.current);
                pingIntervalRef.current = null;
            }
            if (websocketRef.current) {
                websocketRef.current.onclose = null;
                websocketRef.current.close();
                websocketRef.current = null;
            }
            if (termRef.current) {
                termRef.current.dispose();
                termRef.current = null;
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // 容器尺寸变化（拖动分栏 / 折叠侧边栏 / 窗口缩放）时重新计算行列
    useEffect(() => {
        if (!containerRef.current || typeof ResizeObserver === 'undefined') {
            return;
        }
        let timer = null;
        const observer = new ResizeObserver(() => {
            if (timer) {
                clearTimeout(timer);
            }
            timer = setTimeout(fit, 80);
        });
        observer.observe(containerRef.current);
        return () => {
            if (timer) {
                clearTimeout(timer);
            }
            observer.disconnect();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // 设置页修改后实时应用到已打开的终端
    useEffect(() => subscribeSettings((next) => {
        setSettings(next);
        const term = termRef.current;
        if (!term) {
            return;
        }
        term.setOption('fontFamily', fontFamilyOf(next));
        term.setOption('fontSize', next.fontSize);
        term.setOption('lineHeight', next.lineHeight);
        term.setOption('macOptionIsMeta', next.macOptionIsMeta);
        term.setOption('theme', themeOf(next));
        setTimeout(fit, 50);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }), []);

    // 右键粘贴
    useEffect(() => {
        const container = containerRef.current;
        if (!container || !settings.rightClickPaste) {
            return;
        }
        const onContextMenu = async (e) => {
            e.preventDefault();
            if (session['paste'] === '0') {
                message.warning('禁止粘贴');
                return;
            }
            try {
                const text = await navigator.clipboard.readText();
                if (text && termRef.current) {
                    termRef.current.paste(text);
                }
            } catch (err) {
                message.error('无法读取剪贴板');
            }
        };
        container.addEventListener('contextmenu', onContextMenu);
        return () => container.removeEventListener('contextmenu', onContextMenu);
    }, [settings.rightClickPaste, session]);

    // 复制/粘贴管控。
    // 老的 Term.js 挂在 document.body 上，多标签共用 body 会互相覆盖，
    // 这里绑到本标签自己的容器（xterm 的输入框在容器内，事件会冒泡上来）。
    useEffect(() => {
        const container = containerRef.current;
        if (!container) {
            return;
        }
        const onCopy = (event) => {
            if (session['copy'] === '0') {
                event.preventDefault();
                message.warning('禁止复制');
            }
        };
        const onPaste = (event) => {
            if (session['paste'] === '0') {
                event.preventDefault();
                message.warning('禁止粘贴');
            }
        };
        container.addEventListener('copy', onCopy);
        container.addEventListener('paste', onPaste);
        return () => {
            container.removeEventListener('copy', onCopy);
            container.removeEventListener('paste', onPaste);
        }
    }, [session]);

    // 标签页被切回来时重新 fit 并聚焦（隐藏期间容器尺寸可能已变化）
    useEffect(() => {
        if (active) {
            const timer = setTimeout(() => {
                fit();
                if (termRef.current) {
                    termRef.current.focus();
                }
            }, 20);
            return () => clearTimeout(timer);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [active]);

    const writeCommand = (command) => {
        const websocket = websocketRef.current;
        if (websocket && websocket.readyState === WebSocket.OPEN) {
            // 老代码这里漏了 toString()，会把 [object Object] 发到服务端
            websocket.send(new Message(Message.Data, command).toString());
        }
    }

    /**
     * 推断终端当前所在目录，用来让文件管理直接打开到这里。
     * 优先用 shell 通过 OSC 7 上报的目录；没有的话从光标所在行的提示符里解析，
     * 如 "root@localhost:/home# "、"ubuntu@host:~/app$ "。解析不出来就返回 '/'。
     */
    const detectCwd = () => {
        if (osc7DirRef.current) {
            return osc7DirRef.current;
        }
        const term = termRef.current;
        if (!term) {
            return '/';
        }
        const buffer = term.buffer.active;
        const line = buffer.getLine(buffer.baseY + buffer.cursorY);
        const text = line ? line.translateToString(true) : '';
        const matched = text.match(/^(?:\([^)]*\)\s*)?([^\s@:]+)@[^\s:]+:(\S+?)\s*[#$]\s/);
        if (!matched) {
            return '/';
        }
        const [, user, dir] = matched;
        if (dir === '~' || dir.startsWith('~/')) {
            const home = user === 'root' ? '/root' : `/home/${user}`;
            return home + dir.substring(1);
        }
        return dir.startsWith('/') ? dir : '/';
    }

    const openFileSystem = () => {
        setFileSystemDir(detectCwd());
        setFileSystemVisible(true);
    }

    const focus = () => {
        if (termRef.current) {
            termRef.current.focus();
        }
    }

    const cmdMenuItems = commands.map(item => ({key: item['id'], label: item['name']}));

    const handleCmdMenuClick = (e) => {
        for (const command of commands) {
            if (command['id'] === e.key) {
                writeCommand(command['content']);
            }
        }
    }

    const pingColor = latency === null ? '#fff' : latency < 100 ? '#52c41a' : latency < 200 ? '#fadb14' : '#ff6b6b';

    return (
        <div className={'nt-terminal-wrapper'} style={{backgroundColor: themeOf(settings).background}}>
            <div className={'nt-terminal'} ref={containerRef}/>

            {latency !== null && (
                <div className={'nt-terminal-ping'}>
                    Ping <span style={{color: pingColor}}>{latency} ms</span>
                </div>
            )}

            <div className={'nt-terminal-toolbar'}>
                <Tooltip title={'搜索'} placement={'left'}>
                    <div className={'nt-terminal-tool'} onClick={() => setSearchVisible(v => !v)}>
                        <Search size={20}/>
                    </div>
                </Tooltip>
                <Tooltip title={'清屏'} placement={'left'}>
                    <div className={'nt-terminal-tool'} onClick={() => {
                        if (termRef.current) {
                            termRef.current.clear();
                        }
                        focus();
                    }}>
                        <Eraser size={20}/>
                    </div>
                </Tooltip>
                <Tooltip title={'文件管理'} placement={'left'}>
                    <div className={'nt-terminal-tool'} onClick={openFileSystem}>
                        <Folder size={20}/>
                    </div>
                </Tooltip>
                <Tooltip title={'状态信息'} placement={'left'}>
                    <div className={'nt-terminal-tool'} onClick={() => setStatsVisible(true)}>
                        <Activity size={20}/>
                    </div>
                </Tooltip>
                <Dropdown overlay={<Menu onClick={handleCmdMenuClick} items={cmdMenuItems}/>}
                          trigger={['click']}
                          placement="bottomRight">
                    <Tooltip title={'命令'} placement={'left'}>
                        <div className={'nt-terminal-tool'}>
                            <FolderCode size={20}/>
                        </div>
                    </Tooltip>
                </Dropdown>
            </div>

            {searchVisible && (
                <div className={'nt-terminal-search'}>
                    <Input size={'small'} autoFocus allowClear placeholder={'搜索，回车查找下一个'}
                           onChange={e => searchAddonRef.current && searchAddonRef.current.findNext(e.target.value)}
                           onPressEnter={e => searchAddonRef.current && searchAddonRef.current.findNext(e.target.value)}
                           onKeyDown={e => {
                               if (e.key === 'Escape') {
                                   setSearchVisible(false);
                                   focus();
                               }
                           }}/>
                </div>
            )}

            <Drawer
                title={'FileSystem'}
                placement="right"
                className={'nt-dark-drawer'}
                destroyOnClose
                width={Math.min(Math.max(window.innerWidth * 0.4, 640), window.innerWidth)}
                closable={true}
                onClose={() => {
                    setFileSystemVisible(false);
                    focus();
                }}
                visible={fileSystemVisible}
            >
                <FileSystem
                    dark
                    initialDir={fileSystemDir}
                    storageId={session['id']}
                    storageType={'sessions'}
                    upload={session['upload'] === '1'}
                    download={session['download'] === '1'}
                    delete={session['delete'] === '1'}
                    rename={session['rename'] === '1'}
                    edit={session['edit'] === '1'}
                    minHeight={window.innerHeight - 103}/>
            </Drawer>

            <Drawer
                title={'状态信息'}
                placement="right"
                width={window.innerWidth * 0.8}
                closable={true}
                onClose={() => {
                    setStatsVisible(false);
                    focus();
                }}
                visible={statsVisible}
                extra={
                    <Space>
                        <div style={{width: 100}}>
                            <Text>查询时间间隔</Text>
                        </div>
                        <Select defaultValue="5000" style={{width: 80}}
                                onChange={(value) => setQueryInterval(parseInt(value))}>
                            <Select.Option value="1000">1秒</Select.Option>
                            <Select.Option value="5000">5秒</Select.Option>
                            <Select.Option value="15000">15秒</Select.Option>
                            <Select.Option value="30000">30秒</Select.Option>
                        </Select>
                    </Space>
                }
            >
                <Stats sessionId={session['id']} visible={statsVisible} queryInterval={queryInterval}/>
            </Drawer>
        </div>
    );
};

export default AccessTerminal;
