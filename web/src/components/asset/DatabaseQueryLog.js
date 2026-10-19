import React, {useRef, useState} from 'react';
import {Button, Layout, message, Modal, Popconfirm, Table, Tag, Tooltip} from "antd";
import {ProTable} from "@ant-design/pro-components";
import databaseAssetApi from "../../api/database-asset";

const {Content} = Layout;
const api = databaseAssetApi;

const columns = [
    {title: '#', dataIndex: 'index', valueType: 'indexBorder', width: 48},
    {title: '时间', dataIndex: 'created', hideInSearch: true, width: 170},
    {title: '关键字', dataIndex: 'keyword', hideInTable: true, fieldProps: {placeholder: 'SQL / 资产名 / 库名'}},
    {title: '资产', dataIndex: 'assetName', hideInSearch: true, width: 160, ellipsis: true},
    {title: '用户', dataIndex: 'username', width: 110},
    {title: '来源 IP', dataIndex: 'clientIp', hideInSearch: true, width: 130},
    {title: '库', dataIndex: 'dbName', hideInSearch: true, width: 130, ellipsis: true},
    {
        title: 'SQL',
        dataIndex: 'sql',
        hideInSearch: true,
        ellipsis: {showTitle: false},
        render: (text, record) => (
            <Tooltip placement="topLeft" overlayStyle={{maxWidth: 720}}
                     title={<pre className="db-query-sql-tip">{record.sql}{record.error ? `\n\n-- 错误：${record.error}` : ''}</pre>}>
                <span>{record.sql}</span>
            </Tooltip>
        ),
    },
    {title: '行数', dataIndex: 'rowCount', hideInSearch: true, width: 70},
    {title: '耗时(ms)', dataIndex: 'costMs', hideInSearch: true, width: 90},
    {
        title: '结果',
        dataIndex: 'success',
        valueType: 'select',
        valueEnum: {true: {text: '成功'}, false: {text: '失败'}},
        width: 80,
        render: (text, record) => record.success ? <Tag color="success">成功</Tag> : <Tag color="error">失败</Tag>,
    },
];

const formatSize = (n) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

const DatabaseQueryLog = () => {
    const actionRef = useRef();
    const [backupVisible, setBackupVisible] = useState(false);
    const [backups, setBackups] = useState({items: [], retentionDays: 30});
    const [loading, setLoading] = useState(false);

    const loadBackups = async () => {
        setLoading(true);
        try {
            setBackups(await api.auditBackups());
        } finally {
            setLoading(false);
        }
    };

    const archiveNow = async () => {
        const data = await api.archiveAudit();
        if (!data) {
            return;
        }
        message.success(data.count > 0 ? `已备份并清理 ${data.count} 条（${data.name}）` : `没有超过 ${backups.retentionDays} 天的记录`);
        await loadBackups();
        actionRef.current?.reload();
    };

    return (<Content className="page-container">
        <ProTable
            actionRef={actionRef}
            toolBarRender={() => [
                <Button key="backup" onClick={() => {
                    setBackupVisible(true);
                    loadBackups();
                }}>备份文件</Button>,
            ]}
            columns={columns}
            request={async (params = {}) => {
                const result = await api.allQueryLogs({
                    pageIndex: params.current,
                    pageSize: params.pageSize,
                    keyword: params.keyword,
                    username: params.username,
                    success: params.success,
                });
                return {data: result['items'] || [], success: true, total: result['total'] || 0};
            }}
            rowKey="id"
            search={{labelWidth: 'auto'}}
            options={false}
            pagination={{defaultPageSize: 10, showSizeChanger: true}}
            headerTitle="SQL 审计列表"
        />

        <Modal
            title="SQL 审计备份文件"
            visible={backupVisible}
            width={640}
            footer={null}
            destroyOnClose
            onCancel={() => setBackupVisible(false)}
        >
            <p>
                每天自动把 {backups.retentionDays} 天前的记录备份为 CSV 并从表中清理，文件保存在服务器的
                <code> data/audit-backup </code>目录。
            </p>
            <div style={{marginBottom: 12}}>
                <Popconfirm title={`立即备份并清理 ${backups.retentionDays} 天前的记录？`} onConfirm={archiveNow}>
                    <Button>立即归档</Button>
                </Popconfirm>
            </div>
            <Table size="small" rowKey="name" loading={loading} dataSource={backups.items} pagination={false}
                   locale={{emptyText: '暂无备份文件'}}
                   columns={[
                       {title: '文件名', dataIndex: 'name'},
                       {title: '大小', dataIndex: 'size', width: 90, render: formatSize},
                       {title: '生成时间', dataIndex: 'created', width: 170},
                       {
                           title: '操作', width: 70,
                           render: (text, record) => <a onClick={() => api.downloadAuditBackup(record.name)}>下载</a>,
                       },
                   ]}/>
        </Modal>
    </Content>);
};

export default DatabaseQueryLog;
