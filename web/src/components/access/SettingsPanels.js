import React, {useState} from 'react';
import {Checkbox, Input, Select} from "antd";
import {FONT_FAMILIES, THEMES, fontFamilyOf, loadSettings, saveSettings, themeOf} from "./terminal-settings";

const useSettings = () => {
    const [settings, setSettings] = useState(loadSettings);
    const update = (patch) => setSettings(saveSettings(patch));
    return [settings, update];
};

const Section = ({title, children}) => (
    <div className={'nt-settings-section'}>
        <div className={'nt-settings-section-title'}>{title}</div>
        <div className={'nt-settings-card'}>{children}</div>
    </div>
);

const Preview = ({settings}) => {
    const theme = themeOf(settings);
    return (
        <pre className={'nt-settings-preview'}
             style={{
                 fontFamily: fontFamilyOf(settings),
                 fontSize: settings.fontSize,
                 lineHeight: settings.lineHeight,
                 background: theme.background,
                 color: theme.foreground,
             }}>
{`ABCDEFGHIJKLMNOPQRSTUVWXYZ
abcdefghijklmnopqrstuvwxyz
0123456789 !@#$%^&*()
\`~-_=+[]{}\\|;:'",.<>/?

$ npm install package-name
$ ssh user@192.168.1.100
$ ps aux | grep node`}
        </pre>
    );
};

export const SystemSettings = () => {
    const [settings, update] = useSettings();
    return (
        <div className={'nt-settings'}>
            <h2>系统设置</h2>

            <Section title={'字体设置'}>
                <div className={'nt-settings-row'}>
                    <label><span>*</span> 字体
                        <Select value={settings.fontFamily} style={{width: 140}}
                                onChange={v => update({fontFamily: v})}>
                            {Object.keys(FONT_FAMILIES).map(k => <Select.Option key={k} value={k}>{k}</Select.Option>)}
                        </Select>
                    </label>
                    <label><span>*</span> 字体大小
                        <Select value={settings.fontSize} style={{width: 100}}
                                onChange={v => update({fontSize: v})}>
                            {[10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24].map(n =>
                                <Select.Option key={n} value={n}>{n}</Select.Option>)}
                        </Select>
                    </label>
                    <label><span>*</span> 行高
                        <Input type={'number'} step={0.1} min={1} max={2} style={{width: 120}}
                               value={settings.lineHeight}
                               onChange={e => {
                                   const v = parseFloat(e.target.value);
                                   if (!isNaN(v) && v >= 1 && v <= 2) {
                                       update({lineHeight: v});
                                   }
                               }}/>
                    </label>
                </div>
            </Section>

            <Section title={'字体预览'}>
                <Preview settings={settings}/>
            </Section>

            <Section title={'鼠标设置'}>
                <Checkbox checked={settings.copyOnSelect}
                          onChange={e => update({copyOnSelect: e.target.checked})}>选中复制</Checkbox>
                <Checkbox checked={settings.rightClickPaste}
                          onChange={e => update({rightClickPaste: e.target.checked})}>右键粘贴</Checkbox>
            </Section>

            <Section title={'键盘设置'}>
                <Checkbox checked={settings.interceptSearch}
                          onChange={e => update({interceptSearch: e.target.checked})}>拦截搜索快捷键 (Ctrl/Cmd+F)</Checkbox>
                <Checkbox checked={settings.macOptionIsMeta}
                          onChange={e => update({macOptionIsMeta: e.target.checked})}>macOS Option 键作为 Meta 键</Checkbox>
            </Section>
        </div>
    );
};

export const ThemeSettings = () => {
    const [settings, update] = useSettings();
    return (
        <div className={'nt-settings'}>
            <h2>主题设置</h2>
            <Section title={'终端配色'}>
                <div className={'nt-theme-grid'}>
                    {Object.entries(THEMES).map(([key, item]) => (
                        <div key={key}
                             className={'nt-theme-item' + (settings.theme === key ? ' active' : '')}
                             onClick={() => update({theme: key})}>
                            <div className={'nt-theme-swatch'}
                                 style={{background: item.theme.background, color: item.theme.foreground}}>
                                $ ls -la
                            </div>
                            <div>{item.name}</div>
                        </div>
                    ))}
                </div>
            </Section>
            <Section title={'预览'}>
                <Preview settings={settings}/>
            </Section>
        </div>
    );
};
