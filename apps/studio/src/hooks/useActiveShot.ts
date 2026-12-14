import { useStudio } from "../store";

export function useActiveShot() {
  const bundle = useStudio((s) => s.bundle);
  const shotId = useStudio((s) => s.shotId);
  const shot = bundle?.shots.find((s) => s.id === shotId) ?? bundle?.shots[0] ?? null;
  const shotIndex = shot && bundle ? bundle.shots.findIndex((s) => s.id === shot.id) : -1;
  return { bundle, shot, shotIndex };
}
