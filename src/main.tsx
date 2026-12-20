import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

// Recover seamlessly when a fresh deploy invalidates cached lazy-loaded chunk hashes.
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  const key = "adruva-chunk-reload-ts";
  const last = Number(sessionStorage.getItem(key) || "0");
  if (Date.now() - last > 10_000) {
    sessionStorage.setItem(key, String(Date.now()));
    window.location.reload();
  }
});

createRoot(document.getElementById("root")!).render(<App />);
