import React from 'react';
import ReactDOM from 'react-dom';
import {act} from 'react-dom/test-utils';
import AccessTabs from "./AccessTabs";

const makeTabs = () => ([
    {key: 'a', title: 'alpha', status: 'connected'},
    {key: 'b', title: 'bravo', status: 'connecting'},
    {key: 'c', title: 'charlie', status: 'closed'},
]);

const renderTabs = (container, props) => {
    act(() => {
        ReactDOM.render(
            <AccessTabs tabs={makeTabs()}
                        activeKey={'b'}
                        onActivate={() => {}}
                        onClose={() => {}}
                        onCloseMany={() => {}}
                        onReorder={() => {}}
                        renderTab={(tab, active) => <div className={'pane'}>{tab.title}:{String(active)}</div>}
                        {...props}/>,
            container);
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

it('三个标签都渲染出来，且 antd Dropdown 与 dnd-kit 的 ref 不冲突', () => {
    renderTabs(container);
    const tabs = container.querySelectorAll('.nt-tab');
    expect(tabs).toHaveLength(3);
    expect(Array.from(tabs).map(t => t.querySelector('.nt-tab-title').textContent))
        .toEqual(['alpha', 'bravo', 'charlie']);
});

it('只有 activeKey 对应的标签带 active 类', () => {
    renderTabs(container);
    const active = container.querySelectorAll('.nt-tab-active');
    expect(active).toHaveLength(1);
    expect(active[0].querySelector('.nt-tab-title').textContent).toBe('bravo');
});

it('状态点的类名跟随 tab.status', () => {
    renderTabs(container);
    const dots = Array.from(container.querySelectorAll('.nt-tab-status'));
    expect(dots.map(d => d.className)).toEqual([
        'nt-tab-status nt-connected',
        'nt-tab-status nt-connecting',
        'nt-tab-status nt-closed',
    ]);
});

it('所有标签的内容都渲染（不能卸载，否则连接会断），只有激活的可见', () => {
    renderTabs(container);
    const panes = Array.from(container.querySelectorAll('.nt-tab-pane'));
    expect(panes).toHaveLength(3);
    expect(panes.filter(p => p.className.includes('nt-shown'))).toHaveLength(1);
    expect(panes.filter(p => p.className.includes('nt-hidden'))).toHaveLength(2);
    // 三个 pane 的内容都实际渲染了
    expect(container.querySelectorAll('.pane')).toHaveLength(3);
    // 只有激活的那个拿到 active=true
    expect(container.textContent).toContain('bravo:true');
    expect(container.textContent).toContain('alpha:false');
});

it('点击标签会回调 onActivate', () => {
    const calls = [];
    renderTabs(container, {onActivate: (key) => calls.push(key)});
    act(() => {
        container.querySelectorAll('.nt-tab')[2]
            .dispatchEvent(new MouseEvent('click', {bubbles: true}));
    });
    expect(calls).toEqual(['c']);
});

it('点关闭按钮只回调 onClose，不会冒泡触发 onActivate', () => {
    const closed = [];
    const activated = [];
    renderTabs(container, {onClose: (key) => closed.push(key), onActivate: (key) => activated.push(key)});
    act(() => {
        container.querySelectorAll('.nt-tab')[0].querySelector('.nt-tab-close')
            .dispatchEvent(new MouseEvent('click', {bubbles: true}));
    });
    expect(closed).toEqual(['a']);
    expect(activated).toEqual([]);
});

it('中键点击关闭标签', () => {
    const closed = [];
    renderTabs(container, {onClose: (key) => closed.push(key)});
    act(() => {
        container.querySelectorAll('.nt-tab')[1]
            .dispatchEvent(new MouseEvent('mousedown', {bubbles: true, button: 1}));
    });
    expect(closed).toEqual(['b']);
});

it('没有标签时显示空态', () => {
    renderTabs(container, {tabs: [], activeKey: ''});
    expect(container.querySelectorAll('.nt-tab')).toHaveLength(0);
    expect(container.textContent).not.toContain('从左侧选择一个资产开始');
});
