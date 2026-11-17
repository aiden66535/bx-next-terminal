import React, {lazy, Suspense, useCallback, useEffect, useRef, useState} from 'react';
import {Alert, Button, Dropdown, Empty, Input, Menu, Select, Space, Table, Tabs, Tag, Tooltip, Tree, Typography} from "antd";
import {
    ArrowDownOutlined,
    ArrowLeftOutlined,
    ArrowUpOutlined,
    DownOutlined,
    DatabaseOutlined,
    ExperimentOutlined,
    PlayCircleOutlined,
    SearchOutlined,
    TableOutlined
} from "@ant-design/icons";
import {useSearchParams} from "react-router-dom";
import databaseAssetApi from "../../api/database-asset";
import {isDarkMode} from "../../hook/theme";
import Logo from "../../images/logo.png";
import './DatabaseQuery.css';

const EDITOR_DEFAULT_HEIGHT = 160;
const EDITOR_MIN_HEIGHT = 80;

const MonacoEditor = lazy(() => import('react-monaco-editor'));
const api = databaseAssetApi;

const cellText = (v) => (v === null || v === undefined ? <Typography.Text type="secondary">NULL</Typography.Text> : String(v));

const isNull = (v) => v === null || v === undefined;
const NUMERIC = /^-?\d+(\.\d+)?$/;

// 结果列排序：NULL 最小；两边都是数字（含数字字符串）按数值比，否则按文本自然序比
const compareCell = (a, b) => {
    if (isNull(a) || isNull(b)) {
        return isNull(a) && isNull(b) ? 0 : isNull(a) ? -1 : 1;
    }
    const x = String(a);
    const y = String(b);
    if (NUMERIC.test(x) && NUMERIC.test(y)) {
        return Number(x) - Number(y);
    }
    return x.localeCompare(y, undefined, {numeric: true, sensitivity: 'base'});
};

