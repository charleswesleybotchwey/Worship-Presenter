// Runs before anything else, in every window. For the service window only: its theme and its
// title bar's colour, while it is still hidden. The interface shows it when it is complete
// (Control.tsx), so there is no loading screen. Only when something is badly wrong does the
// window come up without it (after 15 s, lib.rs): then these words say what is going on.
(function () {
  // the screens and Identify stay black till they draw
  if (location.hash && !/^#\/control\b/.test(location.hash)) return;
  var root = document.documentElement;
  var t = "dark";
  try {
    t = localStorage.getItem("wp-ui-theme") || "dark";
  } catch (e) {}
  if (t === "system") t = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  root.dataset.theme = t;
  root.dataset.boot = "";
  var app = window.__TAURI_INTERNALS__;
  if (app) app.invoke("set_window_look", { dark: t === "dark" }).catch(function () {});
  setTimeout(function () {
    if (root.dataset.boot === "done") return;
    var box = document.createElement("div");
    box.className = "boot";
    box.setAttribute("role", "status");
    box.textContent = "Still opening\u2026 this computer is taking longer than usual.";
    document.body.append(box);
  }, 14000);
})();
