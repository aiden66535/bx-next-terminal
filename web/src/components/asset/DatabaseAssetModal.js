import React, {useEffect, useState} from 'react';
import {Button, Col, Form, Input, InputNumber, message, Modal, Radio, Row, Select} from "antd";
import databaseAssetApi from "../../api/database-asset";
import request from "../../common/request";

const {TextArea} = Input;

export const DB_TYPES = [
    {value: 'mysql', label: 'MySQL', port: 3306},
    {value: 'postgresql', label: 'PostgreSQL', port: 5432},
    {value: 'sqlserver', label: 'SQL Server', port: 1433},
    {value: 'oracle', label: 'Oracle', port: 1521},
    {value: 'mongodb', label: 'MongoDB', port: 27017},
    {value: 'redis', label: 'Redis', port: 6379},
];

const DatabaseAssetModal = ({visible, handleOk, handleCancel, confirmLoading, id}) => {
    const [form] = Form.useForm();
    const [gateways, setGateways] = useState([]);
    const [testing, setTesting] = useState(false);
    const gatewayMode = Form.useWatch('gatewayMode', form);

    useEffect(() => {
        if (!visible) {
            form.resetFields();
            return;
        }
        (async () => {
            const result = await request.get('/access-gateways');
            if (result['code'] === 1) {
                setGateways(result['data']);
            }
            if (id) {
                const data = await databaseAssetApi.getById(id);
                if (data) {
                    form.setFieldsValue({
                        ...data,
                        gatewayMode: data.accessGatewayId ? 'ssh' : 'none',
                        tags: data.tags ? data.tags.split(',').filter(Boolean) : [],
                    });
                }
            } else {
                form.setFieldsValue({dbType: 'mysql', port: 3306, tags: [], gatewayMode: 'none'});
            }
        })();
    }, [visible, id, form]);

    const submit = () => {
        form.validateFields().then(async values => {
            const {gatewayMode: mode, ...rest} = values;
            const ok = await handleOk({
                ...rest,
                accessGatewayId: mode === 'ssh' ? rest.accessGatewayId : '',
                tags: (rest.tags || []).join(','),
            });
            if (ok) {
                form.resetFields();
            }
        });
    };

    const testConnection = () => {
        form.validateFields(['host', 'port']).then(async values => {
            setTesting(true);
            try {
                const {ok} = await databaseAssetApi.test(values);
                if (ok) {
                    message.success('连接成功');
                }
            } finally {
                setTesting(false);
            }
        });
    };

    return (
        <Modal
            title={id ? '编辑' : '新建'}
            visible={visible}
            maskClosable={false}
            destroyOnClose={true}
            width={520}
            onCancel={() => {
                form.resetFields();
                handleCancel();
            }}
            footer={[
                <Button key='cancel' onClick={() => {
                    form.resetFields();
                    handleCancel();
                }}>取消</Button>,
                <Button key='test' loading={testing} onClick={testConnection}>测试连接</Button>,
                <Button key='save' type='primary' loading={confirmLoading} onClick={submit}>保存</Button>,
            ]}
        >
            <Form form={form} layout='vertical'>
                <Form.Item name='id' noStyle><Input hidden/></Form.Item>
                <Form.Item label='名称' name='name' rules={[{required: true, message: '请输入名称'}]}>
                    <Input autoComplete='off'/>
                </Form.Item>
                <Row gutter={16}>
                    <Col span={12}>
                        <Form.Item label='数据库类型' name='dbType' rules={[{required: true, message: '请选择数据库类型'}]}>
                            <Select
                                options={DB_TYPES.map(t => ({value: t.value, label: t.label}))}
                                onChange={v => form.setFieldsValue({port: DB_TYPES.find(t => t.value === v)?.port})}
                            />
                        </Form.Item>
                    </Col>
                    <Col span={12}>
                        <Form.Item label='标签' name='tags'>
                            <Select mode='tags' tokenSeparators={[',']} open={false}/>
                        </Form.Item>
                    </Col>
                </Row>
                <Form.Item label='备注' name='description'>
                    <TextArea rows={3}/>
                </Form.Item>
                <Row gutter={16}>
                    <Col span={16}>
                        <Form.Item label='主机' name='host' rules={[{required: true, message: '请输入主机'}]}>
                            <Input autoComplete='off'/>
                        </Form.Item>
                    </Col>
                    <Col span={8}>
                        <Form.Item label='端口' name='port' rules={[{required: true, message: '请输入端口'}]}>
                            <InputNumber min={1} max={65535} style={{width: '100%'}}/>
                        </Form.Item>
                    </Col>
                </Row>
                <Row gutter={16}>
                    <Col span={12}>
                        <Form.Item label='用户' name='username' rules={[{required: true, message: '请输入用户'}]}>
                            <Input autoComplete='off'/>
                        </Form.Item>
                    </Col>
                    <Col span={12}>
                        <Form.Item label='密码' name='password'>
                            <Input.Password autoComplete='new-password'
                                            placeholder={id ? '留空表示不修改' : undefined}/>
                        </Form.Item>
                    </Col>
                </Row>
                <Form.Item label='网关类型' name='gatewayMode'>
                    <Radio.Group>
                        <Radio value='none'>不使用网关</Radio>
                        <Radio value='ssh'>SSH网关</Radio>
                    </Radio.Group>
                </Form.Item>
                {gatewayMode === 'ssh' ?
                    <Form.Item label='接入网关' name='accessGatewayId'
                               rules={[{required: true, message: '请选择接入网关'}]}>
                        <Select placeholder='请选择'
                                options={gateways.map(g => ({value: g.id, label: g.name}))}/>
                    </Form.Item> : undefined}
            </Form>
        </Modal>
    );
};

export default DatabaseAssetModal;
