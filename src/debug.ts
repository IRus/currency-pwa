// Opt in on the development server with ?debug=1.
if (import.meta.env.DEV && new URLSearchParams(location.search).get("debug") === "1") {
  const readout = document.createElement("pre");
  readout.style.cssText =
    "position:fixed;top:0;left:0;z-index:99;margin:0;padding:4px;background:#000c;" +
    "color:#0f0;font:11px monospace;pointer-events:none;white-space:pre";
  document.body.append(readout);

  const viewport = window.visualViewport;
  const root = document.getElementById("root")!;

  const tick = () => {
    const active = document.activeElement;
    readout.textContent = [
      `inner ${window.innerHeight}  docH ${document.documentElement.scrollHeight}`,
      `vv.h ${viewport?.height.toFixed(0)}  vv.top ${viewport?.offsetTop.toFixed(0)}  scrollY ${window.scrollY.toFixed(0)}`,
      `root ${root.clientHeight}  scroll ${root.scrollTop.toFixed(0)}/${root.scrollHeight}`,
      `--viewport ${document.documentElement.style.getPropertyValue("--viewport")}`,
      `focus ${active?.tagName} ${active?.getAttribute("aria-label") ?? ""}`
    ].join("\n");
  };

  const update = () => requestAnimationFrame(tick);
  root.addEventListener("scroll", update);
  viewport?.addEventListener("resize", update);
  viewport?.addEventListener("scroll", update);
  window.addEventListener("scroll", update);
  document.addEventListener("focusin", update);
  document.addEventListener("focusout", update);
  update();
}
