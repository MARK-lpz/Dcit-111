// React hooks and the htm `html` template tag shared by every module, plus kids().
// React comes from the UMD build (window.React); templates use htm through the `html` tag.

const { useState, useEffect, useRef, useMemo, useCallback } = React;
const html = htm.bind(React.createElement);
export { html, useState, useEffect, useRef, useMemo, useCallback };

// Gives keys to multi-root htm results (arrays) so React does not warn about them.
export const kids = x => React.Children.toArray(x);
