import { Spinner } from "@/components/ui";

// Shown straight away while a page is on its way (switching tabs never just sits there).
export default function Loading() {
  return <div className="pt-2"><Spinner /></div>;
}
