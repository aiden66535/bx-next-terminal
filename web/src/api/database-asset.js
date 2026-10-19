import Api from "./api";
import request from "../common/request";
import qs from "qs";
import axios from "axios";
import {getHeaders} from "../utils/utils";

class DatabaseAssetApi extends Api {
    constructor() {
        super("o7");
    }

    getPaging = async (params) => {
        let result = await request.get(`/${this.group}/l?${qs.stringify(params)}`);
        return result['code'] === 1 ? result['data'] : {};
    }

    // 返回 {ok, message}，由调用方提示
    test = async (data) => {
        const result = await request.post(`/${this.group}/t`, data);
        return {ok: result['code'] === 1, message: result['message']};
    }

    // 真实登录检测，返回 {active, message}；请求失败时返回 undefined
    check = async (id) => {
        try {
            const result = await request.post(`/${this.group}/${id}/c`);
            return result['code'] === 1 ? result['data'] : undefined;
        } catch (e) {
            return undefined;
        }
    }

    schema = async (id, params) => {
        let result = await request.get(`/${this.group}/${id}/s?${qs.stringify(params)}`);
        return result['code'] === 1 ? result['data'] : [];
    }

    // 返回 data 或 undefined（错误已由 request 统一提示）
    query = async (id, data) => {
        let result = await request.post(`/${this.group}/${id}/q`, data);
        return result['code'] === 1 ? result['data'] : undefined;
    }

    // 预执行：只检查不执行，返回 {ok, error, risks, columns, rows, method}
    precheck = async (id, data) => {
        let result = await request.post(`/${this.group}/${id}/p`, data);
        return result['code'] === 1 ? result['data'] : undefined;
    }

    // 全局 SQL 审计
    allQueryLogs = async (params) => {
        let result = await request.get(`/${this.group}/a?${qs.stringify(params)}`);
        return result['code'] === 1 ? result['data'] : {items: [], total: 0};
    }

    // SQL 审计备份文件：列表 / 立即归档 / 下载（用请求头带 token，不把 token 放进 URL）
    auditBackups = async () => {
        let result = await request.get(`/${this.group}/b`);
        return result['code'] === 1 ? result['data'] : {items: [], retentionDays: 30};
    }

    archiveAudit = async () => {
        let result = await request.post(`/${this.group}/b`);
        return result['code'] === 1 ? result['data'] : undefined;
    }

    downloadAuditBackup = async (name) => {
        const response = await axios.get(`/${this.group}/b/${encodeURIComponent(name)}`, {
            headers: getHeaders(),
            responseType: 'blob',
        });
        const url = window.URL.createObjectURL(response.data);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.URL.revokeObjectURL(url);
    }

    queryLogs = async (id, params) => {
        let result = await request.get(`/${this.group}/${id}/g?${qs.stringify(params)}`);
        return result['code'] === 1 ? result['data'] : {items: [], total: 0};
    }
}

let databaseAssetApi = new DatabaseAssetApi();
export default databaseAssetApi;
