# Widget pop-out

Press the ↗ button on the widget version bar. The browser opens the same widget in Pi's standalone view. Use the return arrow inside it to put it back. Allow pop-ups on your Pi if asked. The browser may choose a tab instead, especially on mobile.

The widget gets a fresh sandbox, not a copy of its source or a link to its internal frame. Pi state is shared; anything only held in the widget's JS or DOM, like an unsaved field or scroll position, is not. A session tab is only dismissed once the new window has a widget frame. Normal window close doesn't navigate the original page. No changes to widget HTML, authentication or permissions.

The pageHold contributes portals to the version bars in Pi Roam 1.10. See web.tsx for the DOM selectors, including the native close button used to release a Coding pane.
