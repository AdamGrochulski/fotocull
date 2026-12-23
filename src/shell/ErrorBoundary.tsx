import { Component, type ReactNode } from "react";
import { Button } from "../ui/Button";
import { dicts, resolveLang, useT, type Dict } from "../i18n";
import { saveNow } from "../state/saveNow";
import "./ErrorBoundary.css";

interface Props {
  children: ReactNode;
  /** `saved`: whether the decisions are, undefined while they are being saved. */
  fallback: (saved: boolean | undefined, again: { draw: () => void; save: () => Promise<boolean> }) => ReactNode;
}

interface State {
  failed: boolean;
  saved?: boolean;
}

/** Shows `fallback` when something inside fails to draw. Decisions are saved
 * at once; give it a `key` that changes to start over with the content. */
class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("A view failed:", error);
    void this.save();
  }

  save = async () => {
    const saved = await saveNow();
    this.setState({ saved });
    return saved;
  };

  draw = () => this.setState({ failed: false, saved: undefined });

  render() {
    const { failed, saved } = this.state;
    return failed ? this.props.fallback(saved, { draw: this.draw, save: this.save }) : this.props.children;
  }
}

function Crash({ t, saved, children }: { t: Dict; saved?: boolean; children: ReactNode }) {
  return (
    <div className="crash" role="alert">
      <h1>{t.shell.crash.title}</h1>
      <p>{saved === undefined ? t.shell.crash.saving : saved ? t.shell.crash.saved : t.screens.save.failed}</p>
      <div className="crash__actions">{children}</div>
    </div>
  );
}

/** Around the body: the top bar stays, so every step can still be opened. */
export function BodyBoundary({ onCard, children }: { onCard?: () => void; children: ReactNode }) {
  const t = useT();
  return (
    <ErrorBoundary
      fallback={(saved, again) => (
        <Crash t={t} saved={saved}>
          <Button variant="main" onClick={again.draw}>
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
 * scan brings the decisions back. Not before they are saved: they would be
 * lost, so with the folder away the button only tries once more. */
export function RootBoundary({ children }: { children: ReactNode }) {
  // The settings may be what failed, so the system's language.
  const t = dicts[resolveLang("auto")];
  return (
    <ErrorBoundary
      fallback={(saved, again) => (
        <Crash t={t} saved={saved}>
          <Button
            variant="main"
            onClick={() => void again.save().then((ok) => ok && window.location.reload())}
          >
            {t.shell.crash.restart}
          </Button>
        </Crash>
      )}
    >
      {children}
    </ErrorBoundary>
  );
}
