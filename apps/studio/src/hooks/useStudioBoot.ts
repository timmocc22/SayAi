import { useEffect } from "react";
import { useStudio } from "../store";

export function useStudioBoot() {
  const boot = useStudio((s) => s.boot);
  const dispose = useStudio((s) => s.dispose);

  useEffect(() => {
    void boot();
    return () => dispose();
  }, [boot, dispose]);
}
