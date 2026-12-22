import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";

function App() {
  const [status, setStatus] = useState("checking");
  useEffect(() => {
    fetch("/api/health").then((r) => r.json()).then((j: { status: string }) => setStatus(j.status)).catch(() => setStatus("unreachable"));
  }, []);
  return <main className="p-4"><h1 className="text-2xl font-semibold">Krikbuzz Live</h1><p>Server: {status}</p></main>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
