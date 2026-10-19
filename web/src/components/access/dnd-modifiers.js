/**
 * 标签页只允许横向拖动。
 * @dnd-kit/modifiers 只为这一个函数再加一个依赖不划算，这里直接内联。
 */
export const restrictToHorizontalAxis = ({transform}) => {
    return {
        ...transform,
        y: 0,
    };
};
