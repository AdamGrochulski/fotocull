import { Component, type ReactNode } from "react";
import { Button } from "../ui/Button";
import { dicts, resolveLang, useT, type Dict } from "../i18n";
import { saveNow } from "../state/saveNow";
import "./ErrorBoundary.css";

interface Props {
  children: ReactNode;
  fallback: (reset: () => void) => ReactNode;
}

/** Shows `fallback` when something inside fails to draw. Decisions are saved
 * at once; give it a `key` that changes to start over with the content. */
class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("A view failed:", error);
    void saveNow();
  }

  render() {
    return this.state.failed ? this.props.fallback(() => this.setState({ failed: false })) : this.props.children;
  }
}

function Crash({ t, children }: { t: Dict; children: ReactNode }) {
  return (
    <div className="crash" role="alert">
      <h1>{t.shell.crash.title}</h1>
      <p>{t.shell.crash.saved}</p>
      <div className="crash__actions">{children}</div>
    </div>
  );
}

/** Around the body: the top bar stays, so every step can still be opened. */
export function BodyBoundary({ onCard, children }: { onCard?: () => void; children: ReactNode }) {
  const t = useT();
  return (
    <ErrorBoundary
      fallback={(reset) => (
        <Crash t={t}>
          <Button variant="main" onClick={reset}>
            {t.shell.crash.again}
          </Button>
          {onCard && <Button onClick={onCard}>{t.shell.crash.card}</Button>}
        </Crash>
      )}
    >
      {children}
    </ErrorBoundary>
  );
}

/** Around everything, settings and store included: the app starts again and a
 * scan brings the decisions back. */
export function RootBoundary({ children }: { children: ReactNode }) {
  // The settings may be what failed, so the system's language.
  const t = dicts[resolveLang("auto")];
  return (
    <ErrorBoundary
      fallback={() => (
        <Crash t={t}>
          <Button variant="main" onClick={() => void saveNow().then(() => window.location.reload())}>
            {t.shell.crash.restart}
          </Button>
        </Crash>
      )}
    >
      {children}
    </ErrorBoundary>
  );
}
