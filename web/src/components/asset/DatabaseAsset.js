import React, {useState} from 'react';
import {Button, Input, Layout, Popconfirm, Space, Tag, Tooltip} from "antd";
import {ProTable} from "@ant-design/pro-components";
import databaseAssetApi from "../../api/database-asset";
import DatabaseAssetModal, {DB_TYPES} from "./DatabaseAssetModal";

const {Content} = Layout;
const api = databaseAssetApi;
const actionRef = React.createRef();

const DatabaseAsset = () => {
    const [visible, setVisible] = useState(false);
    const [confirmLoading, setConfirmLoading] = useState(false);
    const [selectedId, setSelectedId] = useState(undefined);
    const [keyword, setKeyword] = useState('');
    // 检测结果：id -> {checking, active, message}。只在点「检测」时更新，不会自动请求；
    // 没点过时显示的是数据库里保存的上次结果（保存资产时检测一次）
    const [statusMap, setStatusMap] = useState({});

    const checkAsset = async (id) => {
        setStatusMap(prev => ({...prev, [id]: {checking: true}}));
        const result = await api.check(id);
        setStatusMap(prev => ({
            ...prev,
            [id]: result ? {active: result.active, message: result.message} : {active: false, message: '检测失败'},
        }));
    };

    const columns = [
        {title: '#', dataIndex: 'index', valueType: 'indexBorder', width: 48},
        {title: '名称', dataIndex: 'name', sorter: true, hideInSearch: true},
        {
            title: '数据库类型',
            dataIndex: 'dbType',
            hideInSearch: true,
            render: (text, record) => DB_TYPES.find(t => t.value === record.dbType)?.label || record.dbType,
        },
        {
            title: '主机',
            dataIndex: 'host',
            hideInSearch: true,
            render: (text, record) => `${record.host}:${record.port}`,
        },
        {title: '用户', dataIndex: 'username', hideInSearch: true},
        {title: '网关类型', dataIndex: 'gatewayType', hideInSearch: true},
        {
            title: '状态',
            dataIndex: 'active',
            hideInSearch: true,
            width: 90,
            render: (text, record) => {
                const st = statusMap[record.id] || {active: record.active, message: record.statusMessage};
                if (st.checking) {
                    return <Tag color="processing">检测中</Tag>;
                }
                return st.active ?
                    <Tooltip title="上次检测的结果，不是实时状态；点「检测」可重新检测"><Tag color="success">在线</Tag></Tooltip> :
                    <Tooltip title={`${st.message || '未检测或无法连接'}（上次检测的结果，不是实时状态）`}><Tag color="error">离线</Tag></Tooltip>;
            },
        },
        {
            title: '标签',
            dataIndex: 'tags',
            hideInSearch: true,
            render: (text, record) => (record.tags || '').split(',').filter(Boolean).map(t => <Tag key={t}>{t}</Tag>),
        },
        {title: '创建时间', dataIndex: 'created', hideInSearch: true, sorter: true},
        {
            title: '操作',
            valueType: 'option',
            key: 'option',
            render: (text, record) => [
                <a key='connect' href={`#/database-query?assetId=${record['id']}`} target='_blank' rel='noreferrer'>连接</a>,
                <a key='check' onClick={() => checkAsset(record['id'])}>检测</a>,
                <a key='edit' onClick={() => {
                    setSelectedId(record['id']);
                    setVisible(true);
                }}>编辑</a>,
                <Popconfirm key='del' title='确认删除该数据库资产？' onConfirm={async () => {
                    await api.deleteById(record.id);
                    actionRef.current.reload();
                }}>
                    <a style={{color: '#ff4d4f'}}>删除</a>
                </Popconfirm>,
            ],
        },
    ];

    return (<Content className="page-container">
        <div className="db-asset-toolbar">
            <Space>
                <Input.Search
                    allowClear
                    placeholder="关键词搜索"
                    style={{width: 240}}
                    onSearch={value => setKeyword(value.trim())}
                />
                <Button onClick={() => actionRef.current?.reload()}>刷新</Button>
                <Button type="primary" onClick={() => setVisible(true)}>新建</Button>
            </Space>
        </div>
        <ProTable
            columns={columns}
            actionRef={actionRef}
            request={async (params = {}, sort, filter) => {
                let field = '', order = '';
                if (Object.keys(sort).length > 0) {
                    field = Object.keys(sort)[0];
                    order = sort[field];
                }
                const result = await api.getPaging({
                    pageIndex: params.current,
                    pageSize: params.pageSize,
                    keyword: params.keyword,
                    field,
                    order,
                });
                const items = result['items'] || [];
                return {data: items, success: true, total: result['total'] || 0};
            }}
            rowKey="id"
            params={{keyword}}
            search={false}
            options={false}
            size="small"
            cardProps={false}
            toolBarRender={false}
            pagination={{defaultPageSize: 10, showSizeChanger: true}}
            dateFormatter="string"
        />

        <DatabaseAssetModal
            id={selectedId}
            visible={visible}
            confirmLoading={confirmLoading}
            handleCancel={() => {
                setVisible(false);
                setSelectedId(undefined);
            }}
            handleOk={async (values) => {
                setConfirmLoading(true);
                try {
                    const success = values['id'] ? await api.updateById(values['id'], values) : await api.create(values);
                    if (success) {
                        setVisible(false);
                        setSelectedId(undefined);
                        actionRef.current.reload();
                    }
                    return success;
                } finally {
                    setConfirmLoading(false);
                }
            }}
        />
    </Content>);
};

export default DatabaseAsset;
