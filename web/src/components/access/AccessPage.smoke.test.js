import React from 'react';
import ReactDOM from 'react-dom';
import {act} from 'react-dom/test-utils';
import {MemoryRouter} from "react-router-dom";

// 侧边栏挂载时会拉资产列表。测试里不打真实网络：
// 请求失败的 reject 会在 jsdom 销毁之后才落地，届时 antd 的 message.error
// 拿不到 document，会把整个测试进程带崩。
//
// 注意这里用普通函数而不是 jest.fn().mockResolvedValue()：
// CRA 的 jest 配置默认 resetMocks: true，每个用例前会清掉 mock 的实现，
// 那样 getPaging() 会返回 undefined，反而把组件搞崩。
jest.mock('../../api/asset', () => ({
    __esModule: true,
    default: {getPaging: () => Promise.resolve({items: [], total: 0})},
}));
jest.mock('../../api/worker/asset', () => ({
    __esModule: true,
    default: {getPaging: () => Promise.resolve({items: [], total: 0})},
}));

// xterm.js 依赖真实浏览器的测量/canvas API，jsdom 里跑不起来。
// 这里只验证「URL 参数 -> 打开标签」这段接线，终端本体用桩替代。
jest.mock('./AccessTerminal', () => ({
    __esModule: true,
    default: ({assetId, active}) => (
        <div className={'stub-terminal'} data-asset={assetId} data-active={String(active)}/>
    ),
}));

import AccessPage from "./AccessPage";

const render = (container, initialEntry = '/access') => {
    act(() => {
        ReactDOM.render(
            <MemoryRouter initialEntries={[initialEntry]}>
                <AccessPage/>
            </MemoryRouter>, container);
    });
}

let container;
beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
});
afterEach(() => {
    act(() => {
        ReactDOM.unmountComponentAtNode(container);
    });
    document.body.removeChild(container);
});

it('接入工作台可以正常挂载，三块结构都在', () => {
    render(container);
    expect(container.querySelector('.nt-access-header')).not.toBeNull();
    expect(container.querySelector('.nt-sidebar')).not.toBeNull();
    expect(container.querySelector('.nt-tabs')).not.toBeNull();
});

it('不带参数进来时显示空态，不开任何标签', () => {
    render(container);
    expect(container.querySelectorAll('.nt-tab')).toHaveLength(0);
    expect(container.textContent).not.toContain('从左侧选择一个资产开始');
});

it('带 assetId 进来时自动打开一个标签，标题用 assetName', () => {
    render(container, '/access?assetId=abc-123&assetName=my-server&protocol=ssh');
    const tabs = container.querySelectorAll('.nt-tab');
    expect(tabs).toHaveLength(1);
    expect(tabs[0].querySelector('.nt-tab-title').textContent).toBe('my-server');
    // 空态应该没了
    expect(container.textContent).not.toContain('从左侧选择一个资产开始');
    // assetId 正确传给了终端，并且是激活状态
    const term = container.querySelector('.stub-terminal');
    expect(term.getAttribute('data-asset')).toBe('abc-123');
    expect(term.getAttribute('data-active')).toBe('true');
});

it('非 ssh 协议不开终端标签（rdp/vnc/telnet 走 Guacamole）', () => {
    const replace = jest.fn();
    const original = window.location;
    delete window.location;
    window.location = {...original, replace};
    try {
        render(container, '/access?assetId=rdp-1&assetName=win&protocol=rdp');
        expect(container.querySelectorAll('.nt-tab')).toHaveLength(0);
        expect(replace).toHaveBeenCalledTimes(1);
        expect(replace.mock.calls[0][0]).toContain('#/guacd?assetId=rdp-1');
        expect(replace.mock.calls[0][0]).toContain('protocol=rdp');
    } finally {
        window.location = original;
    }
});

it('assetName 里的特殊字符能正确还原', () => {
    render(container, `/access?assetId=x&assetName=${encodeURIComponent('a b&c')}&protocol=ssh`);
    expect(container.querySelector('.nt-tab-title').textContent).toBe('a b&c');
});

it('没给 assetName 时退回用 assetId 当标题', () => {
    render(container, '/access?assetId=only-id&protocol=ssh');
    expect(container.querySelector('.nt-tab-title').textContent).toBe('only-id');
});
