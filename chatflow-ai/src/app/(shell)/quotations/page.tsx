import { Suspense } from "react";
import Quotations from "@/views/Quotations";

export default function QuotationsPage() {
  return (
    <Suspense fallback={null}>
      <Quotations />
    </Suspense>
  );
}
