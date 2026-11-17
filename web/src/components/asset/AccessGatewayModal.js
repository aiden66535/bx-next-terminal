import React, {useEffect, useState} from 'react';
import {Form, Input, InputNumber, Modal, Select} from "antd";
import accessGatewayApi from "../../api/access-gateway";
import assetApi from "../../api/asset";

const formItemLayout = {
    labelCol: {span: 6},
    wrapperCol: {span: 14},
};

const {TextArea} = Input;
const api = accessGatewayApi;

const AccessGatewayModal = ({
                                visible,
                                handleOk,
                                handleCancel,
                                confirmLoading,
                                id,
                            }) => {

    const [form] = Form.useForm();
    let [accountType, setAccountType] = useState('password');
    // 从资产选择：选中后凭据由服务端直接从该资产复制，表单里不再要求填写账号密码
    const [assets, setAssets] = useState([]);
    const [fromAssetId, setFromAssetId] = useState();

    const handleAccountTypeChange = v => {
        setAccountType(v);
    }

    useEffect(() => {

        const getItem = async () => {
            let data = await api.getById(id);
            if (data) {
                form.setFieldsValue(data);
                setAccountType(data['accountType']);
            }
        }

        if (visible) {
            setFromAssetId(undefined);
            assetApi.GetAll('ssh').then(items => setAssets(items || []));
            if(id){
                getItem();
            }else {
                form.setFieldsValue({
                    accountType: 'password',
                    port: 22,
                });
            }
        } else {
            form.resetFields();
        }
    }, [visible]);

    return (
        <Modal
            title={id ? '更新接入网关' : '新建接入网关'}
            visible={visible}
            maskClosable={false}
            destroyOnClose={true}
            onOk={() => {
                form
                    .validateFields()
                    .then(async values => {
                        let ok = await handleOk(values);
                        if (ok) {
                            form.resetFields();
                        }
                    });
            }}
            onCancel={() => {
                form.resetFields();
                handleCancel();
            }}
            confirmLoading={confirmLoading}
            okText='确定'
            cancelText='取消'
        >

            <Form form={form} {...formItemLayout}>
                <Form.Item name='id' noStyle>
                    <Input hidden={true}/>
                </Form.Item>

                <Form.Item name='fromAssetId' noStyle>
                    <Input hidden={true}/>
                </Form.Item>

                <Form.Item label="从资产选择"
                           extra={fromAssetId ? '账号、密码或私钥将直接沿用该资产的凭据，无需填写' : '可选：从已有的 SSH 资产直接带入主机和凭据；也可以不选，手动填写'}>
                    <Select
                        allowClear
                        showSearch
                        placeholder="选择一个 SSH 资产作为网关"
                        optionFilterProp="label"
                        value={fromAssetId}
                        options={assets.map(a => ({value: a.id, label: a.name}))}
                        onChange={async (value) => {
                            setFromAssetId(value);
                            form.setFieldsValue({fromAssetId: value});
                            if (!value) {
                                return;
                            }
                            // 列表接口只有 id 和名称；取详情只为带入主机、端口、名称，凭据由服务端复制
                            const asset = await assetApi.getById(value);
                            if (asset) {
                                const values = {ip: asset.ip, port: asset.port};
                                if (!form.getFieldValue('name')) {
                                    values.name = asset.name;
                                }
                                form.setFieldsValue(values);
                            }
                        }}
                    />
                </Form.Item>

                <Form.Item label="网关名称" name='name' rules={[{required: true, message: "请输入网关名称"}]}>
                    <Input placeholder="网关名称"/>
                </Form.Item>

                <Form.Item label="主机" name='ip' rules={[{required: true, message: '请输入网关的主机名称或者IP地址'}]}>
                    <Input placeholder="网关的主机名称或者IP地址"/>
                </Form.Item>

                <Form.Item label="端口号" name='port' rules={[{required: true, message: '请输入端口'}]}>
                    <InputNumber min={1} max={65535} placeholder='TCP端口'/>
                </Form.Item>

                {fromAssetId ? null : <>
                <Form.Item label="账户类型" name='accountType'
                           rules={[{required: true, message: '请选择接账户类型'}]}>
                    <Select onChange={handleAccountTypeChange}>
                        <Select.Option key='password' value='password'>密码</Select.Option>
                        <Select.Option key='private-key' value='private-key'>密钥</Select.Option>
                    </Select>
                </Form.Item>

                {
                    accountType === 'password' ?
                        <>
                            <input type='password' hidden={true} autoComplete='new-password'/>
                            <Form.Item label="授权账户" name='username'
                                       rules={[{required: true}]}>
                                <Input placeholder="root"/>
                            </Form.Item>

                            <Form.Item label="授权密码" name='password'
                                       rules={[{required: true}]}>
                                <Input.Password placeholder="password"/>
                            </Form.Item>
                        </>
                        :
                        <>
                            <Form.Item label="授权账户" name='username' rules={[{required: true}]}>
                                <Input placeholder="输入授权账户"/>
                            </Form.Item>

                            <Form.Item label="私钥" name='privateKey'
                                       rules={[{required: true, message: '请输入私钥'}]}>
                                <TextArea rows={4}/>
                            </Form.Item>
                            <Form.Item label="私钥密码" name='passphrase'>
                                <TextArea rows={1}/>
                            </Form.Item>
                        </>
                }
                </>}
            </Form>
        </Modal>
    )
};

export default AccessGatewayModal;
