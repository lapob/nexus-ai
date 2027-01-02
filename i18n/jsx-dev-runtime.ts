import { jsx } from "./jsx-runtime";

export { Fragment } from "./jsx-runtime";
export type { JSX } from "react/jsx-runtime";
export const jsxDEV: typeof jsx = (type, props, key) => jsx(type, props, key);
