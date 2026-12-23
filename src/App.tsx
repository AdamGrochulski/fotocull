import { useEffect } from "react";
import { AppProvider } from "./state/appStore";
import { SettingsProvider } from "./state/settings";
import { watchFocus } from "./lib/keys";
import { RootBoundary } from "./shell/ErrorBoundary";
import { Shell } from "./shell/Shell";
import { useLang } from "./i18n";
import "./App.css";

/** Tell the webview the UI language (hyphenation, screen readers). */
function LangSync() {
  const lang = useLang();
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return null;
}

function App() {
  useEffect(watchFocus, []);
  return (
    <RootBoundary>
      <SettingsProvider>
        <AppProvider>
          <LangSync />
          <Shell />
        </AppProvider>
      </SettingsProvider>
    </RootBoundary>
  );
}

export default App;