const DatabaseQuery = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    // assetId 只在打开时出现在地址栏：读到后立刻清掉，改存 sessionStorage（仅当前标签页，刷新仍可用）
    const [assetId] = useState(() => {
        const fromUrl = searchParams.get('assetId');
        try {
            if (fromUrl) {
                sessionStorage.setItem('nt-dbq-asset', fromUrl);
                return fromUrl;
            }
            return sessionStorage.getItem('nt-dbq-asset');
        } catch (e) {
            return fromUrl;
        }
    });

    useEffect(() => {
        if (searchParams.get('assetId')) {
            setSearchParams({}, {replace: true});
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const [asset, setAsset] = useState();
    const [treeData, setTreeData] = useState([]);
    const [db, setDb] = useState('');
    const [sql, setSql] = useState('SHOW DATABASES');
    const [running, setRunning] = useState(false);
    const [prechecking, setPrechecking] = useState(false);
    const [expandedKeys, setExpandedKeys] = useState([]);
    const [keyword, setKeyword] = useState('');
    // 结果表排序：{field, order: 'asc' | 'desc'}，只对当前已取回的行排序（最多 1000 行）
    const [sort, setSort] = useState(null);
    // 编辑器高度：默认矮一些，把空间留给结果；拖动编辑器下沿的横条可调整，记在 localStorage 里
    const [editorHeight, setEditorHeight] = useState(() => {
        try {
            const saved = parseInt(window.localStorage.getItem('nt-db-editor-height'), 10);
            return saved >= EDITOR_MIN_HEIGHT ? saved : EDITOR_DEFAULT_HEIGHT;
        } catch (e) {
            return EDITOR_DEFAULT_HEIGHT;
        }
    });
    const [result, setResult] = useState();
    const [columns, setColumns] = useState([]);
    const [logs, setLogs] = useState({items: [], total: 0});
    const [tab, setTab] = useState('result');
    const sqlRef = useRef(sql);
    const dbRef = useRef(db);
    sqlRef.current = sql;
    dbRef.current = db;

    useEffect(() => {
        setKeyword('');
    }, [db]);

    // 换了一份结果就清掉排序，避免旧的排序列在新结果里不存在
    useEffect(() => {
        setSort(null);
    }, [result]);

    const startResize = (e) => {
        e.preventDefault();
        const startY = e.clientY;
        const startHeight = editorHeight;
        const maxHeight = Math.round(window.innerHeight * 0.7);
        let latest = startHeight;
        const onMove = (ev) => {
            latest = Math.min(maxHeight, Math.max(EDITOR_MIN_HEIGHT, startHeight + ev.clientY - startY));
            setEditorHeight(latest);
        };
        const onUp = () => {
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
            document.body.classList.remove('db-query-resizing');
            try {
                window.localStorage.setItem('nt-db-editor-height', String(latest));
            } catch (err) {
                // 存不了也不影响本次使用
            }
        };
        document.body.classList.add('db-query-resizing');
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
    };

    const loadDatabases = useCallback(async () => {
        const rows = await api.schema(assetId, {type: 'databases'});
        setTreeData(rows.map(r => ({title: r.name, key: `db:${r.name}`, icon: <DatabaseOutlined/>, isLeaf: false})));
    }, [assetId]);

    const loadLogs = useCallback(async () => {
        setLogs(await api.queryLogs(assetId, {pageIndex: 1, pageSize: 50}));
    }, [assetId]);

    useEffect(() => {
        document.title = 'Next Terminal｜数据库连接';
    }, []);

    useEffect(() => {
        if (!assetId) {
            return;
        }
        (async () => {
            setAsset(await api.getById(assetId));
            await loadDatabases();
        })();
    }, [assetId, loadDatabases]);

    const run = async (statement = sqlRef.current, database = dbRef.current) => {
        if (!statement.trim()) {
            return;
        }
        setRunning(true);
        try {
            const data = await api.query(assetId, {db: database, sql: statement});
            setResult(data);
            setTab('result');
            loadLogs();
        } finally {
            setRunning(false);
        }
    };

    const precheck = async () => {
        if (!sqlRef.current.trim()) {
            return;
        }
        setPrechecking(true);
        try {
            const data = await api.precheck(assetId, {db: dbRef.current, sql: sqlRef.current});
            setResult(data);
            setTab('result');
            loadLogs();
        } finally {
            setPrechecking(false);
        }
    };

    const onLoadData = async (node) => {
        if (!node.key.startsWith('db:') || node.children) {
            return;
        }
        const name = node.key.slice(3);
        const rows = await api.schema(assetId, {type: 'tables', db: name});
        setTreeData(prev => prev.map(n => n.key === node.key ? {
            ...n,
            children: rows.map(r => ({
                title: r.name, key: `tbl:${name}:${r.name}`, icon: <TableOutlined/>, isLeaf: true,
            })),
        } : n));
    };

    const kw = keyword.trim().toLowerCase();
    const highlight = (text) => {
        const index = text.toLowerCase().indexOf(kw);
        if (!kw || index < 0) {
            return text;
        }
        return <>{text.slice(0, index)}<mark className="db-query-mark">{text.slice(index, index + kw.length)}</mark>{text.slice(index + kw.length)}</>;
    };
    // 搜索只针对当前激活的库（双击或点击的那个库，或点击过表的所在库），和 Navicat 一样：
    // 只过滤它下面的表并高亮，其它库保持原样，不搜索库名。
    const activeKey = db ? `db:${db}` : '';
    const visibleTree = !kw ? treeData : treeData.map(n => {
        if (n.key !== activeKey) {
            return n;
        }
        return {
            ...n,
            children: (n.children || []).filter(c => c.title.toLowerCase().includes(kw))
                .map(c => ({...c, title: highlight(c.title)})),
        };
    });
    const activeNode = treeData.find(n => n.key === activeKey);
    const matchCount = kw && activeNode ? (activeNode.children || []).filter(c => c.title.toLowerCase().includes(kw)).length : 0;
    const visibleExpandedKeys = kw && activeKey && !expandedKeys.includes(activeKey) ? [...expandedKeys, activeKey] : expandedKeys;

    // 双击库节点：展开（必要时先加载表）或收起，不用再点左侧小三角
    const onDoubleClick = async (e, node) => {
        if (!node.key.startsWith('db:')) {
            return;
        }
        if (expandedKeys.includes(node.key)) {
            setExpandedKeys(prev => prev.filter(k => k !== node.key));
            return;
        }
        await onLoadData(node);
        setDb(node.key.slice(3));
        setExpandedKeys(prev => (prev.includes(node.key) ? prev : [...prev, node.key]));
    };

    const onSelect = async (keys) => {
        const key = keys[0];
        if (!key) {
            return;
        }
        if (key.startsWith('db:')) {
            setDb(key.slice(3));
            // 先把表加载好，底部搜索才有东西可搜
            onLoadData({key});
            return;
        }
        const [, database, table] = key.split(':');
        const statement = `SELECT * FROM \`${database}\`.\`${table}\` LIMIT 100`;
        setDb(database);
        setSql(statement);
        run(statement, database);
        setColumns(await api.schema(assetId, {type: 'columns', db: database, table}));
    };

    const sortMenu = (field) => (
        <Menu onClick={({key}) => setSort(key === 'none' ? null : {field, order: key})}
              items={[
                  {key: 'asc', label: '升序排序', icon: <ArrowUpOutlined/>},
                  {key: 'desc', label: '降序排序', icon: <ArrowDownOutlined/>},
                  {key: 'none', label: '移除排序', disabled: sort?.field !== field},
              ]}/>
    );

    const resultColumns = (result?.columns || []).map(c => ({
        title: (
            <Dropdown overlay={sortMenu(c)} trigger={['click']}>
                <span className="db-query-th">
                    <span className="db-query-th-name">{c}</span>
                    {sort?.field === c ? (sort.order === 'asc' ? <ArrowUpOutlined/> : <ArrowDownOutlined/>) : null}
                    <DownOutlined className="db-query-th-caret"/>
                </span>
            </Dropdown>
        ),
        dataIndex: c, key: c, ellipsis: true, width: 160, render: cellText,
    }));

    const sortedRows = sort && result?.rows ? [...result.rows].sort((a, b) => {
        const r = compareCell(a[sort.field], b[sort.field]);
        return sort.order === 'asc' ? r : -r;
    }) : result?.rows;

    const items = [{
        key: 'result', label: '查询结果',
        children: result ? (result.type === 'precheck' ?
            <>
                {(result.risks || []).map((r, i) => (
                    <Alert key={i} style={{marginBottom: 8}} showIcon
                           type={r.level === 'high' ? 'error' : 'warning'} message={r.text}/>
                ))}
                {result.ok ?
                    <Alert type="success" showIcon style={{marginBottom: 8}}
                           message={result.method === 'explain' ?
                               `预执行通过：语法、表和字段检查无误（未执行，未修改数据），耗时 ${result.costMs} ms` :
                               `预执行通过：语法检查无误（未执行，未修改数据；不检查对象是否已存在），耗时 ${result.costMs} ms`}/> :
                    <Alert type="error" showIcon style={{marginBottom: 8}} message="预执行未通过" description={result.error}/>}
                {result.ok && result.method === 'explain' ?
                    <Table size="small" bordered rowKey={(_, i) => i}
                           columns={result.columns.map(c => ({
                               title: c, dataIndex: c, key: c, render: cellText,
                           }))}
                           dataSource={result.rows} pagination={false} scroll={{x: 'max-content'}}/> : null}
            </> : result.type === 'exec' ?
            <Alert type="success" showIcon message={`执行成功，影响 ${result.affected} 行，耗时 ${result.costMs} ms`}/> :
            <>
                <div className="db-query-meta">
                    共 {result.rowCount} 行{result.truncated ? '（已截断，最多显示 1000 行）' : ''}，耗时 {result.costMs} ms
                </div>
                <Table size="small" bordered rowKey={(_, i) => i} columns={resultColumns}
                       dataSource={sortedRows} scroll={{x: 'max-content', y: 360}}
                       pagination={{defaultPageSize: 50, showSizeChanger: true}}/>
            </>) : <Empty description="执行 SQL 或点击左侧的表查看数据"/>,
    }, {
        key: 'structure', label: '表结构',
        children: columns.length ? <Table size="small" bordered rowKey="name" pagination={false} dataSource={columns}
                                          columns={[
                                              {title: '字段', dataIndex: 'name'},
                                              {title: '类型', dataIndex: 'type'},
                                              {title: '可空', dataIndex: 'nullable', width: 70},
                                              {title: '键', dataIndex: 'key', width: 70},
                                              {title: '默认值', dataIndex: 'default', render: cellText},
                                              {title: '备注', dataIndex: 'comment'},
                                          ]}/> : <Empty description="点击左侧的表查看结构"/>,
    }, {
        key: 'logs', label: '执行记录',
        children: <Table size="small" bordered rowKey="id" dataSource={logs.items} pagination={false}
                         columns={[
                             {title: '时间', dataIndex: 'created', width: 170},
                             {title: '用户', dataIndex: 'username', width: 110},
                             {title: '库', dataIndex: 'dbName', width: 110},
                             {
                                 title: 'SQL', dataIndex: 'sql', ellipsis: {showTitle: false},
                                 render: (sqlText, r) => (
                                     <Tooltip placement="topLeft" overlayStyle={{maxWidth: 720}}
                                              title={<pre className="db-query-sql-tip">{sqlText}{r.error ? `\n\n-- 错误：${r.error}` : ''}</pre>}>
                                         <span>{sqlText}</span>
                                     </Tooltip>
                                 ),
                             },
                             {title: '行数', dataIndex: 'rowCount', width: 70},
                             {title: '耗时(ms)', dataIndex: 'costMs', width: 90},
                             {
                                 title: '结果', dataIndex: 'success', width: 80,
                                 render: (ok, r) => ok ? <Tag color="success">成功</Tag> :
                                     <Tag color="error" title={r.error}>失败</Tag>
                             },
                         ]}/>,
    }];

    return (<div className="db-query">
        <div className="db-query-head">
            <a className="db-query-logo" href="#/database-asset" title="返回控制台">
                <img src={Logo} alt="logo"/>
                <span>NEXT TERMINAL</span>
            </a>
            <Button size="small" icon={<ArrowLeftOutlined/>} onClick={() => {
                window.location.hash = '#/database-asset';
            }}>返回控制台</Button>
            <Space>
                <Typography.Text strong>{asset?.name}</Typography.Text>
                <Typography.Text type="secondary">{asset ? `${asset.host}:${asset.port}` : ''}</Typography.Text>
            </Space>
            <div style={{flex: 1}}/>
            <Button size="small" onClick={loadDatabases}>刷新库列表</Button>
        </div>
        <div className="db-query-body">
            <div className="db-query-side">
                <div className="db-query-tree">
                    <Tree showIcon blockNode loadData={onLoadData} treeData={visibleTree} onSelect={onSelect}
                          expandedKeys={visibleExpandedKeys}
                          onExpand={keys => setExpandedKeys(keys)}
                          onDoubleClick={onDoubleClick}/>
                </div>
                {kw && activeNode ?
                    <div className="db-query-search-tip">{db}：{matchCount} 张表匹配</div> : null}
                {/* 搜索框放在底部，和 Navicat 一致；只搜当前激活库里的表 */}
                <Input className="db-query-search" allowClear prefix={<SearchOutlined/>} value={keyword}
                       disabled={!db}
                       placeholder={db ? `搜索 ${db} 里的表` : '先双击打开一个库'}
                       onChange={e => setKeyword(e.target.value)}/>
            </div>
            <div className="db-query-main">
                <div className="db-query-editor">
                    <Suspense fallback={null}>
                        <MonacoEditor
                            language="sql"
                            height={editorHeight}
                            theme={isDarkMode() ? 'vs-dark' : 'vs'}
                            value={sql}
                            options={{minimap: {enabled: false}, fontSize: 14, scrollBeyondLastLine: false}}
                            onChange={setSql}
                            editorWillUnmount={() => {
                            }}
                            editorDidMount={(editor, monaco) => {
                                editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => run());
                            }}
                        />
                    </Suspense>
                </div>
                <div className="db-query-resizer" onMouseDown={startResize} title="上下拖动调整编辑器高度"/>
                <div className="db-query-actions">
                    <Space>
                        <Button type="primary" icon={<PlayCircleOutlined/>} loading={running} onClick={() => run()}>
                            执行
                        </Button>
                        <Button icon={<ExperimentOutlined/>} loading={prechecking} onClick={precheck}
                                title="只检查不执行：语法、表字段是否存在、预计扫描行数、风险提示">
                            预执行
                        </Button>
                        <Select style={{width: 200}} allowClear placeholder="默认库" value={db || undefined}
                                onChange={v => setDb(v || '')}
                                options={treeData.map(n => ({value: n.title, label: n.title}))}/>
                        <Typography.Text type="secondary">Ctrl/⌘ + Enter 执行，所有 SQL 会记入审计</Typography.Text>
                    </Space>
                </div>
                <Tabs activeKey={tab} items={items} onChange={k => {
                    setTab(k);
                    if (k === 'logs') {
                        loadLogs();
                    }
                }}/>
            </div>
        </div>
    </div>);
};

export default DatabaseQuery;
