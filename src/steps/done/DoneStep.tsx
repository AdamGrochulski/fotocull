import { ReviewComplete } from "../../components/ReviewScreen";
import { SummaryScreen } from "../../components/SummaryScreen";
import { useAppState } from "../../state/appStore";

/** Step 3: what is kept, the copy, what to do with it. */
export function DoneStep() {
  const { copyStage, copyReport, pendingCopies } = useAppState();
  // Also when the copy ended while the user was in Choose.
  const over = copyStage === "done" || (copyStage === "idle" && copyReport !== null && pendingCopies === 0);
  return over ? <SummaryScreen /> : <ReviewComplete />;
}
