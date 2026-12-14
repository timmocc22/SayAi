import { estimateShotCost } from "../../helper";
import { useStudio } from "../../store";
import type { Shot } from "../../types";
import "./index.less";

export function CostHintBar({ shot }: { shot: Shot }) {
  const bundle = useStudio((s) => s.bundle);
  const provider = useStudio((s) => s.provider);

  if (!bundle) return null;

  const shotAttempts = bundle.generations.filter(
    (g) => g.shotId === shot.id && g.provider !== "library" && g.provider !== "local",
  ).length;
  const estimate = estimateShotCost({
    motionMode: shot.motionMode,
    provider,
    delivery: bundle.project.delivery,
    durationSec: shot.durationSec,
    shotAttempts,
  });

  return (
    <div className={`cost-hint-bar tier-${estimate.tier}`}>
      <div className="cost-row">
        <span className="cost-value">{estimate.label}</span>
        {shotAttempts > 0 ? <span className="cost-attempts">{shotAttempts} 次</span> : null}
      </div>
    </div>
  );
}
