import { AppProvider, useAppState } from "./state/appStore";
import { SettingsProvider } from "./state/settings";
import { SettingsDialog } from "./components/SettingsDialog";
import { EventDialog } from "./components/EventDialog";
import { StartScreen } from "./components/StartScreen";
import { ScanScreen } from "./components/ScanScreen";
import { ReviewScreen } from "./components/ReviewScreen";
import { VideoReviewScreen } from "./components/VideoReviewScreen";
import { MediaTabs } from "./components/MediaTabs";
import { SummaryScreen } from "./components/SummaryScreen";
import { useEffect } from "react";
import { releaseClickedControls } from "./lib/keys";
import { useLang, useT } from "./i18n";
import "./App.css";

/** Review phase: photos only, or a Photos|Videos shell when clips are present. */
function ReviewRouter() {
  const { videos, mediaTab } = useAppState();
  // No videos → the original photo flow, untouched.
  if (videos.length === 0) return <ReviewScreen />;
  return (
    <div className="media-shell">
      <MediaTabs />
      <div className="media-shell__body">
        {mediaTab === "videos" ? <VideoReviewScreen /> : <ReviewScreen />}
      </div>
    </div>
  );
}

/** Review progress couldn't be written to the destination (a synced folder
 * offline, a drive pulled out). Decisions stay in memory meanwhile. */
function SaveWarning() {
  const { sessionError, retrySave } = useAppState();
  const ts = useT().screens.save;
  if (!sessionError) return null;
  return (
    <div className="save-warning" role="alert">
      <span>{ts.failed}</span>
      <button className="fc-btn" onClick={() => void retrySave()} title={sessionError}>
        {ts.tryAgain}
      </button>
    </div>
  );
}

function Router() {
  const { phase } = useAppState();
  if (phase === "setup") return <StartScreen />;
  if (phase === "review") return <ReviewRouter />;
  if (phase === "summary") return <SummaryScreen />;
  return <ScanScreen />;
}

/** Tell the webview the UI language (hyphenation, screen readers). */
function LangSync() {
  const lang = useLang();
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return null;
}

function App() {
  useEffect(releaseClickedControls, []);
  return (
    <SettingsProvider>
      <AppProvider>
        <LangSync />
        <Router />
        <SaveWarning />
        <SettingsDialog />
        <EventDialog />
      </AppProvider>
    </SettingsProvider>
  );
}

export default App;
