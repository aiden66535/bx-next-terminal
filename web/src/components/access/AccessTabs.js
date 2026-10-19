import React, {useState} from 'react';
import {closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors} from "@dnd-kit/core";
import {horizontalListSortingStrategy, SortableContext, sortableKeyboardCoordinates, useSortable} from "@dnd-kit/sortable";
import {CSS} from "@dnd-kit/utilities";
import {restrictToHorizontalAxis} from "./dnd-modifiers";
import {Dropdown, Menu} from "antd";
import {XIcon} from "lucide-react";

const SortableTab = ({tab, active, onActivate, onClose, contextMenu}) => {

    const {attributes, listeners, setNodeRef, transform, transition, isDragging} = useSortable({id: tab.key});

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.6 : 1,
        zIndex: isDragging ? 2 : 'auto',
    };

    return (
        <Dropdown overlay={contextMenu(tab)} trigger={['contextMenu']}>
            <div
                ref={setNodeRef}
                style={style}
                {...attributes}
                {...listeners}
                className={`nt-tab ${active ? 'nt-tab-active' : ''}`}
                onMouseDown={(e) => {
                    // 中键关闭
                    if (e.button === 1) {
                        e.preventDefault();
                        onClose(tab.key);
                    }
                }}
                onClick={() => onActivate(tab.key)}
            >
                {!tab.type && <span className={`nt-tab-status nt-${tab.status || 'connecting'}`}/>}
                <span className={'nt-tab-title'}>{tab.title}</span>
                <span className={'nt-tab-close'}
                      onClick={(e) => {
                          e.stopPropagation();
                          onClose(tab.key);
                      }}>
                    <XIcon size={12}/>
                </span>
            </div>
        </Dropdown>
    );
}

const AccessTabs = ({tabs, activeKey, onActivate, onClose, onCloseMany, onReorder, renderTab}) => {

    let [, setDraggingKey] = useState(null);

    const sensors = useSensors(
        // 拖动 4px 才触发排序，避免影响普通点击
        useSensor(PointerSensor, {activationConstraint: {distance: 4}}),
        useSensor(KeyboardSensor, {coordinateGetter: sortableKeyboardCoordinates}),
    );

    const handleDragEnd = (event) => {
        setDraggingKey(null);
        const {active, over} = event;
        if (!over || active.id === over.id) {
            return;
        }
        const oldIndex = tabs.findIndex(tab => tab.key === active.id);
        const newIndex = tabs.findIndex(tab => tab.key === over.id);
        if (oldIndex < 0 || newIndex < 0) {
            return;
        }
        onReorder(oldIndex, newIndex);
    }

    const contextMenu = (tab) => {
        const index = tabs.findIndex(t => t.key === tab.key);
        const items = [
            {key: 'close', label: '关闭'},
            {key: 'close-others', label: '关闭其他', disabled: tabs.length <= 1},
            {key: 'close-left', label: '关闭左侧', disabled: index <= 0},
            {key: 'close-right', label: '关闭右侧', disabled: index >= tabs.length - 1},
            {type: 'divider'},
            {key: 'close-all', label: '关闭全部'},
        ];
        const onClick = ({key}) => {
            if (key === 'close') {
                onClose(tab.key);
                return;
            }
            onCloseMany(key, tab.key);
        }
        return <Menu className={'nt-dark-menu'} items={items} onClick={onClick}/>;
    }

    return (
        <div className={'nt-tabs'}>
            <div className={'nt-tabbar'}>
                <DndContext sensors={sensors}
                            collisionDetection={closestCenter}
                            modifiers={[restrictToHorizontalAxis]}
                            onDragStart={(e) => setDraggingKey(e.active.id)}
                            onDragEnd={handleDragEnd}>
                    <SortableContext items={tabs.map(tab => tab.key)}
                                     strategy={horizontalListSortingStrategy}>
                        {tabs.map(tab => (
                            <SortableTab key={tab.key}
                                         tab={tab}
                                         active={tab.key === activeKey}
                                         onActivate={onActivate}
                                         onClose={onClose}
                                         contextMenu={contextMenu}/>
                        ))}
                    </SortableContext>
                </DndContext>
            </div>

            <div className={'nt-tab-content'}>
                {
                    tabs.map(tab => (
                        // 这里必须每个标签都渲染、只用 CSS 隐藏非激活的，
                        // 卸载会导致终端连接被关闭。key 稳定即可保证切换/拖拽时组件不重建。
                        <div key={tab.key}
                             className={`nt-tab-pane ${tab.key === activeKey ? 'nt-shown' : 'nt-hidden'}`}>
                            {renderTab(tab, tab.key === activeKey)}
                        </div>
                    ))
                }
            </div>
        </div>
    );
};

export default AccessTabs;
