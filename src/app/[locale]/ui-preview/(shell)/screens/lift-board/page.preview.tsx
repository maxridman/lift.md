import { Suspense } from "react";
import { LiftBoardScreen } from "@/dev/preview/screens/lift-board-screen";

export default function LiftBoardPreviewPage() {
  return (
    <Suspense>
      <LiftBoardScreen />
    </Suspense>
  );
}
