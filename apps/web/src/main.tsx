import { Component, StrictMode, Suspense, lazy, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import MatchCentre from "./pages/MatchCentre.js";
import { NotFound } from "./pages/NotFound.js";
import { BallLoader } from "./ui/Icon.js";
import "./index.css";

const StandsPage = lazy(() => import("./stands/StandsPage.js"));
const PretendTv = lazy(() => import("./pages/PretendTv.js"));

class Failed extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override render() {
    if (!this.state.failed) return this.props.children;
    return <main className="mx-auto max-w-[450px] px-5 py-12">
      <h1 className="text-[30px] leading-tight">Couldn’t open the match</h1>
      <p className="mt-2">Check your connection, then try loading the match again.</p>
      <button type="button" onClick={() => location.reload()} className="k-btn k-primary mt-6">Try again</button>
    </main>;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Failed>
      <BrowserRouter>
        <Suspense fallback={<div className="mt-24"><BallLoader label="Loading" /></div>}>
          <Routes>
            <Route path="/" element={<MatchCentre />} />
            <Route path="/match/:id" element={<MatchCentre />} />
            <Route path="/stands" element={<StandsPage />} />
            <Route path="/pretend-tv" element={<PretendTv />} />
            <Route path="/tv" element={<PretendTv />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </Failed>
  </StrictMode>,
);

// The offline shell. Not in development, where it would serve stale files.
if (import.meta.env.PROD && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js");
