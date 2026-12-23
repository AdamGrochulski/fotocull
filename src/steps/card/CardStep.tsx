import { ScanScreen } from "../../components/ScanScreen";
import { StartScreen } from "../../components/StartScreen";
import { useAppState } from "../../state/appStore";

/** Step 1: find the card, scan it, say what is on it. */
export function CardStep() {
  const { phase } = useAppState();
  return phase === "setup" ? <StartScreen /> : <ScanScreen />;
}
