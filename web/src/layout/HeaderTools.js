import React, {useEffect, useState} from 'react';
import {Dropdown, Menu, Switch, Tooltip} from "antd";
import {DownOutlined} from "@ant-design/icons";
import {Languages, Laptop, Moon, Sun} from "lucide-react";
import {getThemeMode, isDarkMode, setThemeMode, subscribeTheme} from "../hook/theme";

/**
 * 顶部右侧：语言 / 跟随系统 / 亮暗色开关。
 * 项目目前没有多语言资源，语言菜单只有简体中文。
 */
const HeaderTools = () => {
    const [mode, setMode] = useState(getThemeMode());
    useEffect(() => subscribeTheme(setMode), []);

    const dark = isDarkMode(mode);
    const system = mode === 'system';

    return (
        <>
            <Dropdown overlay={<Menu selectedKeys={['zh-CN']} items={[{key: 'zh-CN', label: '简体中文'}]}/>}>
                <div className='layout-header-right-item'>
                    <Languages size={16}/>&nbsp;简体中文 &nbsp;<DownOutlined style={{fontSize: 10, opacity: 0.6}}/>
                </div>
            </Dropdown>
            <Tooltip title={system ? '正在跟随系统，点击取消' : '跟随系统'}>
                <div className='layout-header-right-item'
                     style={{color: system ? '#1677ff' : undefined}}
                     onClick={() => setThemeMode(system ? (dark ? 'dark' : 'light') : 'system')}>
                    <Laptop size={16}/>
                </div>
            </Tooltip>
            <div className='layout-header-right-item'>
                <Switch
                        checked={dark}
                        checkedChildren={<Moon size={12} style={{verticalAlign: 'middle'}}/>}
                        unCheckedChildren={<Sun size={12} style={{verticalAlign: 'middle'}}/>}
                        onChange={(checked) => setThemeMode(checked ? 'dark' : 'light')}/>
            </div>
        </>
    );
};

export default HeaderTools;
